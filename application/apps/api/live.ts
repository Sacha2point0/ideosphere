import {
  BadRequestException,
  ConflictException,
  Injectable,
  type OnModuleDestroy,
} from "@nestjs/common";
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
function allowed(req: IncomingMessage, host?: string) {
  const name = req.headers.host || "";
  if (host ? name !== host : !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(name)) return false;
  return req.headers.origin === "http://" + name;
}

@Injectable()
export class LiveHub implements OnModuleDestroy {
  address() {
    return privateAddress();
  }
  private handler?: RequestListener;
  private hostIO?: Server;
  private sharing?: { code: string; url: string; server: HttpServer; io: Server; timer: NodeJS.Timeout };
  private starting = false;
  readonly guestRequests = new WeakSet<IncomingMessage>();

  attach(host: HttpServer, handler: RequestListener) {
    this.handler = handler;
    this.hostIO = this.socket(host);
  }
  private socket(server: HttpServer, guest?: { host: string; code: string }) {
    const io = new Server(server, {
      transports: ["websocket"],
      serveClient: false,
      maxHttpBufferSize: 2048,
      allowRequest: (req, done) => done(null, allowed(req, guest?.host)),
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
  url(code: string) {
    return this.sharing?.code === code ? this.sharing.url : null;
  }
  async share(id: string, code: string, enable: boolean) {
    if (this.starting) throw new ConflictException("Le partage est en cours de démarrage.");
    if (this.sharing && this.sharing.code !== code) {
      throw new ConflictException("Un autre atelier est partagé. Désactivez d’abord son accès Wi-Fi.");
    }
    if (!enable) {
      await this.stopShare();
      this.notify(id, code, false);
      return;
    }
    if (this.sharing) return;
    const address = this.address(),
      port = Number(process.env.PARTICIPANT_PORT || 4318);
    if (!address || !this.handler)
      throw new BadRequestException("Aucun réseau local compatible. Testez dans un autre onglet.");
    this.starting = true;
    const host = address + ":" + port;
    const server = createServer((req, res) => {
      if (
        req.headers.host !== host ||
        !guestPath(req.method || "", req.url || "", code) ||
        (req.headers.origin && !allowed(req, host)) ||
        (req.method === "POST" && !allowed(req, host))
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      this.guestRequests.add(req);
      this.handler!(req, res);
    });
    const io = this.socket(server, { host, code });
    try {
      await new Promise<void>((ok, fail) => {
        server.once("error", fail);
        server.listen(port, address, () => {
          server.off("error", fail);
          ok();
        });
      });
      const timer = setTimeout(() => {
        void this.stopShare().then(() => this.notify(id, code, false));
      }, 3 * 3600_000);
      timer.unref();
      this.sharing = { code, url: "http://" + host + "/?participer=" + code, server, io, timer };
      this.notify(id, code, false);
    } catch {
      void io.close();
      throw new BadRequestException(
        "Partage indisponible sur ce réseau. Vérifiez le port et la connexion Wi-Fi.",
      );
    } finally {
      this.starting = false;
    }
  }
  private async stopShare() {
    const current = this.sharing;
    if (!current) return;
    clearTimeout(current.timer);
    current.server.closeAllConnections();
    await current.io.close();
    this.sharing = undefined;
  }
  async onModuleDestroy() {
    await this.stopShare();
    this.hostIO?.disconnectSockets(true);
    this.hostIO?.engine.close();
  }
}
