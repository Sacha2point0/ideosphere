import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { X509Certificate, createPrivateKey, randomBytes } from "node:crypto";
import { isIPv4 } from "node:net";
import { mkdir, mkdtemp, readFile, writeFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createSecureContext } from "node:tls";
import { BadRequestException } from "@nestjs/common";

const exec = promisify(execFile);
const running = new Map<string, Promise<LocalIdentity>>();
type LocalIdentity = {
  cert: Buffer;
  key: Buffer;
  root: Buffer;
  fingerprint: string;
  expires: string;
};
async function load(path: string, ip: string): Promise<LocalIdentity> {
  const [cert, key, root] = (await Promise.all(
    ["server.pem", "server.key", "root.cer"].map((f) => readFile(join(path, f))),
  )) as [Buffer, Buffer, Buffer];
  const leaf = new X509Certificate(cert),
    issuer = new X509Certificate(root);
  if (
    !issuer.ca ||
    leaf.ca ||
    !leaf.checkIP(ip) ||
    !leaf.checkPrivateKey(createPrivateKey(key)) ||
    !leaf.verify(issuer.publicKey) ||
    Date.parse(leaf.validFrom) > Date.now() ||
    Date.parse(leaf.validTo) < Date.now() + 86400000
  )
    throw Error("Certificat à renouveler");
  createSecureContext({ key, cert });
  return {
    cert,
    key,
    root,
    fingerprint: issuer.fingerprint256,
    expires: leaf.validTo,
  };
}
async function prepare(home: string, ip: string) {
  const directory = join(home, "Certificats");
  const path = join(directory, ip);
  await mkdir(directory, { mode: 0o700, recursive: true });
  try {
    return await load(path, ip);
  } catch {
    /* First use, network change or expiry. */
  }
  const stage = await mkdtemp(join(directory, ".nouveau-"));
  const temp = await mkdtemp(join(tmpdir(), "ideosphere-ca-"));
  const rootKey = join(temp, "signing.key"),
    rootPem = join(temp, "root.pem");
  const openssl = (...args: string[]) => exec("/usr/bin/openssl", args, { cwd: stage, timeout: 12000 });
  try {
    // Sign exactly one server certificate. The issuing key is never distributed
    // or retained. The authority is scoped to this IP and cannot sign a sub-CA.
    const name = "Ideosphere " + ip + " " + randomBytes(4).toString("hex");
    await openssl(
      "req",
      "-new",
      "-x509",
      "-sha256",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "91",
      "-subj",
      "/CN=" + name,
      "-addext",
      "basicConstraints=critical,CA:TRUE,pathlen:0",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
      "-addext",
      "nameConstraints=critical,permitted;IP:" + ip + "/255.255.255.255",
      "-keyout",
      rootKey,
      "-out",
      rootPem,
    );
    await openssl("x509", "-in", rootPem, "-outform", "DER", "-out", "root.cer");
    const csr = join(temp, "request.csr"),
      ext = join(temp, "server.ext");
    await writeFile(
      ext,
      [
        "basicConstraints=critical,CA:FALSE",
        "subjectAltName=IP:" + ip,
        "keyUsage=critical,digitalSignature,keyEncipherment",
        "extendedKeyUsage=serverAuth",
        "subjectKeyIdentifier=hash",
        "authorityKeyIdentifier=keyid,issuer",
      ].join("\n") + "\n",
    );
    await openssl(
      "req",
      "-new",
      "-sha256",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      "/CN=" + ip,
      "-keyout",
      "server.key",
      "-out",
      csr,
    );
    await openssl(
      "x509",
      "-req",
      "-sha256",
      "-days",
      "90",
      "-in",
      csr,
      "-CA",
      rootPem,
      "-CAkey",
      rootKey,
      "-set_serial",
      "0x01" + randomBytes(14).toString("hex"),
      "-extfile",
      ext,
      "-out",
      "server.pem",
    );
    const identity = await load(stage, ip);
    try {
      await rename(path, join(directory, ip + "-ancien-" + Date.now()));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    await rename(stage, path);
    return identity;
  } finally {
    await rm(temp, { recursive: true, force: true });
    await rm(stage, { recursive: true, force: true });
  }
}
export async function localIdentity(home: string, ip: string) {
  if (!isIPv4(ip)) throw new BadRequestException("Adresse locale indisponible.");
  const key = join(home, ip);
  const job = running.get(key) ?? prepare(home, ip);
  running.set(key, job);
  try {
    return await job;
  } catch {
    throw new BadRequestException(
      "Impossible de préparer le certificat HTTPS local. Vérifiez le dossier de données et relancez Idéosphère.",
    );
  } finally {
    running.delete(key);
  }
}
