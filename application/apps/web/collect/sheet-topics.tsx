import { useState } from "react";
import { Check, ListOrdered } from "lucide-react";
import type { SheetTopic, TopicSet } from "../../../packages/contracts/sheet";
import { tileColor } from "./tile-color";

type Choice = { keys: string[]; title: string; custom?: boolean };
export type Distribution = { set: string; groups: Choice[] };
const name = (i: number) => "Groupe " + String(i + 1).padStart(2, "0");
export function ready(sets: TopicSet[], d: Distribution | undefined, n: number) {
  const set = sets.find((x) => x.id === d?.set);
  const keys = new Set(set?.items.map((t) => t.key));
  return (
    !!set &&
    d?.groups.length === n &&
    d.groups.every((g) => g.keys.length > 0 && g.title.trim() && g.keys.every((k) => keys.has(k)))
  );
}
export function Topics({ topics }: { topics?: SheetTopic[] }) {
  if (!topics?.length) return null;
  return (
    <div className="sh-evidence">
      {topics.map((t) => (
        <section key={t.key}>
          <strong>{t.title}</strong>
          {!!t.ideas.length && (
            <ul>
              {t.ideas.map((idea, j) => (
                <li key={j}>{idea}</li>
              ))}
            </ul>
          )}
          {!!t.pops.length && (
            <details>
              <summary>
                {t.pops.length} pop{t.pops.length > 1 ? "s" : ""} source{t.pops.length > 1 ? "s" : ""}
              </summary>
              {t.pops.map((text, j) => (
                <p key={j}>{text}</p>
              ))}
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
export function Assign({
  sets,
  n,
  vote,
  value,
  change,
  reload,
}: {
  sets: TopicSet[];
  n: number;
  vote: boolean;
  value?: Distribution;
  change: (v: Distribution) => void;
  reload: () => void;
}) {
  const [selected, pick] = useState(0);
  const index = Math.min(selected, n - 1);
  const set = sets.find((x) => x.id === value?.set) ?? sets[0];
  const [drafts, keep] = useState<Record<string, Choice[]>>({});
  if (!set?.items.length)
    return (
      <div className="sh-no-source">
        <h2>{vote ? "Aucun résultat disponible" : "Aucun thème disponible"}</h2>
        <p>
          {vote
            ? "Clôturez le vote et affichez les résultats d’un tour avec au moins un bulletin."
            : "Créez des thèmes dans la collecte choisie, puis revenez ici."}
        </p>
        <button className="sh-main" onClick={reload}>
          Actualiser
        </button>
      </div>
    );
  const blank = () => Array.from({ length: n }, (): Choice => ({ keys: [], title: "" }));
  const rows = value?.set === set.id && value.groups.length === n ? value.groups : blank();
  const current = rows[index]!;
  const lookup = new Map(set.items.map((t) => [t.key, t]));
  const title = (keys: string[]) =>
    keys
      .map((k) => lookup.get(k)?.name)
      .filter(Boolean)
      .join(" · ")
      .slice(0, 240);
  function patch(row: Choice) {
    change({ set: set!.id, groups: rows.map((r, j) => (j === index ? row : r)) });
  }
  function toggle(key: string) {
    const keys = current.keys.includes(key)
      ? current.keys.filter((k) => k !== key)
      : [...current.keys, key];
    patch({
      keys,
      title: current.custom && keys.length ? current.title : title(keys),
      custom: !!keys.length && current.custom,
    });
  }
  const done = rows.filter(
    (g) => g.keys.length && g.title.trim() && g.keys.every((k) => lookup.has(k)),
  ).length;
  return (
    <>
      <div className="sh-row sh-origin">
        {vote ? (
          <label>
            Résultats du vote{" "}
            <select
              aria-label="Tour de vote"
              value={set.id}
              onChange={(e) => {
                keep({ ...drafts, [set.id]: rows });
                change({ set: e.target.value, groups: drafts[e.target.value] ?? blank() });
              }}
            >
              {sets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>Thématiques · {set.label}</strong>
        )}
        <button
          className="sh-main"
          onClick={() => {
            const next = blank().map((empty, i) => {
              const t = set.items[i];
              return t ? { keys: [t.key], title: title([t.key]) } : empty;
            });
            change({ set: set.id, groups: next });
            pick(set.items.length < n ? set.items.length : 0);
          }}
        >
          <ListOrdered />
          {vote ? "Affecter les premières priorités" : "Répartir les thèmes"}
        </button>
      </div>
      <div className="sh-distribution">
        <div className="sh-roster">
          <h3>
            {done} / {n} groupes prêts
          </h3>
          {rows.map((r, j) => (
            <button key={j} style={tileColor(j + 1)} aria-pressed={j === index} onClick={() => pick(j)}>
              <b>{name(j)}</b>
              <span>
                {r.keys.some((k) => !lookup.has(k)) ? "Sélection à revoir" : r.title || "Choisir un sujet"}
              </span>
            </button>
          ))}
        </div>
        <div className="sh-options">
          <label>
            Sujet du groupe {index + 1}
            <input
              maxLength={240}
              placeholder="Sélectionnez un ou plusieurs éléments"
              value={current.title}
              onChange={(e) => patch({ ...current, title: e.target.value, custom: !!e.target.value })}
            />
          </label>
          <p>
            Un même sujet peut être attribué à plusieurs groupes. Les idées et les pops associés seront
            visibles sur leur fiche.
          </p>
          {set.items.map((t) => (
            <button key={t.key} aria-pressed={current.keys.includes(t.key)} onClick={() => toggle(t.key)}>
              <span>{current.keys.includes(t.key) && <Check />}</span>
              <div>
                {t.name !== t.title && <small>{t.title}</small>}
                {t.name}
              </div>
              {t.rank && (
                <b>
                  #{t.rank} · {t.result}
                </b>
              )}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
