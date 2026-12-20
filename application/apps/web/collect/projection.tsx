import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCheck,
  ChevronDown,
  Expand,
  List,
  Maximize,
  Minimize,
  Pencil,
  Plus,
  QrCode,
  Settings2,
  SlidersHorizontal,
  UsersRound,
  Volume2,
  VolumeX,
  WholeWord,
  X,
  Undo2,
  LockKeyholeOpen,
  CircleStop,
  Orbit,
  SquareSplitHorizontal,
} from "lucide-react";
import type { Command, HostSession, Pop } from "../../../packages/contracts/collect";
import { variables, Atom } from "../preview";
import { api } from "../api";
import { useSession, Waiting, Brand, Connection, message } from "./shared";
import { Effects, Invite, Settings, TimerControls, PopEditor } from "./controls";
import { Arrival, useEffects } from "./arrival";
import { Constellation } from "./constellation";
import { useProximities, Nearby, Compare } from "./proximities";

type Panel = "settings" | "invite" | "effects" | "write" | "nearby" | "compare" | Pop;
export function Projection({ id }: { id: string }) {
  const path = "workshops/" + encodeURIComponent(id);
  const { session, offline, failure, reload, offset } = useSession<HostSession>(path, "host:" + id);
  const [selected, select] = useState(new Set<string>());
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<Panel>();
  const [fullscreen, expand] = useState(!!document.fullscreenElement);
  const [showAll, setShowAll] = useState(false);
  const effects = useEffects();
  const [undo, setUndo] = useState<string>();
  const active = useMemo(
    () => session?.pops.flatMap((p, index) => (p.deleted ? [] : [{ ...p, ordinal: index + 1 }])) ?? [],
    [session?.pops],
  );
  const ids = active.filter((p) => selected.has(p.id)).map((p) => p.id);
  const near = useProximities(id, session, active, setError);
  const projection = near.projection;
  const byId = useMemo(() => new Map(active.map((p) => [p.id, p])), [active]);
  const selection = Array.from(selected).flatMap((id) => byId.get(id) ?? []);
  useEffect(() => {
    if ((panel === "nearby" && ids.length !== 1) || (panel === "compare" && ids.length < 2))
      setPanel(undefined);
  }, [ids.length, panel]);
  const detail = active.filter((p) => selected.has(p.id) && p.detail).length;
  const command = useCallback(
    async (cmd: Command) => {
      try {
        setError("");
        await api(path + "/commands", "POST", cmd);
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
    [path, reload],
  );
  function open(next?: Panel) {
    if (next === "invite") reload();
    setError("");
    setPanel(next);
  }
  function close() {
    open();
  }
  function level(value: boolean) {
    if (ids.length) void command({ type: "read", ids, detail: value });
  }
  function all() {
    select(new Set(active.map((p) => p.id)));
  }
  async function share(enabled: boolean, replace?: string) {
    setError("");
    try {
      await api(path + "/share", "POST", { enabled, replace });
    } catch (e) {
      setError(message(e));
    } finally {
      reload();
    }
  }
  async function screen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setError("Plein écran indisponible sur ce navigateur.");
    }
  }
  useEffect(() => {
    const on = () => expand(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  useEffect(() => {
    if (session) document.title = session.title + " · Collect";
  }, [session?.title]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        panel ||
        near.dialog ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key === "Escape") {
        select(new Set());
        setError("");
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        all();
        return;
      }
      if (
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        ids.length &&
        ["m", "d"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        level(e.key.toLowerCase() === "d");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!session) return <Waiting error={failure} retry={reload} />;
  const isOpen = session.status === "open",
    removed = session.pops.filter((p) => p.deleted);
  const restorable = removed.find((p) => p.id === undo) ?? removed.at(-1);
  const first = active.find((p) => p.id === ids[0]);
  const props = { session, command, close, error };
  const question = session.question;
  const state = { ready: "Prêt à ouvrir", open: "Collecte ouverte", closed: "Collecte clôturée" }[
    session.status
  ];
  const launch = () => void command({ type: "status", open: true });
  return (
    <main className="collect-host live-theme" style={variables(session.theme)}>
      <header className="host-bar">
        <a
          className="host-icon"
          href="/#ateliers"
          aria-label="Retour aux ateliers"
          title="Retour aux ateliers"
        >
          <ArrowLeft />
        </a>
        <Brand client={session.client} title={session.title} />
        <div className="host-tools">
          <button
            className="host-icon"
            aria-label={effects.options.enabled ? "Couper le son" : "Activer le son"}
            title={effects.options.enabled ? "Couper le son" : "Activer le son"}
            onClick={() => effects.enable(!effects.options.enabled)}
          >
            {effects.options.enabled ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            className="host-icon"
            title="Apparition des pops"
            aria-label="Apparition des pops"
            onClick={() => open("effects")}
          >
            <SlidersHorizontal />
          </button>
          <button
            className="host-icon"
            title="Réglages de l’atelier"
            aria-label="Réglages de l’atelier"
            onClick={() => open("settings")}
          >
            <Settings2 />
          </button>
          {document.fullscreenEnabled && (
            <button
              className="host-icon fullscreen"
              title="Plein écran"
              aria-label="Plein écran"
              onClick={screen}
            >
              {fullscreen ? <Minimize /> : <Maximize />}
            </button>
          )}
          <button
            className="live-btn invite"
            aria-label="Inviter les participants"
            disabled={!isOpen && !session.sharing}
            onClick={() => open("invite")}
          >
            <QrCode />
            <span>{session.sharing ? "QR code" : "Inviter"}</span>
          </button>
        </div>
      </header>
      <div className="host-meta">
        <h1>
          {active.length} pop{active.length === 1 ? "" : "s"}
        </h1>
        <span className="people">
          <UsersRound />
          {session.participants}
        </span>
        {question && (
          <button
            className={"host-question" + (showAll ? " show" : "")}
            onClick={() => setShowAll(!showAll)}
            title={question}
          >
            <span>{question}</span>
            {question.length > 60 && <ChevronDown />}
          </button>
        )}
        {session.minutes > 0 && <TimerControls session={session} command={command} offset={offset} />}
        {near.controls}
      </div>
      <Connection offline={offline} />
      <div className="live-stage" aria-label={projection ? "Proximités" : "Constellation"}>
        {active.length ? (
          <Constellation
            animate={effects.options.animate}
            theme={session.theme}
            pops={projection?.pops ?? active}
            projection={projection}
            inspect={near.inspect}
            selected={selected}
            select={select}
            command={async (cmd) => {
              if (projection && cmd.type === "position") {
                near.move(cmd.id, cmd.x, cmd.y);
                return true;
              }
              return command(cmd);
            }}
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
            {!isOpen ? (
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
        <Arrival pops={session.pops} options={effects.options} offline={offline} />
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
            <button aria-pressed={!detail} onClick={() => level(false)}>
              <WholeWord />
              Mot-clé
            </button>
            <button aria-pressed={detail === ids.length} onClick={() => level(true)}>
              <List />
              Détail
            </button>
            {ids.length === 1 && projection && (
              <button onClick={() => open("nearby")}>
                <Orbit />
                Idées proches
              </button>
            )}
            {ids.length >= 2 && (
              <button onClick={() => open("compare")}>
                <SquareSplitHorizontal />
                Comparer
              </button>
            )}
            {ids.length === 1 && first && (
              <button onClick={() => open(first)}>
                <Pencil />
                Modifier
              </button>
            )}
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
            <span className="status-live" data-live={isOpen}>
              {state}
            </span>
            {isOpen && (
              <button aria-label="Ajouter un pop" onClick={() => open("write")}>
                <Plus />
                Ajouter un pop
              </button>
            )}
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
            <button
              className="footer-end"
              onClick={() => {
                if (!isOpen) launch();
                else if (
                  confirm(
                    "Clôturer la collecte ? Les contributions restent disponibles et vous pourrez rouvrir l’atelier.",
                  )
                )
                  void command({ type: "status", open: false });
              }}
            >
              {isOpen ? (
                <>
                  <CircleStop />
                  Clôturer
                </>
              ) : (
                <>
                  <LockKeyholeOpen />
                  {session.status === "ready" ? "Ouvrir" : "Rouvrir"}
                </>
              )}
            </button>
          </>
        )}
      </footer>
      {near.dialog}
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
      {panel === "settings" && <Settings {...props} />}
      {panel === "effects" && <Effects {...effects} close={close} />}
      {(panel === "write" || typeof panel === "object") && (
        <PopEditor {...props} pop={typeof panel === "object" ? panel : undefined} />
      )}
    </main>
  );
}
