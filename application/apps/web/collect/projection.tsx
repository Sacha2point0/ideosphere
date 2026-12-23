import { shortcut, ZoomBar } from "./shortcuts";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FileAudio,
  AudioLines,
  CheckCheck,
  ChevronDown,
  Expand,
  List,
  Pencil,
  Plus,
  QrCode,
  Settings2,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
  Undo2,
  LockKeyholeOpen,
  CircleStop,
  Orbit,
  Lasso,
  Group as GroupIcon,
  Link2,
  LayoutGrid,
} from "lucide-react";
import { providers, type ModelSettings } from "../../../packages/contracts";
import type { Command, HostSession, Pop } from "../../../packages/contracts/collect";
import { variables, Atom } from "../preview";
import { api } from "../api";
import { useSession, Waiting, Connection, message, Dialog } from "./shared";
import { inProgress, type AudioStage } from "../../../packages/contracts/audio";
import { createPortal } from "react-dom";
import { AudioImport } from "./audio-import";
import { Effects, Invite, Settings, TimerControls, PopEditor } from "./controls";
import { Arrival, useEffects } from "./arrival";
import { Constellation } from "./constellation";
import { useProximities, Nearby, Compare } from "./proximities";
import {
  emptyBoard,
  membership,
  groupName,
  mergeGroups,
  isLink,
  type BoardAction,
} from "../../../packages/contracts/groups";
import { GroupDetail, MoveDialog, groupPaints } from "./bento";
import { Themes } from "./themes";

const audioLabels: Record<AudioStage, string> = {
  queued: "Audio reçu",
  transcribing: "Transcription…",
  extracting: "Création des pops…",
  settings: "Réglages IA à vérifier",
  failed: "Traitement interrompu",
  empty: "Aucune idée détectée",
  unverified: "Sources à vérifier",
};
function AudioProgress({ session, review }: { session: HostSession; review: (id: string) => void }) {
  const [error, warn] = useState("");
  const [busy, work] = useState(false);
  const [expanded, show] = useState(false);
  const rows = [
    ...(session.direct ?? []).map((r) => ({ ...r, live: true })),
    ...(session.recordings ?? [])
      .filter((r) => r.processing)
      .map((r) => ({ ...r, live: false, stage: r.processing!, pending: 0 })),
  ];
  if (!rows.length && !expanded) return null;
  type Row = (typeof rows)[number];
  const labels = {
    ...audioLabels,
    queued: "En attente",
    waiting: "Dernier lot traité",
  };
  const needsAction = (r: Row) => r.stage !== "waiting" && !inProgress(r.stage);
  const issues = rows.filter(needsAction).length;
  const processing = rows.filter(
    (r) => !r.paused && (r.stage === "transcribing" || r.stage === "extracting"),
  ).length;
  const pending = rows.filter((r) => r.stage === "queued" || r.paused).length;
  const stage = (r: Row) => (r.paused ? "Limite API · reprise automatique" : labels[r.stage]);
  async function retry(r: Row) {
    if (
      r.stage === "settings" &&
      !confirm(
        "Utiliser les réglages IA actuels pour les lots en attente ? Les appels peuvent être payants.",
      )
    )
      return;
    work(true);
    warn("");
    try {
      await api("workshops/" + session.id + "/audio/" + (r.live ? "direct/" : "") + "retry", "POST", {
        recording: r.id,
      });
    } catch (e) {
      warn(message(e));
    } finally {
      work(false);
    }
  }
  function actions(r: Row) {
    if (!needsAction(r) || session.status !== "open" || (r.live && !session.mobileLive)) return null;
    return (
      <>
        {!r.live && (
          <button
            onClick={() => {
              show(false);
              review(r.id);
            }}
          >
            Consulter
          </button>
        )}
        <button disabled={busy} onClick={() => void retry(r)}>
          Relancer
        </button>
      </>
    );
  }
  const duration = (r: Row) => Math.floor(r.seconds / 60) + ":" + String(r.seconds % 60).padStart(2, "0");
  const single = rows.length === 1 ? rows[0] : undefined;
  const waiting = rows.filter((r) => r.stage === "waiting").length;
  const throttled = rows.some((r) => r.paused);
  return (
    <div className="audio-progress" role="region" aria-label="Traitement des audios">
      <div className="audio-chip" data-active={!!processing}>
        <AudioLines aria-hidden="true" />
        <span role="status">
          {single
            ? (single.live ? "Direct" : "Audio") + " · " + duration(single) + " · " + stage(single)
            : [
                rows.length + " audios",
                processing ? processing + " en cours" : "",
                pending ? pending + " en attente" : "",
                waiting ? waiting + " à jour" : "",
                issues ? issues + " à vérifier" : "",
                throttled ? "Limite API · reprise automatique" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
        </span>
        {single && actions(single)}
        <button
          onClick={() => show(true)}
          aria-haspopup="dialog"
          title="Afficher les pseudos et l’avancement des prises"
        >
          Suivi audio
        </button>
      </div>
      {!expanded && error && <span role="alert">{error}</span>}
      {expanded && (
        <Dialog
          title="Suivi audio"
          wide
          close={() => {
            show(false);
            warn("");
          }}
        >
          {!rows.length && <p>Tous les audios ont été traités.</p>}
          {rows.map((r) => (
            <div className="audio-group-row" key={r.id}>
              <div>
                <strong>{r.author}</strong>
                <span>
                  {r.live ? "Direct" : "Différé"} · {duration(r)}
                </span>
                <p data-issue={needsAction(r)}>
                  {stage(r)}
                  {r.pending > 1 ? " · " + r.pending + " lots restants" : ""}
                </p>
              </div>
              <div>{actions(r)}</div>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
        </Dialog>
      )}
    </div>
  );
}

function KeywordStatus({ session }: { session: HostSession }) {
  const [busy, working] = useState(false),
    [error, report] = useState("");
  const { waiting, retry, confirmation } = session.keywords ?? {
    waiting: 0,
    retry: [],
    confirmation: [],
  };
  const count = waiting + retry.length + confirmation.length;
  if (!count) return null;
  async function resume() {
    working(true);
    report("");
    try {
      const models = await api<ModelSettings>("models");
      const route = models?.ai.routes.suggest_keyword;
      if (!models || !route) throw new Error("Choisissez le modèle de mots-clés dans les réglages.");
      const provider = providers[route.provider];
      const ids = [...retry, ...confirmation].slice(0, 8);
      if (
        !provider.local &&
        !confirm(
          "Envoyer " +
            ids.length +
            " contribution(s) à " +
            provider.label +
            " (" +
            route.model +
            ") pour en extraire les mots-clés ? Seules les phrases seront envoyées. Cet appel peut être facturé.",
        )
      )
        return;
      await api("workshops/" + session.id + "/keywords", "POST", {
        ids,
        modelRevision: models.revision,
        confirmRemote: !provider.local,
      });
    } catch (e) {
      report(message(e));
    } finally {
      working(false);
    }
  }
  return (
    <div className="keyword-status" role="status">
      <span>
        {count} {count === 1 ? "idée enregistrée" : "idées enregistrées"} ·{" "}
        {busy || waiting
          ? "Extraction des mots-clés…"
          : retry.length
            ? "Extraction des mots-clés interrompue"
            : "Autorisation nécessaire pour les mots-clés"}
      </span>
      {!waiting && (
        <button disabled={busy} onClick={resume}>
          <RefreshCw />
          {retry.length ? "Réessayer" : "Vérifier l’envoi"}
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

type Panel =
  "audio" | "settings" | "invite" | "effects" | "write" | "nearby" | "compare" | "move" | number | Pop;
export function Projection({
  id,
  menu,
  access,
  refresh,
  broadcast,
}: {
  id: string;
  menu: HTMLDivElement | null;
  access: (session: HostSession, reload: () => void) => React.ReactNode;
  refresh: () => void;
  broadcast: React.ReactNode;
}) {
  const path = "workshops/" + encodeURIComponent(id);
  const { session, offline, failure, reload, offset } = useSession<HostSession>(path, "host:" + id);
  const [phone, filterPhone] = useState(0);
  const [selected, select] = useState(new Set<string>());
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<Panel>();
  const [reviewId, review] = useState("");
  const [themes, setThemes] = useState<{ group?: number }>();
  const [phase, stage] = useState<"cloud" | "groups" | "near">();
  const [showAll, setShowAll] = useState(false);
  const effects = useEffects();
  const [only, setOnly] = useState(false);
  const [lasso, setLasso] = useState(false);
  const [held, setHeld] = useState<HostSession>();
  const snapshot = held ?? session;
  const [undo, setUndo] = useState<string>();
  const active = useMemo(
    () => snapshot?.pops.flatMap((p, index) => (p.deleted ? [] : [{ ...p, ordinal: index + 1 }])) ?? [],
    [snapshot?.pops],
  );
  const phones = new Map(active.filter((p) => p.phone).map((p) => [p.phone!, p.author]));
  const filter = phone === -1 || phones.has(phone) ? phone : 0;
  const ids = active.filter((p) => selected.has(p.id)).map((p) => p.id);
  const board = snapshot?.board ?? emptyBoard;
  const groups = board.groups;
  const owner = useMemo(() => membership(groups), [groups]);
  const loose = useMemo(() => active.filter((p) => !owner.has(p.id)), [active, owner]);
  const near = useProximities(id, snapshot, loose, setError, () => stage("near"));
  const mode =
    phase === "near" && loose.length < 2
      ? "groups"
      : (phase ?? (groups.length ? "groups" : near.projection ? "near" : "cloud"));
  const projection = mode === "near" ? near.projection : undefined;
  const onlyGroups = mode === "groups" && only && groups.length > 0;
  const displayed = useMemo(() => {
    if (onlyGroups) return active.filter((p) => owner.has(p.id));
    if (!projection) return active;
    const projected = new Map(projection.pops.map((p) => [p.id, p]));
    return active.map((p) => projected.get(p.id) ?? p);
  }, [active, onlyGroups, owner, projection]);
  const openedGroup = groups.find((g) => g.number === panel);
  const byId = useMemo(() => new Map(active.map((p) => [p.id, p])), [active]);
  const selection = Array.from(selected).flatMap((id) => byId.get(id) ?? []);
  useEffect(() => {
    if ((panel === "nearby" && ids.length !== 1) || (panel === "compare" && ids.length < 2))
      setPanel(undefined);
  }, [ids.length, panel]);
  useEffect(() => {
    if (!groups.length) setOnly(false);
    if ((typeof panel === "number" && !openedGroup) || (panel === "move" && !ids.length))
      setPanel(undefined);
  }, [panel, openedGroup, groups.length, ids.length]);
  const detail = active.filter((p) => selected.has(p.id) && p.detail).length;
  const command = useCallback(
    async (cmd: Command) => {
      try {
        setError("");
        try {
          await api(path + "/commands", "POST", cmd);
        } catch (e) {
          if (!(e instanceof Error && "archive" in e && Array.isArray(e.archive))) throw e;
          if (!confirm(e.message)) return false;
          await api(path + "/commands", "POST", { ...cmd, archive: e.archive });
        }
        if (cmd.type === "status" || cmd.type === "configure") refresh();
        if (cmd.type === "remove") {
          setUndo(cmd.deleted ? cmd.id : undefined);
          select(new Set());
        }
        reload();
        return true;
      } catch (e) {
        setError(message(e));
        return false;
      }
    },
    [path, reload, refresh],
  );
  function open(next?: Panel) {
    if (next === "invite") reload();
    setError("");
    setPanel(next);
  }
  function close() {
    open();
  }
  function level(value: boolean | "toggle") {
    if (ids.length) void command({ type: "read", ids, detail: value });
  }
  function all() {
    setOnly(false);
    select(new Set(active.map((p) => p.id)));
  }
  const availableUndo = projection && near.canUndo ? "le déplacement" : board.undo;
  async function apply(action: BoardAction) {
    if (action.kind === "undo" && projection && near.canUndo) {
      near.undoMove();
      return true;
    }
    if (action.kind === "move" && projection) {
      near.move(action.positions);
      if (panel === "move") close();
      return true;
    }
    const merging = mergeGroups(groups, action);
    const confirmed = merging.length > 0;
    if (
      confirmed &&
      !confirm(
        "Confirmer la fusion ? Les groupes concernés sont " +
          merging.map((g) => groupName(g.number)).join(", ") +
          ". Seules les idées choisies seront déplacées.",
      )
    )
      return false;
    const ok = await command({
      type: "structure",
      action,
      version: board.version,
      confirmed,
    });
    if (!ok) return false;
    if (panel === "move" || action.kind === "dissolve") close();
    if (
      action.kind === "detach" ||
      action.kind === "dissolve" ||
      action.kind === "undo" ||
      action.kind === "unlink"
    ) {
      setOnly(false);
      if (action.kind === "detach") select(new Set(action.ids));
      else select(new Set());
    }
    if (["group", "transfer", "link"].includes(action.kind)) {
      stage("groups");
      select(new Set());
      setLasso(false);
    }
    return true;
  }
  function toggleGroups() {
    if (!onlyGroups) select(new Set(ids.filter((id) => owner.has(id))));
    setOnly(!onlyGroups);
  }
  async function share(enabled: boolean, replace?: string, address?: string) {
    setError("");
    try {
      await api(path + "/share", "POST", { enabled, replace, address });
    } catch (e) {
      setError(message(e));
    } finally {
      reload();
    }
  }
  useEffect(() => {
    if (session) document.title = session.title + " · Collect";
  }, [session?.title]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        themes ||
        panel ||
        held ||
        near.dialog ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (shortcut(e) && !e.shiftKey && ["g", "r"].includes(e.key.toLowerCase())) {
        if (e.repeat) return;
        if (e.key.toLowerCase() === "g") {
          if (selection.length < 2) return;
          void apply({ kind: "group", ids: selection.map((p) => p.id) });
        } else {
          const targets = ids.length ? ids : displayed.map((p) => p.id);
          if (targets.length) void command({ type: "read", ids: targets, detail: "toggle" });
        }
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        if (lasso) setLasso(false);
        else select(new Set());
        setError("");
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && availableUndo) {
        e.preventDefault();
        void apply({ kind: "undo" });
        return;
      }
      if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setLasso(!lasso);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        all();
        return;
      }
      if (!e.altKey && !e.ctrlKey && !e.metaKey && ids.length && ["m", "d"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (e.repeat) return;
        if (e.shiftKey && e.key.toLowerCase() === "d") open("move");
        else level(e.key.toLowerCase() === "d");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!session) return <Waiting error={failure} retry={reload} />;
  const isOpen = session.status === "open",
    removed = session.pops.filter((p) => p.deleted);
  const pendingAudio = session.recordings?.filter((r) => inProgress(r.processing)).length ?? 0;
  const restorable = removed.find((p) => p.id === undo) ?? removed.at(-1);
  const first = active.find((p) => p.id === ids[0]);
  const props = { session, command, close, error };
  const groupProps = { board, byId, ids, apply, close, error };
  const linked =
    ids.length === 2 && owner.get(ids[0]!)?.links.some((edge) => isLink(edge, ids[0]!, ids[1]!));
  const lassoButton = active.length > 0 && (
    <button
      type="button"
      aria-pressed={lasso}
      aria-keyshortcuts="L"
      title="Entourer des pops (L)"
      onClick={() => setLasso(!lasso)}
    >
      <Lasso />
      Lasso
    </button>
  );
  const question = session.question;
  const state = {
    ready: "Prêt à ouvrir",
    open: "Collecte ouverte",
    closed: "Collecte clôturée",
  }[session.status];
  const launch = () => void command({ type: "status", open: true });
  function navigate(next: "cloud" | "near" | "groups" | "themes") {
    select(new Set());
    setLasso(false);
    setOnly(false);
    setError("");
    if (next === "themes") {
      setThemes({});
      return;
    }
    setThemes(undefined);
    if (next === "near" && !near.projection) {
      void near.start();
      return;
    }
    stage(next);
  }
  const phases = (
    <nav className="collect-phases" aria-label="Étapes de la collecte">
      {(["cloud", "near", "groups", "themes"] as const).map((key, i) => (
        <button
          key={key}
          disabled={key === "near" && (near.pending || loose.length < 2)}
          title={
            key === "near"
              ? "Rapprocher les pops hors groupe par le sens"
              : key === "groups"
                ? "Organiser les pops et les groupes"
                : undefined
          }
          aria-pressed={themes ? key === "themes" : mode === key}
          onClick={() => navigate(key)}
        >
          {["Constellation", near.pending ? "Calcul…" : "Proximités", "Groupes", "Thèmes"][i]}
        </button>
      ))}
    </nav>
  );
  const context = (
    <div className="host-meta">
      <button
        className={"host-question" + (showAll ? " show" : "")}
        onClick={() => setShowAll(!showAll)}
        title={question || session.title}
      >
        <span>{question || session.title}</span>
        {question.length > 60 && <ChevronDown />}
      </button>
      {!themes && phones.size > 0 && (
        <select
          className="phone-filter"
          aria-label="Filtrer par téléphone"
          data-active={!!filter || undefined}
          value={filter}
          onChange={(e) => {
            filterPhone(Number(e.target.value));
            e.currentTarget.blur();
          }}
        >
          <option value={0}>Toutes les contributions</option>
          <option value={-1}>Tous les téléphones</option>
          {Array.from(phones, ([num, name]) => (
            <option key={num} value={num}>
              {name} · Tél. {num}
            </option>
          ))}
        </select>
      )}
      {broadcast ?? (
        <span className="status-live" data-live={isOpen}>
          {isOpen ? "En direct" : state}
        </span>
      )}
      {session.minutes > 0 && <TimerControls session={session} command={command} offset={offset} />}
    </div>
  );
  const options =
    menu &&
    createPortal(
      <>
        <button onClick={() => effects.enable(!effects.options.enabled)}>
          {effects.options.enabled ? <Volume2 /> : <VolumeX />}
          {effects.options.enabled ? "Couper le son" : "Activer le son"}
        </button>
        <button onClick={() => open("effects")}>
          <SlidersHorizontal />
          Apparition des pops
        </button>
        {isOpen && !themes && (
          <button
            onClick={() => {
              review("");
              open("audio");
            }}
          >
            <FileAudio />
            Audios reçus et import
          </button>
        )}
        <button onClick={() => open("settings")}>
          <Settings2 />
          Réglages de la collecte
        </button>
        {isOpen && (
          <button onClick={() => void command({ type: "status", open: false })}>
            <CircleStop />
            Clôturer la collecte
          </button>
        )}
      </>,
      menu,
    );
  const settings = (
    <>
      {panel === "settings" && <Settings {...props} />}
      {panel === "effects" && <Effects {...effects} close={close} />}
    </>
  );
  if (themes)
    return (
      <>
        {access(session, reload)}
        {options}
        <Themes
          session={session}
          initialGroup={themes.group}
          back={() => setThemes(undefined)}
          reload={reload}
          offline={offline}
          animate={effects.options.animate}
          context={context}
          phases={phases}
        />
        {settings}
        {near.dialog}
      </>
    );
  return (
    <main
      className="collect-host live-theme"
      style={{ ...variables(session.theme), ...groupPaints(session.theme) }}
    >
      {access(session, reload)}
      {options}
      {context}
      <Connection offline={offline} />
      <KeywordStatus session={session} />
      <AudioProgress
        session={session}
        review={(rid) => {
          review(rid);
          open("audio");
        }}
      />
      <div className="live-stage" aria-label={projection ? "Proximités" : "Constellation"}>
        {active.length ? (
          <Constellation
            groups={mode === "cloud" ? emptyBoard.groups : groups}
            freeze={(state) => setHeld(state ? session : undefined)}
            finishLasso={() => setLasso(false)}
            lasso={lasso}
            apply={apply}
            openGroup={open}
            options={effects.options}
            onlyGroups={onlyGroups}
            theme={session.theme}
            phone={filter}
            pops={displayed}
            projection={projection}
            inspect={near.inspect}
            selected={selected}
            select={select}
            edit={open}
          />
        ) : (
          <div className="empty-live">
            <Atom />
            <h2>
              {isOpen
                ? "La parole est à vous"
                : session.status === "ready"
                  ? "Tout est prêt"
                  : "Collecte terminée"}
            </h2>
            <p>
              {isOpen
                ? "Invitez le groupe à partager ses idées. Chaque pop apparaîtra ici."
                : session.status === "ready"
                  ? "Ouvrez la collecte pour accueillir les participants."
                  : "Vous pouvez rouvrir cet atelier à tout moment."}
            </p>
            {!isOpen && broadcast ? null : !isOpen ? (
              <button className="live-btn solid" onClick={launch}>
                <LockKeyholeOpen />
                {session.status === "ready" ? "Ouvrir la collecte" : "Rouvrir la collecte"}
              </button>
            ) : (
              <>
                <div className="empty-actions">
                  <button className="live-btn solid" onClick={() => open("invite")}>
                    <QrCode /> Inviter le groupe
                  </button>
                  <button className="live-btn" onClick={() => open("write")}>
                    <Plus /> Ajouter une idée
                  </button>
                </div>
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={"/?participer=" + session.code}
                  className="try-guest"
                >
                  <Expand />
                  Tester l’écran participant
                </a>
              </>
            )}
          </div>
        )}
        <Arrival pops={snapshot?.pops ?? session.pops} options={effects.options} offline={offline} />
        {(error || effects.soundError) && !panel && (
          <button className="host-error" role="alert" onClick={() => setError("")}>
            {error || effects.soundError}
            <X />
          </button>
        )}
      </div>
      <footer className="host-footer">
        {ids.length ? (
          <>
            <strong className="selection-size">
              {ids.length} sélectionné{ids.length > 1 ? "s" : ""}
              {detail > 0 && detail < ids.length
                ? " · " + (ids.length - detail) + " en mot-clé, " + detail + " en détail"
                : ""}
            </strong>
            {ids.length >= 2 && (
              <button
                className="make-group"
                title="Regrouper (G)"
                aria-keyshortcuts="G"
                onClick={() => apply({ kind: "group", ids: selection.map((p) => p.id) })}
              >
                <GroupIcon />
                Regrouper
              </button>
            )}
            {ids.length === 2 && !linked && (
              <button
                onClick={() =>
                  apply({
                    kind: "link",
                    ids: [selection[0]!.id, selection[1]!.id],
                  })
                }
              >
                <Link2 />
                Relier
              </button>
            )}
            <button
              className="detail-toggle"
              aria-pressed={detail === ids.length ? true : detail ? "mixed" : false}
              title={
                detail === ids.length
                  ? "Replier les phrases sélectionnées"
                  : "Afficher les phrases sélectionnées"
              }
              onClick={() => level("toggle")}
            >
              <List />
              Détail
            </button>
            {ids.length === 1 && projection && !owner.has(ids[0]!) && (
              <button onClick={() => open("nearby")}>
                <Orbit />
                Idées proches
              </button>
            )}
            {ids.length === 1 && first && (
              <button onClick={() => open(first)}>
                <Pencil />
                Modifier
              </button>
            )}
            {lassoButton}
            {ids.length < active.length && (
              <button onClick={all}>
                <CheckCheck />
                Tout sélectionner
              </button>
            )}
            <button
              className="footer-end"
              aria-label="Tout désélectionner"
              onClick={() => select(new Set())}
            >
              <X />
            </button>
          </>
        ) : (
          <>
            {phases}
            <strong className="phase-total">
              {mode === "groups" && groups.length > 0
                ? groups.length +
                  " groupe" +
                  (groups.length > 1 ? "s" : "") +
                  " · " +
                  owner.size +
                  "/" +
                  active.length
                : active.length}{" "}
              pop{active.length !== 1 ? "s" : ""}
            </strong>
            {availableUndo && (
              <button
                className="board-undo"
                title={"Annuler " + availableUndo + " (⌘/Ctrl Z)"}
                aria-label="Annuler"
                onClick={() => apply({ kind: "undo" })}
              >
                <Undo2 />
              </button>
            )}
            {mode === "groups" && groups.length > 0 && (
              <button aria-pressed={onlyGroups} onClick={toggleGroups}>
                <LayoutGrid />
                {onlyGroups ? "Tous les pops" : "Groupes seuls"}
              </button>
            )}
            {projection && (
              <button
                title={"Recalculer les proximités · " + projection.method}
                aria-label="Recalculer les proximités"
                onClick={near.start}
                disabled={near.pending || loose.length < 2}
              >
                <RefreshCw />
                {projection.stale && "Actualiser"}
              </button>
            )}
            {isOpen && mode === "cloud" && (
              <button aria-label="Ajouter un pop" onClick={() => open("write")}>
                <Plus />
                Ajouter un pop
              </button>
            )}
            {isOpen && (mode === "cloud" || pendingAudio > 0) && (
              <button
                onClick={() => {
                  review("");
                  open("audio");
                }}
              >
                <FileAudio />
                {session.recordings?.some((r) => !inProgress(r.processing))
                  ? "Audios reçus · " + session.recordings.filter((r) => !inProgress(r.processing)).length
                  : pendingAudio
                    ? "Audios en cours · " + pendingAudio
                    : session.mobileAudio
                      ? "Audios reçus · 0"
                      : "Importer un audio"}
              </button>
            )}
            {lassoButton}
            {active.length > 0 && (
              <button onClick={all}>
                <CheckCheck />
                Tout sélectionner
              </button>
            )}
            {restorable && (
              <button
                onClick={() => command({ type: "remove", id: restorable.id, deleted: false })}
                title={restorable.keyword}
              >
                <Undo2 />
                Restaurer
              </button>
            )}
            {near.hint && (
              <span className="near-hint" title={near.hint}>
                {near.hint}
              </span>
            )}
            {mode === "cloud" && loose.length >= 2 && (
              <button className="phase-next" disabled={near.pending} onClick={() => navigate("near")}>
                Rapprocher
              </button>
            )}
          </>
        )}
        <ZoomBar />
      </footer>
      {near.dialog}
      {openedGroup && (
        <GroupDetail
          {...groupProps}
          group={openedGroup}
          select={select}
          hasTheme={!!session.themes?.[openedGroup.number]?.length}
          openTheme={() => {
            close();
            setThemes({ group: openedGroup.number });
          }}
        />
      )}
      {panel === "move" && <MoveDialog {...groupProps} />}

      {panel === "nearby" && first && projection && (
        <Nearby
          seed={first}
          others={(projection.neighbors[first.id] ?? []).flatMap((id) => byId.get(id) ?? [])}
          close={close}
          compare={(ids) => {
            select(new Set(ids));
            open("compare");
          }}
        />
      )}
      {panel === "compare" && selection.length > 1 && (
        <Compare
          pops={selection}
          close={close}
          detail={() => {
            level(true);
            close();
          }}
        />
      )}
      {panel === "invite" && <Invite session={session} close={close} share={share} error={error} />}
      {panel === "audio" && (
        <AudioImport
          key={id}
          id={id}
          pending={pendingAudio}
          recordings={(session.recordings ?? [])
            .filter((r) => !inProgress(r.processing))
            .sort((a, b) => Number(b.id === reviewId) - Number(a.id === reviewId))}
          close={close}
          refresh={reload}
        />
      )}
      {settings}
      {(panel === "write" || typeof panel === "object") && (
        <PopEditor {...props} pop={typeof panel === "object" ? panel : undefined} />
      )}
    </main>
  );
}
