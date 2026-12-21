import { useState, useLayoutEffect, useRef, type CSSProperties } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Maximize,
  LayoutGrid,
  Minimize,
  Monitor,
  Quote,
  RotateCw,
  Smartphone,
} from "lucide-react";
import { groupColors, groupPaint, tones } from "../../packages/contracts/palette";
import { type Theme } from "../../packages/contracts";

export function Atom() {
  return (
    <svg viewBox="0 0 54 54" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
      {[-27, 33, 93].map((angle) => (
        <ellipse key={angle} cx="27" cy="27" rx="25" ry="10" transform={"rotate(" + angle + " 27 27)"} />
      ))}
      <circle cx="27" cy="27" r="3" fill="currentColor" />
    </svg>
  );
}
const question = "Comment mieux travailler ensemble ?";
const samples = [
  ["Écoute", "Laisser chacun finir son idée avant de répondre.", "Mika"],
  ["Partage", "Mettre nos méthodes de travail en commun.", "Alex"],
  ["Entraide", "Réserver une heure par semaine pour aider une autre équipe.", "Lou"],
  ["Énergie", "Placer les sujets difficiles le matin.", "Malo"],
  ["Rituels", "Commencer le lundi par un tour des priorités.", "Alix"],
  ["Tempo", "Prévoir une pause entre deux réunions.", "Camille"],
  ["Confiance", "Donner à chacun la liberté de choisir sa façon de travailler.", "Lou"],
  ["Sens", "Rappeler le but de chaque projet avant de commencer.", "Charlie"],
  ["Autonomie", "Préciser les décisions que chacun peut prendre seul.", "Alix"],
  ["Lien", "Inviter un collègue d’un autre métier à déjeuner.", "Mika"],
  ["Clarté", "Écrire la décision prise à la fin de chaque réunion.", "Camille"],
  ["Essais", "Tester les idées à petite échelle pendant une semaine.", "Malo"],
  ["Temps", "Se réserver une matinée sans réunion.", "Alex"],
  ["Curiosité", "Aller une fois par mois découvrir le métier d’un collègue.", "Charlie"],
  ["Audace", "Oser proposer une piste même si elle reste à préciser.", "Lou"],
  ["Feedback", "Se dire plus souvent ce qui fonctionne bien.", "Camille"],
  ["Créativité", "Donner cinq minutes à chacun pour imaginer une solution.", "Alix"],
  ["Coopération", "Organiser des binômes entre services.", "Mika"],
  ["Joie", "Fêter les petites victoires du quotidien.", "Alex"],
  ["Équilibre", "Garder une vraie pause le midi.", "Lou"],
] as const;
const fontNames = {
  anton: "Anton",
  dm: "'DM Sans Variable'",
  manrope: "'Manrope Variable'",
  fraunces: "'Fraunces Variable'",
};
export function variables(theme: Theme): CSSProperties {
  return {
    "--board": theme.background,
    "--word": theme.words,
    "--hi": theme.highlight,
    "--paper": theme.ink,
    "--display": fontNames[theme.heading],
    "--weight": theme.heading === "anton" ? 400 : 800,
    "--reading": fontNames[theme.body],
  } as CSSProperties;
}

// Measure after fonts load. Changing a font must never clip or merge a keyword.
function Cloud({
  theme,
  active,
  pick,
}: {
  theme: Theme;
  active: number;
  pick: (index: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shades = tones(theme);
  useLayoutEffect(() => {
    const node = box.current!;
    let alive = true;
    const fit = () => {
      if (!alive || !node.clientWidth) return;
      const lines = Array.from(node.children) as HTMLDivElement[];
      node.style.fontSize = "100px";
      const longest = Math.max(...lines.map((line) => line.getBoundingClientRect().width));
      const size = Math.min(
        (100 * (node.clientWidth - 2)) / longest,
        node.clientHeight / (lines.length * 1.21),
      );
      node.style.fontSize = Math.max(1, size) + "px";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    void document.fonts
      .load((theme.heading === "anton" ? "400" : "800") + " 32px " + fontNames[theme.heading])
      .then(fit)
      .catch(fit);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [theme.heading]);
  return (
    <div className="cloud" ref={box} aria-label="Pops d’exemple">
      {[0, 4, 8, 12, 16].map((start) => (
        <div key={start}>
          {samples.slice(start, start + 4).map(([keyword], i) => (
            <button
              key={keyword}
              style={{ "--shade": shades[(start + i) % shades.length] } as CSSProperties}
              aria-pressed={active === start + i}
              onClick={() => pick(start + i)}
              onFocus={() => pick(start + i)}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") pick(start + i);
              }}
            >
              {keyword}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function Projection({ theme, name }: { theme: Theme; name: string }) {
  const [active, setActive] = useState(6);
  const [back, setBack] = useState(false);
  const current = samples[active]!;
  return (
    <div className="projection">
      <div className="board-head">
        <div className="board-name">
          <Atom />
          <b>{name}</b>
        </div>
        <span>Constellation · {samples.length} pops</span>
      </div>
      <Cloud
        theme={theme}
        active={active}
        pick={(index) => {
          if (index !== active) {
            setActive(index);
            setBack(false);
          }
        }}
      />
      <div className="quote" key={active + String(back)}>
        <div>
          <strong>
            <Quote size={14} fill="currentColor" />{" "}
            {back
              ? "Source écrite · " + current[2]
              : "Pop " + String(active + 1).padStart(2, "0") + " · " + current[0]}
          </strong>
          <p>{back ? "« " + current[1] + " »" : current[1]}</p>
        </div>
        <button
          type="button"
          className="flip"
          onClick={() => setBack(!back)}
          aria-label={back ? "Revoir le pop" : "Voir la source et l’auteur"}
          title={back ? "Revoir le pop" : "Voir la source et l’auteur"}
        >
          <RotateCw />
        </button>
      </div>
    </div>
  );
}
function Participant({ name }: { name: string }) {
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <div className="participant">
      <div className="board-name">
        <Atom />
        <b>{name}</b>
      </div>
      {sent ? (
        <div className="success">
          <Check size={32} />
          <h3>Pop d’essai</h3>
          <p>{text}</p>
          <button
            onClick={() => {
              setSent(false);
              setText("");
            }}
          >
            Essayer une autre idée <ArrowRight />
          </button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) setSent(true);
          }}
        >
          <h3>{question}</h3>
          <label htmlFor="idea">Votre idée</label>
          <textarea
            id="idea"
            maxLength={240}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Et si on…"
          />
          <small>{text.length} / 240</small>
          <button disabled={!text.trim()}>
            Tester mon pop <ArrowUpRight />
          </button>
        </form>
      )}
    </div>
  );
}
export type View = "groups" | "cloud" | "phone";
const bentoSamples = [
  ["Écoute", "Dialogue", "Partage"],
  ["Tempo", "Pauses"],
  ["Entraide", "Soutien", "Lien"],
  ["Rituels", "Réunions"],
  ["Clarté", "Sens", "Décision"],
  ["Élan", "Joie"],
  ["Audace", "Essais", "Créativité"],
  ["Énergie", "Repos"],
  ["Autonomie", "Choix"],
  ["Coopération", "Équipe"],
  ["Confiance", "Respect"],
];
function GroupPreview({
  theme,
  name,
  index,
  pick,
}: {
  theme: Theme;
  name: string;
  index: number;
  pick: (i: number) => void;
}) {
  return (
    <div className="projection bento-preview">
      <div className="board-head">
        <div className="board-name">
          <Atom />
          <b>{name}</b>
        </div>
        <span>11 groupes · 26 pops</span>
      </div>
      <div className="sample-tiles" data-condensed={theme.heading === "anton"}>
        {groupColors(theme).map((fill, i) => {
          const { ink } = groupPaint(theme, fill);
          const words = bentoSamples[i]!;
          return (
            <button
              key={i}
              style={{ background: fill, color: ink, gridArea: String.fromCharCode(97 + i) }}
              onClick={() => pick(i)}
              aria-pressed={i === index}
              aria-label={"Modifier la couleur du groupe " + (i + 1)}
            >
              <span>
                <b>{String(i + 1).padStart(2, "0")}</b>
                <small>{words.length} pops</small>
              </span>
              <strong>
                {words.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </strong>
            </button>
          );
        })}
      </div>
    </div>
  );
}
export function Preview({
  theme,
  name,
  view,
  show,
  index,
  pick,
}: {
  theme: Theme;
  name: string;
  view: View;
  show: (v: View) => void;
  index: number;
  pick: (i: number) => void;
}) {
  const phone = view === "phone";

  const [wide, setWide] = useState(false);
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!wide) return;
    const panel = section.current!;
    const before = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setWide(false);
      if (event.key !== "Tab") return;
      const elements = panel.querySelectorAll<HTMLElement>("button:enabled,textarea");
      const first = elements[0],
        last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      before?.focus();
    };
  }, [wide]);
  return (
    <section
      ref={section}
      className={"preview" + (wide ? " wide" : "")}
      role={wide ? "dialog" : undefined}
      aria-modal={wide || undefined}
      aria-label="Aperçu de l’atelier"
    >
      <div className="preview-tools">
        <h2>Aperçu</h2>
        <div className="view-switch">
          <button
            aria-pressed={view === "cloud"}
            onClick={() => show("cloud")}
            aria-label="Nuage de mots"
          >
            <Monitor /> <span>Nuage</span>
          </button>
          <button aria-pressed={view === "groups"} onClick={() => show("groups")} aria-label="Groupes">
            <LayoutGrid /> <span>Groupes</span>
          </button>
          <button aria-pressed={phone} onClick={() => show("phone")} aria-label="Mobile">
            <Smartphone /> <span>Mobile</span>
          </button>
        </div>
        <button
          className="square"
          onClick={() => setWide(!wide)}
          aria-label={wide ? "Fermer l’aperçu" : "Agrandir l’aperçu"}
        >
          {wide ? <Minimize /> : <Maximize />}
        </button>
      </div>
      <div className={"stage" + (phone ? " phone" : "")} style={variables(theme)}>
        {phone ? (
          <Participant name={name} />
        ) : view === "cloud" ? (
          <Projection theme={theme} name={name} />
        ) : (
          <GroupPreview
            theme={theme}
            name={name}
            index={index}
            pick={(i) => {
              pick(i);
              if (wide) setWide(false);
              requestAnimationFrame(() => document.getElementById("hex-swatch")?.focus());
            }}
          />
        )}
      </div>
      <p className="caption">
        {phone
          ? "Simulation sur mobile. Aucun pop n’est envoyé."
          : view === "groups"
            ? "Choisissez un groupe dans l’aperçu pour modifier sa couleur."
            : "Survolez ou touchez un mot pour lire le pop. Les exemples sont fictifs."}
      </p>
    </section>
  );
}
