import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { X509Certificate } from "node:crypto";
import { connect, createServer, rootCertificates } from "node:tls";
import { once } from "node:events";
import { Resolver } from "node:dns/promises";
import { BadRequestException } from "@nestjs/common";

// Use the built-in public root store, with a full TLS handshake to the Mac
// itself. Never call the public site or send a workshop URL to check a certificate.
export async function verifyChain(host: string, cert: Buffer, key: Buffer) {
  const leaf = new X509Certificate(cert);
  if (!leaf.checkHost(host) || Date.parse(leaf.validTo) < Date.now() + 3600000)
    throw Error("Certificat expiré ou non conforme");
  const server = createServer({ cert, key, minVersion: "TLSv1.2" }, (s) => s.end());
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const a = server.address();
    if (!a || typeof a === "string") throw Error("Port local indisponible");
    const socket = connect({
      host: "127.0.0.1",
      port: a.port,
      servername: host,
      ca: rootCertificates.slice(),
      rejectUnauthorized: true,
    });
    socket.setTimeout(3000, () => socket.destroy(Error("Délai dépassé")));
    try {
      await once(socket, "secureConnect");
    } finally {
      socket.destroy();
    }
  } finally {
    server.close();
  }
  return leaf.validTo;
}
export async function publicIdentity(home: string) {
  const dir = join(home, "HTTPS");
  let host: string;
  try {
    host = (await readFile(join(dir, "domaine.txt"), "utf8")).trim().toLowerCase();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  if (host.length > 253 || !/^([a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/.test(host))
    throw Error("Nom de domaine incorrect");
  const [cert, key] = await Promise.all([
    readFile(join(dir, "fullchain.pem")),
    readFile(join(dir, "privkey.pem")),
  ]);
  const expires = await verifyChain(host, cert, key);
  return { host, cert, key, expires };
}
export async function resolvesHere(host: string, ip: string) {
  const dns = new Resolver({ timeout: 1500, tries: 1 });
  try {
    const [v4, v6] = await Promise.all([
      dns.resolve4(host),
      dns.resolve6(host).catch((e: NodeJS.ErrnoException) => {
        if (e.code === "ENODATA" || e.code === "ENOTFOUND") return [];
        throw e;
      }),
    ]);
    return v4.length > 0 && v4.every((a) => a === ip) && v6.length === 0;
  } catch {
    return false;
  }
}
export async function directIdentity(home: string, address: string) {
  const result = await publicIdentity(home).catch(() => undefined);
  if (!result)
    throw new BadRequestException(
      "Certificat public absent ou expiré. Vérifiez le dossier HTTPS du Mac.",
    );
  if (!(await resolvesHere(result.host, address)))
    throw new BadRequestException(
      "Le DNS du réseau ne dirige pas encore ce nom vers le Mac. Vérifiez le routeur.",
    );
  return result;
}
