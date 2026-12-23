import { Redo2, Undo2 } from "lucide-react";

export type Direction = "undo" | "redo";

export function historyKey(e: KeyboardEvent): Direction | undefined {
  if (e.defaultPrevented || e.isComposing || e.altKey || !(e.metaKey || e.ctrlKey)) return;
  if (e.key.toLowerCase() === "z") return e.shiftKey ? "redo" : "undo";
  if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "y") return "redo";
}

export function HistoryButtons({
  undo,
  redo,
  move,
  topic,
}: {
  undo: boolean;
  redo: boolean;
  move: (direction: Direction) => void;
  topic?: string;
}) {
  return (
    <div
      className="theme-history-buttons"
      role="group"
      aria-label={topic ? "Versions du thème" : "Modifications en cours"}
    >
      {(["undo", "redo"] as const).map((direction) => {
        const back = direction === "undo";
        const label = back ? "Annuler" : "Rétablir";
        const Icon = back ? Undo2 : Redo2;
        return (
          <button
            key={direction}
            type="button"
            className={topic ? undefined : "subtle"}
            title={label + (topic ? " la modification enregistrée" : " la modification")}
            aria-label={label + (topic ? " · " + topic : " la modification")}
            disabled={back ? !undo : !redo}
            onClick={() => move(direction)}
          >
            <Icon aria-hidden="true" />
            {!topic && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
