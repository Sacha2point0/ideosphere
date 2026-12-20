import "reflect-metadata";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpException,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Request, Response, NextFunction } from "express";
import { resolve } from "node:path";
import { z } from "zod";
import {
  keyChangeSchema,
  nameSchema,
  taskSchema,
  tasks,
  updateSchema,
  providers,
} from "../../packages/contracts";
import { AIRouter, ModelError } from "../../packages/ai";
import { Store } from "./store";
import { LiveHub } from "./live";
import { CollectController } from "./collect";

function read<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success)
    throw new BadRequestException("Vérifiez les réglages, les modèles et le contraste des couleurs.");
  return result.data;
}
function conflict(): never {
  throw new ConflictException("Ce profil a changé. Rechargez la page pour voir la dernière version.");
}
const probeSchema = z.strictObject({
  task: taskSchema,
  revision: z.number().int().positive(),
  confirmRemote: z.boolean(),
});
const messages = {
  disabled: "Cette tâche est désactivée.",
  unconfigured: "Le fournisseur doit être configuré sur le serveur.",
  incompatible: "Ce modèle ne convient pas à cette tâche.",
  unavailable: "Modèle inaccessible. Vérifiez le service, le modèle et les accès.",
  invalid: "La réponse du modèle est inexploitable.",
};

@Controller("api")
class ProfilesController {
  constructor(
    private store: Store,
    private ai: AIRouter,
  ) {}
  @Get("health") health() {
    return { ok: true };
  }
  @Get("settings") async list() {
    return { profiles: await this.store.list(), configured: this.ai.catalog() };
  }
  @Post("clients") create(@Body() body: unknown) {
    return this.store.create(read(z.strictObject({ name: nameSchema }), body).name);
  }
  @Put("clients/:id") async save(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { revision, ...settings } = read(updateSchema, body);
    return (await this.store.save(id, revision, settings)) ?? conflict();
  }
  @Get("clients/:id/connections")
  async connections(@Param("id", ParseUUIDPipe) id: string) {
    if (!(await this.store.get(id))) return conflict();
    return this.ai.connections(id);
  }

  @Put("clients/:id/connections")
  async configure(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const result = keyChangeSchema.safeParse(body);
    if (!result.success) throw new BadRequestException("Vérifiez la clé et le fournisseur.");
    if (!(await this.store.get(id))) return conflict();
    const { provider, key } = result.data;
    const state = this.ai.connections(id)[provider];
    if (state === "server") throw new BadRequestException("La clé est déjà gérée par le serveur.");
    if (state === "noEndpoint")
      throw new BadRequestException("Configurez d’abord l’adresse de cette API sur le serveur.");
    return this.ai.setTemporaryKey(id, provider, key);
  }

  @Post("clients/:id/probe") async probe(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { task, revision, confirmRemote } = read(probeSchema, body);
    const profile = await this.store.get(id);
    if (!profile || profile.revision !== revision) return conflict();
    const route = profile.ai.routes[task];
    if (!route) throw new BadRequestException("Cette tâche est désactivée.");
    if (!providers[route.provider].local && !confirmRemote)
      throw new BadRequestException("Confirmez l’envoi externe.");
    const text = "Le jardin est ouvert le mercredi.";
    try {
      if (task === "transcribe") {
        await this.ai.checkAudioModel(profile.ai, profile.id);
        return { ok: true, check: "access" };
      }
      await this.ai.run(
        profile.ai,
        task,
        tasks[task].kind === "embedding"
          ? { kind: "embedding", texts: [text] }
          : { kind: "chat", instructions: "Réponds uniquement par le nom du jour cité.", text },
        profile.id,
      );
      return { ok: true };
    } catch (error) {
      if (error instanceof ModelError) throw new HttpException(messages[error.code], 502);
      throw error;
    }
  }
}

@Module({
  controllers: [ProfilesController, CollectController],
  providers: [
    LiveHub,
    { provide: Store, useFactory: () => Store.connect() },
    { provide: AIRouter, useFactory: () => new AIRouter() },
  ],
})
class AppModule {}

export async function makeApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ["warn", "error"] });
  const live = app.get(LiveHub);
  app.disable("x-powered-by");
  // This settings console is for a trusted local operator, never a public endpoint.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
    const host = req.get("host") || "";
    const origin = req.get("origin");
    if (
      (!live.guestRequests.has(req) && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) ||
      (origin && origin !== "http://" + host) ||
      (!["GET", "HEAD"].includes(req.method) && (!origin || !req.is("application/json")))
    ) {
      res.status(403).json({ message: "Accès local uniquement." });
      return;
    }
    next();
  });
  app.useStaticAssets(resolve("dist/web"));
  live.attach(app.getHttpServer(), app.getHttpAdapter().getInstance());
  return app;
}
if (require.main === module) {
  void makeApp().then(async (app) => {
    app.enableShutdownHooks();
    const port = Number(process.env.PORT || 4317);
    await app.listen(port, process.env.CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1");
    console.log("Idéosphère · http://127.0.0.1:" + port);
  });
}
