import { Vote } from "./vote";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, List, ArrowLeft } from "lucide-react";
import { type AgendaState, summary } from "../../../packages/contracts/agenda";
import { api } from "../api";
import { message } from "./shared";
import { playWorkshop } from "./play";

export function Player({ compact = false }: { compact?: boolean }) {
  const params = new URLSearchParams(location.search);
  const id = params.get("jouer"),
    activity = params.get("sequence");
  const [agenda, set] = useState<AgendaState>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  function refresh() {
    if (!id) return;
    api<AgendaState>("workshops/" + id + "/agenda")
      .then(set)
      .catch((e) => warn(message(e)));
  }
  useEffect(refresh, [id]);
  if (!id) return null;
  const items = agenda?.plan.items ?? [];
  const index = items.findIndex((a) => a.id === activity);
  const current = items[index];
  async function move(to: number) {
    if (!items[to] || !agenda || !id || busy) return;
    wait(true);
    warn("");
    try {
      await playWorkshop(id, items[to]!.id, agenda.revision);
    } catch (e) {
      warn(message(e));
    } finally {
      wait(false);
    }
  }
  const nav = (
    <nav className="sequence-nav" aria-label="Séquences de l’atelier">
      <button
        aria-label="Séquence précédente"
        disabled={busy || index <= 0}
        onClick={() => move(index - 1)}
      >
        <ChevronLeft />
      </button>
      {current && (
        <span>
          {index + 1} / {items.length}
        </span>
      )}
      <button
        aria-label="Séquence suivante"
        disabled={busy || index < 0 || index + 1 >= items.length}
        onClick={() => move(index + 1)}
      >
        <ChevronRight />
      </button>
      {error && <span role="alert">{error}</span>}
    </nav>
  );
  if (compact) return nav;
  return (
    <main
      className="sequence-screen"
      style={{ background: agenda?.colors.background, color: agenda?.colors.ink }}
    >
      <header>
        <a href="/#ateliers">
          <ArrowLeft /> Ateliers
        </a>
        {nav}
        <a href={"/deroule.html?id=" + id + "&activity=" + encodeURIComponent(activity ?? "")}>
          <List /> Déroulé
        </a>
      </header>
      {current?.kind === "vote" && current.method === "points" && agenda ? (
        <Vote id={id} activity={current} revision={agenda.revision} refresh={refresh} />
      ) : current ? (
        <section>
          <strong>
            {summary(current)} · {current.minutes} min
          </strong>
          <h1>{current.title}</h1>
          <p>{current.prompt}</p>
          {current.kind === "sheet" && (
            <ul>
              {current.fields.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
          {current.kind === "vote" && <p>{current.scale.split("\n").join(" · ")}</p>}
          <small>Consigne projetée · Participation sur téléphone indisponible pour cette séquence</small>
        </section>
      ) : (
        <p>{agenda ? "Cette séquence n’existe plus." : error || "Ouverture…"}</p>
      )}
    </main>
  );
}
