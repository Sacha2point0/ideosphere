import { useLayoutEffect, useRef, type RefObject } from "react";
import { Pencil, UserRound, X } from "lucide-react";
import type { Pop } from "../../../packages/contracts/collect";
import "./pop-bubble.css";

export type Preview = { id: string; back: boolean; swap: boolean; touch: boolean; leaving?: boolean };

function noise(letter: number, seed: number) {
  const n = Math.sin(letter * 12.9898 + seed * 78.233) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}

// Draw the moving letters over the unchanged text. Neither the layout nor
// the pointer target should follow the animation, even on a packed board.
export function MovingLetters({ word, number }: { word: string; number: number }) {
  const overlay = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const layer = overlay.current!,
      label = layer.parentElement!;
    if (label.offsetHeight > parseFloat(getComputedStyle(label).lineHeight) * 1.5) return;
    const glyphs = Array.from(layer.querySelectorAll("i"));
    const total = glyphs.reduce((sum, g) => sum + g.getBoundingClientRect().width, 0);
    const spacing = (label.getBoundingClientRect().width - total) / Math.max(1, glyphs.length - 1);
    label.classList.add("scattered");
    glyphs.forEach((letter, j) => {
      if (j < glyphs.length - 1) letter.style.marginRight = spacing + "px";
      const y = noise(j + 1, number) * 0.112,
        angle = noise(j + 2, number + 4) * 6;
      const frame = (k: number) => "translateY(" + y * k + "em) rotate(" + angle * k + "deg)";
      letter.animate(
        [
          { transform: "none" },
          { transform: frame(1.13), offset: 0.36 },
          { transform: frame(0.46), offset: 0.68 },
          { transform: frame(0.67) },
        ],
        {
          delay: Math.min(155, j * 14),
          duration: 458,
          fill: "forwards",
          easing: "cubic-bezier(.22,.72,.28,1)",
        },
      );
    });
    return () => {
      label.classList.remove("scattered");
    };
  }, [word, number]);
  const text = word.normalize("NFC");
  const glyphs =
    typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter("fr").segment(text), (part) => part.segment)
      : Array.from(text);
  return (
    <span aria-hidden="true" ref={overlay} className="moving-letters">
      {glyphs.map((segment, index) => (
        <i key={index} data-glyph={segment} />
      ))}
    </span>
  );
}

function TurnIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 8V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M5 16v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3M5 9c-2 .7-3 1.7-3 3 0 2 4.5 3.5 10 3.5S22 14 22 12c0-1.3-1-2.3-3-3M8.8 12.4l3.4 3.1-3.4 3" />
    </svg>
  );
}

type Props = {
  tip: RefObject<HTMLElement | null>;
  preview: Preview;
  pop: Pop;
  number: number;
  stay: () => void;
  leave: () => void;
  close: () => void;
  edit: () => void;
  turn: () => void;
};
export function PopBubble({ tip, preview, pop, number, stay, leave, close, edit, turn }: Props) {
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    tip.current
      ?.querySelector<HTMLButtonElement>(".pop-face:not([inert]) .source-toggle")
      ?.focus({ preventScroll: true });
  }, [preview.back, tip]);
  function face(back: boolean) {
    const active = preview.back === back;
    return (
      <section
        className={"pop-face " + (back ? "pop-reverse" : "pop-front")}
        inert={!active}
        aria-hidden={!active}
      >
        <div className="pop-meta">
          <svg viewBox="0 0 32 26" fill="currentColor" aria-hidden="true">
            <path d="M1 24V14Q1 3 13 1V6Q7 7 7 13h7v11ZM18 24V14Q18 3 30 1V6Q24 7 24 13h7v11Z" />
          </svg>
          <span>
            {back
              ? pop.recording
                ? "Source audio"
                : "Source écrite"
              : "Pop " + String(number).padStart(3, "0")}
          </span>
          <button type="button" onClick={edit} aria-label="Modifier" title="Modifier le pop">
            <Pencil />
          </button>
          <button type="button" onClick={close} aria-label="Fermer la bulle" title="Fermer la bulle">
            <X />
          </button>
        </div>
        <div
          className="bubble-copy"
          id={back ? "bubble-source" : "bubble-idea"}
          tabIndex={active ? 0 : -1}
        >
          {back ? <p>{pop.source}</p> : <div>{pop.text}</div>}
        </div>
        <div className="pop-actions">
          {back && (
            <small id="bubble-author">
              <UserRound />
              <span>
                {pop.author} ·{" "}
                {pop.recording?.seconds != null
                  ? "Lot à " +
                    Math.floor(pop.recording.seconds / 60) +
                    ":" +
                    String(pop.recording.seconds % 60).padStart(2, "0")
                  : new Date(pop.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
              </span>
            </small>
          )}
          <button
            type="button"
            className="source-toggle"
            title={back ? "Revenir au pop" : "Voir la source et l’auteur"}
            onClick={() => {
              refocus.current = true;
              turn();
            }}
          >
            <TurnIcon />
            {back ? "Retour" : "Source"}
          </button>
        </div>
        <svg className="pop-pointer" viewBox="0 0 32 19" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0 L15.6 17 Q16 17.5 16.4 17 L32 0" />
        </svg>
      </section>
    );
  }
  return (
    <aside
      ref={tip}
      id="pop-bubble"
      className="pop-dialog"
      role="group"
      aria-label={(preview.back ? "Source du pop " : "Pop ") + number + " · " + pop.keyword}
      data-anchor={pop.id}
      data-touch={preview.touch}
      data-swap={preview.swap}
      data-back={preview.back}
      data-leaving={!!preview.leaving}
      data-even={number % 2 === 0}
      onPointerEnter={stay}
      onPointerLeave={(e) => {
        if (e.pointerType !== "touch") leave();
      }}
      onFocus={stay}
      onBlur={leave}
    >
      <div className="pop-pivot">
        {face(false)}
        {face(true)}
      </div>
    </aside>
  );
}
