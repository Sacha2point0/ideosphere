import { useEffect, useState } from "react";
import { Check, Minus, Plus, ChevronDown } from "lucide-react";
import type { Poll } from "../../../packages/contracts/poll";
import { api } from "../api";
import { message } from "./shared";
import "./poll.css";

export function Ballot({
  poll,
  base,
  token,
  reset,
  reload,
}: {
  poll: Poll;
  base: string;
  token: string;
  reset: () => void;
  reload: () => void;
}) {
  const [points, set] = useState(() => poll.options.map(() => 0));
  const [status, change] = useState<"checking" | "ready" | "sending" | "done" | "failed">("checking");
  const [error, warn] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    change("checking");
    warn("");
    api<{ recorded: boolean }>(base + "/ballot", "POST", { token, id: poll.id })
      .then((result) => {
        if (active) change(result.recorded ? "done" : "ready");
      })
      .catch((e) => {
        if (active) {
          if (e.status === 403) reset();
          else {
            change("failed");
            warn(message(e));
          }
        }
      });
    return () => {
      active = false;
    };
  }, [poll.id, token, base, attempt]);
  const remaining = poll.points - points.reduce((a, b) => a + b, 0);
  const locked = status !== "ready";
  async function submit() {
    if (remaining || locked) return;
    change("sending");
    warn("");
    try {
      await api(base + "/ballot", "POST", { token, id: poll.id, points });
      change("done");
    } catch (e) {
      if ((e as { status?: number }).status === 403) reset();
      else {
        change("ready");
        warn(message(e));
        reload();
      }
    }
  }
  if (status === "done")
    return (
      <div className="guest-message" role="status">
        <h2>
          <Check /> Vote enregistré
        </h2>
        <p>Merci ! Gardez cet écran ouvert pour la suite de l’atelier.</p>
      </div>
    );
  if (status === "checking") return <p role="status">Vérification du bulletin…</p>;
  if (status === "failed")
    return (
      <div role="alert">
        {error} <button onClick={() => retry(attempt + 1)}>Réessayer</button>
      </div>
    );
  return (
    <div className="dot-ballot">
      <div className="dot-balance" role="status">
        <strong>
          {remaining === 0
            ? "Tous les points sont répartis"
            : remaining + " point" + (remaining > 1 ? "s" : "") + " à répartir"}
        </strong>
        {poll.points <= 10 && (
          <span aria-hidden="true">
            {Array.from({ length: poll.points }, (_, i) => (
              <i key={i} data-free={i < remaining} />
            ))}
          </span>
        )}
      </div>
      <p>Vous pouvez donner plusieurs points au même choix.</p>
      {poll.options.map((o, i) => {
        const n = points[i]!;
        const adjust = (delta: number) =>
          set((old) => {
            if (
              (delta < 0 && old[i] === 0) ||
              (delta > 0 && old.reduce((n, x) => n + x, 0) >= poll.points)
            )
              return old;
            return old.map((v, j) => (j === i ? v + delta : v));
          });
        return (
          <div className="dot-choice" key={o.group + "-" + o.idea}>
            {o.parent ? (
              <>
                <span className="vote-parent">{o.parent}</span>
                <p>{o.title}</p>
              </>
            ) : (
              <details>
                <summary>
                  <ChevronDown />
                  {o.title}
                </summary>
                <ul>
                  {o.bullets.map((text, k) => (
                    <li key={k}>{text}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="dot-controls">
              <button
                aria-label={"Retirer un point à " + o.title}
                disabled={locked || !n}
                onClick={() => adjust(-1)}
              >
                <Minus />
              </button>
              <b aria-label={n + " points"}>{n}</b>
              <button
                aria-label={"Ajouter un point à " + o.title}
                disabled={locked || !remaining}
                onClick={() => adjust(1)}
              >
                <Plus />
              </button>
            </div>
          </div>
        );
      })}
      <div className="dot-submit">
        {error && <p role="alert">{error}</p>}
        <button className="dot-primary" disabled={locked || remaining !== 0} onClick={submit}>
          <Check />
          {status === "sending" ? "Envoi…" : "Valider mon vote"}
        </button>
        <small>Votre vote sera définitif après validation.</small>
      </div>
    </div>
  );
}
