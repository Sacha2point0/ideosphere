import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, ChevronRight, Monitor, UsersRound } from "lucide-react";
import type { Profile } from "../../../packages/contracts";
import type { Fields, SessionItem } from "../../../packages/contracts/collect";
import { api } from "../api";
import { variables } from "../preview";
import { SetupFields, Brand, message } from "./shared";

export function Workshops({ profile, dirty }: { profile: Profile; dirty: boolean }) {
  const [fields, setFields] = useState<Fields>({ title: "", question: "", minutes: 0 });
  const [list, setList] = useState<SessionItem[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      api<SessionItem[]>("workshops")
        .then((data) => {
          if (active) setList(data.filter((w) => w.profileId === profile.id));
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
  }, [profile.id]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || dirty) return;
    const open = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") !== "prepare";
    setError("");
    setBusy(true);
    try {
      const item = await api<{ id: string }>("workshops", "POST", {
        ...fields,
        open,
        profileId: profile.id,
      });
      location.assign("?atelier=" + item.id);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  const link = (item: SessionItem) => "?atelier=" + item.id;
  return (
    <section className="workshop-home">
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
              <a
                href={link(w)}
                key={w.id}
                onClick={(event) => {
                  if (dirty && !confirm("Quitter les réglages sans enregistrer ?"))
                    event.preventDefault();
                }}
              >
                <div>
                  <strong>{w.title}</strong>
                  <span>
                    {new Date(w.created).toLocaleDateString("fr-FR", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                    {w.shared && <strong className="shared-label">Wi-Fi actif</strong>}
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
            ))}
          </div>
        </div>
      )}
      <div className="create-grid">
        <form className="create-live" onSubmit={create}>
          <h2>Nouvel atelier</h2>
          <p>
            Les participants envoient leurs idées par téléphone. Chaque idée apparaît sur le grand écran.
          </p>
          <SetupFields fields={fields} onChange={setFields} />
          {dirty && (
            <p role="status">Enregistrez ou annulez les réglages du client avant de créer l’atelier.</p>
          )}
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
              disabled={busy || dirty || !fields.title.trim()}
            >
              Créer et ouvrir <ArrowRight />
            </button>
            <button
              type="submit"
              className="subtle"
              value="prepare"
              disabled={busy || dirty || !fields.title.trim()}
            >
              Préparer pour plus tard
            </button>
          </div>
        </form>
        <div className="project-preview">
          <div className="line">
            <h2>Aperçu de la projection</h2>
            <Monitor />
          </div>
          <div className="example-board" style={variables(profile.theme)}>
            <div className="example-top">
              <Brand client={profile.name} title={fields.title.trim() || "Collect"} />
              <span>
                {fields.minutes > 0 ? String(fields.minutes).padStart(2, "0") + ":00" : "Constellation"}
              </span>
            </div>
            {fields.question.trim() && <p className="example-question">{fields.question}</p>}
            <div className="example-words" data-condensed={profile.theme.heading === "anton"}>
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
          <p className="caption">
            Ces mots illustrent la charte de {profile.name}. L’atelier démarrera à vide.
          </p>
        </div>
      </div>
    </section>
  );
}
