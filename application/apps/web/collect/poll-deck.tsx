import { shortcut } from "./shortcuts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { type PollCard } from "../../../packages/contracts/poll";
import { tileColor } from "./tile-color";
import { emblems } from "./emblems";

export function PollDeck({
  cards,
  start = 0,
  projected = false,
  render,
}: {
  cards: PollCard[];
  start?: number;
  projected?: boolean;
  render: (card: PollCard) => ReactNode;
}) {
  const [active, focus] = useState(start);
  const [shift, slide] = useState(0);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const skip = useRef(false);
  const count = cards.length;
  function step(by: number) {
    if (count < 2) return;
    focus((i) => (projected ? (i + by + count) % count : Math.max(0, Math.min(count - 1, i + by))));
  }
  useEffect(() => {
    if (!projected || count < 2) return;
    // The handheld controller sends ordinary arrows, often with focus outside the deck.
    function navigate(e: KeyboardEvent) {
      if (e.shiftKey || !shortcut(e) || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      step(e.key === "ArrowLeft" ? -1 : 1);
    }
    window.addEventListener("keydown", navigate, true);
    return () => window.removeEventListener("keydown", navigate, true);
  }, [projected, count]);
  return (
    <div
      className="ballot-deck"
      role="region"
      aria-label="Thèmes"
      aria-roledescription="carrousel"
      onKeyDown={(e) => {
        if (
          !projected &&
          !e.shiftKey &&
          shortcut(e.nativeEvent) &&
          (e.key === "ArrowLeft" || e.key === "ArrowRight")
        ) {
          e.preventDefault();
          step(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div
        className="ballot-stage"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          skip.current = false;
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const x = e.clientX - d.x,
            y = e.clientY - d.y;
          if (Math.abs(y) > 10 && Math.abs(y) > Math.abs(x) && !skip.current) {
            drag.current = null;
            return;
          }
          if (Math.abs(x) > 10 && Math.abs(x) > Math.abs(y)) {
            skip.current = true;
            if (e.isTrusted && !e.currentTarget.hasPointerCapture(e.pointerId))
              e.currentTarget.setPointerCapture(e.pointerId);
            slide(Math.max(-0.95, Math.min(0.95, x / e.currentTarget.clientWidth)));
          }
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const x = e.clientX - d.x;
          if (Math.abs(x) > 42 && Math.abs(x) > Math.abs(e.clientY - d.y)) {
            skip.current = true;
            step(x < 0 ? 1 : -1);
          }
          slide(0);
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
          slide(0);
        }}
        onClickCapture={(e) => {
          if (skip.current && e.detail) {
            e.preventDefault();
            e.stopPropagation();
            skip.current = false;
          }
        }}
      >
        {cards.map((card, i) => {
          if (Math.abs(i - active) > 1) return null;
          const pos = i - active + shift;
          return (
            <div
              key={card.group}
              className="ballot-slot"
              inert={i !== active}
              style={{
                ...tileColor(card.group),
                zIndex: i === active ? 2 : 1,
                transform: `translateX(${pos * 103}%) translateZ(${-Math.abs(pos) * 100}px) rotateY(${-pos * 16}deg)`,
                transition: shift ? "none" : undefined,
              }}
            >
              {render(card)}
            </div>
          );
        })}
      </div>
      {cards.length > 1 && (
        <div className="ballot-nav">
          <button aria-label="Thème précédent" disabled={!projected && !active} onClick={() => step(-1)}>
            <ArrowLeft />
          </button>
          <span aria-live="polite">
            Thème {active + 1} / {cards.length}
          </span>
          <button
            aria-label="Thème suivant"
            disabled={!projected && active === cards.length - 1}
            onClick={() => step(1)}
          >
            <ArrowRight />
          </button>
        </div>
      )}
    </div>
  );
}
export function CardIcon({ card }: { card: PollCard }) {
  return <span className="ballot-art">{emblems[card.symbol]}</span>;
}
