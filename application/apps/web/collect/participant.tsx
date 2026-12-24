import { WeatherPhone } from "./weather";
import { SheetPhone } from "./sheets";
import { groupPaints } from "./tile-color";
import { Ballot } from "./ballot";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { followKeyboard } from "./writing-viewport";
import { tactileFlick } from "./tactile-flick";
import { LivePhone } from "./live-phone";
import { PhoneAudio } from "./phone-audio";
import { Mic, Pencil, ArrowRight, ArrowUp, Check, UserRound, RefreshCw } from "lucide-react";
import type { PublicSession } from "../../../packages/contracts/collect";
import { api } from "../api";
import { variables } from "../preview";
import {
  Brand,
  Clock,
  Connection,
  Waiting,
  message,
  newRequest,
  read,
  remember,
  useSession,
} from "./shared";

type Identity = { alias: string; token: string };
type Draft = { text: string; requestId: string; pending: boolean };
function fresh(): Draft {
  return { text: "", requestId: newRequest(), pending: false };
}
export function Participant({ code }: { code: string }) {
  const base = "participate/" + encodeURIComponent(code);
  const { session, offline, failure, offset, reload } = useSession<PublicSession>(base, "join:" + code);
  const prefix = "collect." + code + ".";
  const [identity, setIdentity] = useState<Identity | null>(() => read(prefix + "user", null));
  const drafts = useRef(new Map<string, Draft>());
  if (!session) return <Waiting error={failure} retry={reload} />;
  const params = new URLSearchParams(location.hash.slice(1));
  const pending = params.get("fiche");
  const number = Number(params.get("groupe"));
  if (
    pending &&
    params.has("attente") &&
    number > 0 &&
    number <= 60 &&
    Number.isInteger(number) &&
    (!session.sheet?.open ||
      (session.sheet.linkId !== pending && session.sheet.activity !== params.get("attente")))
  ) {
    return (
      <main className="guest-page live-theme" style={variables(session.theme)}>
        <div className="guest-inner">
          <Brand title="Approfondissement" />
          <Connection offline={offline} />
          <div className="guest-message" role="status">
            <h2>Groupe {String(number).padStart(2, "0")}</h2>
            <p>Gardez cet écran ouvert. Votre fiche apparaîtra dès que l’animateur ouvrira les fiches.</p>
            <a style={{ color: "inherit" }} href={location.pathname + location.search}>
              Rejoindre l’activité en cours
            </a>
          </div>
        </div>
      </main>
    );
  }
  return (
    <CollectionForm
      key={session.channel}
      {...{ base, prefix, identity, setIdentity, session, offline, offset, reload }}
      drafts={drafts.current}
    />
  );
}

function CollectionForm({
  base,
  prefix,
  identity,
  setIdentity,
  session,
  offline,
  offset,
  reload,
  drafts,
}: {
  base: string;
  prefix: string;
  identity: Identity | null;
  setIdentity: (value: Identity | null) => void;
  session: PublicSession;
  offline: boolean;
  offset: number;
  reload: () => void;
  drafts: Map<string, Draft>;
}) {
  const [voice, chooseVoice] = useState(false);
  const [voiceBusy, lockVoice] = useState(false);
  const audio = !!session.mobileAudio || !!session.mobileLive;
  const Recorder = session.mobileLive ? LivePhone : PhoneAudio;
  const text = session.mobileText !== false;
  const recording = audio && (!text || voice);
  const [alias, setAlias] = useState("");
  const draftKey = prefix + "draft" + (session.channel === "initial" ? "" : "." + session.channel);
  const [draft, setDraft] = useState<Draft>(() => drafts.get(draftKey) ?? read(draftKey, fresh()));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, confirm] = useState(false);
  const locked = useRef(false);
  const writing = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  const flick = useRef<ReturnType<typeof tactileFlick> | null>(null);
  useLayoutEffect(() => {
    if (!card.current || session.status !== "open") return;
    const motion = tactileFlick(card.current);
    flick.current = motion;
    return () => {
      motion.dispose();
      flick.current = null;
    };
  }, [identity, session.status, recording]);
  useLayoutEffect(() => {
    if (page.current && writing.current && session.status === "open")
      return followKeyboard(page.current, writing.current);
  }, [identity, session.status, recording]);
  useLayoutEffect(() => flick.current?.syncScroll(), [draft.text, identity, session.status, recording]);
  useEffect(() => {
    document.title = (session.title || "Participer") + " · Idéosphère";
  }, [session.title]);
  function store(d: Draft) {
    setDraft(d);
    if (d.text) drafts.set(draftKey, d);
    else drafts.delete(draftKey);
    remember(draftKey, d.text ? d : null);
  }
  async function join(e: FormEvent) {
    e.preventDefault();
    if (!alias.trim() || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const item = await api<Identity>(base + "/identity", "POST", { alias });
      remember(prefix + "user", item);
      setIdentity(item);
    } catch (e) {
      setError(message(e));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function send(gesture = false) {
    if (!identity || locked.current || !draft.text.trim() || session.status !== "open") return;
    locked.current = true;
    setBusy(true);
    setError("");
    confirm(false);
    store({ ...draft, pending: true });
    const motion = flick.current;
    try {
      await Promise.all([
        api(base + "/ideas", "POST", {
          text: draft.text,
          requestId: draft.requestId,
          token: identity.token,
          channel: session.channel,
        }),
        motion?.launch(gesture),
      ]);
      store(fresh());
      confirm(true);
      if (flick.current === motion) motion?.restore(true);
      requestAnimationFrame(() => writing.current?.focus({ preventScroll: true }));
    } catch (e) {
      if (flick.current === motion) motion?.restore(false);
      setError(message(e));
      if ((e as { status?: number }).status === 403) {
        remember(prefix + "user", null);
        setIdentity(null);
      }
      reload();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const open = session.status === "open",
    long = session.question.length > 130;
  const canSend = open && !busy && !!draft.text.trim();
  return (
    <main
      ref={page}
      className="guest-page live-theme"
      data-writing={
        identity && open && !session.weather && !session.poll && !session.sheet && !recording
          ? ""
          : undefined
      }
      data-voice={identity && recording ? "" : undefined}
      style={{
        ...variables(session.theme),
        ...(session.poll || session.sheet ? groupPaints(session.theme) : {}),
      }}
    >
      <div className="guest-inner">
        <div className="guest-top">
          <Brand title={session.title} />
          <Clock session={session} offset={offset} />
        </div>
        <Connection offline={offline} />
        {session.question &&
          (long ? (
            <details className="guest-question">
              <summary>{session.question.slice(0, 105)}…</summary>
              <p>{session.question}</p>
            </details>
          ) : (
            <h1 className="guest-question">{session.question}</h1>
          ))}
        {session.weather && open && identity && (
          <WeatherPhone
            base={base}
            token={identity.token}
            run={session.channel}
            reset={() => {
              remember(prefix + "user", null);
              setIdentity(null);
            }}
          />
        )}
        {session.sheet && open && identity && (
          <SheetPhone
            info={session.sheet}
            base={base}
            token={identity.token}
            revision={session.revision}
            reset={() => {
              remember(prefix + "user", null);
              setIdentity(null);
            }}
          />
        )}
        {session.poll && open && identity && (
          <Ballot
            key={session.poll.id}
            poll={session.poll}
            base={base}
            token={identity.token}
            reload={reload}
            reset={() => {
              remember(prefix + "user", null);
              setIdentity(null);
            }}
          />
        )}
        {!open && (
          <div className="guest-message" role="status">
            <h2>
              {session.weather
                ? "Météo terminée"
                : session.sheet
                  ? "Fiches fermées"
                  : session.poll
                    ? "Vote clôturé"
                    : session.status === "closed"
                      ? "Collecte terminée"
                      : "La collecte va commencer"}
            </h2>
            <p>
              {session.status === "closed"
                ? "Merci ! Gardez cet écran ouvert pour la suite de l’atelier."
                : "Gardez cet écran ouvert."}
            </p>
            {draft.text && <p>Votre texte reste sur cet appareil.</p>}
          </div>
        )}
        {!identity && open && (
          <form className="guest-form" onSubmit={join}>
            <label htmlFor="alias">Votre prénom ou pseudo</label>
            <input
              id="alias"
              autoComplete="off"
              maxLength={64}
              required
              placeholder="Ex. Camille"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
            />
            <p>
              {session.weather
                ? "Sur la carte projetée, votre prénom ou pseudo apparaît au survol de votre région."
                : session.sheet
                  ? "Vos contributions sont partagées avec le groupe choisi et le facilitateur."
                  : session.poll
                    ? "Votre nom ne sera pas affiché dans les résultats."
                    : "Ce nom accompagne vos idées quand le facilitateur en consulte la source."}
            </p>
            <button className="send-btn" disabled={!alias.trim() || busy}>
              Rejoindre l’atelier <ArrowRight />
            </button>
          </form>
        )}
        {identity && open && text && audio && (
          <div role="group" aria-label="Mode de contribution" className="guest-modes">
            <button
              aria-pressed={!recording}
              disabled={voiceBusy || busy}
              onClick={() => chooseVoice(false)}
            >
              {recording ? <Pencil /> : <Check />}Écrire
            </button>
            <button aria-pressed={recording} disabled={voiceBusy || busy} onClick={() => chooseVoice(true)}>
              {recording ? <Check /> : <Mic />}Enregistrer
            </button>
          </div>
        )}
        {identity && audio && (
          <Recorder
            base={base}
            token={identity.token}
            alias={identity.alias}
            channel={session.channel}
            visible={recording}
            open={open}
            lock={lockVoice}
          />
        )}
        {identity && !recording && text && (
          <form
            className="guest-form guest-compose"
            hidden={!open}
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <div className="line">
              <label htmlFor="guest-idea">Votre idée</label>
              <span className="guest-by">
                <UserRound />
                <span>{identity.alias}</span>
              </span>
            </div>
            <div className="flick-stage">
              <div
                ref={card}
                className="flick-card"
                onPointerDown={(e) => {
                  if (canSend && !draft.pending && !locked.current) flick.current?.press(e.nativeEvent);
                }}
                onPointerMove={(e) => flick.current?.drag(e.nativeEvent)}
                onPointerUp={(e) => {
                  if (flick.current?.release(e.pointerId)) void send(true);
                }}
                onPointerCancel={(e) => flick.current?.release(e.pointerId, true)}
                onLostPointerCapture={(e) => flick.current?.release(e.pointerId, true)}
              >
                <textarea
                  id="guest-idea"
                  ref={writing}
                  rows={4}
                  value={draft.text}
                  readOnly={busy || draft.pending}
                  placeholder="Et si on…"
                  required
                  maxLength={400}
                  onChange={(e) => {
                    confirm(false);
                    setError("");
                    store({ ...draft, text: e.target.value });
                  }}
                />
                <button
                  type="button"
                  className="swipe"
                  onMouseDown={(e) => e.preventDefault()}
                  aria-label="Lancer l’idée vers le haut"
                  disabled={!canSend || draft.pending}
                  onClick={(e) => {
                    if (e.detail === 0) void send();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      if (!e.repeat) void send();
                    }
                  }}
                >
                  <span>
                    <ArrowUp />
                  </span>
                  <span>Glissez la carte vers le haut</span>
                  <span>Lâchez pour envoyer</span>
                </button>
              </div>
            </div>
            <div className="guest-receipt" role="status">
              <span>
                {busy ? (
                  "Envoi…"
                ) : draft.pending ? (
                  "En attente de confirmation"
                ) : confirmed ? (
                  <>
                    <Check /> Pop envoyé
                  </>
                ) : null}
              </span>
              <span>{draft.text.length} / 400</span>
            </div>
            <button
              type="submit"
              className="send-btn"
              disabled={!canSend}
              onMouseDown={(e) => e.preventDefault()}
            >
              {draft.pending ? (
                <>
                  <RefreshCw /> {busy ? "Envoi en cours" : "Réessayer l’envoi"}
                </>
              ) : (
                <>
                  Envoyer <ArrowUp />
                </>
              )}
            </button>
            {draft.pending && !busy && (
              <button
                type="button"
                className="edit-pending"
                onClick={() => {
                  if (
                    window.confirm(
                      "Si l’envoi précédent a abouti, modifier le texte créera un autre pop. Continuer ?",
                    )
                  ) {
                    store({ ...fresh(), text: draft.text });
                    setError("");
                  }
                }}
              >
                Reprendre le texte
              </button>
            )}
          </form>
        )}
        {error && (
          <p className="guest-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
