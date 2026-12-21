import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { tactileFlick } from "./tactile-flick";
import { ArrowRight, ArrowUp, Check, UserRound, RefreshCw } from "lucide-react";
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
  const [alias, setAlias] = useState("");
  const [draft, setDraft] = useState<Draft>(() => read(prefix + "draft", fresh()));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, confirm] = useState(false);
  const locked = useRef(false);
  const writing = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  const flick = useRef<ReturnType<typeof tactileFlick> | null>(null);
  useLayoutEffect(() => {
    if (!card.current || session?.status !== "open") return;
    const motion = tactileFlick(card.current);
    flick.current = motion;
    return () => {
      motion.dispose();
      flick.current = null;
    };
  }, [identity, session?.status]);
  // On mobile the keyboard can shrink only the visual viewport, leaving
  // dvh unchanged. Keep both the grip and the submit button within reach.
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const root = page.current;
    const editor = writing.current;
    if (!viewport || !root || !editor || session?.status !== "open") return;
    let frame = 0;
    function fit() {
      if (!viewport || !root || !editor || viewport.scale !== 1) return;
      const keyboard = innerHeight - viewport.height > 100;
      root.toggleAttribute("data-keyboard", keyboard);
      root.style.setProperty("--usable-height", viewport.height + "px");
      cancelAnimationFrame(frame);
      if (keyboard && document.activeElement === editor) {
        frame = requestAnimationFrame(() => {
          const form = editor.form;
          if (!form) return;
          const rect = form.getBoundingClientRect();
          const delta = Math.min(rect.top - 4, rect.bottom - viewport.height + 8) - viewport.offsetTop;
          if (delta > 0) window.scrollBy(0, delta);
        });
      }
    }
    fit();
    viewport.addEventListener("resize", fit);
    editor.addEventListener("focus", fit);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", fit);
      editor.removeEventListener("focus", fit);
      root.removeAttribute("data-keyboard");
      root.style.removeProperty("--usable-height");
    };
  }, [identity, session?.status]);
  useLayoutEffect(() => flick.current?.syncScroll(), [draft.text, identity, session?.status]);
  useEffect(() => {
    document.title = (session?.title || "Participer") + " · Idéosphère";
  }, [session?.title]);
  function store(d: Draft) {
    setDraft(d);
    remember(prefix + "draft", d.text ? d : null);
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
    if (!identity || locked.current || !draft.text.trim() || session?.status !== "open") return;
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
  if (!session) return <Waiting error={failure} retry={reload} />;
  const open = session.status === "open",
    long = session.question.length > 130;
  const canSend = open && !busy && !!draft.text.trim();
  return (
    <main
      ref={page}
      className="guest-page live-theme"
      data-writing={identity && open ? "" : undefined}
      style={variables(session.theme)}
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
        {!open && (
          <div className="guest-message" role="status">
            <h2>{session.status === "closed" ? "Collecte terminée" : "La collecte va commencer"}</h2>
            <p>
              {session.status === "closed"
                ? "Merci pour votre participation."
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
            <p>Ce nom accompagne vos idées quand le facilitateur en consulte la source.</p>
            <button className="send-btn" disabled={!alias.trim() || busy}>
              Rejoindre l’atelier <ArrowRight />
            </button>
          </form>
        )}
        {identity && (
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
