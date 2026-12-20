import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, GitFork, Link2, Network, Plus, RefreshCw } from "lucide-react";
import { providers, type Bootstrap, type Profile } from "../../../packages/contracts";
import type { HostSession, Pop } from "../../../packages/contracts/collect";
import {
  groupName,
  membership,
  type BoardAction,
  type Proposal,
} from "../../../packages/contracts/groups";
import { localProposals } from "../../../packages/contracts/group-proposals";
import { api } from "../api";
import { tileColor } from "./bento";
import { Dialog, message } from "./shared";
import "./group-suggestions.css";

type Props = {
  session: HostSession;
  apply: (action: BoardAction) => Promise<boolean>;
  close: () => void;
  error: string;
};
type Draft = Proposal & { checked: boolean; members: string[] };
const count = (n: number, word: string) => n + " " + word + (n > 1 ? "s" : "");

export function GroupSuggestions({ session, apply, close, error }: Props) {
  // Keep the review independent of subsequent arrivals and live timer updates.
  const [base, setBase] = useState(session);
  const items = useMemo(() => base.pops.filter((p) => !p.deleted), [base]);
  const groups = base.board.groups;
  const owner = useMemo(() => membership(groups), [groups]);
  const free = items.length - owner.size;
  const [include, includeExisting] = useState(free === 1);
  const [profile, setProfile] = useState<Profile>();
  const [problem, report] = useState("");
  const [result, setResult] = useState<{ method: string; proposals: Proposal[] }>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const edited = useRef(false);
  const current = new Map(session.pops.filter((p) => !p.deleted).map((p) => [p.id, p.version]));
  const stale =
    base.board.version !== session.board.version ||
    base.title !== session.title ||
    base.question !== session.question ||
    items.some((p) => current.get(p.id) !== p.version);
  const extra = current.size - items.length;
  const route = profile?.ai.routes.suggest_groups;
  const provider = route && providers[route.provider];
  function local(withGroups: boolean) {
    report("");
    setResult({
      method: "Vocabulaire local",
      proposals: localProposals(items, groups, base.question + "\n" + base.title, withGroups),
    });
  }
  useEffect(() => {
    let live = true;
    setLoading(true);
    setResult(undefined);
    setProfile(undefined);
    edited.current = false;
    report("");
    const withGroups = free === 1;
    includeExisting(withGroups);
    api<Bootstrap>("settings")
      .then(({ profiles }) => {
        if (!live) return;
        const p = profiles.find((p) => p.id === base.profileId);
        if (!p) throw new Error("Profil de l’atelier introuvable.");
        setProfile(p);
        if (!p.ai.routes.suggest_groups) local(withGroups);
      })
      .catch((e) => {
        if (live) report(message(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [base]);
  async function model() {
    if (!provider || !profile || !route || loading) return;
    if (base.revision !== session.revision) {
      setBase(session);
      return;
    }
    setLoading(true);
    report("");
    try {
      const proposals = await api<Proposal[]>("workshops/" + base.id + "/group-suggestions", "POST", {
        profileRevision: profile.revision,
        revision: base.revision,
        confirmRemote: !provider.local,
        includeGroups: include,
      });
      setResult({ method: provider.label + " · " + route.model, proposals });
    } catch (e) {
      report(message(e));
    } finally {
      setLoading(false);
    }
  }
  async function accept(proposals: Proposal[]) {
    if (stale || saving) return;
    setSaving(true);
    const ok = await apply({
      kind: "accept-groups",
      proposals,
      title: base.title,
      question: base.question,
      versions: Object.fromEntries(items.map((p) => [p.id, p.version])),
    });
    if (!ok) setSaving(false);
  }
  const exit = () => {
    if (!saving) close();
  };
  const choices = !result && route && provider;
  return (
    <Dialog title="Groupes proposés" close={exit} wide>
      {loading ? (
        <p role="status">
          {profile ? "Recherche de groupes en cours…" : "Préparation des suggestions…"}
        </p>
      ) : stale ? (
        <>
          <p role="alert">
            La consigne, les idées ou les groupes ont changé. Vérifiez les nouvelles propositions avant
            de les valider.
          </p>
          <button className="primary" onClick={() => setBase(session)}>
            <RefreshCw /> Revoir les suggestions
          </button>
        </>
      ) : (
        <>
          {choices && (
            <p>
              Choisissez comment examiner les {count(free, "pop")} encore disponibles. Vous pourrez
              ajuster chaque proposition avant de la valider.
            </p>
          )}
          {groups.length > 0 && free > 1 && (!result || !route) && (
            <label className="proposal-include">
              <input
                type="checkbox"
                checked={include}
                disabled={saving}
                onChange={(e) => {
                  if (
                    edited.current &&
                    !confirm("Recalculer les propositions ? Vos ajustements en cours seront effacés.")
                  )
                    return;
                  edited.current = false;
                  includeExisting(e.target.checked);
                  if (result) local(e.target.checked);
                }}
              />{" "}
              Chercher aussi des liens avec les groupes existants
            </label>
          )}
          {problem && <p role="alert">{problem}</p>}
          {result ? (
            <>
              {extra > 0 && (
                <p role="status">{count(extra, "pop")} en plus. La sélection reste inchangée.</p>
              )}
              {result.proposals.length > 0 ? (
                <Review
                  key={String(include)}
                  edited={() => {
                    edited.current = true;
                  }}
                  base={base}
                  items={items}
                  method={result.method}
                  proposals={result.proposals}
                  saving={saving}
                  accept={accept}
                  close={exit}
                  error={error}
                />
              ) : (
                <>
                  <p>
                    <strong>{result.method}</strong> · Aucune proximité assez nette.{" "}
                    {groups.length && !include
                      ? "Vous pouvez aussi chercher des liens avec les groupes existants."
                      : "Vous pouvez sélectionner des mots sur le plateau pour créer un groupe vous-même."}
                  </p>
                  {route && (
                    <button className="primary" onClick={() => setResult(undefined)}>
                      Revoir les options
                    </button>
                  )}
                  <button className={route ? "subtle near-local" : "primary"} onClick={exit}>
                    Retour aux pops
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              {provider && route && (
                <>
                  <p>
                    Le modèle <strong>{route.model}</strong> de {provider.label} recevra le titre, la
                    question et les {include ? items.length : free} phrases actuelles
                    {include ? ", avec leurs groupes" : ""}. Les champs auteur, source et mot-clé sont
                    exclus. {!provider.local && "Cet envoi externe peut être facturé."}
                  </p>
                  <button className="primary" onClick={model}>
                    {base.revision !== session.revision
                      ? "Actualiser avant l’envoi"
                      : provider.local
                        ? "Utiliser le modèle local"
                        : "Envoyer à " + provider.label}
                  </button>
                </>
              )}
              <button className="subtle near-local" onClick={() => local(include)}>
                Comparer le vocabulaire sans IA
              </button>
            </>
          )}
        </>
      )}
    </Dialog>
  );
}

type ReviewProps = {
  base: HostSession;
  items: Pop[];
  method: string;
  proposals: Proposal[];
  saving: boolean;
  edited: () => void;
  accept: (proposals: Proposal[]) => Promise<void>;
  close: () => void;
  error: string;
};
function Review({ base, items, method, proposals, saving, accept, close, error, edited }: ReviewProps) {
  const [rows, update] = useState<Draft[]>(() =>
    proposals.map((p) => ({ ...p, checked: true, members: p.ids })),
  );
  function setRows(next: Draft[]) {
    edited();
    update(next);
  }
  const [focus, show] = useState(0);
  const detail = useRef<HTMLDivElement>(null);
  const groups = base.board.groups;
  const owner = membership(groups);
  const byId = new Map(items.map((p) => [p.id, p]));
  const word = (id: string) => byId.get(id)!.keyword;
  const option = (id: string) => (
    <option value={id} key={id}>
      {word(id)} · {byId.get(id)!.text}
    </option>
  );
  const row = rows[focus]!;
  const target = row.anchor ? owner.get(row.anchor) : undefined;
  const anchor = row.anchor ?? row.ids[0];
  const selected = rows.filter((p) => p.checked);
  const created = selected.filter((p) => !p.anchor).length;
  const added = selected.filter((p) => p.anchor).reduce((n, p) => n + p.ids.length, 0);
  const total = selected.reduce((n, p) => n + p.ids.length, 0);
  const invalid = (p: Draft) => p.ids.length < (p.anchor ? 1 : 2);
  const reserved = new Set(rows.flatMap((p, i) => (i === focus ? p.members : p.ids)));
  const available = items.filter((p) => !owner.has(p.id) && !reserved.has(p.id));
  const label =
    created && added
      ? "Valider les suggestions"
      : added
        ? "Rattacher " + count(added, "pop")
        : "Créer " + count(created, "groupe");
  const change = (i: number, patch: Partial<Draft>) =>
    setRows(rows.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const include = (id: string, on: boolean) =>
    change(focus, { ids: on ? [...row.ids, id] : row.ids.filter((x) => x !== id) });
  const selectRow = (i: number) => {
    show(i);
    if (detail.current) detail.current.scrollTop = 0;
  };
  const moveCenter = (id: string) =>
    change(focus, target ? { anchor: id } : { ids: [id, ...row.ids.filter((x) => x !== id)] });
  const all = selected.length === rows.length;
  return (
    <div className="proposal-review">
      <div className="proposal-bar">
        <span>
          {method} · {count(rows.length, "proposition")}
        </span>
        <button
          className="subtle"
          disabled={saving}
          onClick={() => setRows(rows.map((p) => ({ ...p, checked: !all })))}
        >
          {all ? "Tout décocher" : "Tout cocher"}
        </button>
      </div>
      <div className="proposal-split">
        <div className="proposal-list" aria-label="Propositions" role="group">
          {rows.map((p, i) => {
            const destination = p.anchor && owner.get(p.anchor);
            return (
              <div className="proposal-option" key={i} data-active={focus === i}>
                <input
                  type="checkbox"
                  aria-label={"Retenir la proposition " + (i + 1)}
                  checked={p.checked}
                  disabled={saving}
                  onChange={() => change(i, { checked: !p.checked })}
                />
                <button aria-pressed={i === focus} type="button" onClick={() => selectRow(i)}>
                  <span>
                    <strong>{(p.ids.length ? p.ids : p.members).map(word).join(" · ")}</strong>
                    <small>
                      {p.checked && invalid(p)
                        ? "À compléter"
                        : count(p.ids.length, "pop") +
                          (destination ? " → " + groupName(destination.number) : "")}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              </div>
            );
          })}
        </div>
        <div className="proposal-detail" ref={detail} style={tileColor(target?.number ?? focus + 1)}>
          <div className="proposal-heading">
            <Network />
            <h3>{target ? groupName(target.number) : "Nouveau groupe"}</h3>
            <span>{row.checked ? count(row.ids.length, "pop") : "Écarté"}</span>
          </div>
          {groups.length > 0 && (
            <label>
              Destination
              <select
                value={target?.number ?? 0}
                disabled={saving}
                onChange={(e) =>
                  change(focus, {
                    anchor: groups.find((g) => g.number === Number(e.target.value))?.ids[0],
                  })
                }
              >
                <option value="0">Nouveau groupe</option>
                {groups.map((g) => (
                  <option key={g.number} value={g.number}>
                    {groupName(g.number)} · {g.ids.map(word).join(" · ")}
                  </option>
                ))}
              </select>
            </label>
          )}
          {anchor && (
            <label>
              Relier les pops à
              <select value={anchor} disabled={saving} onChange={(e) => moveCenter(e.target.value)}>
                {(target?.ids ?? row.ids).map(option)}
              </select>
            </label>
          )}
          {row.checked && invalid(row) && (
            <p className="proposal-warning" role="alert">
              {target
                ? "Choisissez au moins un pop."
                : "Choisissez au moins deux pops ou décochez la proposition."}
            </p>
          )}
          <div className="proposal-members">
            {row.anchor && (
              <div className="proposal-root">
                <Link2 />
                <span>
                  <strong>{word(row.anchor)}</strong>
                  {byId.get(row.anchor)!.text}
                </span>
              </div>
            )}
            {row.members.map((id) => (
              <label key={id} data-selected={row.ids.includes(id)}>
                <input
                  type="checkbox"
                  checked={row.ids.includes(id)}
                  disabled={saving}
                  onChange={(e) => include(id, e.target.checked)}
                />
                <span>
                  <strong>
                    {word(id)}
                    {anchor === id && <GitFork aria-label="Point de liaison" />}
                  </strong>
                  {byId.get(id)!.text}
                </span>
              </label>
            ))}
          </div>
          {available.length > 0 && (
            <label className="proposal-add">
              <Plus />
              <select
                value=""
                aria-label="Ajouter un pop isolé"
                disabled={saving}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id)
                    setRows(
                      rows.map((p, i) =>
                        i === focus
                          ? { ...p, members: [...p.members, id], ids: [...p.ids, id] }
                          : { ...p, members: p.members.filter((x) => x !== id) },
                      ),
                    );
                }}
              >
                <option value="">Ajouter un pop isolé</option>
                {available.map((p) => option(p.id))}
              </select>
            </label>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="proposal-footer">
        <span role="status">
          {count(total, "pop")} retenu{total > 1 ? "s" : ""} · {count(created, "groupe")} à créer
          {added > 0 ? " · " + added + " à rattacher" : ""}
        </span>
        <button className="subtle" onClick={close} disabled={saving}>
          Annuler
        </button>
        <button
          className="primary"
          disabled={saving || !selected.length || selected.some(invalid)}
          onClick={() => accept(selected.map(({ ids, anchor }) => ({ ids, anchor })))}
        >
          <Check />
          {saving ? "Validation…" : label}
        </button>
      </div>
    </div>
  );
}
