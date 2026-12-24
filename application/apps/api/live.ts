import { BadRequestException, ConflictException, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { randomUUID, randomBytes } from "node:crypto";
import { createServer as createTLS } from "node:https";
import { directIdentity } from "./public-lan";
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server as HttpServer,
} from "node:http";
import { networkInterfaces } from "node:os";
import { Server } from "socket.io";

export function privateAddress() {
  return privateAddresses()[0];
}
export function privateAddresses() {
  if (process.env.CONTAINER === "1") return [];
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/^(utun|tun|tap|docker|bridge|veth|tailscale|wg)/i.test(name))
    .sort(([a], [b]) => Number(b === "en0") - Number(a === "en0"))
    .flatMap(([, items]) => items ?? [])
    .filter(
      (a) =>
        a.family === "IPv4" &&
        !a.internal &&
        /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(a.address),
    )
    .map((a) => a.address);
}

// Only the selected participant URL, its assets and the participant routes
// reach the LAN listener. Never forward a facilitator or settings endpoint.
export function guestPath(method: string, url: string, code: string) {
  const path = url.split("?")[0];
  const base = "/api/participate/" + code;
  if (method === "GET")
    return (
      path === base ||
      url === "/?participer=" + code ||
      path === "/atom.svg" ||
      path === "/voice-processor.js" ||
      /^\/assets\/[a-zA-Z0-9._-]+\.(?:js|css|woff2?)$/.test(path || "")
    );
  return (
    method === "POST" &&
    (path === base + "/identity" ||
      path === base + "/ideas" ||
      path === base + "/sheet" ||
      path === base + "/weather" ||
      path === base + "/ballot" ||
      path === base + "/audio")
  );
}
export function participantHost(value = process.env.PARTICIPANT_HOST) {
  if (!value) return undefined;
  if (value.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value))
    throw new Error("PARTICIPANT_HOST doit contenir un nom de domaine sans protocole ni port.");
  return value;
}
type Guest = {
  address: string;
  host: string;
  code: string;
  origin: string;
  invitation: string;
};
export type LocalShare = { address?: string };
function allowed(req: IncomingMessage, guest?: Guest) {
  const name = req.headers.host || "";
  if (guest) return name === guest.host && req.headers.origin === guest.origin;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(name)) return false;
  const secure = "encrypted" in req.socket && req.socket.encrypted;
  return req.headers.origin === (secure ? "https://" : "http://") + name;
}

@Injectable()
export class LiveHub implements OnModuleDestroy {
  readonly onlineHost = participantHost();
  address() {
    // When enabled the second listener is reachable only by the HTTPS reverse proxy.
    if (this.onlineHost) return process.env.CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1";
    return privateAddress();
  }
  get localHome() {
    return this.onlineHost || process.env.CONTAINER === "1" ? undefined : process.env.IDEOSPHERE_HOME;
  }
  get lan() {
    if (!this.localHome) return;
    const active = this.sharing?.guest;
    const addresses = Array.from(
      new Set([this.address(), ...privateAddresses()].filter((a): a is string => !!a)),
    );
    return { addresses, address: active?.address ?? addresses[0] };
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
        (guest && room !== "join:" + guest.invitation)
      ) {
        s.disconnect(true);
        return;
      }
      void s.join(guest ? "join:" + guest.code : room);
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
    return guest?.code === code ? guest.origin + "/?participer=" + guest.invitation : null;
  }
  async share(id: string, code: string, enable: boolean, replace?: string, options: LocalShare = {}) {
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
    const lan = this.lan;
    if (options.address && !lan?.addresses.includes(options.address))
      throw new BadRequestException("Réseau modifié. Rouvrez l’invitation.");

    const address = options.address ?? this.address(),
      port = Number(process.env.PARTICIPANT_PORT || 4318);
    if (!address || !this.handler)
      throw new BadRequestException("Aucun réseau local compatible. Testez dans un autre onglet.");
    this.busy = true;
    try {
      const direct = this.localHome ? await directIdentity(this.localHome, address) : undefined;
      const host = this.onlineHost ?? (direct?.host ?? address) + ":" + port;
      const encrypted = !!this.localHome;
      if (!this.onlineHost && !encrypted && address !== "127.0.0.1")
        throw new BadRequestException("Pour partager sur le Wi-Fi, lancez la version HTTPS d’Idéosphère.");
      const invitation = lan ? randomBytes(12).toString("base64url") : code;
      if (active) {
        if (active.guest.host !== host || active.guest.address !== address)
          throw new ConflictException("Le réseau a changé. Arrêtez le partage précédent puis réessayez.");
        // The HTTP filter and Socket.IO both consult this object. Change the
        // allowlist in place so the old and new workshops are never exposed together.
        active.guest.code = code;
        active.guest.invitation = invitation;
        active.id = id;
        active.version = randomUUID();
        active.timer.refresh();
        active.io.disconnectSockets(true);
        this.hostIO?.to("facilitators").emit("refresh");
        return;
      }
      const guest = {
        address,
        host,
        code,
        invitation,
        origin: (this.onlineHost || encrypted ? "https://" : "http://") + host,
      };
      const handle: RequestListener = (req, res) => {
        if (
          req.headers.host !== host ||
          !guestPath(req.method || "", req.url || "", guest.invitation) ||
          (req.headers.origin && !allowed(req, guest)) ||
          (req.method === "POST" && !allowed(req, guest))
        ) {
          res.writeHead(403);
          res.end();
          return;
        }
        if (req.url?.startsWith("/api/participate/"))
          req.url = req.url.replace(
            "/api/participate/" + guest.invitation,
            "/api/participate/" + guest.code,
          );
        if (lan) res.setHeader("Cache-Control", "no-store");
        this.guestRequests.add(req);
        this.handler!(req, res);
      };
      const identity = direct;
      const server = identity
        ? createTLS({ key: identity.key, cert: identity.cert, minVersion: "TLSv1.2" }, handle)
        : createServer(handle);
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
      }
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
