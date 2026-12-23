import { useEffect, useRef, useState } from "react";
import {
  LayoutGrid,
  Plus,
  Trash2,
  QrCode,
  Maximize2,
  FileText,
  PanelsTopLeft,
  Columns3,
  Users,
  ChevronRight,
  ChevronLeft,
  PenLine,
  Download,
  Undo2,
  Redo2,
  Check,
  Mic,
  Square,
  Sparkles,
} from "lucide-react";
import type { Activity, AgendaState } from "../../../packages/contracts/agenda";
import {
  subject,
  sheetLink,
  linkedGroup,
  type SheetInfo,
  type SheetSnapshot,
  type GroupSheet,
  type Cell,
} from "../../../packages/contracts/sheet";
import { GroupEditor, type GroupChange } from "./sheet-group-editor";
import { api } from "../api";
import { QR } from "./controls";
import { Invitation } from "./vote";
import { Clock, Connection, Dialog, message, useSession } from "./shared";
import { tileColor, groupPaints } from "./tile-color";
import { emblems } from "./emblems";
import { Assign, Topics, ready, type Distribution } from "./sheet-topics";
import "./sheets.css";

type Command = (body: Record<string, unknown>) => Promise<boolean>;
const label = (j: number) => "Groupe " + String(j + 1).padStart(2, "0");
const filled = (g: GroupSheet) => g.cells.filter((c) => c.text).length;
function Cap({ info, j }: { info: SheetInfo; j: number }) {
  return (
    <div className="sh-row">
      <b>{label(j)}</b>
      <span>
        <Users />
        {info.people[j]}
      </span>
    </div>
  );
}
function Progress({ g }: { g: GroupSheet }) {
  return (
    <div className="sh-progress">
      {g.cells.map((c, k) => (
        <i key={k} data-done={!!c.text} />
      ))}
      <b>
        {filled(g)} / {g.cells.length}
      </b>
      {filled(g) === g.cells.length && <Check />}
    </div>
  );
}
function Fields({
  g,
  info,
  send,
  canEdit,
  only,
}: {
  g: GroupSheet;
  info: SheetInfo;
  send: Command;
  canEdit: boolean;
  only?: number;
}) {
  const [draft, set] = useState<{ field: number; text: string; version: number }>(),
    [prompt, instruct] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const lock = useRef(false);
  async function act(cmd: Record<string, unknown>) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    warn("");
    try {
      if (await send(cmd)) {
        set(undefined);
        instruct("");
      }
    } catch (e) {
      warn(message(e));
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  function field(c: Cell, k: number) {
    if (only !== undefined && only !== k) return null;
    const edit = draft?.field === k;
    const cmd = { field: k, version: c.version };
    return (
      <div key={k} className="sh-field">
        <button
          className="sh-answer"
          disabled={!canEdit || busy || !!draft}
          onClick={() => {
            set({ ...cmd, text: c.text });
            warn("");
          }}
        >
          <b>
            {info.fields[k]}
            {canEdit && <PenLine />}
          </b>
          {!edit && (c.text || <em>À compléter</em>)}
        </button>
        {edit && (
          <div className="sh-edit">
            {info.hints?.[k] && <p>{info.hints[k]}</p>}
            <textarea
              autoFocus
              aria-label={info.fields[k]}
              rows={4}
              maxLength={5000}
              value={draft.text}
              onChange={(e) => set({ ...draft, text: e.target.value })}
            />
            {draft.version !== c.version && (
              <p role="alert">
                La réponse a changé. Votre brouillon est conservé ici. Réponse actuelle · {c.text || "Vide"}{" "}
                <button onClick={() => set({ ...draft, version: c.version })}>
                  Continuer avec mon brouillon
                </button>
              </p>
            )}
            <div className="sh-row">
              <button
                disabled={busy}
                onClick={() => {
                  set(undefined);
                  instruct("");
                  warn("");
                }}
              >
                Annuler
              </button>
              <button
                className="sh-main"
                disabled={busy || draft.version !== c.version || draft.text.trim() === c.text}
                onClick={() => act({ action: "write", ...draft })}
              >
                Enregistrer la réponse
              </button>
            </div>
            {c.text && draft.text === c.text && (
              <div className="sh-row">
                <input
                  maxLength={500}
                  placeholder="Consigne de reformulation"
                  aria-label="Consigne IA"
                  value={prompt}
                  onChange={(e) => instruct(e.target.value)}
                />
                <button
                  disabled={busy || !prompt.trim() || draft.version !== c.version}
                  onClick={() => act({ ...cmd, action: "rewrite", text: prompt })}
                >
                  <Sparkles />
                  IA
                </button>
              </div>
            )}
          </div>
        )}
        {!edit && (
          <div className="sh-meta">
            {c.source && (
              <details>
                <summary>Source</summary>« {c.source} »
              </details>
            )}
            {c.author && <span>{c.author}</span>}
            {canEdit && !draft && c.version > 0 && (
              <span>
                <button
                  aria-label="Annuler la modification"
                  disabled={!c.undo || busy}
                  onClick={() => act({ ...cmd, action: "undo" })}
                >
                  <Undo2 />
                </button>
                <button
                  aria-label="Rétablir la modification"
                  disabled={!c.redo || busy}
                  onClick={() => act({ ...cmd, action: "redo" })}
                >
                  <Redo2 />
                </button>
              </span>
            )}
          </div>
        )}
        {!draft &&
          g.suggestions
            .filter((p) => p.field === k)
            .map((p) => (
              <div className="sh-proposal" key={p.id}>
                <b>Proposition IA</b>
                <p>{p.text}</p>
                <details>
                  <summary>Source</summary>« {p.source} »
                </details>
                {p.version !== c.version && <p>La réponse a changé depuis cette proposition.</p>}
                <div className="sh-row">
                  <button disabled={busy} onClick={() => act({ ...cmd, id: p.id, action: "reject" })}>
                    Écarter
                  </button>
                  <button
                    className="sh-main"
                    disabled={busy}
                    onClick={() => act({ ...cmd, id: p.id, action: "apply" })}
                  >
                    {c.text ? "Remplacer" : "Appliquer"}
                  </button>
                </div>
              </div>
            ))}
      </div>
    );
  }
  return (
    <>
      {g.cells.map(field)}
      {busy && <p role="status">Traitement en cours…</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
function exportBook(info: SheetInfo, groups: GroupSheet[]) {
  const text = [
    info.title,
    info.prompt,
    ...groups.flatMap((g, i) => [
      "",
      label(i) + " · " + subject(info, i),
      ...(g.description ? [g.description] : []),
      ...(g.topics ?? []).flatMap((t) => [t.title, ...t.ideas, ...t.pops.map((p) => "Pop · " + p)]),
      ...g.cells.map(
        (c, k) => info.fields[k] + "\n" + (c.text || "—") + (c.source ? "\nSource · " + c.source : ""),
      ),
    ]),
  ].join("\n\n");
  const link = document.createElement("a");
  link.download = "Fiches-atelier.txt";
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
export function SheetHost({
  id,
  activity,
  agenda,
  refresh,
}: {
  id: string;
  activity: Activity;
  agenda: AgendaState;
  refresh: () => void;
}) {
  const root = "workshops/" + id,
    path = root + "/agenda/sheet/" + encodeURIComponent(activity.id);
  const {
    session: data,
    reload,
    offline,
    offset,
    failure,
  } = useSession<SheetSnapshot & { started: boolean }>(path, "host:" + id);
  const [view, show] = useState(0),
    [index, pick] = useState(0),
    [field, compare] = useState(0),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  const [assignment, assign] = useState<Distribution>();
  const [editing, edit] = useState<{ index?: number; revision: number; remove?: boolean }>();
  const [bulk, setBulk] = useState<boolean>();
  const [large, enlarge] = useState<number>();
  const [invite, setInvite] = useState(false);
  useEffect(() => {
    if (data?.sharing) setInvite(false);
    enlarge(undefined);
  }, [data?.sharing, data?.info.linkId, data?.info.open]);
  const touch = useRef(0);
  function present(j: number) {
    pick(j);
    show(1);
  }
  useEffect(() => {
    function step(e: KeyboardEvent) {
      if (view !== 1 || !data || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName)) return;
      const n = data.groups.length;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight")
        pick((j) => (j + n + (e.key === "ArrowLeft" ? -1 : 1)) % n);
    }
    window.addEventListener("keydown", step);
    return () => window.removeEventListener("keydown", step);
  }, [view, data]);
  if (!data) return <p>{failure || "Chargement des fiches…"}</p>;
  const { groups, info, started } = data,
    n = groups.length,
    i = Math.min(index, n - 1),
    open = agenda.sessions.find((s) => s.status === "open");
  const preparing = !!activity.source && (bulk ?? (!started && !groups.some((g) => g.topics?.length)));
  const distribution = assignment
    ? { set: assignment.set, groups: assignment.groups.map(({ title, keys }) => ({ title, keys })) }
    : undefined;
  const revision = data.planRevision;
  async function saveGroup(change?: GroupChange) {
    if (busy) return;
    lock(true);
    warn("");
    try {
      await api(path + "/groups", "POST", {
        revision: editing?.revision ?? revision,
        ...(change ? { change } : { assignment: distribution }),
      });
      edit(undefined);
      show(0);
      setBulk(false);
      assign(undefined);
      refresh();
      reload();
    } catch (e) {
      warn(message(e));
    } finally {
      lock(false);
    }
  }
  function closeEditor() {
    if (!busy) {
      edit(undefined);
      warn("");
    }
  }
  const vote = agenda.plan.items.find((x) => x.id === activity.source)?.kind === "vote";
  async function launch() {
    lock(true);
    warn("");
    try {
      await api(path, "POST", {
        revision,
        open: !info.open,
        replace: open?.id,
        assignment: preparing ? distribution : undefined,
      });
      setBulk(false);
      show(0);
      assign(undefined);
    } catch (e) {
      warn(message(e));
    } finally {
      refresh();
      reload();
      lock(false);
    }
  }
  function fields(j: number, only?: number) {
    return (
      <Fields
        key={info.run + "-" + j + "-" + only}
        only={only}
        g={groups[j]!}
        info={info}
        canEdit={started}
        send={async (body) => {
          try {
            await api(
              root + "/sheet",
              "POST",
              { ...body, group: j, run: info.run },
              AbortSignal.timeout(180000),
            );
            return true;
          } finally {
            reload();
          }
        }}
      />
    );
  }
  const tabs = [LayoutGrid, PanelsTopLeft, Columns3];
  const sharing = !offline ? data.sharing : null;
  const code = (j: number) => (
    <QR
      value={
        sheetLink(sharing!, info.linkId, j) +
        (info.open ? "" : "&attente=" + encodeURIComponent(info.activity))
      }
    />
  );
  const icon = (j: number) => emblems[[12, 1, 6, 14, 3, 11][j % 6]!];
  return (
    <div className="sh sh-host" style={groupPaints(agenda.colors)}>
      <Connection offline={offline} />
      <div className="sh-row sh-head">
        <div>
          <b>Approfondissement · {info.template || info.title}</b>
          <h1>{info.prompt}</h1>
        </div>
        <div>
          {activity.source && (
            <button aria-pressed={preparing} onClick={() => setBulk(true)}>
              Répartition
            </button>
          )}
          {tabs.map((Icon, k) => (
            <button
              key={k}
              aria-pressed={!preparing && view === k}
              onClick={() => {
                setBulk(false);
                show(k);
              }}
            >
              <Icon />
              {["Mosaïque", "Présentation", "Comparaison"][k]}
            </button>
          ))}
        </div>
      </div>
      {error && !editing && <p role="alert">{error}</p>}
      {editing &&
        (editing.remove && editing.index !== undefined ? (
          <Dialog title="Supprimer ce groupe ?" close={closeEditor}>
            <div className="group-form">
              <strong>{subject(info, editing.index)}</strong>
              <p>
                La fiche et ses réponses pourront être rétablies depuis la mosaïque.
                {info.open
                  ? " Les QR codes seront renouvelés. Demandez à chacun d’enregistrer sa réponse avant de rejoindre à nouveau son groupe."
                  : ""}
              </p>
              {error && <p role="alert">{error}</p>}
              <footer>
                <button className="subtle" disabled={busy} onClick={closeEditor}>
                  Annuler
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => saveGroup({ action: "remove", index: editing.index! })}
                >
                  Supprimer le groupe
                </button>
              </footer>
            </div>
          </Dialog>
        ) : (
          <GroupEditor
            index={editing.index}
            path={path}
            source={activity.source}
            group={editing.index === undefined ? undefined : groups[editing.index]}
            initial={editing.index === undefined ? "" : (info.subjects?.[editing.index] ?? "")}
            save={saveGroup}
            busy={busy}
            error={error}
            close={closeEditor}
          />
        ))}
      {preparing ? (
        <Assign
          sets={data.sets ?? []}
          vote={vote}
          n={n}
          value={assignment}
          change={assign}
          reload={reload}
        />
      ) : (
        <>
          {view === 2 && (
            <select aria-label="Champ à comparer" value={field} onChange={(e) => compare(+e.target.value)}>
              {info.fields.map((t, k) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          )}
          {invite && (
            <Invitation
              id={id}
              close={() => {
                setInvite(false);
                reload();
              }}
            />
          )}
          {sharing && large !== undefined && large < n && (
            <Dialog title={label(large)} close={() => enlarge(undefined)}>
              <div className="sh-large-code">
                {code(large)}
                {info.subjects?.[large]?.trim() && <strong>{subject(info, large)}</strong>}
              </div>
            </Dialog>
          )}
          {view === 1 ? (
            <>
              <div className="sh-row">
                <button onClick={() => pick((i + n - 1) % n)}>
                  <ChevronLeft />
                  Précédent
                </button>
                {i + 1} / {n}
                <button onClick={() => pick((i + 1) % n)}>
                  Suivant
                  <ChevronRight />
                </button>
              </div>
              <div
                className="sh-detail"
                key={i}
                style={tileColor(i + 1)}
                onTouchStart={(e) => (touch.current = e.touches[0]!.clientX)}
                onTouchEnd={(e) => {
                  const delta = e.changedTouches[0]!.clientX - touch.current;
                  if (Math.abs(delta) > 65 && !(e.target as HTMLElement).closest("textarea,input"))
                    pick((i + n + (delta > 0 ? -1 : 1)) % n);
                }}
              >
                <aside>
                  <Cap info={info} j={i} />
                  {icon(i)}
                  <h2>{subject(info, i)}</h2>
                  <Progress g={groups[i]!} />
                </aside>
                <div>
                  {groups[i]!.description && <p className="sh-description">{groups[i]!.description}</p>}
                  <Topics topics={groups[i]!.topics} />
                  {fields(i)}
                </div>
              </div>
            </>
          ) : (
            <>
              {view === 0 && (
                <div className="sh-manage">
                  {data.removed !== undefined && (
                    <button
                      disabled={busy || offline || n >= 60}
                      onClick={() => saveGroup({ action: "restore" })}
                    >
                      <Undo2 /> Rétablir le groupe supprimé
                    </button>
                  )}
                  <button
                    className="sh-add-group"
                    disabled={busy || offline || n >= 60}
                    onClick={() => edit({ revision })}
                  >
                    <Plus />
                    Ajouter un groupe
                  </button>
                </div>
              )}
              <div className="sh-grid">
                {groups.map((g, j) =>
                  view === 0 ? (
                    <div className="sh-group-card" key={j} style={tileColor(j + 1)}>
                      <div className="sh-row">
                        <b>
                          <FileText />
                          {label(j)}
                        </b>
                        <div>
                          <span>
                            <Users />
                            {info.people[j]}
                          </span>
                          <button
                            aria-label={"Modifier le groupe " + (j + 1)}
                            title="Modifier le groupe"
                            disabled={busy || offline}
                            onClick={() => edit({ index: j, revision })}
                          >
                            <PenLine />
                          </button>
                          <button
                            aria-label={"Supprimer le groupe " + (j + 1)}
                            title="Supprimer le groupe"
                            disabled={busy || offline || n === 1}
                            onClick={() => edit({ index: j, revision, remove: true })}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      </div>
                      <button className="sh-read-group" onClick={() => present(j)}>
                        <h2>{info.subjects?.[j]?.trim() || info.template || "Fiche de groupe"}</h2>
                        {g.description && <div className="sh-excerpt">{g.description}</div>}
                        <span className="sh-lines">
                          {info.fields.map((name, k) => (
                            <span key={k} data-filled={!!g.cells[k]?.text}>
                              <i>{g.cells[k]?.text ? <Check /> : String(k + 1).padStart(2, "0")}</i>
                              <strong>{name}</strong>
                              {g.cells[k]?.text && <em>{g.cells[k]?.text}</em>}
                            </span>
                          ))}
                        </span>
                      </button>
                      <div className="sh-foot">
                        <div>
                          <Progress g={g} />
                          <strong>
                            {filled(g) === g.cells.length
                              ? "Fiche complète"
                              : filled(g)
                                ? "En cours"
                                : "À compléter"}
                          </strong>
                        </div>
                        {sharing ? (
                          <button
                            className="sh-scan"
                            aria-label={"Agrandir le QR code · " + label(j)}
                            onClick={() => enlarge(j)}
                          >
                            {code(j)}
                            <Maximize2 />
                          </button>
                        ) : (
                          <button className="sh-share" disabled={offline} onClick={() => setInvite(true)}>
                            <QrCode />
                            {offline ? "Reconnexion…" : "Activer le partage"}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="sh-tile" key={j} style={tileColor(j + 1)}>
                      <button onClick={() => present(j)}>
                        {label(j)}
                        <ChevronRight />
                      </button>
                      <h2>{subject(info, j)}</h2>
                      {fields(j, field)}
                    </div>
                  ),
                )}
              </div>
            </>
          )}
        </>
      )}
      <div className="sh-row sh-bar">
        {preparing ? (
          <span>
            {ready(data.sets ?? [], assignment, n)
              ? "Tous les groupes ont un sujet."
              : "Attribuez au moins un élément à chaque groupe."}
          </span>
        ) : (
          <span>
            <Users />
            {info.people.reduce((a, b) => a + b, 0)} participant
            {info.people.reduce((a, b) => a + b, 0) > 1 ? "s" : ""} ·{" "}
            {groups.filter((g) => filled(g) === info.fields.length).length} / {n} fiches complètes
          </span>
        )}
        {info.open && info.until && (
          <Clock
            offset={offset}
            session={{ minutes: activity.minutes, timer: { remaining: 0, until: info.until } }}
          />
        )}
        <div>
          {preparing && (
            <button
              disabled={busy || offline || !ready(data.sets ?? [], assignment, n)}
              onClick={() => saveGroup()}
            >
              Appliquer à la mosaïque
            </button>
          )}
          {!preparing && (
            <button onClick={() => exportBook(info, groups)}>
              <Download />
              Exporter
            </button>
          )}
          {!(preparing && started) && (
            <button
              disabled={busy || offline || (preparing && !ready(data.sets ?? [], assignment, n))}
              className="sh-main"
              onClick={launch}
            >
              {info.open
                ? "Fermer les fiches"
                : open
                  ? "Clôturer la collecte et ouvrir les fiches"
                  : started
                    ? "Rouvrir les fiches"
                    : "Ouvrir les fiches"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
type Access = { info: SheetInfo; base: string; token: string };
function SheetAudio({
  info,
  base,
  token,
  index,
  sync,
  block,
}: Access & { index: number; sync: () => void; block: (b: boolean) => void }) {
  const [target, select] = useState(-1);
  const live = target === -1 && info.audio === "live";
  const active = useRef(false),
    stream = useRef<MediaStream | undefined>(undefined),
    rec = useRef<MediaRecorder | undefined>(undefined),
    timer = useRef<number | undefined>(undefined),
    queue = useRef(Promise.resolve()),
    alive = useRef(true);
  const [ready, allow] = useState(false),
    [recording, set] = useState(false),
    [pending, count] = useState(0),
    [failed, keep] = useState<Blob[]>([]),
    [error, warn] = useState(""),
    [received, added] = useState(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      active.current = false;
      clearTimeout(timer.current);
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  useEffect(
    () => block(recording || pending > 0 || failed.length > 0),
    [recording, pending, failed.length],
  );
  function enqueue(blob: Blob) {
    count((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        const result = await fetch("/api/" + base + "/audio", {
          method: "POST",
          body: blob,
          signal: AbortSignal.timeout(240000),
          headers: {
            ...(target >= 0 ? { "x-sheet-field": String(target) } : {}),
            "Content-Type": "application/octet-stream",
            "x-participant-token": token,
            "x-sheet-run": info.run,
            "x-sheet-group": String(index),
            "x-audio-format": blob.type.includes("mp4") ? "mp4" : "webm",
          },
        });
        if (!result.ok) throw Error((await result.json()).message || "Traitement impossible.");
        added((await result.json()).suggestions.length ? 1 : -1);
        sync();
      } catch (e) {
        keep((list) => [...list, blob]);
        warn(message(e));
      } finally {
        count((n) => n - 1);
      }
    });
  }
  function stop() {
    active.current = false;
    clearTimeout(timer.current);
    if (rec.current?.state === "recording") rec.current.stop();
    stream.current?.getTracks().forEach((t) => t.stop());
    allow(false);
    set(false);
  }
  function segment() {
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    if (!mimeType) throw Error("Enregistrement non pris en charge.");
    const m = new MediaRecorder(stream.current!, { mimeType, audioBitsPerSecond: 48000 });
    rec.current = m;
    const parts: Blob[] = [];
    m.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    m.onerror = () => {
      warn("Enregistrement interrompu.");
      stop();
    };
    m.onstop = () => {
      if (!alive.current) return;
      if (parts.length) enqueue(new Blob(parts, { type: mimeType }));
      if (active.current && alive.current && live && stream.current?.active) {
        try {
          segment();
        } catch (e) {
          warn(message(e));
          stop();
        }
      } else stop();
    };
    m.start();
    timer.current = window.setTimeout(
      () => (live ? m.stop() : stop()),
      live ? 30000 : target >= 0 ? 60000 : 600000,
    );
  }
  async function start() {
    set(true);
    active.current = true;
    warn("");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current || !alive.current) {
        stop();
        return;
      }
      allow(true);
      segment();
    } catch (e) {
      warn(message(e));
      stop();
    }
  }
  return (
    <div className="sh-audio">
      <label>
        Enregistrement
        <select
          disabled={recording || !!pending || !!failed.length}
          value={target}
          onChange={(e) => {
            select(+e.target.value);
            added(0);
          }}
        >
          <option value={-1}>Discussion du groupe</option>
          {info.fields.map((name, k) => (
            <option key={k} value={k}>
              Dicter · {name}
            </option>
          ))}
        </select>
      </label>
      <b>
        {target >= 0
          ? "Dictée · 1 min maximum"
          : live
            ? "En direct · par tranches de 30 s"
            : "En différé · 10 min maximum"}
      </b>
      <p>
        Avec l’accord du groupe, envoyez la discussion aux services de transcription et d’IA configurés pour
        cet atelier.
      </p>
      <button className="sh-main" disabled={!recording && !!pending} onClick={recording ? stop : start}>
        {recording ? (
          <>
            <Square />
            Terminer et envoyer
          </>
        ) : (
          <>
            <Mic />
            Démarrer l’enregistrement
          </>
        )}
      </button>
      <div role="status">
        {recording && (ready ? "Micro actif. " : "Autorisez le microphone. ")}
        {pending
          ? pending + " en traitement…"
          : received < 0
            ? "Aucun élément à ajouter pour cette prise."
            : received
              ? "Propositions à relire sous les champs concernés."
              : ""}
      </div>
      {error && <p role="alert">{error}</p>}
      {!!failed.length && (
        <>
          <button
            onClick={() => {
              failed.forEach(enqueue);
              keep([]);
              warn("");
            }}
          >
            Réessayer ({failed.length})
          </button>
          <button
            onClick={() => {
              keep([]);
              warn("");
            }}
          >
            Écarter les prises en échec
          </button>
        </>
      )}
    </div>
  );
}
export function SheetPhone(props: Access & { revision: number; reset: () => void }) {
  const { base, info, token, revision, reset } = props;
  const [index, choose] = useState<number>(),
    [g, set] = useState<GroupSheet>(),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [blocked, block] = useState(false);
  const serial = useRef(0);
  const direct = useRef(
    linkedGroup(location.hash, info.linkId, info.groups) ??
      linkedGroup(location.hash, info.run, info.groups),
  );
  useEffect(() => {
    const j = direct.current;
    if (j === undefined) return;
    direct.current = undefined;
    void join(j);
  }, []);
  async function send(group: number, body: Record<string, unknown>) {
    const id = ++serial.current;
    try {
      const x = await api<GroupSheet>(
        base + "/sheet",
        "POST",
        { ...body, token, group, run: info.run },
        AbortSignal.timeout(180000),
      );
      if (id === serial.current) {
        set(x);
        warn("");
      }
      return true;
    } catch (e) {
      if ((e as { status: number }).status === 403) reset();
      throw e;
    }
  }
  function sync() {
    if (index !== undefined) void send(index, { action: "get" }).catch((e) => warn(message(e)));
  }
  useEffect(sync, [index, revision]);
  async function join(j: number) {
    lock(true);
    try {
      await send(j, { action: "join" });
      if (location.hash.startsWith("#fiche="))
        history.replaceState(null, "", location.pathname + location.search);
      choose(j);
    } catch (e) {
      warn(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="sh sh-phone">
      {error && <p role="alert">{error}</p>}
      {index === undefined || !g ? (
        <>
          <h2>{busy ? "Ouverture de la fiche…" : "Quel est votre groupe ?"}</h2>
          {info.people.map((people, j) => (
            <button
              key={j}
              className="sh-pick"
              style={tileColor(j + 1)}
              disabled={busy}
              onClick={() => join(j)}
            >
              {info.subjects?.[j]?.trim() ? j + 1 + " · " : ""}
              {subject(info, j)}
              <span>
                <Users />
                {people}
                <ChevronRight />
              </span>
            </button>
          ))}
        </>
      ) : (
        <>
          <div className="sh-row">
            <b>{label(index)}</b>
            <button
              disabled={blocked}
              onClick={() => {
                if (
                  (linkedGroup(location.hash, info.linkId, info.groups) ??
                    linkedGroup(location.hash, info.run, info.groups)) !== undefined
                )
                  history.replaceState(null, "", location.pathname + location.search);
                ++serial.current;
                choose(undefined);
                set(undefined);
              }}
            >
              Changer de groupe
            </button>
          </div>
          <div className="sh-tile" style={tileColor(index + 1)}>
            <h2>{subject(info, index)}</h2>
            <Progress g={g} />
          </div>
          {g.description && <p className="sh-description">{g.description}</p>}
          <Topics topics={g.topics} />
          {info.audio !== "off" && <SheetAudio {...props} index={index} block={block} sync={sync} />}
          <Fields g={g} info={info} canEdit={info.text} send={(body) => send(index, body)} />
        </>
      )}
    </div>
  );
}
