import { useState, useEffect, useRef, useMemo } from "react";
import { ArrowDown, ArrowUp, Check, Plus, Quote, Trash2, ArrowLeft, Sparkles, History } from "lucide-react";
import { type HostSession } from "../../../packages/contracts/collect";
import {
  type ThemeVersion,
  type Content,
  type ThemeRequest,
  type AppliedEdit,
  type Proposal,
  type EditField,
  actions,
  symbols,
  outdated,
  themeGroups,
  themeHistory,
  themeStep,
} from "../../../packages/contracts/themes";
import { displaySymbols } from "../../../packages/contracts/illustrations";
import { groupName } from "../../../packages/contracts/groups";
import { providers, type ModelSettings } from "../../../packages/contracts";
import { HistoryButtons, historyKey, type Direction } from "./theme-history";
import { Dialog, message } from "./shared";
import { api } from "../api";
import { AssistedField, type Tools } from "./assisted-field";
import { emblems } from "./emblems";
import { tileColor } from "./bento";

export type Topic = ThemeVersion & { stale: boolean; displaySymbol: number };
type Common = { session: HostSession; close: () => void };
const save = (session: HostSession, request: ThemeRequest) =>
  api<ThemeVersion>("workshops/" + session.id + "/themes", "POST", request);
const when = (time: number) =>
  new Date(time).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const origin = (t: ThemeVersion) =>
  t.method === "draft"
    ? "Brouillon sans IA"
    : t.method === "illustrate"
      ? "Nouvelle illustration"
      : t.method === "model"
        ? t.model
        : t.method === "undo"
          ? "Modification annulée · retour à la version " + t.restoredFrom
          : t.method === "redo"
            ? "Modification rétablie · version " + t.restoredFrom
            : t.method === "restore"
              ? "Version " + t.restoredFrom + " rétablie"
              : t.edits?.some((e) => e.model)
                ? "Correction assistée par IA"
                : t.edits?.length
                  ? "Correction avec dictée"
                  : "Correction manuelle";
export function Generate({
  session,
  only,
  close,
  created,
  reload,
}: Common & { only?: number; created: (ids: number[]) => void; reload: () => void }) {
  const [base] = useState(session);
  const byId = new Map(base.pops.map((p) => [p.id, p]));
  const groups = base.board.groups.filter((g) => !only || g.number === only);
  const [selected, select] = useState(
    () => new Set(groups.filter((g) => only || !base.themes?.[g.number]?.length).map((g) => g.number)),
  );
  const [models, setModels] = useState<ModelSettings>();
  const [error, setError] = useState("");
  const [busy, progress] = useState("");
  const completed = useRef<number[]>([]);
  const [finished, finish] = useState(false);
  const stop = useRef(false);
  useEffect(() => {
    let active = true;
    api<ModelSettings>("models")
      .then((value) => {
        if (active) setModels(value);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
      stop.current = true;
    };
  }, [base]);
  const route = models?.ai.routes.summarize_group;
  const provider = route && providers[route.provider];
  const art = models?.ai.routes.choose_illustration;
  const artist = art && providers[art.provider];
  const local = provider?.local && artist?.local;
  const chosen = groups.filter((g) => selected.has(g.number));
  const remaining = groups.filter((g) => !completed.current.includes(g.number));
  const allChosen = remaining.length === selected.size;
  const leave = () => {
    if (busy) {
      stop.current = true;
      finish(true);
    } else if (completed.current.length) created(completed.current);
    else close();
  };
  async function run() {
    if (busy || !chosen.length || !models || !route || !art) return;
    stop.current = false;
    finish(false);
    setError("");
    try {
      for (const [i, g] of chosen.entries()) {
        if (stop.current) break;
        progress(groupName(g.number) + " · " + (i + 1) + " sur " + chosen.length);
        const common = {
          group: g.number,
          version: base.themes?.[g.number]?.at(-1)?.version ?? 0,
          members: Object.fromEntries(g.ids.map((id) => [id, byId.get(id)!.version])),
          title: base.title,
          question: base.question,
          contextRevision: base.contextRevision,
        };
        await save(base, {
          ...common,
          method: "model",
          modelRevision: models.revision,
          confirmRemote: !local,
        });
        completed.current.push(g.number);
        select((prev) => {
          const next = new Set(prev);
          next.delete(g.number);
          return next;
        });
        reload();
      }
      created(completed.current);
    } catch (e) {
      setError(message(e));
      reload();
    } finally {
      progress("");
      finish(false);
    }
  }
  return (
    <Dialog
      wide
      title={only && base.themes?.[only] ? "Actualiser la synthèse" : "Synthétiser"}
      close={leave}
    >
      <p>
        Choisissez les groupes à traiter. Chaque synthèse crée une nouvelle version. Les précédentes restent
        consultables.
      </p>
      {!only && (
        <button
          className="subtle select-summaries"
          disabled={!!busy}
          onClick={() => select(new Set(allChosen ? [] : remaining.map((g) => g.number)))}
        >
          {allChosen ? "Tout décocher" : "Tout cocher"}
        </button>
      )}
      <div className="summaries-choices">
        {groups.map((g) => {
          const latest = base.themes?.[g.number]?.at(-1);
          const done = completed.current.includes(g.number);
          return (
            <label key={g.number} style={tileColor(g.number)}>
              <input
                type="checkbox"
                disabled={done || !!busy}
                checked={selected.has(g.number)}
                onChange={() => {
                  const s = new Set(selected);
                  if (s.has(g.number)) s.delete(g.number);
                  else s.add(g.number);
                  select(s);
                }}
              />
              <span>
                <b>
                  {groupName(g.number)} · {g.ids.length} pops
                </b>
                {done
                  ? "Enregistré"
                  : latest
                    ? latest.title +
                      " · " +
                      (outdated(latest, g, byId) ? "À actualiser" : "Version " + latest.version)
                    : g.ids.map((id) => byId.get(id)?.keyword).join(" · ")}
              </span>
            </label>
          );
        })}
      </div>
      {busy ? (
        <>
          <p role="status">{finished ? "Fin du groupe en cours…" : "Synthèse en cours · " + busy}</p>
          <button className="subtle" disabled={finished} onClick={leave}>
            Arrêter après ce groupe
          </button>
        </>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {route && provider && art && artist ? (
            <>
              <p>
                <strong>{route.model}</strong> ({provider.label}) synthétise les phrases de chaque groupe
                avec le titre, la question
                {base.context ? " et le contexte de l’atelier" : " de l’atelier"}. Les champs auteur et
                source sont exclus.{" "}
                {art.model === route.model && art.provider === route.provider
                  ? "Le même modèle"
                  : art.model + " (" + artist.label + ")"}{" "}
                choisit ensuite l’illustration à partir du titre et du texte de la synthèse.
                {!local && " Cet envoi externe peut être facturé."}
              </p>
              <button className="primary" disabled={!selected.size} onClick={run}>
                <Sparkles />
                {local ? "Synthétiser en local" : "Confirmer l’envoi et synthétiser"} · {selected.size}
              </button>
            </>
          ) : models ? (
            <p role="alert">Choisissez les modèles de synthèse et d’illustration dans les réglages IA.</p>
          ) : (
            !error && <p role="status">Lecture des réglages…</p>
          )}
          {!!completed.current.length && (
            <button className="subtle completed-themes" onClick={leave}>
              Voir les thèmes enregistrés
            </button>
          )}
        </>
      )}
    </Dialog>
  );
}

export function Sources({
  session,
  version,
  bullet,
  close,
}: Common & { version: ThemeVersion; bullet?: number }) {
  const [original, show] = useState(new Set<string>());
  const point = bullet === undefined ? undefined : version.bullets[bullet];
  const sources = version.sources.filter((s) => !point || point.ids.includes(s.id));
  const byId = new Map(session.pops.map((p) => [p.id, p]));
  return (
    <Dialog title="Sources" wide close={close}>
      <p>
        {point?.text ?? version.title} · Version {version.version}
      </p>
      <div className="theme-sources">
        {sources.map((s) => {
          const pop = byId.get(s.id),
            flipped = original.has(s.id);
          return (
            <article key={s.id}>
              <strong>
                {pop?.keyword || "Pop"}{" "}
                {pop?.deleted ? " · Retiré" : pop?.text !== s.text ? " · Phrase de cette version" : ""}
              </strong>
              <p>{flipped ? (pop?.source ?? "Saisie originale indisponible") : s.text}</p>
              {flipped && (
                <small>
                  {pop?.author || "Auteur non renseigné"} {pop && " · " + when(pop.at)}
                </small>
              )}
              <button
                className="subtle"
                aria-pressed={flipped}
                onClick={() => {
                  const next = new Set(original);
                  if (flipped) next.delete(s.id);
                  else next.add(s.id);
                  show(next);
                }}
              >
                {flipped ? (
                  <>
                    <ArrowLeft />
                    Retour
                  </>
                ) : (
                  <>
                    <Quote />
                    Source originale
                  </>
                )}
              </button>
            </article>
          );
        })}
      </div>
    </Dialog>
  );
}

export function Past({
  session,
  number,
  close,
  sources,
  reload,
}: Common & { reload: () => void; number?: number; sources: (v: ThemeVersion) => void }) {
  const [target, select] = useState<{ from: number; version: number }>();
  const [busy, saving] = useState(false);
  const [error, warn] = useState("");
  async function restore() {
    if (!number || !target || busy) return;
    saving(true);
    warn("");
    try {
      await save(session, {
        method: "restore",
        group: number,
        version: target.version,
        from: target.from,
      });
      reload();
      close();
    } catch (e) {
      warn(message(e));
    } finally {
      saving(false);
    }
  }
  const active = new Set(themeGroups(session.board.groups, session.themes).map((g) => g.number));
  const histories = Object.values(session.themes ?? {}).filter((list) =>
    number ? list[0]?.group === number : !active.has(list[0]!.group),
  );
  return (
    <Dialog
      wide
      title={number ? "Historique du thème" : "Thèmes archivés"}
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="theme-past">
        {histories.map((list) =>
          [...list].reverse().map((v) => (
            <details key={v.group + "-" + v.version}>
              <summary>
                <span>
                  {v.manual ? "Thème manuel" : groupName(v.group)} · Version {v.version} · {when(v.at)}
                </span>
                <strong>{v.title}</strong>
              </summary>
              <p>
                {origin(v)}
                {v.method === "model" &&
                  v.contextRevision !== undefined &&
                  " · Contexte " + v.contextRevision}
                {v.edits?.map((edit, i) => (
                  <span className="origin-line" key={i}>
                    {edit.field === "bullet"
                      ? "Idée clé " + (edit.index! + 1)
                      : edit.field === "title"
                        ? "Titre"
                        : "Version rédigée"}{" "}
                    · {edit.action === "dictation" ? "Dictée" : actions[edit.action]}
                    {edit.model && " · " + edit.model + " · Contexte " + edit.contextRevision}
                    {edit.adjusted && " · Retouché au clavier"}
                  </span>
                ))}
                {v.illustrationModel && (
                  <>
                    <br />
                    Illustration « {symbols[v.symbol]} » · {v.illustrationModel}
                  </>
                )}
              </p>
              <ul>
                {v.bullets.map((b, i) => (
                  <li key={i}>{b.text}</li>
                ))}
              </ul>
              <p>{v.prose}</p>
              {!v.manual && (
                <button disabled={busy} className="subtle" onClick={() => sources(v)}>
                  <Quote />
                  Sources de cette version
                </button>
              )}
              {number &&
                active.has(number) &&
                list.at(-1)!.version > v.version &&
                (target?.from === v.version ? (
                  <div className="restore-confirm">
                    <p>
                      Cette version et ses sources seront rétablies dans une nouvelle version. L’historique
                      restera disponible.
                    </p>
                    {error && <p role="alert">{error}</p>}
                    <div className="writing-choices">
                      <button className="subtle" disabled={busy} onClick={() => select(undefined)}>
                        Annuler
                      </button>
                      <button className="primary" disabled={busy} onClick={restore}>
                        Rétablir la version {v.version}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    className="subtle restore-version"
                    disabled={busy}
                    onClick={() => {
                      warn("");
                      select({ from: v.version, version: list.at(-1)!.version });
                    }}
                  >
                    <History />
                    Rétablir cette version
                  </button>
                ))}
            </details>
          )),
        )}
      </div>
    </Dialog>
  );
}

type Draft = {
  title: string;
  prose: string;
  bullets: (Content["bullets"][number] & { key: string })[];
  origins: Record<string, string>;
};
function draftFrom(topic: ThemeVersion): Draft {
  return {
    title: topic.title,
    prose: topic.prose,
    origins: {},
    bullets: topic.bullets.map((b, i) => ({ ...b, key: "b" + i })),
  };
}
export function Editor({
  session,
  topic: existing,
  created,
  close,
  reload,
}: Common & { topic?: Topic; created?: (group: number) => void; reload: () => void }) {
  const opened: Topic = existing ?? {
    manual: true,
    group: 0,
    version: 0,
    at: 0,
    method: "edit",
    title: "",
    prose: "",
    bullets: [],
    sources: [],
    symbol: 0,
    displaySymbol: 0,
    stale: false,
  };
  const [basis] = useState(session);
  const [versions, setVersions] = useState(() => session.themes[opened.group] ?? [opened]);
  const history = useMemo(() => themeHistory(versions), [versions]);
  const topic = useMemo(() => {
    const current = versions.at(-1)!;
    const groups = themeGroups(basis.board.groups, basis.themes);
    const group = groups.find((g) => g.number === current.group);
    const drawings = displaySymbols(groups, { ...basis.themes, [current.group]: versions });
    const pops = new Map(basis.pops.filter((p) => !p.deleted).map((p) => [p.id, p]));
    return {
      ...current,
      displaySymbol: drawings.get(current.group) ?? current.symbol,
      stale: !current.manual && (!group || outdated(current, group, pops)),
    };
  }, [basis, versions]);
  const [value, set] = useState<Draft>(() => draftFrom(topic));
  const seq = useRef(topic.bullets.length);
  const [busy, saving] = useState(false),
    [error, report] = useState("");
  const [models, configure] = useState<ModelSettings>();
  const [loadError, failure] = useState("");
  const [open, show] = useState<Tools["open"]>();
  const [locked, lock] = useState(false);
  const [manual, offerManual] = useState(false);
  const [discard, ask] = useState(false);
  const past = useRef<Draft[]>([]);
  const future = useRef<Draft[]>([]);
  // Keep undone draft changes available when moving backwards through saved versions.
  const futureBase = useRef(themeStep(topic));
  const moving = useRef(false);
  const [notice, announce] = useState("");
  const initial = useRef(value);
  const edited = value !== initial.current;
  const localUndo = past.current.length > 0;
  const localRedo = future.current.length > 0 && futureBase.current === themeStep(topic);
  const typing = useRef<{ field: string; at: number } | undefined>(undefined);
  const editor = useRef<HTMLDivElement>(null);
  const tools: Tools = { models, error: loadError, open, show, locked: locked || busy, lock };
  const { bullets } = value;
  useEffect(() => {
    if (opened.manual) return;
    let live = true;
    api<ModelSettings>("models")
      .then((data) => {
        if (live) configure(data);
      })
      .catch((e) => {
        if (live) failure(message(e));
      });
    return () => {
      live = false;
    };
  }, []);
  function update(partial: Partial<Draft>, coalesce = "") {
    const now = performance.now();
    if (!coalesce || typing.current?.field !== coalesce || now - typing.current.at > 900)
      past.current = [...past.current.slice(-49), value];
    typing.current = coalesce ? { field: coalesce, at: now } : undefined;
    future.current = [];
    set({ ...value, ...partial });
    announce("");
    report("");
    offerManual(false);
    ask(false);
  }
  async function step(direction: Direction) {
    if (tools.locked || discard || moving.current) return;
    const back = direction === "undo";
    const local = back ? localUndo : localRedo;
    if (!local && (edited || !history[direction])) return;
    typing.current = undefined;
    show(undefined);
    report("");
    announce("");
    ask(false);
    offerManual(false);
    if (local) {
      const next = (back ? past : future).current.pop()!;
      if (back) futureBase.current = themeStep(topic);
      (back ? future : past).current.push(value);
      set(next);
      return;
    }
    moving.current = true;
    saving(true);
    try {
      const saved = await save(basis, { group: topic.group, version: topic.version, method: direction });
      const draft = draftFrom(saved);
      initial.current = draft;
      seq.current = Math.max(seq.current, draft.bullets.length);
      setVersions([...versions, saved]);
      set(draft);
      announce(
        (back ? "Modification annulée" : "Modification rétablie") +
          " · Version " +
          saved.version +
          " enregistrée",
      );
      reload();
    } catch (e) {
      report(message(e));
    } finally {
      moving.current = false;
      saving(false);
    }
  }
  useEffect(() => {
    // WebKit can deliver the native Edit menu command as beforeinput instead of keydown.
    const element = editor.current!;
    function key(e: KeyboardEvent) {
      const action = historyKey(e);
      if (!action || tools.locked || discard) return;
      e.preventDefault();
      step(action);
    }
    function before(e: InputEvent) {
      if (tools.locked || discard || !e.cancelable) return;
      if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
        e.preventDefault();
        step(e.inputType === "historyUndo" ? "undo" : "redo");
      }
    }
    element.addEventListener("beforeinput", before);
    window.addEventListener("keydown", key);
    return () => {
      element.removeEventListener("beforeinput", before);
      window.removeEventListener("keydown", key);
    };
  });
  function move(i: number, d: number) {
    const next = bullets.slice();
    next.splice(i + d, 0, next.splice(i, 1)[0]!);
    update({ bullets: next });
  }
  function field(type: EditField, label: string, index?: number) {
    const bullet = index !== undefined ? bullets[index] : undefined;
    const id = bullet?.key ?? type;
    if (topic.manual) {
      const props = {
        id: "manual-" + id,
        value: bullet ? bullet.text : type === "title" ? value.title : value.prose,
        readOnly: tools.locked,
        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
          const text = event.target.value;
          update(
            bullet
              ? { bullets: bullets.map((b) => (b === bullet ? { ...b, text } : b)) }
              : { [type]: text },
            id,
          );
        },
      };
      return (
        <section className="assisted-field">
          <div className="field-heading">
            <label htmlFor={props.id}>{label}</label>
          </div>
          {type === "title" ? (
            <input {...props} autoFocus maxLength={120} placeholder="Nom du thème" />
          ) : (
            <textarea {...props} rows={bullet ? 2 : 4} maxLength={bullet ? 3000 : 2000000} />
          )}
        </section>
      );
    }
    const sources = bullet ? topic.sources.filter((s) => bullet.ids.includes(s.id)) : topic.sources;
    return (
      <AssistedField
        id={id}
        label={label}
        tools={tools}
        sources={sources}
        value={type === "bullet" ? bullet!.text : value[type]}
        assisted={!!value.origins[id]}
        rows={type === "title" ? 1 : type === "bullet" ? 2 : 5}
        limit={type === "title" ? 120 : type === "bullet" ? 3000 : 2000000}
        change={(text, origin) => {
          const origins = origin ? { ...value.origins, [id]: origin } : value.origins;
          const patch =
            type === "bullet"
              ? { bullets: bullets.map((b) => (b === bullet ? { ...b, text } : b)) }
              : { [type]: text };
          update({ ...patch, origins }, origin ? "" : id);
        }}
        propose={(request, signal) =>
          api<Proposal>(
            "workshops/" + basis.id + "/rewrite",
            "POST",
            {
              group: topic.group,
              version: topic.version,
              contextRevision: basis.contextRevision,
              modelRevision: models!.revision,
              field: type,
              text: type === "bullet" ? bullet!.text : value[type],
              ...(bullet ? { ids: bullet.ids } : {}),
              ...request,
            },
            signal,
          )
        }
      />
    );
  }
  const valid =
    value.title.trim() &&
    (topic.manual || value.prose.trim()) &&
    bullets.every((b) => b.text.trim() && (topic.manual || b.ids.length));
  async function submit(asManual = false) {
    if (!valid || locked || busy || !edited) return;
    saving(true);
    report("");
    const edits: AppliedEdit[] = [];
    for (const field of ["title", "prose"] as const) {
      const origin = value.origins[field];
      if (origin) edits.push({ field, origin });
    }
    bullets.forEach((b, index) => {
      const origin = value.origins[b.key];
      if (origin) edits.push({ field: "bullet", index, origin });
    });
    try {
      if (topic.manual) {
        const saved = await api<ThemeVersion>("workshops/" + basis.id + "/themes/manual", "POST", {
          ...(existing ? { target: { group: topic.group, version: topic.version } } : {}),
          title: value.title,
          prose: value.prose,
          bullets: bullets.map((b) => b.text),
        });
        created?.(saved.group);
      } else
        await save(basis, {
          method: "edit",
          group: topic.group,
          version: topic.version,
          content: {
            title: value.title,
            prose: value.prose,
            symbol: topic.symbol,
            bullets: bullets.map(({ key, ...b }) => b),
          },
          ...(edits.length && !asManual ? { edits } : {}),
        });
      reload();
      close();
    } catch (e) {
      report(message(e));
      offerManual(!asManual && !!edits.length && /correction manuelle|propre correction/.test(message(e)));
    } finally {
      saving(false);
    }
  }
  return (
    <Dialog
      title={existing ? "Modifier le thème" : "Ajouter un thème"}
      wide
      close={() => {
        if (busy) return;
        if (edited && !discard) {
          if (open) {
            show(undefined);
            lock(false);
          }
          ask(true);
          return;
        }
        close();
      }}
    >
      <div
        ref={editor}
        className="theme-edit"
        style={existing ? tileColor(topic.group) : undefined}
        onBlurCapture={() => {
          typing.current = undefined;
        }}
      >
        {!existing ? (
          <p>Seul le titre est obligatoire. Vous pourrez compléter le thème plus tard.</p>
        ) : (
          <div className="theme-art-preview">
            <span className="theme-mini">{emblems[topic.displaySymbol]}</span>
            <span>
              <strong>
                {topic.manual ? "Thème manuel" : groupName(topic.group)} · Version {topic.version}
              </strong>
              <small>
                {!topic.manual && topic.sources.length + " pops sources · "} Illustration «{" "}
                {symbols[topic.displaySymbol]} »
              </small>
            </span>
          </div>
        )}
        {field("title", "Titre")}
        {bullets.map((b, i) => (
          <div className="bullet-edit" key={b.key}>
            {field("bullet", "Idée clé " + (i + 1), i)}
            <div className="bullet-order" data-manual={topic.manual}>
              <button
                title="Monter"
                aria-label={"Monter l’idée " + (i + 1)}
                disabled={tools.locked || !i}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                title="Descendre"
                aria-label={"Descendre l’idée " + (i + 1)}
                disabled={tools.locked || i === bullets.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                title="Retirer"
                aria-label={"Retirer l’idée " + (i + 1)}
                disabled={tools.locked || (!topic.manual && bullets.length <= 1)}
                onClick={() => {
                  if (open?.id === b.key) show(undefined);
                  update({ bullets: bullets.filter((x) => x !== b) });
                }}
              >
                <Trash2 />
              </button>
            </div>
            {!topic.manual && (
              <details className="edit-sources" open={!b.ids.length || undefined}>
                <summary>
                  {b.ids.length
                    ? b.ids.length + " source" + (b.ids.length > 1 ? "s" : "")
                    : "Choisir au moins une source"}
                </summary>
                {topic.sources.map((s) => (
                  <label key={s.id}>
                    <input
                      type="checkbox"
                      disabled={tools.locked}
                      checked={b.ids.includes(s.id)}
                      onChange={(e) => {
                        const ids = e.target.checked ? [...b.ids, s.id] : b.ids.filter((x) => x !== s.id);
                        update({ bullets: bullets.map((x) => (x === b ? { ...b, ids } : x)) });
                      }}
                    />
                    {s.text}
                  </label>
                ))}
              </details>
            )}
          </div>
        ))}
        <button
          className="subtle add-bullet"
          disabled={tools.locked}
          onClick={() => {
            const key = "b" + seq.current++;
            update({ bullets: [...bullets, { key, text: "", ids: [] }] });
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLTextAreaElement>(".bullet-edit:last-of-type .assisted-field textarea")
                ?.focus(),
            );
          }}
        >
          <Plus />
          Ajouter une idée clé
        </button>
        {field("prose", topic.manual ? "Version rédigée (facultatif)" : "Version rédigée")}
        {topic.stale && (
          <p>
            Cette correction conserve les sources de la version actuelle. Pour intégrer les nouveaux pops,
            actualisez la synthèse.
          </p>
        )}
        <footer className="edit-footer">
          {notice && <small role="status">{notice}</small>}
          {error && <p role="alert">{error}</p>}
          {manual && (
            <button className="subtle" disabled={tools.locked} onClick={() => submit(true)}>
              Enregistrer comme correction manuelle
            </button>
          )}
          {discard ? (
            <div className="discard-edits">
              <strong>Quitter sans enregistrer ?</strong>
              <div className="writing-choices">
                <button className="subtle" onClick={() => ask(false)}>
                  Continuer à modifier
                </button>
                <button className="primary" onClick={close}>
                  Abandonner
                </button>
              </div>
            </div>
          ) : (
            <div className="writing-choices">
              <HistoryButtons
                undo={!tools.locked && (localUndo || (!edited && !!history.undo))}
                redo={!tools.locked && (localRedo || (!edited && !!history.redo))}
                savedUndo={!localUndo && !edited && !!history.undo}
                savedRedo={!localRedo && !edited && !!history.redo}
                move={step}
              />
              <button
                className="primary"
                disabled={!valid || tools.locked || !edited}
                onClick={() => submit()}
              >
                <Check />
                {busy ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          )}
        </footer>
      </div>
    </Dialog>
  );
}
