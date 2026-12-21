import {
  BadRequestException,
  ConflictException,
  Injectable,
  type OnModuleDestroy,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server as HttpServer,
} from "node:http";
import { networkInterfaces } from "node:os";
import { Server } from "socket.io";

export function privateAddress() {
  if (process.env.CONTAINER === "1") return;
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/^(utun|tun|tap|docker|bridge|veth|tailscale|wg)/i.test(name))
    .flatMap(([, items]) => items ?? [])
    .find(
      (a) =>
        a.family === "IPv4" &&
        !a.internal &&
        /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(a.address),
    )?.address;
}

// Only the selected participant URL, its assets and the three participant routes
// reach the LAN listener. Never forward a facilitator or settings endpoint.
export function guestPath(method: string, url: string, code: string) {
  const path = url.split("?")[0];
  const base = "/api/participate/" + code;
  if (method === "GET")
    return (
      path === base ||
      url === "/?participer=" + code ||
      path === "/atom.svg" ||
      /^\/assets\/[a-zA-Z0-9._-]+\.(?:js|css|woff2?)$/.test(path || "")
    );
  return method === "POST" && (path === base + "/identity" || path === base + "/ideas");
}
export function participantHost(value = process.env.PARTICIPANT_HOST) {
  if (!value) return undefined;
  if (value.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value))
    throw new Error("PARTICIPANT_HOST doit contenir un nom de domaine sans protocole ni port.");
  return value;
}
type Guest = { host: string; code: string; origin: string };
function allowed(req: IncomingMessage, guest?: Guest) {
  const name = req.headers.host || "";
  if (guest) return name === guest.host && req.headers.origin === guest.origin;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(name)) return false;
  return req.headers.origin === "http://" + name;
}

@Injectable()
export class LiveHub implements OnModuleDestroy {
  readonly onlineHost = participantHost();
  address() {
    // When enabled the second listener is reachable only by the HTTPS reverse proxy.
    if (this.onlineHost) return process.env.CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1";
    return privateAddress();
  }
  private handler?: RequestListener;
  private hostIO?: Server;
  private sharing?: {
    id: string;
    version: string;
    guest: Guest;
    server: HttpServer;
    io: Server;
    timer: NodeJS.Timeout;
  };
  private busy = false;
  readonly guestRequests = new WeakSet<IncomingMessage>();

  attach(host: HttpServer, handler: RequestListener) {
    this.handler = handler;
    this.hostIO = this.socket(host);
  }
  private socket(server: HttpServer, guest?: Guest) {
    const io = new Server(server, {
      transports: ["websocket"],
      serveClient: false,
      maxHttpBufferSize: 2048,
      allowRequest: (req, done) => done(null, allowed(req, guest)),
    });
    io.on("connection", (s) => {
      const room = s.handshake.auth.room;
      if (
        typeof room !== "string" ||
        !/^(host:[a-f0-9-]{36}|join:[A-Za-z0-9_-]{16})$/.test(room) ||
        (guest && room !== "join:" + guest.code)
      ) {
        s.disconnect(true);
        return;
      }
      void s.join(room);
      if (!guest && room.startsWith("host:")) void s.join("facilitators");
      s.emit("refresh");
    });
    return io;
  }
  notify(id: string, code: string, everyone: boolean) {
    this.hostIO?.to("host:" + id).emit("refresh");
    if (everyone) {
      this.hostIO?.to("join:" + code).emit("refresh");
      this.sharing?.io.to("join:" + code).emit("refresh");
    }
  }
  get sharedWorkshop() {
    const active = this.sharing;
    return active ? { id: active.id, version: active.version } : null;
  }
  url(code: string) {
    const guest = this.sharing?.guest;
    return guest?.code === code ? guest.origin + "/?participer=" + code : null;
  }
  async share(id: string, code: string, enable: boolean, replace?: string) {
    if (this.busy) throw new ConflictException("Le partage change. Réessayez dans un instant.");
    const active = this.sharing;
    if (!enable) {
      if (active?.id === id) await this.stopShare();
      return;
    }
    if (active?.id === id) return;
    // A transfer is valid only for the specific sharing period the facilitator saw.
    if (active?.version !== replace)
      throw new ConflictException("Le partage a changé. Vérifiez l’atelier affiché avant de continuer.");
    const address = this.address(),
      port = Number(process.env.PARTICIPANT_PORT || 4318);
    if (!address || !this.handler)
      throw new BadRequestException("Aucun réseau local compatible. Testez dans un autre onglet.");
    const host = this.onlineHost ?? address + ":" + port;
    if (active) {
      if (active.guest.host !== host)
        throw new ConflictException("Le réseau a changé. Arrêtez le partage précédent puis réessayez.");
      // The HTTP filter and Socket.IO both consult this object. Change the
      // allowlist in place so the old and new workshops are never exposed together.
      active.guest.code = code;
      active.id = id;
      active.version = randomUUID();
      active.timer.refresh();
      active.io.disconnectSockets(true);
      this.hostIO?.to("facilitators").emit("refresh");
      return;
    }
    this.busy = true;
    const guest = { host, code, origin: (this.onlineHost ? "https://" : "http://") + host };
    const server = createServer((req, res) => {
      if (
        req.headers.host !== host ||
        !guestPath(req.method || "", req.url || "", guest.code) ||
        (req.headers.origin && !allowed(req, guest)) ||
        (req.method === "POST" && !allowed(req, guest))
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      this.guestRequests.add(req);
      this.handler!(req, res);
    });
    const io = this.socket(server, guest);
    try {
      await new Promise<void>((ok, fail) => {
        server.once("error", fail);
        server.listen(port, address, () => {
          server.off("error", fail);
          ok();
        });
      });
      const timer = setTimeout(() => void this.stopShare(), 3 * 3600_000);
      timer.unref();
      this.sharing = { id, version: randomUUID(), guest, server, io, timer };
      this.hostIO?.to("facilitators").emit("refresh");
    } catch {
      void io.close();
      throw new BadRequestException(
        "Partage indisponible sur ce réseau. Vérifiez le port et la connexion.",
      );
    } finally {
      this.busy = false;
    }
  }
  private async stopShare() {
    const current = this.sharing;
    if (!current) return;
    this.busy = true;
    this.sharing = undefined;
    clearTimeout(current.timer);
    try {
      current.server.closeAllConnections();
      await current.io.close();
    } finally {
      this.busy = false;
      this.hostIO?.to("facilitators").emit("refresh");
    }
  }
  async onModuleDestroy() {
    await this.stopShare();
    this.hostIO?.disconnectSockets(true);
    this.hostIO?.engine.close();
  }
}
