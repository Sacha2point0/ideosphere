import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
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
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const [distance, move] = useState(0);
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
  async function send() {
    if (!identity || locked.current || !draft.text.trim() || session?.status !== "open") return;
    locked.current = true;
    setBusy(true);
    setError("");
    confirm(false);
    store({ ...draft, pending: true });
    try {
      await api(base + "/ideas", "POST", {
        text: draft.text,
        requestId: draft.requestId,
        token: identity.token,
      });
      store(fresh());
      confirm(true);
      requestAnimationFrame(() => writing.current?.focus());
    } catch (e) {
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
  function drag(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || locked.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY };
  }
  function release(e: PointerEvent<HTMLButtonElement>) {
    if (!start.current) return;
    const fire = start.current.y - e.clientY > 63 && Math.abs(start.current.x - e.clientX) < 90;
    start.current = undefined;
    move(0);
    if (fire) void send();
  }
  if (!session) return <Waiting error={failure} retry={reload} />;
  const open = session.status === "open",
    long = session.question.length > 130;
  const canSend = open && !busy && !!draft.text.trim();
  return (
    <main className="guest-page live-theme" style={variables(session.theme)}>
      <div className="guest-inner">
        <div className="guest-top">
          <Brand client={session.client} title={session.title} />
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
            className="guest-form"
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
                {identity.alias}
              </span>
            </div>
            <textarea
              id="guest-idea"
              ref={writing}
              rows={5}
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
            <button type="submit" className="send-btn" disabled={!canSend}>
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
            {draft.pending && !busy ? (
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
            ) : (
              <button
                type="button"
                className="swipe"
                aria-label="Lancer l’idée vers le haut"
                disabled={!canSend}
                onPointerDown={drag}
                onPointerMove={(e) => {
                  if (start.current) move(Math.max(0, Math.min(86, start.current.y - e.clientY)));
                }}
                onPointerUp={release}
                onPointerCancel={() => {
                  move(0);
                  start.current = undefined;
                }}
                onClick={(e) => {
                  if (e.detail === 0) void send();
                }}
              >
                <span style={{ transform: "translateY(-" + distance + "px)" }}>
                  <ArrowUp />
                </span>
                Ou glissez cette flèche vers le haut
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
