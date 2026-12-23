import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { CardIcon, PollDeck } from "./poll-deck";
import { PopSounds } from "./sounds";
import { pollCards, type Poll } from "../../../packages/contracts/poll";
import { gradeColor } from "../../../packages/contracts/majority";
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
  const { scale } = poll;
  const [grades, grade] = useState(() => poll.options.map(() => -1));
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
  const remaining = scale
    ? grades.filter((g) => g < 0).length
    : poll.points - points.reduce((a, b) => a + b, 0);
  const locked = status !== "ready";
  async function submit() {
    if (remaining || locked) return;
    change("sending");
    warn("");
    try {
      await api(base + "/ballot", "POST", { token, id: poll.id, ...(scale ? { grades } : { points }) });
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
  const cards = pollCards(poll.options);
  function gradeButtons(index: number, label: string) {
    return (
      <div className="grade-buttons" role="group" aria-label={label}>
        {scale?.map((text, i) => (
          <button
            key={i}
            disabled={locked}
            aria-pressed={grades[index] === i}
            onClick={() => grade((values) => values.map((value, j) => (index === j ? i : value)))}
          >
            <i style={{ background: gradeColor(i, scale.length) }} />
            {text}
            {grades[index] === i && <Check size={18} />}
          </button>
        ))}
      </div>
    );
  }
  function toggle(i: number) {
    if (locked || (!points[i] && !remaining)) return;
    set((values) => values.map((v, k) => (k === i ? 1 - v : v)));
    try {
      const ctx = PopSounds.prepare();
      void ctx.resume().catch(() => {});
      PopSounds.play("bubble", { volume: 0.28, pitchMultiplier: points[i] ? 0.85 : 1.15 });
    } catch {
      /* Audio facultatif. */
    }
  }
  function mark(i: number) {
    return (
      <span aria-hidden="true" className="ballot-mark">
        {!!points[i] && <Check />}
      </span>
    );
  }
  function props(i: number) {
    return {
      "aria-pressed": !!points[i],
      disabled: locked || (!remaining && !points[i]),
      onClick: () => toggle(i),
    };
  }
  return (
    <div className="dot-ballot">
      <div className="dot-balance" role="status">
        {scale ? (
          <>
            <strong>
              {grades.length - remaining} / {grades.length} évalués
            </strong>
            <span>{remaining ? "Une mention par choix" : "Bulletin complet"}</span>
          </>
        ) : (
          <>
            <strong>
              {remaining
                ? remaining + " point" + (remaining > 1 ? "s" : "") + " à placer"
                : "Tous les points sont placés"}
            </strong>
            {poll.points <= 10 ? (
              <span aria-hidden="true">
                {Array.from({ length: poll.points }, (_, i) => (
                  <i key={i} data-free={i < remaining} />
                ))}
              </span>
            ) : (
              <span>
                {poll.points - remaining} / {poll.points}
              </span>
            )}
          </>
        )}
      </div>
      <PollDeck
        cards={cards}
        render={(card) => {
          const whole = card.whole;
          const heading = (
            <>
              <CardIcon card={card} />
              <strong className="ballot-title">{card.title}</strong>
            </>
          );
          if (scale)
            return (
              <div className="ballot-ideas grade-card">
                {heading}
                {whole !== undefined ? (
                  <>
                    {card.items.length > 0 && (
                      <details>
                        <summary>Voir les idées du thème</summary>
                        {card.items.map(({ text }, i) => (
                          <p key={i}>{text}</p>
                        ))}
                      </details>
                    )}
                    {gradeButtons(whole, card.title)}
                  </>
                ) : (
                  card.items.map(({ index, text }) => (
                    <div key={index}>
                      <p>{text}</p>
                      {gradeButtons(index!, text)}
                    </div>
                  ))
                )}
              </div>
            );
          if (whole !== undefined)
            return (
              <button className="ballot-whole" {...props(whole)}>
                <span className="ballot-meta">Thème entier {mark(whole)}</span>
                {heading}
                {card.items.map(({ text }, i) => (
                  <span className="ballot-detail" key={i}>
                    {text}
                  </span>
                ))}
              </button>
            );
          return (
            <div className="ballot-ideas">
              <span className="ballot-meta">Idées clés</span>
              {heading}
              {card.items.map(({ text, index }) => (
                <button key={index} {...props(index!)}>
                  {mark(index!)}
                  <span>{text}</span>
                </button>
              ))}
            </div>
          );
        }}
      />
      <div className="dot-submit">
        {error && <p role="alert">{error}</p>}
        <button className="dot-primary" disabled={locked || remaining !== 0} onClick={submit}>
          <Check />
          {status === "sending" ? "Envoi…" : "Valider mon vote"}
        </button>
        <small>
          {scale
            ? "Vous pouvez modifier vos mentions avant de valider."
            : "Touchez pour voter, retouchez pour retirer le point."}
        </small>
      </div>
    </div>
  );
}
