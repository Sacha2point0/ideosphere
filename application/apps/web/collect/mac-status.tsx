import { useState, useEffect } from "react";
import {
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  HardDrive,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import { api } from "../api";
import "./mac-status.css";

type Model = {
  model: string;
  state: "ready" | "pending" | "missing" | "error";
};
type Health = {
  pending: boolean;
  checks: Model[];
  online: boolean;
  local: boolean;
  other: boolean;
  addresses: string[];
  backup?: string;
  failed: boolean;
};
type Network = {
  direct: boolean;
  publicHost?: string;
  publicExpiry?: string;
  broken: boolean;
  error?: boolean;
};
const states = {
  ready: "Prêt",
  pending: "Chargement…",
  missing: "À installer dans Ollama",
  error: "À vérifier dans Ollama",
};
export function useNetwork(address?: string) {
  const [result, set] = useState<Network>();
  const [round, check] = useState(0);
  useEffect(() => {
    set(undefined);
    if (!address) return;
    const controller = new AbortController();
    const refresh = () => {
      void api<Network>("local/certificate/" + address, "POST", {}, controller.signal)
        .then((n) => {
          if (!controller.signal.aborted) set(n);
        })
        .catch(() => {
          if (!controller.signal.aborted) set({ direct: false, broken: false, error: true });
        });
    };
    refresh();
    return () => controller.abort();
  }, [address, round]);
  return { result, check: () => check((n) => n + 1) };
}
export function NetworkInfo({ address, network }: { address?: string; network?: Network }) {
  if (!address) return <p>Connectez le Mac au réseau de l’atelier pour inviter les téléphones.</p>;
  if (!network) return <p role="status">Vérification du réseau et du certificat…</p>;
  if (network.error)
    return <p role="alert">Réseau modifié. Rouvrez l’invitation et vérifiez la connexion du Mac.</p>;
  if (!network.publicHost)
    return (
      <p role="alert">
        {network.broken
          ? "Le certificat HTTPS est invalide ou expiré."
          : "Il manque le certificat public des téléphones."}{" "}
        Vérifiez le dossier HTTPS du Mac.
      </p>
    );
  const expiry = new Date(network.publicExpiry!);
  return (
    <div className="network-advice">
      {network.direct ? (
        <p>
          <strong>Le réseau est prêt.</strong> Connectez les téléphones au même Wi-Fi. Le lien HTTPS
          reste valable pendant le partage.
        </p>
      ) : (
        <p>
          Dans les réglages DNS du routeur, associez <strong>{network.publicHost}</strong> à l’adresse du
          Mac <strong>{address}</strong>. Les téléphones doivent pouvoir joindre le Mac sur ce Wi-Fi.
        </p>
      )}
      <p>
        Certificat HTTPS valide jusqu’au{" "}
        {expiry.toLocaleDateString("fr-FR", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
        .
        {expiry.getTime() - Date.now() < 21 * 86400000
          ? " Renouvelez-le avant votre prochain atelier."
          : ""}
      </p>
    </div>
  );
}
export function MacStatus() {
  const [info, set] = useState<Health>();
  const [busy, action] = useState("");
  const [error, warn] = useState("");
  const [refresh, repeat] = useState(0);
  const current = info?.addresses[0];
  const network = useNetwork(current);
  useEffect(() => {
    let alive = true,
      timer: number;
    const run = async () => {
      let wait = 60000;
      try {
        const item = await api<Health>("local/status");
        if (alive) {
          set(item);
          warn("");
          if (item.pending) wait = 1200;
        }
      } catch {
        if (alive) {
          warn("Serveur local injoignable. Relancez Idéosphère.");
          wait = 5000;
        }
      }
      if (alive) timer = window.setTimeout(run, wait);
    };
    void run();
    const onFocus = () => {
      repeat((n) => n + 1);
      network.check();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);
  async function perform(task: "check" | "backup") {
    action(task);
    try {
      const next = await api<Health>("local/" + task, "POST", {});
      set(next);
      warn("");
      if (task === "check") network.check();
      repeat((n) => n + 1);
    } catch {
      warn("L’opération a échoué. Vérifiez le serveur du Mac.");
    } finally {
      action("");
    }
  }
  const good =
    info && info.online && info.checks.length > 0 && info.checks.every((c) => c.state === "ready");
  const ready = !!network.result?.direct;
  const last = info?.backup ? new Date(info.backup).toLocaleTimeString("fr-FR") : "";
  const modelState =
    !info || info.pending
      ? "Vérification de l’IA…"
      : info.other
        ? "IA personnalisée"
        : good
          ? "IA prête"
          : "IA à vérifier";
  return (
    <details className="mac-status">
      <summary>
        <span>
          <Laptop aria-hidden />
          Sur ce Mac
        </span>
        <span className={!info?.pending && info && !good && !info.other ? "mac-warning" : ""}>
          {good ? (
            <CheckCircle2 aria-hidden />
          ) : info?.pending ? (
            <RefreshCw aria-hidden />
          ) : (
            <AlertCircle aria-hidden />
          )}
          {modelState}
        </span>
        <span className={!ready ? "mac-warning" : ""}>
          {ready ? <Wifi aria-hidden /> : <WifiOff aria-hidden />}
          {!info || (current && !network.result)
            ? "Vérification du réseau…"
            : ready
              ? "QR code disponible"
              : current
                ? "Wi-Fi à configurer"
                : "Wi-Fi déconnecté"}
        </span>
        <span className={info?.failed ? "mac-warning" : ""}>
          <HardDrive aria-hidden />
          {info?.failed ? "Échec de sauvegarde" : last ? "Sauvegarde à " + last : "Sauvegarde…"}
        </span>
        <ChevronDown aria-hidden />
      </summary>
      <div className="mac-checks">
        <div>
          <h3>Intelligence artificielle</h3>
          {info?.checks.map((c) => (
            <p key={c.model}>
              {c.model} · {states[c.state]}
            </p>
          ))}
          <p>
            {info?.local
              ? "Les API externes sont bloquées."
              : "Les API externes sont autorisées. Vérifiez les tâches avant la séance."}
          </p>
          {info?.other && <p>Vérifiez les autres fournisseurs dans les réglages IA.</p>}
          <button
            type="button"
            className="subtle"
            disabled={!!busy || info?.pending}
            onClick={() => perform("check")}
          >
            <RefreshCw aria-hidden /> Vérifier à nouveau
          </button>
        </div>
        <div>
          <h3>
            <ShieldCheck aria-hidden /> Accès des téléphones
          </h3>
          <NetworkInfo address={current} network={network.result} />
        </div>
        <div>
          <h3>Sauvegardes automatiques</h3>
          <p>
            Une copie sur le Mac au démarrage, puis toutes les cinq minutes après modification et à la
            fermeture.
          </p>
          {info?.failed && <p role="alert">Vérifiez les droits du dossier et l’espace disponible.</p>}
          <button type="button" className="subtle" disabled={!!busy} onClick={() => perform("backup")}>
            <HardDrive aria-hidden /> {busy === "backup" ? "Sauvegarde…" : "Sauvegarder maintenant"}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
