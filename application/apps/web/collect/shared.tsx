import { useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { io } from "socket.io-client";
import { Clock3, X, WifiOff } from "lucide-react";
import {
  remaining,
  timeLabel,
  type PublicSession,
  type Fields,
} from "../../../packages/contracts/collect";
import { api } from "../api";
import { Atom } from "../preview";

export function message(e: unknown) {
  return e instanceof Error ? e.message : "Opération impossible. Réessayez.";
}
export function newRequest() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function remember(key: string, data: unknown) {
  try {
    if (data === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
export function useSession<T extends Pick<PublicSession, "revision" | "channel" | "now">>(
  path: string,
  room: string,
) {
  const [session, set] = useState<T>();
  const [failure, setFailure] = useState("");
  const [offline, setOffline] = useState(false);
  const [offset, setOffset] = useState(0);
  const refresh = useRef(() => {});
  useEffect(() => {
    let active = true,
      busy = false,
      again = false,
      connected = false;
    const fetchSnapshot = async () => {
      if (!active) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        const data = await api<T>(path);
        if (!active) return;
        set((current) =>
          current && current.channel === data.channel && current.revision > data.revision
            ? current
            : data,
        );
        setOffset(data.now - Date.now());
        setFailure("");
        setOffline(false);
      } catch (error) {
        if (active) {
          setFailure(message(error));
          setOffline(true);
        }
      } finally {
        busy = false;
        if (again && active) {
          again = false;
          void fetchSnapshot();
        }
      }
    };
    refresh.current = () => void fetchSnapshot();
    const socket = io({
      transports: ["websocket"],
      auth: { room },
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
    });
    socket.on("connect", () => {
      connected = true;
    });
    socket.on("refresh", refresh.current);
    const lost = () => {
      connected = false;
      if (active) setOffline(true);
    };
    socket.on("disconnect", lost);
    socket.on("connect_error", lost);
    const resume = () => {
      if (!document.hidden) {
        if (!socket.connected) socket.connect();
        refresh.current();
      }
    };
    window.addEventListener("online", resume);
    window.addEventListener("offline", lost);
    document.addEventListener("visibilitychange", resume);
    const interval = setInterval(() => {
      if (!document.hidden && !connected) refresh.current();
    }, 3000);
    const resync = setInterval(() => {
      if (!document.hidden && connected) refresh.current();
    }, 30000);
    refresh.current();
    return () => {
      active = false;
      clearInterval(interval);
      clearInterval(resync);
      socket.removeAllListeners();
      socket.close();
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", lost);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [room, path]);
  const reload = useCallback(() => refresh.current(), []);
  return { session, offline, failure, reload, offset };
}
export function Clock({
  session,
  offset,
}: {
  session: Pick<PublicSession, "timer" | "minutes">;
  offset: number;
}) {
  const [, render] = useState(0);
  useEffect(() => {
    if (!session.timer.until) return;
    const id = setInterval(() => render((x) => x + 1), 250);
    return () => clearInterval(id);
  }, [session.timer.until]);
  if (!session.minutes) return null;
  const left = remaining(session.timer, Date.now() + offset);
  return (
    <span className={"collect-clock" + (left <= 60000 ? " urgent" : "")}>
      <Clock3 />
      {timeLabel(left)}
    </span>
  );
}
export function Connection({ offline }: { offline: boolean }) {
  return offline ? (
    <div className="network-note" role="status">
      <WifiOff />
      Connexion interrompue. Reconnexion en cours…
    </div>
  ) : null;
}
export function Waiting({ error, retry }: { error: string; retry: () => void }) {
  return (
    <main className="loading">
      <p role="status">{error || "Ouverture de l’atelier…"}</p>
      {error && (
        <button className="primary" onClick={retry}>
          Réessayer
        </button>
      )}
    </main>
  );
}
export function Brand({ title }: { title: string }) {
  return (
    <div className="collect-brand">
      <Atom />
      <div>
        <strong>{title}</strong>
      </div>
    </div>
  );
}
export function Dialog({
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
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={"collect-dialog" + (wide ? " roomy" : "")}
      aria-label={title}
      ref={ref}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      <div className="line">
        <h2>{title}</h2>
        <button className="square" onClick={close} aria-label="Fermer">
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function SetupFields({
  fields,
  onChange,
  showSequenceSettings = false,
}: {
  fields: Fields;
  onChange: (value: Fields) => void;
  showSequenceSettings?: boolean;
}) {
  const set = (v: Partial<Fields>) => onChange({ ...fields, ...v });
  return (
    <div className="setup-fields">
      <label htmlFor="title">Nom de l’atelier</label>
      <input
        id="title"
        placeholder="Ex. Réinventer nos réunions"
        maxLength={100}
        required
        value={fields.title}
        onChange={(e) => set({ title: e.target.value })}
      />
      {showSequenceSettings && (
        <>
          <label htmlFor="question">
            Question aux participants <span>Facultatif</span>
          </label>
          <textarea
            id="question"
            maxLength={500}
            placeholder="Qu’aimerions-nous changer dans nos réunions ?"
            value={fields.question}
            onChange={(e) => set({ question: e.target.value })}
          />
        </>
      )}
      <details className="workshop-context">
        <summary>
          Contexte pour l’IA <span>{fields.context?.trim() ? "Renseigné" : "Facultatif"}</span>
        </summary>
        <label htmlFor="workshop-context">Objectifs, secteur ou vocabulaire métier</label>
        <textarea
          id="workshop-context"
          maxLength={3000}
          rows={4}
          value={fields.context ?? ""}
          onChange={(e) => set({ context: e.target.value })}
          placeholder="Notre équipe organise des chantiers. Ici, « réception » désigne la livraison des travaux."
        />
        <small>
          Ce contexte guide les synthèses et les reformulations. Il reste masqué sur les téléphones.
        </small>
      </details>
      {showSequenceSettings && (
        <div className="line duration">
          <label htmlFor="minutes">
            <Clock3 /> Minuteur
          </label>
          <div className="duration-value">
            <button
              type="button"
              className="duration-toggle"
              aria-label="Activer le minuteur"
              role="switch"
              aria-checked={fields.minutes > 0}
              onClick={() => set({ minutes: fields.minutes ? 0 : 10 })}
            >
              <span className="switch" />
            </button>
            {fields.minutes > 0 ? (
              <>
                <input
                  id="minutes"
                  type="number"
                  defaultValue={fields.minutes}
                  min={1}
                  max={240}
                  required
                  onChange={(e) => {
                    if (e.target.valueAsNumber >= 1) set({ minutes: e.target.valueAsNumber });
                  }}
                />
                <span>min</span>
              </>
            ) : (
              <span>Sans limite</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
