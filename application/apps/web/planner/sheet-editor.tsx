import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Save } from "lucide-react";
import { activity, type Activity } from "../../../packages/contracts/agenda";
type Template = { template: string; fields: string[]; hints: string[] };
const storage = "ideosphere.sheet.templates.v1";
function load(): Template[] {
  try {
    return JSON.parse(localStorage.getItem(storage) ?? "[]");
  } catch {
    return [];
  }
}
export function SheetEditor({
  a,
  patch,
  locked,
}: {
  a: Activity;
  patch: (p: Partial<Activity>) => void;
  locked: boolean;
}) {
  const [models, set] = useState(load),
    [message, say] = useState("");
  const defaults = activity("sheet", "default");
  const presets: Template[] = [
    { template: "Fiche action", fields: defaults.fields, hints: defaults.hints ?? [] },
    {
      template: "Fiche projet",
      fields: ["Objectif", "Public concerné", "Étapes", "Ressources", "Critères de réussite"],
      hints: [],
    },
    {
      template: "Résolution de problème",
      fields: ["Problème", "Causes", "Solutions possibles", "Prochaine étape"],
      hints: [],
    },
  ];
  const choices = [...models, ...presets];
  const template = a.template ?? "Fiche action",
    hints = a.fields.map((_, i) => a.hints?.[i] ?? "");
  const fields = a.fields.map((title, i) => ({ title, hint: hints[i]! }));
  function update(next: typeof fields) {
    patch({ fields: next.map((t) => t.title), hints: next.map((t) => t.hint) });
  }
  function save() {
    const next = [
      ...models.filter((t) => t.template !== template.trim()),
      { template: template.trim(), fields: a.fields, hints },
    ];
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      set(next);
      say("Modèle enregistré sur cet appareil.");
    } catch {
      say("Stockage indisponible sur cet appareil.");
    }
  }
  return (
    <>
      <label>
        Modèle de fiche
        <select
          aria-label="Charger un modèle"
          value=""
          onChange={(e) => {
            const t = choices[Number(e.target.value)];
            if (t) patch({ template: t.template, fields: [...t.fields], hints: [...t.hints] });
          }}
        >
          <option value="" disabled>
            {template || "Choisir un modèle"} · {a.fields.length} champs
          </option>
          {!!models.length && (
            <optgroup label="Mes modèles">
              {models.map((t, i) => (
                <option key={i} value={i}>
                  {t.template}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Modèles proposés">
            {presets.map((t, i) => (
              <option key={i} value={i + models.length}>
                {t.template}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      {locked && (
        <p className="hint">
          Les réponses suivent les champs de même nom. Rétablir un ancien champ restaure ses réponses.
          Changer les champs renouvelle les QR et demande aux participants de rejoindre leur groupe.
        </p>
      )}
      <label>
        Nom du modèle
        <input maxLength={120} value={template} onChange={(e) => patch({ template: e.target.value })} />
      </label>
      {(!a.source || locked) && (
        <details>
          <summary>Sujets des groupes</summary>
          {Array.from({ length: a.groups }, (_, i) => (
            <label key={i}>
              Groupe {i + 1}
              <input
                maxLength={240}
                placeholder="Sujet facultatif"
                value={a.subjects?.[i] ?? ""}
                onChange={(e) =>
                  patch({
                    subjects: Array.from({ length: a.groups }, (_, j) =>
                      j === i ? e.target.value : (a.subjects?.[j] ?? ""),
                    ),
                  })
                }
              />
            </label>
          ))}
        </details>
      )}
      {fields.map((t, i) => (
        <div key={i}>
          <div className="flex">
            <b>Champ {i + 1}</b>
            <span>
              {[-1, 1].map((by) => (
                <button
                  key={by}
                  disabled={locked || !fields[i + by]}
                  title={by === 1 ? "Descendre" : "Monter"}
                  onClick={() => {
                    fields.splice(i + by, 0, ...fields.splice(i, 1));
                    update(fields);
                  }}
                >
                  {by === 1 ? <ArrowDown /> : <ArrowUp />}
                </button>
              ))}
              <button
                title="Retirer ce champ"
                disabled={locked || fields.length < 2}
                onClick={() => update(fields.filter((_, k) => k !== i))}
              >
                <Trash2 />
              </button>
            </span>
          </div>
          <input
            aria-label={"Champ " + (i + 1)}
            disabled={locked}
            maxLength={240}
            value={t.title}
            placeholder="Intitulé"
            onChange={(e) => {
              t.title = e.target.value;
              update(fields);
            }}
          />
          <input
            aria-label={"Consigne " + (i + 1)}
            maxLength={500}
            placeholder="Consigne facultative"
            value={t.hint}
            onChange={(e) => {
              t.hint = e.target.value;
              update(fields);
            }}
          />
        </div>
      ))}
      {!locked && (
        <button
          className="link"
          disabled={fields.length >= 50}
          onClick={() => update([...fields, { title: "", hint: "" }])}
        >
          <Plus />
          Ajouter un champ
        </button>
      )}
      <button
        className="link"
        disabled={!template.trim() || fields.some((t) => !t.title.trim())}
        onClick={save}
      >
        <Save />
        {models.some((t) => t.template === template.trim())
          ? "Mettre à jour le modèle"
          : "Enregistrer le modèle"}
      </button>
      {message && <p role="status">{message}</p>}
    </>
  );
}
