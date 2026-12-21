import { useState, useRef, useEffect } from "react";
import { ChevronDown, RotateCcw } from "lucide-react";
import {
  colors,
  fonts,
  lowContrast,
  original,
  type Color,
  type Theme,
  type Charter,
} from "../../packages/contracts";
import { groupColors, groupPaint } from "../../packages/contracts/palette";
import type { View } from "./preview";
const presets: [string, Theme][] = [
  ["Idéosphère", original],
  [
    "Océan",
    {
      background: "#092F48",
      words: "#8AD6FF",
      highlight: "#FFE66E",
      ink: "#F6FDFF",
      heading: "manrope",
      body: "dm",
    },
  ],
  [
    "Argile",
    {
      background: "#FFF1DB",
      words: "#973A17",
      highlight: "#185643",
      ink: "#381A19",
      heading: "fraunces",
      body: "manrope",
    },
  ],
];
type Field = Color | "swatch";
export function Appearance({
  draft,
  patch,
  flag,
  show,
  view,
  index,
  pick,
}: {
  draft: Charter;
  patch: (theme: Theme) => void;
  flag: (bad: boolean) => void;
  show: (v: View) => void;
  view: View;
  index: number;
  pick: (index: number) => void;
}) {
  const { theme } = draft;
  const [values, setValues] = useState<Partial<Record<Field, string>>>({});
  // A different tile can also be selected directly in the preview.
  const previousIndex = useRef(index);
  useEffect(() => {
    if (previousIndex.current !== index) {
      previousIndex.current = index;
      resetSwatch();
    }
  }, [index]);
  const invalid = (Object.keys(values) as Field[]).filter((key) => !/^#[0-9A-F]{6}$/.test(values[key]!));
  const contrast = lowContrast(theme);
  const palette = groupColors(theme);
  function changeValues(next: Partial<Record<Field, string>>) {
    setValues(next);
    flag(Object.values(next).some((v) => !/^#[0-9A-F]{6}$/.test(v)));
  }
  function resetSwatch() {
    const { swatch, ...others } = values;
    changeValues(others);
  }
  function choose(i: number) {
    pick(i);
    show("groups");
  }
  function paint(key: Field, v: string) {
    const clean = "#" + v.replace(/^#/, "").toUpperCase();
    const valid = /^#[0-9A-F]{6}$/.test(clean);
    changeValues({ ...values, [key]: valid ? clean : v });
    if (!valid) return;
    if (key === "swatch") {
      show("groups");
      const groups = palette.slice();
      groups[index] = clean;
      patch({ ...theme, groups });
    } else patch({ ...theme, [key]: clean });
  }
  function preset(t: Theme) {
    changeValues({});
    patch(t);
  }
  function resetPalette() {
    const { groups, ...auto } = theme;
    resetSwatch();
    patch(auto);
    show("groups");
  }
  function colorField(key: Field, color: string, label: string) {
    return (
      <div className="color-field">
        <input
          type="color"
          aria-label={"Choisir la couleur · " + label}
          value={color}
          onChange={(e) => paint(key, e.target.value)}
        />
        <input
          id={"hex-" + key}
          aria-label={label}
          spellCheck={false}
          autoComplete="off"
          maxLength={7}
          aria-invalid={invalid.includes(key)}
          value={values[key] ?? color}
          onFocus={(e) => e.target.select()}
          onChange={(e) => paint(key, e.target.value)}
        />
      </div>
    );
  }
  return (
    <section className="editor" aria-label="Éditer la charte">
      <div className="group">
        <div className="line">
          <h2>Couleurs de base</h2>
          <button
            className="subtle"
            onClick={() => preset(original)}
            title="Rétablir les couleurs et les polices d’Idéosphère"
          >
            <RotateCcw /> Rétablir
          </button>
        </div>
        <div className="color-grid">
          {(Object.keys(colors) as Color[]).map((key) => (
            <div key={key}>
              <label htmlFor={"hex-" + key}>{colors[key]}</label>
              {colorField(key, theme[key], colors[key])}
            </div>
          ))}
        </div>
        {invalid.some((k) => k !== "swatch") && (
          <p className="row-error">Utilisez six chiffres hexadécimaux, par exemple #E894FF.</p>
        )}
        {!!contrast.length && (
          <p className="row-error">
            Contraste insuffisant avec le fond pour{" "}
            {contrast.map((k) => colors[k].toLowerCase()).join(", ")}. Visez un rapport de 4,5 ou plus.
          </p>
        )}
      </div>
      <div className="group">
        <div className="line">
          <h2>Groupes et thèmes</h2>
          {theme.groups ? (
            <button
              className="subtle"
              onClick={resetPalette}
              title="Recalculer les 11 couleurs à partir des couleurs de base"
            >
              <RotateCcw />
              Mode auto
            </button>
          ) : (
            <span className="auto-label">Automatique</span>
          )}
        </div>
        <p className="editor-note">Chaque groupe garde sa couleur sur la carte du thème.</p>
        <div className="paint-row" role="group" aria-label="Palette des groupes">
          {palette.map((fill, i) => (
            <button
              key={i}
              style={{ background: fill, color: groupPaint(theme, fill).ink }}
              aria-pressed={i === index && view === "groups"}
              onClick={() => choose(i)}
              title={"Groupe " + (i + 1) + " · " + fill}
              aria-label={"Couleur du groupe " + (i + 1)}
            >
              {String(i + 1).padStart(2, "0")}
            </button>
          ))}
        </div>
        <div className="type-row group-edit">
          <label htmlFor="hex-swatch">Groupe {String(index + 1).padStart(2, "0")}</label>
          {colorField("swatch", palette[index]!, "Couleur du groupe sélectionné")}
        </div>
        {invalid.includes("swatch") && (
          <p className="row-error">Utilisez six chiffres hexadécimaux, par exemple #50E0A7.</p>
        )}
        <p className="editor-note">
          {theme.groups
            ? "Palette personnalisée. Le texte s’adapte à chaque couleur."
            : "Modifiez une couleur pour personnaliser la palette."}
        </p>
      </div>
      <div className="group">
        <h2>Typographies</h2>
        {(["heading", "body"] as const).map((key) => (
          <div className="type-row" key={key}>
            <label htmlFor={key}>{key === "heading" ? "Titres et mots-clés" : "Texte courant"}</label>
            <div className={"select font-" + theme[key]}>
              <select
                id={key}
                value={theme[key]}
                onChange={(event) => patch({ ...theme, [key]: event.target.value })}
              >
                {Object.entries(fonts)
                  .filter(([id]) => key !== "body" || id !== "anton")
                  .map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
              </select>
              <ChevronDown />
            </div>
          </div>
        ))}
      </div>
      <div className="group">
        <h2>Modèles de départ</h2>
        <div className="presets">
          {presets.map(([label, t]) => (
            <button
              key={label}
              aria-pressed={
                !theme.groups && Object.entries(t).every(([k, v]) => theme[k as keyof Theme] === v)
              }
              onClick={() => preset(t)}
            >
              <span className="palette">
                {[t.background, t.words, t.highlight].map((c) => (
                  <i key={c} style={{ background: c }} />
                ))}
              </span>
              {label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
