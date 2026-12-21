import { BadRequestException, Controller, Get, NotFoundException, Post, Param } from "@nestjs/common";
import { join } from "node:path";
import { Store } from "./store";
import { Snapshots } from "./snapshots";
import { LiveHub } from "./live";
import { publicIdentity, resolvesHere } from "./public-lan";
import { AIRouter } from "../../packages/ai";
import { collectTasks, type Task } from "../../packages/contracts";
import { extractKeywords } from "./structured";
import { ensureOllama } from "./ollama-local";

type Check = {
  model: string;
  state: "pending" | "ready" | "missing" | "error";
};
@Controller("api/local")
export class LocalController {
  private copies?: Snapshots;
  private timer?: NodeJS.Timeout;
  private checking?: Promise<void>;
  private checks: Check[] = [];
  private checkedRevision = 0;
  private online = false;
  constructor(
    private db: Store,
    private live: LiveHub,
    private router: AIRouter,
  ) {}
  async onApplicationBootstrap() {
    const home = this.live.localHome;
    if (!home || process.env.DATABASE_URL) return;
    this.copies = new Snapshots(this.db, join(home, "Sauvegardes"));
    await this.copies.save();
    this.timer = setInterval(() => void this.copies!.save(), 300000);
    this.timer.unref();
    void this.check();
  }
  async beforeApplicationShutdown() {
    clearInterval(this.timer);
    await this.copies?.save();
  }
  private guard() {
    if (!this.copies) throw new NotFoundException();
    return this.copies;
  }
  private async verify() {
    const { ai, revision } = await this.db.getModels();
    this.checkedRevision = revision;
    const local = new Map<string, Task>();
    for (const task of ["embed_pops", ...collectTasks, "edit_content"] as Task[]) {
      const route = ai.routes[task];
      if (route?.provider === "ollama" && !local.has(route.model)) local.set(route.model, task);
    }
    this.checks = Array.from(local.keys(), (model) => ({
      model,
      state: "pending",
    }));
    if (!local.size) return;
    const installed = await ensureOllama();
    this.online = !!installed;
    for (const check of this.checks) {
      const task = local.get(check.model)!;
      if (!installed) {
        check.state = "error";
        continue;
      }
      if (!installed.includes(check.model)) {
        check.state = "missing";
        continue;
      }
      try {
        if (task === "suggest_keyword")
          await extractKeywords(this.router, { ai, revision }, ["Installer un abri pour les vélos."]);
        else if (task === "embed_pops")
          await this.router.run(ai, task, {
            kind: "embedding",
            texts: ["Abri à vélos"],
          });
        else
          await this.router.run(ai, task, {
            kind: "chat",
            instructions: "Réponds uniquement par le nom du jour.",
            text: "Nous sommes lundi.",
          });
        check.state = "ready";
      } catch {
        check.state = "error";
      }
    }
  }
  private check() {
    if (!this.checking)
      this.checking = this.verify()
        .catch(() => {
          this.online = false;
          for (const c of this.checks) c.state = "error";
        })
        .finally(() => {
          this.checking = undefined;
        });
    return this.checking;
  }
  @Get("status") async status() {
    const copies = this.guard();
    const { revision, ai } = await this.db.getModels();
    if (this.checkedRevision !== revision) void this.check();
    return {
      checks: this.checks,
      pending: !!this.checking,
      online: this.online,
      local: ai.localOnly,
      other: collectTasks.some((t) => ai.routes[t]?.provider !== "ollama"),
      addresses: this.live.lan?.addresses ?? [],
      backup: copies.last,
      failed: copies.failed,
    };
  }
  @Post("check") async recheck() {
    this.guard();
    void this.check();
    return this.status();
  }
  @Post("backup") async save() {
    await this.guard().save(true);
    return this.status();
  }
  @Post("certificate/:ip") async certificate(@Param("ip") ip: string) {
    this.guard();
    if (!this.live.lan?.addresses.includes(ip))
      throw new BadRequestException("Ce réseau n’est plus disponible. Rouvrez l’invitation.");
    const home = this.live.localHome!;
    let broken = false;
    const site = await publicIdentity(home).catch(() => {
      broken = true;
      return undefined;
    });
    return {
      broken,
      publicHost: site?.host,
      publicExpiry: site?.expires,
      direct: site ? await resolvesHere(site.host, ip) : false,
    };
  }
}
