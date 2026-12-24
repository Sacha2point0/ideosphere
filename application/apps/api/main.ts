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
  Req,
  PayloadTooLargeException,
  ServiceUnavailableException,
  Post,
  Put,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Request, Response, NextFunction } from "express";
import { gestureStatus } from "./gesture-status";
import { LocalController } from "./local";
import { resolve } from "node:path";
import { z } from "zod";
import {
  keyChangeSchema,
  manual,
  whisperModel,
  charterSchema,
  modelSettingsSchema,
  taskSchema,
  tasks,
  updateCharterSchema,
  providers,
} from "../../packages/contracts";
import { AIRouter, ModelError } from "../../packages/ai";
import { Store } from "./store";
import { LiveHub } from "./live";
import { AgendaController } from "./agenda";
import { CollectController } from "./collect";

function read<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success)
    throw new BadRequestException("Vérifiez les réglages, les modèles et le contraste des couleurs.");
  return result.data;
}
function conflict(): never {
  throw new ConflictException(
    "Les réglages IA ont changé. Rechargez la page pour voir la dernière version.",
  );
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
class SettingsController {
  constructor(
    private store: Store,
    private ai: AIRouter,
  ) {}
  @Get("gestures/status") gestures() {
    return gestureStatus();
  }
  @Get("health") health() {
    return { ok: true };
  }
  private dictating = false;
  @Post("dictation")
  async dictate(@Req() req: Request) {
    if (!req.is("application/octet-stream"))
      throw new BadRequestException("Format de dictée incorrect.");
    if (!this.ai.catalog().whisper)
      throw new ServiceUnavailableException(
        "Whisper local est indisponible sur ce Mac. Vérifiez son installation.",
      );
    if (this.dictating)
      throw new ConflictException("Une dictée se termine. Réessayez dans quelques secondes.");
    this.dictating = true;
    try {
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 2200000) throw new PayloadTooLargeException("Limitez la dictée à une minute.");
        chunks.push(chunk);
      }
      const wav = Buffer.concat(chunks);
      if (
        wav.toString("ascii", 0, 4) !== "RIFF" ||
        wav.toString("ascii", 8, 12) !== "WAVE" ||
        length <= 4096
      )
        throw new BadRequestException("Prise trop courte ou illisible. Réessayez.");
      // Editing never inherits the workshop's remote transcription route.
      const settings = manual();
      settings.routes.transcribe = { provider: "whisper", model: whisperModel };
      try {
        const text = await this.ai.run(settings, "transcribe", {
          kind: "audio",
          filename: "dictee.wav",
          audio: new Blob([wav], { type: "audio/wav" }),
        });
        if (typeof text !== "string" || !text.trim()) throw Error();
        // Whisper sometimes inserts this caption credit on a separate line during silence.
        const clean = text.replace(/^\s*Sous[- ]titrage\s+ST[’']?\s*501[. ]*\r?$/gim, "").trim();
        if (!clean) throw Error();
        return { text: clean };
      } catch {
        throw new ServiceUnavailableException(
          "Whisper n’a pas pu transcrire cette prise. Vérifiez le micro et réessayez.",
        );
      }
    } finally {
      this.dictating = false;
    }
  }
  @Get("settings") async list() {
    return {
      charters: await this.store.list(),
      models: await this.store.getModels(),
      configured: this.ai.catalog(),
      ...(process.env.IDEOSPHERE_HOME ? { desktop: true } : {}),
    };
  }
  @Get("charters") charters() {
    return this.store.list();
  }
  @Post("charters") async create(@Body() body: unknown) {
    const value = await this.store.create(read(charterSchema, body));
    if (!value) throw new ConflictException("Une charte porte déjà ce nom.");
    return value;
  }
  @Put("charters/:id") async save(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { revision, ...settings } = read(updateCharterSchema, body);
    const value = await this.store.save(id, revision, settings);
    if (!value)
      throw new ConflictException(
        "Nom déjà utilisé ou charte modifiée dans un autre onglet. Vérifiez le nom ou rechargez la page.",
      );
    return value;
  }
  @Get("models") models() {
    return this.store.getModels();
  }
  @Put("models") async saveModels(@Body() body: unknown) {
    return (await this.store.saveModels(read(modelSettingsSchema, body))) ?? conflict();
  }
  @Get("models/connections") connections() {
    return this.ai.connections();
  }
  @Put("models/connections")
  async configure(@Body() body: unknown) {
    const result = keyChangeSchema.safeParse(body);
    if (!result.success) throw new BadRequestException("Vérifiez la clé et le fournisseur.");
    const { provider } = result.data;
    const state = this.ai.connections()[provider];
    if (state === "server") throw new BadRequestException("La clé est déjà gérée par le serveur.");
    if (state === "noEndpoint")
      throw new BadRequestException("Configurez d’abord l’adresse de cette API sur le serveur.");
    try {
      return await this.ai.changeKey(result.data);
    } catch {
      throw new BadRequestException(
        "action" in result.data && result.data.action === "import"
          ? "Import impossible. Vérifiez l’accès au Trousseau ou saisissez la clé une fois."
          : "Impossible de modifier la clé. Vérifiez les permissions du dossier privé sur ce Mac.",
      );
    }
  }

  @Post("models/probe") async probe(@Body() body: unknown) {
    const { task, revision, confirmRemote } = read(probeSchema, body);
    const models = await this.store.getModels();
    if (models.revision !== revision) return conflict();
    const route = models.ai.routes[task];
    if (!route) throw new BadRequestException("Cette tâche est désactivée.");
    if (!providers[route.provider].local && !confirmRemote)
      throw new BadRequestException("Confirmez l’envoi externe.");
    const text = "Le jardin est ouvert le mercredi.";
    try {
      if (task === "transcribe") {
        await this.ai.checkAudioModel(models.ai);
        return { ok: true, check: "access" };
      }
      await this.ai.run(
        models.ai,
        task,
        tasks[task].kind === "embedding"
          ? { kind: "embedding", texts: [text] }
          : { kind: "chat", instructions: "Réponds uniquement par le nom du jour cité.", text },
      );
      return { ok: true };
    } catch (error) {
      if (error instanceof ModelError) throw new HttpException(messages[error.code], 502);
      throw error;
    }
  }
}

@Module({
  controllers: [SettingsController, CollectController, AgendaController, LocalController],
  providers: [
    LiveHub,
    { provide: Store, useFactory: () => Store.connect() },
    { provide: AIRouter, useFactory: () => new AIRouter() },
  ],
})
class AppModule {}

export async function makeApp(tls?: { key: Buffer; cert: Buffer }) {
  const httpsOptions = tls ? { ...tls, minVersion: "TLSv1.2" as const } : undefined;
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ["warn", "error"],
    httpsOptions,
  });
  const live = app.get(LiveHub);
  app.disable("x-powered-by");
  // This settings console is for a trusted local operator, never a public endpoint.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; media-src 'self' blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
    const host = req.get("host") || "";
    const origin = req.get("origin");
    // Requests on the second listener have already passed its exact host, origin and route checks.
    const guest = live.guestRequests.has(req);
    const recording =
      req.method === "POST" &&
      ((!guest && req.path === "/api/dictation") ||
        (!guest && /^\/api\/workshops\/[a-f0-9-]+\/audio\/transcribe$/i.test(req.path)) ||
        /^\/api\/participate\/[a-zA-Z0-9_-]{16}\/audio$/.test(req.path)) &&
      req.is("application/octet-stream");
    if (
      (!guest && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) ||
      (!guest && origin && origin !== (tls ? "https://" : "http://") + host) ||
      (!["GET", "HEAD"].includes(req.method) && (!origin || (!recording && !req.is("application/json"))))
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
