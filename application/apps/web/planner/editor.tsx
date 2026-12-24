import { WeatherIcon, WeatherPhone } from "../collect/weather";
import { SheetEditor } from "./sheet-editor";
import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { useAgenda, type Session } from "./use-agenda";
import {
  Atom,
  Clock3,
  Plus,
  Minus,
  Play,
  Smartphone,
  Ellipsis,
  GripVertical,
  Check,
  Save,
  Pencil,
  Copy,
  ArrowUp,
  ArrowDown,
  Trash2,
  X,
  Undo2,
  Redo2,
  Mic,
  Type,
  AudioLines,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  TriangleAlert,
  RotateCcw,
  FilePlus2,
  Settings2,
  Download,
  Timer,
  ArrowRight,
  Drama, Fingerprint, Dices,
  Bookmark,
  FolderOpen,
} from "lucide-react";
import {
  type Plan,
  type Activity,
  type Kind,
  names,
  activity,
  example,
  lengthLabel,
  clock,
  summary,
  move,
  issue,
  games,
  questions,
} from "../../../packages/contracts/agenda";

const storage = "ideosphere.deroule.1";
const chars = ["Idéosphère", "Océan", "Argile"];
function read<T extends Plan | null>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") || fallback;
  } catch {
    return fallback;
  }
}
function Mark({ kind }: { kind: Kind }) {
  return (
    <svg aria-hidden="true" className={"mark " + kind} viewBox="0 0 48 48" fill="currentColor">
      {kind === "ice" ? (
        <g>
          {Array.from({ length: 12 }, (_, i) => (
            <rect key={i} x="21" y="2" width="6" height="44" rx="3" transform={`rotate(${i * 30} 24 24)`} />
          ))}
          <circle cx="24" cy="24" r="13" />
          <circle cx="24" cy="24" r="6.8" fill="var(--base)" />
        </g>
      ) : kind === "collect" ? (
        <g>
          <circle cx="16" cy="16" r="12" />
          <circle cx="32" cy="16" r="12" />
          <circle cx="16" cy="32" r="12" />
          <circle cx="32" cy="32" r="12" />
          <path d="M24 13 Q24 24 35 24 Q24 24 24 35 Q24 24 13 24 Q24 24 24 13" fill="var(--base)" />
        </g>
      ) : kind === "vote" ? (
        <g transform="rotate(-12 24 24)">
          <rect x="4" y="22" width="11" height="19" rx="5.5" />
          <rect x="18.5" y="6" width="11" height="35" rx="5.5" />
          <rect x="33" y="15" width="11" height="26" rx="5.5" />
        </g>
      ) : (
        <g>
          {[0, 90, 180, 270].map((n) => (
            <path key={n} d="M24 24V3Q45 3 45 24Z" transform={`rotate(${n} 24 24)`} />
          ))}
          <path d="M24 8L28 20L40 24L28 28L24 40L20 28L8 24L20 20Z" fill="var(--base)" />
        </g>
      )}
    </svg>
  );
}
function Btn({
  label,
  children,
  onClick,
  disabled = false,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button className="icon" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}
function Dialog({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? "wide" : ""}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <div className="flex">
          <h2>{title}</h2>
          <Btn label="Fermer" onClick={close}>
            <X />
          </Btn>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Stepper({
  label,
  n,
  onChange,
  unit = "",
  max = 240,
}: {
  label: string;
  n: number;
  onChange: (n: number) => void;
  unit?: string;
  max?: number;
}) {
  const [draft, setDraft] = useState(String(n));
  useEffect(() => setDraft(String(n)), [n]);
  function change(num: number) {
    const x = Math.min(max, Math.max(1, Math.round(num) || 1));
    setDraft(String(x));
    if (x !== n) onChange(x);
  }
  return (
    <div className="stepper">
      <Btn label={"Diminuer · " + label} disabled={n <= 1} onClick={() => change(n - 1)}>
        <Minus />
      </Btn>
      <input
        value={draft}
        aria-label={label}
        inputMode="numeric"
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          if (/^\d{0,3}$/.test(e.target.value)) setDraft(e.target.value);
        }}
        onBlur={() => change(Number(draft))}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            change(n + (e.key === "ArrowUp" ? 1 : -1));
          }
        }}
      />
      {unit}
      <Btn label={"Augmenter · " + label} disabled={n >= max} onClick={() => change(n + 1)}>
        <Plus />
      </Btn>
    </div>
  );
}
function Toggle({ title, on, toggle }: { title: string; on: boolean; toggle: () => void }) {
  return (
    <button className="toggle" role="switch" aria-checked={on} onClick={toggle}>
      <span>{title}</span>
      <i />
    </button>
  );
}
function Segment({
  disabled,
  selected,
  onSelect,
  children,
}: {
  disabled?: boolean;
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" aria-pressed={selected} disabled={disabled} onClick={onSelect}>
      <span>
        {selected && <Check aria-hidden="true" />}
        {children}
      </span>
    </button>
  );
}

function SequenceSave({ sync, plan }: { sync: ReturnType<typeof useAgenda>; plan: Plan }) {
  const [pending, setPending] = useState(false);
  const [confirmed, setConfirmed] = useState<Plan>();
  const failed = sync.dirty && !!sync.error;
  const saving = pending || (sync.dirty && !failed);
  useEffect(() => {
    if (!confirmed) return;
    const timer = window.setTimeout(() => setConfirmed(undefined), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmed]);
  async function saveNow() {
    setPending(true);
    try {
      if (await sync.flush()) setConfirmed(plan);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="flex sequenceSave">
      <span role="status" aria-atomic="true" className={failed ? "saveError" : undefined}>
        {saving ? (
          "Enregistrement…"
        ) : failed ? (
          "Échec de l’enregistrement"
        ) : (
          <>
            <Check aria-hidden="true" />
            {confirmed === plan ? "Séquence enregistrée" : "Enregistré automatiquement"}
          </>
        )}
      </span>
      <button
        type="button"
        className="primary"
        onClick={saveNow}
        disabled={pending || sync.busy}
        aria-label={failed ? "Réessayer d’enregistrer la séquence" : "Enregistrer la séquence"}
      >
        <Save aria-hidden="true" />
        {failed ? "Réessayer" : "Enregistrer"}
      </button>
    </div>
  );
}

function Editor({
  a,
  plan,
  patch,
  preview,
  sync,
}: {
  a: Activity;
  plan: Plan;
  patch: (p: Partial<Activity>) => void;
  preview: () => void;
  sync?: ReturnType<typeof useAgenda>;
}) {
  const audio = a.audio !== "off",
    collections = plan.items.filter((x) => x.kind === "collect");
  return (
    <section className="editor" key={a.id}>
      <div className="flex editHead">
        <h2>
          <span className={"stamp " + a.kind}>
            <Mark kind={a.kind} />
          </span>
          {names[a.kind]}
        </h2>
        <button className="preview" onClick={preview}>
          <Smartphone />
          Aperçu mobile
        </button>
      </div>
      <div className="fields">
        <div className="titleRow">
          <label>
            Nom de l’activité
            <input value={a.title} onChange={(e) => patch({ title: e.target.value })} maxLength={100} />
          </label>
          <div>
            <span className="label">Durée</span>
            <Stepper
              label="Durée en minutes"
              n={a.minutes}
              unit="min"
              onChange={(minutes) => patch({ minutes })}
            />
          </div>
        </div>
        {a.kind === "ice" && (
          <div>
            <strong>Jeu d’inclusion</strong>
            <div className="ice-launcher" role="group" aria-label="Jeu d’inclusion">
              {games.map((game,i)=><button type="button" key={game} disabled={game!==a.game && sync?.state?.playedWeather?.includes(a.id)} aria-pressed={a.game===game}
                onClick={()=>{if(game!==a.game) patch({game,prompt:questions[i]??"",title:a.title===a.game?game:a.title})}}>
                <span>{[<WeatherIcon sky="Soleil"/>,<Drama/>,<Fingerprint/>,<Dices/>][i]}</span>{game}
              </button>)}
            </div>
            <p className="hint">{a.game===games[0]?"Jeu interactif sur téléphone · Carte de France en direct":"Consigne projetée uniquement · Sans participation sur téléphone"}</p>
          </div>
        )}
        <label>
          {a.kind === "collect" ? "Question de travail" : "Consigne"}
          <textarea
            rows={2}
            maxLength={500}
            value={a.prompt}
            placeholder="Que souhaites-tu demander au groupe ?"
            onChange={(e) => patch({ prompt: e.target.value })}
          />
        </label>
        {(a.kind === "collect" || a.kind === "sheet") && (
          <div>
            <span className="label">Modes de contribution</span>
            <div className="modes" role="group" aria-label="Modes de contribution">
              <button
                aria-pressed={a.text}
                disabled={a.text && !audio}
                onClick={() => patch({ text: !a.text })}
              >
                <Type />
                Texte<i>{a.text && <Check />}</i>
              </button>
              <button
                aria-pressed={audio}
                disabled={!a.text && audio}
                onClick={() => patch(audio ? { audio: "off" } : { audio: "later" })}
              >
                <Mic />
                Audio<i>{audio && <Check />}</i>
              </button>
            </div>
            {audio && (
              <div className="choice">
                <span className="label">Transcription audio</span>
                <div className="segments" role="group" aria-label="Transcription audio">
                  <Segment selected={a.audio === "later"} onSelect={() => patch({ audio: "later" })}>
                    En différé
                  </Segment>
                  <Segment selected={a.audio === "live"} onSelect={() => patch({ audio: "live" })}>
                    En direct
                  </Segment>
                </div>
              </div>
            )}
            <p className="hint">
              {a.text && audio
                ? "Sur le téléphone, chacun choisit entre texte et audio."
                : audio
                  ? "Seul l’enregistrement est proposé."
                  : "Seule la saisie écrite est proposée."}
              {audio && a.kind === "sheet"
                ? " Les propositions issues de la transcription sont à relire avant application."
                : audio &&
                  (a.audio === "later"
                    ? " Transcription et publication automatiques après l’envoi."
                    : " Transcription en direct.")}
            </p>
          </div>
        )}
        {a.kind === "vote" && (
          <>
            <label>
              Collecte source
              <select
                value={collections.some((x) => x.id === a.source) ? a.source : ""}
                onChange={(e) => patch({ source: e.target.value })}
              >
                <option value="">Choisir une collecte</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {plan.items.indexOf(c) + 1}. {c.title || "Sans titre"}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <span className="label">Méthode de vote</span>
              <div className="segments" role="group" aria-label="Méthode de vote">
                <Segment
                  disabled={sync?.state?.pollActivities?.includes(a.id)}
                  selected={a.method === "points"}
                  onSelect={() => patch({ method: "points" })}
                >
                  Gommettes
                </Segment>
                <Segment
                  disabled={sync?.state?.pollActivities?.includes(a.id)}
                  selected={a.method === "mentions"}
                  onSelect={() => patch({ method: "mentions" })}
                >
                  Jugement majoritaire
                </Segment>
              </div>
            </div>
            {a.method === "points" ? (
              <div className="flex">
                <span>Points par participant</span>
                <Stepper label="Points" n={a.points} max={100} onChange={(points) => patch({ points })} />
              </div>
            ) : (
              <label>
                Mentions, de la plus favorable à la moins favorable
                <textarea
                  rows={4}
                  maxLength={1200}
                  value={a.scale}
                  onChange={(e) => patch({ scale: e.target.value })}
                />
              </label>
            )}
            <p className="hint">
              {a.method === "points"
                ? "En séance, choisissez pour chaque thème si le vote porte sur le thème entier ou sur certaines idées clés."
                : "Les thématiques seront choisies en séance."}{" "}
              Les résultats restent masqués jusqu’à leur révélation.
              {sync?.state?.pollActivities?.includes(a.id) &&
                " Pour changer de méthode sans perdre les résultats, dupliquez cette activité."}
            </p>
          </>
        )}
        {a.kind === "sheet" && (
          <>
            <div className="flex">
              <span>Nombre de sous-groupes</span>
              {sync?.state?.usedSheets?.includes(a.id) ? (
                <b>{a.groups}</b>
              ) : (
                <Stepper
                  label="Nombre de groupes"
                  max={60}
                  n={a.groups}
                  onChange={(groups) => patch({ groups })}
                />
              )}
            </div>
            <label>
              Origine des sujets
              <select
                value={a.source}
                onChange={(e) => patch({ source: e.target.value })}
              >
                <option value="">Sujets libres</option>
                {plan.items
                  .slice(
                    0,
                    plan.items.findIndex((x) => x.id === a.id),
                  )
                  .map(
                    (x, i) =>
                      (x.kind === "collect" || x.kind === "vote") && (
                        <option key={x.id} value={x.id}>
                          {i + 1}. {x.kind === "collect" ? "Thématiques" : "Priorisation"} · {x.title}
                        </option>
                      ),
                  )}
              </select>
            </label>
            {!plan.items.slice(0, plan.items.findIndex((x) => x.id === a.id)).some((x) => x.kind === "collect" || x.kind === "vote") && (
              <p className="hint">Ajoutez une collecte ou une priorisation avant cette activité pour proposer d’autres sujets.</p>
            )}
            {a.source && (
              <p className="hint">
                Répartissez les sujets en séance. Les affectations existantes restent modifiables dans la mosaïque.
              </p>
            )}
            <SheetEditor a={a} patch={patch} locked={!!sync?.state?.usedSheets?.includes(a.id)} />
          </>
        )}
        {issue(a, plan.items) && (
          <p className="warn">
            <TriangleAlert />
            {issue(a, plan.items)}
          </p>
        )}
        <Toggle
          title="Afficher le minuteur sur le téléphone"
          on={a.timer}
          toggle={() => patch({ timer: !a.timer })}
        />
        <details>
          <summary>
            Contexte complémentaire pour l’IA
            <ChevronDown />
          </summary>
          <textarea
            aria-label="Contexte complémentaire"
            placeholder="Vocabulaire, précisions ou sigles utiles à l’IA"
            rows={3}
            maxLength={3000}
            value={a.context}
            onChange={(e) => patch({ context: e.target.value })}
          />
        </details>
      </div>
      {sync && <SequenceSave sync={sync} plan={plan} />}
    </section>
  );
}
function Phone({ a, plan, theme }: { a: Activity; plan: Plan; theme?: Session["initial"]["colors"] }) {
  const [choice, choose] = useState(""),
    [running, run] = useState(false);
  const both = a.text && a.audio !== "off",
    audio = choice === "audio" || !a.text;

  return (
    <div
      className={theme ? "phone" : "phone theme" + chars.indexOf(plan.theme)}
      style={
        theme
          ? ({
              "--bg": theme.background,
              "--fg": theme.ink,
              "--accent": theme.highlight,
            } as CSSProperties)
          : undefined
      }
    >
      <div className="flex phoneTop">
        <Atom />
        {a.timer && (
          <span>
            <Timer />
            {String(a.minutes).padStart(2, "0")}:00
          </span>
        )}
      </div>
      <small>{a.title}</small>
      <h3>{a.prompt || "Consigne à compléter"}</h3>
      {a.kind === "collect" || a.kind === "sheet" ? (
        <>
          {both && !choice ? (
            <div className="choose">
              <button onClick={() => choose("text")}>
                <Type />
                Écrire
                <ChevronRight />
              </button>
              <button onClick={() => choose("audio")}>
                <Mic />
                Enregistrer
                <ChevronRight />
              </button>
            </div>
          ) : audio ? (
            <div className="record">
              <button
                aria-pressed={running}
                aria-label="Simuler l’enregistrement"
                onClick={() => run(!running)}
              >
                {running ? <AudioLines /> : <Mic />}
              </button>
              <b>{running ? "Arrêter la simulation" : "Simuler la prise de son"}</b>
              <p>{a.audio === "live" ? "Transcription en direct" : "Transcription après envoi"}</p>
            </div>
          ) : a.kind === "sheet" ? (
            <div className="formPreview">
              {a.fields.map((f, i) => (
                <label key={i}>
                  {f}
                  <input />
                </label>
              ))}
            </div>
          ) : (
            <textarea
              aria-label="Idée de démonstration"
              rows={5}
              placeholder="Écris ton idée…"
              maxLength={400}
            />
          )}
          {both && choice && (
            <button
              className="back"
              onClick={() => {
                choose("");
                run(false);
              }}
            >
              <ChevronLeft />
              Changer de mode
            </button>
          )}
        </>
      ) : a.kind === "ice" && a.game === games[0] ? (
        <WeatherPhone/>
      ) : a.kind === "vote" ? (
        <p>
          {a.method === "points" ? a.points + " points à répartir" : "Une mention par choix"}
          <br />
          <br />
          Les thématiques de la collecte seront affichées ici.
        </p>
      ) : (
        <p>{a.game}</p>
      )}
    </div>
  );
}
type Modal =
  | "add"
  | "settings"
  | "preview"
  | "run"
  | "reset"
  | "remove"
  | "new"
  | "library"
  | "template"
  | "actions"
  | null;
export function Planner({ session }: { session?: Session }) {
  const [plan, setPlan] = useState<Plan>(() => session?.initial.plan ?? read(storage, example()));
  const [selected, select] = useState(
    (session ? session.focus || session.initial.active : plan.items[2]?.id) || plan.items[0]?.id || "",
  );
  const sync = useAgenda(session, plan);
  const [modal, show] = useState<Modal>(null);
  const [mobile, edit] = useState(false);
  const [drag, dragging] = useState(-1),
    [target, setTarget] = useState(-1);
  type Snapshot = { plan: Plan; selected: string; mobile: boolean };
  const snapshot = { plan, selected, mobile };
  const [past, history] = useState<Snapshot[]>([]),
    [future, redo] = useState<Snapshot[]>([]);
  const [saved, save] = useState(true),
    [template, setTemplate] = useState<Plan | null>(() => read(storage + ".template", null));
  const [notice, notify] = useState("");
  const timer = useRef<number>(0),
    previous = useRef({ key: "", time: 0 });
  const [runIndex, go] = useState(0);
  const list = plan.items,
    current = (list.find((x) => x.id === selected) || list[0])!,
    index = list.indexOf(current);
  const bound = sync.state?.sessions.find((s) => s.activity === current?.id);
  const hasWeather = !!current && sync.state?.playedWeather?.includes(current.id);
  const hasRounds = !!current && sync.state?.pollActivities?.includes(current.id);
  const hasSheets = !!current && sync.state?.usedSheets?.includes(current.id);
  const protectedItems =
    !!sync.state?.usedSheets?.length ||
    !!sync.state?.pollActivities?.length ||
    sync.state?.sessions.some((s) => s.protected);
  const times = [0];
  for (const a of list) times.push(times[times.length - 1]! + a.minutes);
  const duration = times[times.length - 1]!;
  function toast(s: string) {
    notify(s);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => notify(""), 3400);
  }
  useEffect(() => {
    if (session) return;
    try {
      localStorage.setItem(storage, JSON.stringify(plan));
      save(true);
    } catch {
      save(false);
    }
  }, [plan]);
  function change(next: Plan, key = "") {
    const now = Date.now();
    if (!key || key !== previous.current.key || now - previous.current.time > 1100)
      history((p) => [...p.slice(-59), snapshot]);
    previous.current = { key, time: now };
    redo([]);
    setPlan(next);
  }
  function undo(back: boolean) {
    const source = back ? past : future;
    if (!source.length) return;
    const restored = source[source.length - 1]!;
    (back ? redo : history)((p) => [...p, snapshot]);
    (back ? history : redo)(source.slice(0, -1));
    setPlan(restored.plan);
    select(restored.selected);
    edit(restored.mobile);
    previous.current.key = "";
    show(null);
  }
  function patch(p: Partial<Activity>) {
    change(
      { ...plan, items: list.map((x) => (x === current ? { ...x, ...p } : x)) },
      typeof Object.values(p)[0] === "string" &&
        ["title", "prompt", "context", "scale"].includes(Object.keys(p)[0]!)
        ? current.id + Object.keys(p)[0]
        : "",
    );
  }
  function pick(id: string, open = true) {
    select(id);
    edit(open);
    if (open && matchMedia("(max-width:925px)").matches) window.scrollTo(0, 0);
  }
  function add(kind: Kind, duplicate = false) {
    if (list.length >= 100) {
      close();
      toast("Ce déroulé contient déjà 100 activités.");
      return;
    }
    const a = activity(kind);
    if (kind === "vote") a.source = list.filter((x) => x.kind === "collect").at(-1)?.id || "";
    if (duplicate)
      Object.assign(a, { ...current, id: a.id, title: current.title.slice(0, 92) + " (copie)" });
    const items = list.slice();
    items.splice(duplicate ? index + 1 : items.length, 0, a);
    change({ ...plan, items });
    pick(a.id);
    show(null);
    if (!matchMedia("(max-width:925px)").matches)
      requestAnimationFrame(() => document.getElementById(a.id)?.scrollIntoView({ block: "nearest" }));
  }
  function shift(from: number, to: number) {
    if (from < 0 || to < 0 || from === to || to >= list.length) return;
    change(move(plan, from, to));
    select(list[from]!.id);
    toast("Activité déplacée en position " + (to + 1));
  }
  function load(next: Plan) {
    change(next);
    select(next.items[0]?.id || "");
    show(null);
    edit(false);
  }
  function close() {
    show(null);
  }
  function preview() {
    show("preview");
  }
  function run() {
    go(0);
    show("run");
  }
  function exportPlan() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = (plan.title || "Atelier") + " - Déroulé.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const running = list[runIndex]!;
  return (
    <>
      <header>
        <div className="wrap flex bar">
          {session && (
            <Btn label="Retour aux ateliers" disabled={sync.busy} onClick={() => void sync.goTo()}>
              <ChevronLeft />
            </Btn>
          )}
          <div className="brand">
            <Atom />
            <strong>
              IDÉO
              <br />
              SPHÈRE
            </strong>
          </div>
          <button className="prep" onClick={() => show("library")} title="Options du déroulé">
            Préparer l’atelier
            <ChevronDown />
          </button>
          <div className="actions">
            <span className="saved" role="status">
              {session ? (
                sync.error ? (
                  "Non enregistré"
                ) : sync.dirty ? (
                  "Enregistrement…"
                ) : (
                  <>
                    <Check />
                    Enregistré
                  </>
                )
              ) : saved ? (
                <>
                  <Check />
                  Enregistré localement
                </>
              ) : (
                "Stockage indisponible"
              )}
            </span>
            <Btn
              label="Annuler la dernière modification"
              disabled={!past.length}
              onClick={() => undo(true)}
            >
              <Undo2 />
            </Btn>
            <Btn label="Rétablir" disabled={!future.length} onClick={() => undo(false)}>
              <Redo2 />
            </Btn>
            <button
              className="primary"
              aria-label="Simuler l’atelier"
              disabled={!list.length}
              onClick={run}
            >
              <Play />
              Simuler l’atelier
            </button>
          </div>
        </div>
      </header>
      {sync.error && (
        <div className="wrap warning" role="alert">
          {sync.error}
          <button className="link" onClick={() => void sync.flush()}>
            Réessayer
          </button>
          <button
            className="link"
            onClick={() => {
              if (confirm("Abandonner les modifications non enregistrées et recharger ?"))
                location.reload();
            }}
          >
            Recharger
          </button>
        </div>
      )}
      <main className={"wrap " + (mobile && current ? "editing" : "")}>
        <section className="overview">
          <div className="flex hero">
            <button className="workshopTitle" onClick={() => show("settings")}>
              <h1>{plan.title || "Atelier sans titre"}</h1>
              <Pencil />
            </button>
            <button className="timing" onClick={() => show("settings")}>
              <Clock3 />
              {plan.start} – {clock(plan.start, duration)}
              <b>{lengthLabel(duration)}</b>
            </button>
          </div>
          {list.length > 0 && (
            <div className="ribbon" aria-label="Répartition du temps">
              {list.map((a, i) => (
                <button
                  className={a.kind}
                  key={a.id}
                  onClick={() => pick(a.id)}
                  title={clock(plan.start, times[i]!) + " · " + a.title + " · " + lengthLabel(a.minutes)}
                  aria-label={"Sélectionner " + a.title}
                  aria-pressed={current === a}
                  style={{ flex: a.minutes }}
                >
                  <Mark kind={a.kind} />
                  <span>{lengthLabel(a.minutes)}</span>
                </button>
              ))}
            </div>
          )}
        </section>
        <div className="desk">
          <section className="agenda">
            <div className="flex sectionTitle">
              <h2>
                Déroulé <span>({list.length})</span>
              </h2>
              <button className="add" onClick={() => show("add")}>
                <Plus />
                Ajouter une activité
              </button>
            </div>
            {list.map((a, i) => (
              <div
                key={a.id}
                id={a.id}
                className={
                  "row " +
                  (current === a ? "active " : "") +
                  (drag === i ? "drag " : "") +
                  (target === i && drag !== i ? (drag > i ? "before" : "after") : "")
                }
                onDragOver={(e) => {
                  if (drag !== -1) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    setTarget(i);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  shift(drag, i);
                  dragging(-1);
                  setTarget(-1);
                }}
              >
                <button
                  className="grip"
                  aria-label={"Déplacer " + a.title}
                  title="Glisser ou cliquer pour déplacer"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", a.id);
                    e.dataTransfer.setDragImage(e.currentTarget.parentElement!, 20, 30);
                    dragging(i);
                  }}
                  onDragEnd={() => {
                    dragging(-1);
                    setTarget(-1);
                  }}
                  onClick={() => {
                    select(a.id);
                    show("actions");
                  }}
                >
                  <GripVertical />
                </button>
                <button className="rowMain" aria-pressed={current === a} onClick={() => pick(a.id)}>
                  <time>{clock(plan.start, times[i]!)}</time>
                  <span className={"stamp " + a.kind}>
                    <Mark kind={a.kind} />
                  </span>
                  <span className="rowLabel">
                    <b>{a.title || "Sans titre"}</b>
                    <span>
                      {summary(a)}
                      {sync.state?.sessions.some((s) => s.activity === a.id && s.status === "open") &&
                        " · Ouverte"}
                    </span>
                  </span>
                  {issue(a, list) && (
                    <span className="flag" title={issue(a, list)} aria-label={issue(a, list)}>
                      <TriangleAlert />
                    </span>
                  )}
                  <span className="minutes">{lengthLabel(a.minutes)}</span>
                </button>
                <Btn
                  label={"Options de l’activité " + (i + 1)}
                  onClick={() => {
                    select(a.id);
                    show("actions");
                  }}
                >
                  <Ellipsis />
                </Btn>
              </div>
            ))}
            {!!list.length && (
              <div className="end">
                <i />
                {clock(plan.start, duration)}
                <span>Fin de l’atelier</span>
              </div>
            )}
            {!list.length && (
              <button className="empty" onClick={() => show("add")}>
                <Plus />
                Choisir la première activité
              </button>
            )}
          </section>
          <aside>
            <button className="mobileBack" onClick={() => edit(false)}>
              <ChevronLeft />
              Retour au déroulé
            </button>
            {current ? (
              <>
                {session && (
                  <div className="launch">
                    {current.kind === "collect" && (current.text || current.audio !== "off") ? (
                      <>
                        <div className="flex">
                          <span>
                            {bound?.count ?? 0} pop{(bound?.count ?? 0) > 1 ? "s" : ""}{" "}
                            {bound?.shared && " · Partage actif"}
                          </span>
                          <button
                            className="primary"
                            disabled={sync.busy || !current.title.trim()}
                            onClick={() => void sync.goTo(current)}
                          >
                            <Play />
                            {bound?.status === "open" ? "Reprendre" : "Ouvrir"} la collecte
                          </button>
                        </div>
                        {current.audio === "live" && (
                          <p className="hint">
                            Le téléphone envoie le son toutes les 30 secondes. L’IA publie les pops au fil
                            de la discussion. Selon vos réglages, chaque lot peut entraîner des frais d’API.
                          </p>
                        )}
                        {current.audio === "later" && (
                          <p className="hint">
                            Après chaque envoi, l’IA transcrit l’audio et publie automatiquement les pops.
                            Selon vos réglages, ces traitements peuvent utiliser des API payantes.
                          </p>
                        )}
                        {bound?.status === "open" && (
                          <p className="hint">
                            Les réglages seront appliqués à la reprise de cette collecte.
                          </p>
                        )}
                      </>
                    ) : current.kind === "ice" ? (
                      <div className="flex">
                        <span>{current.game===games[0]?"Carte de France":"Consigne projetée"}</span>
                        <button className="primary" disabled={sync.busy} onClick={()=>void sync.goTo(current)}>
                          <Play/>{current.game===games[0]?"Accéder à la météo":"Afficher la consigne"}
                        </button>
                      </div>
                    ) : current.kind === "sheet" ? (
                      <div className="flex">
                        <span>
                          {current.groups} groupes · {current.fields.length} champs
                        </span>
                        <button
                          className="primary"
                          disabled={sync.busy}
                          onClick={() => void sync.goTo(current)}
                        >
                          <Play />
                          Accéder aux fiches
                        </button>
                      </div>
                    ) : current.kind === "vote" ? (
                      <>
                        <div className="flex">
                          <span>
                            {current.method === "mentions"
                              ? "Jugement majoritaire"
                              : current.points +
                                " point" +
                                (current.points > 1 ? "s" : "") +
                                " par personne"}
                          </span>
                          <button
                            className="primary"
                            disabled={sync.busy}
                            onClick={() => void sync.goTo(current)}
                          >
                            <Play />
                            {sync.state?.voting === current.id ? "Reprendre le vote" : "Accéder au vote"}
                          </button>
                        </div>
                        <p className="hint">
                          Sélectionnez les thèmes avant d’ouvrir le vote sur les téléphones.
                        </p>
                      </>
                    ) : (
                      <p>
                        {current.kind === "collect"
                          ? "Activez le texte ou l’audio pour ouvrir la collecte."
                          : "Activité en préparation · Disponible en simulation uniquement."}
                        {bound && (
                          <a
                            className="existing"
                            href={"/?atelier=" + bound.id}
                            onClick={(e) => {
                              if (sync.dirty) {
                                e.preventDefault();
                                void sync.flush().then((ok) => {
                                  if (ok) location.assign("/?atelier=" + bound.id);
                                });
                              }
                            }}
                          >
                            Consulter la collecte existante
                          </a>
                        )}
                      </p>
                    )}
                  </div>
                )}
                <Editor
                  key={current.id}
                  a={current}
                  plan={plan}
                  patch={patch}
                  preview={preview}
                  sync={session ? sync : undefined}
                />
              </>
            ) : (
              <p className="empty">Les réglages de l’activité apparaîtront ici.</p>
            )}
          </aside>
        </div>
      </main>
      {modal === "add" && (
        <Dialog title="Ajouter une activité" close={close}>
          <div className="options">
            {(Object.keys(names) as Kind[]).map((k, i) => (
              <button key={k} onClick={() => add(k)}>
                <span className={"stamp " + k}>
                  <Mark kind={k} />
                </span>
                <span>
                  {names[k]}
                  <small>
                    {
                      [
                        "Faire connaissance ou lancer une discussion",
                        "Recueillir des idées par écrit ou à l’oral",
                        "Voter sur les thématiques d’une collecte",
                        "Remplir une fiche par sous-groupe",
                      ][i]
                    }
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {modal === "actions" && current && (
        <Dialog title={current.title || "Activité"} close={close}>
          <div className="options">
            <button
              onClick={() => {
                pick(current.id);
                close();
              }}
            >
              <Pencil />
              Modifier l’activité
            </button>
            <button onClick={() => add(current.kind, true)}>
              <Copy />
              Dupliquer
            </button>
            <button
              disabled={index === 0}
              onClick={() => {
                shift(index, index - 1);
                close();
              }}
            >
              <ArrowUp />
              Monter
            </button>
            <button
              disabled={index === list.length - 1}
              onClick={() => {
                shift(index, index + 1);
                close();
              }}
            >
              <ArrowDown />
              Descendre
            </button>
            <button
              className="danger"
              disabled={hasWeather || hasRounds || hasSheets || bound?.protected}
              onClick={() => show("remove")}
            >
              <Trash2 />
              Retirer du déroulé
            </button>
            {hasWeather && <p className="hint">Cette météo est conservée avec ses réponses. Dupliquez-la pour rejouer à zéro.</p>}
            {hasSheets && <p className="hint">Cette activité est conservée avec les fiches des groupes.</p>}
            {hasRounds && <p className="hint">Cette activité est conservée avec ses résultats de vote.</p>}
            {bound?.protected && (
              <p className="hint">
                Une collecte ouverte, partagée ou contenant des contributions est conservée.
              </p>
            )}
          </div>
        </Dialog>
      )}
      {modal === "settings" && (
        <Dialog title="Réglages de l’atelier" close={close}>
          <div className="fields">
            <label>
              Nom de l’atelier
              <input
                value={plan.title}
                onChange={(e) => change({ ...plan, title: e.target.value }, "workshop")}
                maxLength={100}
              />
            </label>
            <div className="pair">
              <label>
                Heure de début
                <input
                  type="time"
                  value={plan.start}
                  onChange={(e) => {
                    if (e.target.value) change({ ...plan, start: e.target.value });
                  }}
                />
              </label>
              <label>
                {session ? "Charte de l’atelier" : "Charte de l’aperçu"}
                {session ? (
                  <input value={session.initial.plan.theme} readOnly />
                ) : (
                  <select value={plan.theme} onChange={(e) => change({ ...plan, theme: e.target.value })}>
                    {chars.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                )}
              </label>
            </div>
            <label>
              Contexte de l’atelier
              <textarea
                rows={4}
                maxLength={3000}
                value={plan.context}
                onChange={(e) => change({ ...plan, context: e.target.value }, "global")}
              />
            </label>
            <button className="primary" onClick={close}>
              Revenir au déroulé
            </button>
          </div>
        </Dialog>
      )}
      {modal === "library" && (
        <Dialog title="Préparer l’atelier" close={close}>
          <div className="options">
            <button onClick={() => show("settings")}>
              <Settings2 />
              Réglages de l’atelier
            </button>
            <button disabled={protectedItems} onClick={() => show("new")}>
              <FilePlus2 />
              Créer un déroulé vierge
            </button>
            <button
              onClick={() => {
                try {
                  localStorage.setItem(storage + ".template", JSON.stringify(plan));
                  setTemplate(plan);
                  close();
                  toast("Modèle enregistré sur cet appareil");
                } catch {
                  toast("Stockage indisponible");
                  close();
                }
              }}
            >
              <Bookmark />
              {template ? "Remplacer mon modèle" : "Enregistrer comme modèle"}
            </button>
            {template && (
              <button disabled={protectedItems} onClick={() => show("template")}>
                <FolderOpen />
                Reprendre mon modèle
              </button>
            )}
            {!session && (
              <button
                onClick={() => {
                  exportPlan();
                  close();
                }}
              >
                <Download />
                Exporter le déroulé en JSON
              </button>
            )}
            <button disabled={protectedItems} onClick={() => show("reset")}>
              <RotateCcw />
              Recharger l’exemple
            </button>
          </div>
          <p className="hint">
            {session
              ? protectedItems
                ? "Pour protéger les contributions, un déroulé avec une collecte ouverte, partagée ou déjà alimentée ne peut pas être remplacé."
                : "Les activités sont enregistrées dans cet atelier. Le modèle reste sur cet appareil."
              : "Maquette autonome · Un brouillon et un modèle conservés dans ce navigateur. Les ateliers de l’application ne sont pas modifiés."}
          </p>
        </Dialog>
      )}
      {(modal === "remove" || modal === "reset" || modal === "new" || modal === "template") && (
        <Dialog
          title={modal === "remove" ? "Retirer cette activité ?" : "Remplacer le déroulé actuel ?"}
          close={close}
        >
          <p>
            {modal === "remove"
              ? current.title
              : modal === "new"
                ? "Tu repartiras d’un atelier vide."
                : modal === "template"
                  ? template?.title
                  : "L’exemple « Réinventer nos réunions » sera rétabli."}{" "}
            Tu pourras annuler cette modification.
          </p>
          <div className="confirm">
            <button onClick={close}>Annuler</button>
            <button
              className="primary"
              onClick={() => {
                if (modal === "remove") load({ ...plan, items: list.filter((x) => x !== current) });
                else if (modal === "new")
                  load(
                    session
                      ? { ...plan, items: [] }
                      : { ...example(), items: [], title: "Nouvel atelier", context: "" },
                  );
                else {
                  const next = modal === "template" ? template! : example();
                  if (!session) load(next);
                  else {
                    const ids = new Map(next.items.map((a) => [a.id, crypto.randomUUID()]));
                    load({
                      ...next,
                      title: plan.title,
                      theme: plan.theme,
                      items: next.items.map((a) => ({
                        ...a,
                        id: ids.get(a.id)!,
                        source: ids.get(a.source) ?? "",
                      })),
                    });
                  }
                }
              }}
            >
              {modal === "remove" ? "Retirer" : "Remplacer"}
            </button>
          </div>
        </Dialog>
      )}
      {(modal === "preview" || modal === "run") && (
        <Dialog
          title={modal === "run" ? "Simulation de l’atelier" : "Aperçu mobile"}
          close={close}
          wide={modal === "run"}
        >
          <div className="simulation">
            {modal === "run" && (
              <div className="stage">
                <div className="stageTime">
                  {clock(plan.start, times[runIndex]!)} · {lengthLabel(running.minutes)} ·{" "}
                  {names[running.kind]}
                </div>
                <h3>{running.title}</h3>
                <p>{running.prompt}</p>
                {issue(running, list) && <p className="warn">{issue(running, list)}</p>}
                {running.kind === "vote" && <p>{list.find((x) => x.id === running.source)?.title}</p>}
                <div className="flex">
                  <Btn
                    label="Activité précédente"
                    disabled={runIndex === 0}
                    onClick={() => go(runIndex - 1)}
                  >
                    <ChevronLeft />
                  </Btn>
                  {runIndex + 1} / {list.length}
                  <button
                    className="primary"
                    onClick={() => (runIndex === list.length - 1 ? close() : go(runIndex + 1))}
                  >
                    {runIndex === list.length - 1 ? "Terminer" : "Suivante"}
                    <ArrowRight />
                  </button>
                </div>
              </div>
            )}
            <Phone
              theme={sync.state?.colors}
              key={modal === "run" ? running.id : current.id}
              a={modal === "run" ? running : current}
              plan={plan}
            />
          </div>
          <p className="hint center">Simulation uniquement. Aucun micro activé, aucun envoi.</p>
        </Dialog>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
