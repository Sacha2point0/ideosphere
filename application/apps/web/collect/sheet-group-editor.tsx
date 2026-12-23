import { useEffect, useState } from "react";
import type { GroupSheet, TopicSet } from "../../../packages/contracts/sheet";
import { api } from "../api";
import { Dialog, message } from "./shared";
import { Topics } from "./sheet-topics";
export type GroupChange =
  | {
      action: "save";
      index?: number;
      title: string;
      description: string;
      selection?: { set: string; keys: string[] };
    }
  | { action: "remove"; index: number }
  | { action: "restore" };
export function GroupEditor({
  index,
  group,
  initial,
  source,
  path,
  close,
  save,
  busy,
  error,
}: {
  index?: number;
  group?: GroupSheet;
  initial: string;
  source: string;
  path: string;
  close: () => void;
  save: (c: GroupChange) => void;
  busy: boolean;
  error: string;
}) {
  const [sets, setSets] = useState<TopicSet[]>(),
    [loadError, fail] = useState("");
  const [title, rename] = useState(initial),
    [description, describe] = useState(group?.description ?? "");
  const [choice, choose] = useState(group?.set ?? ""),
    [keys, toggle] = useState(group?.topics?.map((t) => t.key) ?? []);
  const [changed, mark] = useState(false);
  const [custom, customize] = useState(!!initial);
  useEffect(() => {
    const abort = new AbortController();
    api<TopicSet[]>(path + "/topics", "GET", undefined, abort.signal)
      .then((data) => {
        setSets(data);
        if (!group?.topics?.length)
          choose(data.find((s) => s.id === source)?.id ?? data.find((s) => s.source === source)?.id ?? "");
        else if (!group.set)
          choose(
            data.find((s) => s.source === source && keys.every((k) => s.items.some((t) => t.key === k)))
              ?.id ?? "",
          );
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(message(e));
      });
    return () => abort.abort();
  }, [path]);
  const current = sets?.find((s) => s.id === choice);
  function select(next: string[]) {
    next = next.filter((k) => current?.items.some((t) => t.key === k));
    mark(true);
    toggle(next);
    if (!custom)
      rename(
        current?.items
          .filter((t) => next.includes(t.key))
          .map((t) => t.name)
          .join(" · ")
          .slice(0, 240) ?? "",
      );
  }
  return (
    <Dialog
      wide
      title={index === undefined ? "Ajouter un groupe" : "Modifier le groupe " + (index + 1)}
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="group-form">
        <label>
          Sujet du groupe
          <input
            maxLength={240}
            placeholder="Ex. Améliorer nos réunions"
            autoFocus
            value={title}
            onChange={(e) => {
              rename(e.target.value);
              customize(!!e.target.value);
            }}
          />
        </label>
        <label>
          Description ou consigne
          <textarea
            rows={3}
            maxLength={2000}
            placeholder="Que doit produire ce groupe ?"
            value={description}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        {loadError && <p role="alert">{loadError}</p>}
        {sets && (
          <label>
            Éléments à affecter
            <select
              value={choice}
              onChange={(e) => {
                choose(e.target.value);
                select([]);
              }}
            >
              <option value="">Sujet libre</option>
              {choice && !current && (
                <option value={choice} disabled>
                  Source précédente
                </option>
              )}
              {sets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {sets && !sets.length && (
          <p>Les thèmes et les résultats des votes précédents apparaîtront ici une fois disponibles.</p>
        )}
        {!changed && group?.topics?.length && !current ? <Topics topics={group.topics} /> : null}
        {current && (
          <div className="group-choices">
            {current.items.map((t) => (
              <label key={t.key}>
                <input
                  type="checkbox"
                  checked={keys.includes(t.key)}
                  onChange={() =>
                    select(keys.includes(t.key) ? keys.filter((k) => k !== t.key) : [...keys, t.key])
                  }
                />
                <span>
                  {t.name !== t.title && <small>{t.title}</small>}
                  {t.name}
                </span>
                {t.rank && (
                  <strong>
                    #{t.rank} · {t.result}
                  </strong>
                )}
              </label>
            ))}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button className="subtle" disabled={busy} onClick={close}>
            Annuler
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              save({
                action: "save",
                index,
                title,
                description,
                selection: changed ? { set: choice, keys } : undefined,
              })
            }
          >
            Enregistrer
          </button>
        </footer>
      </div>
    </Dialog>
  );
}
