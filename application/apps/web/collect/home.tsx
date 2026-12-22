import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, ChevronRight, Monitor, UsersRound, Plus, ChevronDown } from "lucide-react";
import type { Charter } from "../../../packages/contracts";
import type { Fields, SessionItem } from "../../../packages/contracts/collect";
import { api } from "../api";
import { variables } from "../preview";
import { MacStatus } from "./mac-status";
import { SetupFields, Brand, message } from "./shared";

export function Workshops({
  desktop,
  charter,
  charters,
  choose,
  add,
}: {
  desktop?: boolean;
  charter: Charter;
  charters: Charter[];
  choose: (charter: Charter) => void;
  add: () => void;
}) {
  const [fields, setFields] = useState<Fields>({ title: "", question: "", minutes: 0 });
  const [list, setList] = useState<SessionItem[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      api<SessionItem[]>("workshops")
        .then((data) => {
          if (active) setList(data);
        })
        .catch((e) => {
          if (active) setError(message(e));
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const open = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") !== "prepare";
    setError("");
    setBusy(true);
    try {
      const item = await api<{ id: string }>("workshops", "POST", {
        ...fields,
        open,
        charterId: charter.id,
        charterRevision: charter.revision,
      });
      location.assign((open ? "?atelier=" : "/deroule.html?id=") + item.id);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  const link = (item: SessionItem) =>
    (item.activities == null && item.status !== "ready" ? "?atelier=" : "/deroule.html?id=") + item.id;
  return (
    <section className="workshop-home">
      {desktop && <MacStatus />}
      {list && list.length > 0 && (
        <div className="previous">
          <div className="line">
            <h2>Reprendre un atelier</h2>
            <span>
              {list.length} {list.length === 1 ? "atelier" : "ateliers"}
            </span>
          </div>
          <div className="recent-list">
            {list.map((w) => (
              <div className="workshop-row" key={w.id}>
                <a href={link(w)}>
                  <div>
                    <strong>{w.title}</strong>
                    <span>
                      {new Date(w.created).toLocaleDateString("fr-FR", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                      {" · "}
                      {w.charterName}{" "}
                      {w.activities != null &&
                        " · " + w.activities + " activité" + (w.activities > 1 ? "s" : "")}{" "}
                      {w.shared && <strong className="shared-label">Partage actif</strong>}
                    </span>
                  </div>
                  <span className={"work-status " + w.status}>
                    {{ open: "En cours", closed: "Clôturé", ready: "Préparé" }[w.status]}
                  </span>
                  <span>
                    {w.count} pop{w.count === 1 ? "" : "s"}
                  </span>
                  <ChevronRight />
                </a>
                <a
                  className="plan-link"
                  href={"/deroule.html?id=" + w.id}
                  aria-label={"Préparer le déroulé de " + w.title}
                >
                  Déroulé
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="create-grid">
        <form className="create-live" onSubmit={create}>
          <h2>Nouvel atelier</h2>
          <p>
            Préparez plusieurs activités ou ouvrez directement une collecte écrite. Vous pourrez adapter
            le déroulé en séance.
          </p>
          <div className="workshop-charter">
            <label htmlFor="workshop-charter">Charte graphique</label>
            <div className="line">
              <div className="select">
                <select
                  id="workshop-charter"
                  value={charter.id}
                  onChange={(event) => choose(charters.find((c) => c.id === event.target.value)!)}
                >
                  {charters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </div>
              <button
                type="button"
                className="square"
                onClick={add}
                aria-label="Nouvelle charte"
                title="Nouvelle charte"
              >
                <Plus />
              </button>
            </div>
          </div>
          <SetupFields fields={fields} onChange={setFields} />
          {error && (
            <p className="row-error" role="alert">
              {error}
            </p>
          )}
          <div className="create-actions">
            <button
              type="submit"
              className="primary"
              value="open"
              disabled={busy || !fields.title.trim()}
            >
              Créer et ouvrir <ArrowRight />
            </button>
            <button
              type="submit"
              className="subtle"
              value="prepare"
              disabled={busy || !fields.title.trim()}
            >
              Préparer le déroulé
            </button>
          </div>
        </form>
        <div className="project-preview">
          <div className="line">
            <h2>Aperçu de la projection</h2>
            <Monitor />
          </div>
          <div className="example-board" style={variables(charter.theme)}>
            <div className="example-top">
              <Brand title={fields.title.trim() || "Collect"} />
              <span>
                {fields.minutes > 0 ? String(fields.minutes).padStart(2, "0") + ":00" : "Constellation"}
              </span>
            </div>
            {fields.question.trim() && <p className="example-question">{fields.question}</p>}
            <div className="example-words" data-condensed={charter.theme.heading === "anton"}>
              <div>
                Écoute <em>Entraide</em> Tempo
              </div>
              <div>
                Énergie <b>Confiance</b> Audace
              </div>
              <div>
                Clarté <em>Partage</em> Créativité
              </div>
              <div>
                Curiosité <em>Lien</em> Équilibre
              </div>
            </div>
            <div className="example-bottom">
              <UsersRound /> Collecte écrite <strong>12 pops</strong>
            </div>
          </div>
          <p className="caption">Aperçu de la charte « {charter.name} ». L’atelier démarrera à vide.</p>
        </div>
      </div>
    </section>
  );
}
