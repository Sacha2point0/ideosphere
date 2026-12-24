import { useEffect, useRef, useState } from "react";
import type { AgendaState, Plan, Activity } from "../../../packages/contracts/agenda";
import { api } from "../api";

export type Session = { id: string; initial: AgendaState; focus: string | null };
// Serialise edits, including edits made while an earlier revision is being saved.
// A stale revision must never replace a newer plan from another window.
export function useAgenda(session: Session | undefined, plan: Plan) {
  const [state, setState] = useState(session?.initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saved = useRef(session?.initial);
  const latest = useRef(plan);
  latest.current = plan;
  const writing = useRef<Promise<boolean> | undefined>(undefined);
  const path = "workshops/" + session?.id + "/agenda";
  function flush(): Promise<boolean> {
    if (!session) return Promise.resolve(true);
    if (writing.current)
      return writing.current.then((ok) => (ok && saved.current?.plan !== latest.current ? flush() : ok));
    if (saved.current?.plan === latest.current) {
      setError("");
      return Promise.resolve(true);
    }
    const persist = async () => {
      try {
        while (saved.current && saved.current.plan !== latest.current) {
          const data = latest.current;
          if (!data.title.trim()) throw Error("Indiquez le nom de l’atelier avant d’enregistrer.");
          const result = await api<AgendaState>(path, "PUT", {
            revision: saved.current.revision,
            plan: data,
          });
          saved.current = { ...result, plan: data };
          setState(saved.current);
          setError("");
        }
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      }
    };
    writing.current = persist().finally(() => {
      writing.current = undefined;
    });
    return writing.current;
  }
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => void flush(), 350);
    const leaving = (event: BeforeUnloadEvent) => {
      if (saved.current?.plan !== latest.current) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeunload", leaving);
    };
  }, [plan, session]);
  async function goTo(activity?: Activity) {
    if (busy || !session) return;
    setBusy(true);
    try {
      if (!(await flush())) return;
      if (!activity) {
        location.assign("/#ateliers");
        return;
      }
      if (activity.kind === "ice" || activity.kind === "vote" || activity.kind === "sheet") {
        location.assign("/?jouer=" + session.id + "&sequence=" + encodeURIComponent(activity.id));
        return;
      }
      const other = saved.current?.sessions.find((x) => x.status === "open" && x.activity !== activity.id);
      if (other) {
        const name = plan.items.find((x) => x.id === other.activity)?.title || "Collecte en cours";
        if (
          !confirm(
            "Clôturer « " +
              name +
              " » et ouvrir « " +
              activity.title +
              " » ? Les contributions sont conservées." +
              (other.shared
                ? " Les téléphones connectés passeront automatiquement à la nouvelle collecte."
                : ""),
          )
        )
          return;
      }
      const result = await api<{ id: string }>(path + "/open", "POST", {
        revision: saved.current!.revision,
        activity: activity.id,
        replace: other?.id,
      });
      location.assign("/?atelier=" + result.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { state, error, busy, goTo, flush, dirty: state?.plan !== plan };
}
