import type { CSSProperties } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CheckCheck,
  Link2,
  Unlink,
  Split,
  MoveUpRight,
  SquareDashed,
  Plus,
  Layers,
} from "lucide-react";
import {
  groupName,
  isLink,
  membership,
  type Group,
  type Board,
  type BoardAction,
} from "../../../packages/contracts/groups";
import type { Pop } from "../../../packages/contracts/collect";
import { contrast, original, type Theme } from "../../../packages/contracts";
import { Dialog } from "./shared";
import type { Bento, Tile } from "./bento-layout";
import { placeSelection } from "./gestures";
import "./bento.css";

// Bright flat colours on plum. The cobalt tile uses a light foreground.
const paints = [
  ["#50E0A7"],
  ["#FFA34D"],
  ["#AF8AFF"],
  ["#3754CD", "#FFF9F2"],
  ["#FFDB50"],
  ["#FF7297"],
  ["#56CEFC"],
  ["#F48CE5"],
  ["#FF805E"],
  ["#42D8D5"],
  ["#8FA8FF"],
] as const;
export function clientPaints(theme: Theme): CSSProperties {
  if (
    (["ink", "background", "words", "highlight"] as const).every(
      (k) => theme[k].toUpperCase() === original[k],
    )
  )
    return {};
  const colors = [theme.highlight, theme.words, theme.ink];
  const vars: Record<string, string> = {
    "--bento-text": theme.background,
    "--bento-selected": theme.ink,
  };
  paints.forEach((_, i) => {
    const a = colors[i % 3]!,
      b = colors[(i + 1) % 3]!,
      t = Math.floor(i / 3) * 0.21;
    const mixed =
      "#" +
      [1, 3, 5]
        .map((k) =>
          Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - t) + parseInt(b.slice(k, k + 2), 16) * t)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    vars["--bento-" + i] = contrast(mixed, theme.background) >= 4.5 ? mixed : a;
  });
  return vars as CSSProperties;
}
export function tileColor(number: number, capsule = false) {
  const index = (number - 1) % paints.length;
  const [paint, ink = "#2B1533"] = paints[index]!;
  const fill = capsule ? "color-mix(in srgb, " + paint + " 60%, #FFF8EE)" : paint;
  return {
    "--tile-fill": "var(--bento-" + index + ", " + fill + ")",
    "--tile-ink": "var(--bento-text," + (capsule ? "#2B1533" : ink) + ")",
    "--tile-selected":
      "var(--bento-selected," + (!capsule && ink === "#FFF9F2" ? "#2B1533" : "#FFF9F2") + ")",
  } as CSSProperties;
}
function MiniGraph({ group }: { group: Group }) {
  const ids = group.ids.slice(0, 8);
  const points = ids.map((_, i) => {
    const a = (i / ids.length) * 2 * Math.PI - 0.85 * Math.PI;
    return { x: 18 + 14 * Math.cos(a), y: 13 + 9 * Math.sin(a) };
  });
  return (
    <svg className="mini-graph" viewBox="0 0 36 26" aria-hidden="true">
      {group.links.map(([a, b]) => {
        const from = points[ids.indexOf(a)],
          to = points[ids.indexOf(b)];
        return from && to ? (
          <line
            key={a + b}
            x1={from.x}
            x2={to.x}
            y1={from.y}
            y2={to.y}
            stroke="currentColor"
            strokeWidth="2"
          />
        ) : null;
      })}
      {points.map(({ x, y }, i) => (
        <circle key={i} cx={x} cy={y} r={3.4} fill="currentColor" />
      ))}
    </svg>
  );
}
function TileFrame({ tile, open, over }: { tile: Tile; open: (n: number) => void; over: boolean }) {
  const { group, x, y, w, h, bar, pad, capsule } = tile;
  return (
    <div
      data-tile={group.number}
      className={"bento-tile" + (over ? " drop-target" : "") + (capsule ? " capsule" : "")}
      style={{
        ...tileColor(group.number, capsule),
        left: x,
        top: y,
        width: w,
        height: h,
        borderRadius: capsule ? h / 2 : Math.min(21, Math.max(11, w * 0.059), h * 0.155),
      }}
    >
      <button
        type="button"
        className="bento-title"
        onClick={() => open(group.number)}
        aria-label={groupName(group.number) + " · " + group.ids.length + " pops"}
        style={{
          height: bar,
          paddingInline: Math.min(pad, 24),
          fontSize: Math.min(18, Math.max(12, Math.min(w / 16, bar * 0.46))),
        }}
      >
        {!capsule && w > 192 && <MiniGraph group={group} />}
        <strong>{groupName(group.number)}</strong>
        <span>
          {capsule ? "· " : ""}
          {group.ids.length}
          {w >= 146 ? " pops" : ""}
        </span>
        {w > 168 && <ArrowUpRight />}
      </button>
    </div>
  );
}
export function Tiles({
  layout,
  open,
  over,
}: {
  layout: Bento;
  open: (n: number) => void;
  over?: number;
}) {
  return (
    <>
      {layout.tiles.map((tile) => (
        <TileFrame key={tile.group.number} tile={tile} open={open} over={tile.group.number === over} />
      ))}
      {layout.looseCount > 0 && (
        <div className="loose-heading" style={{ top: layout.looseY - 32 }}>
          {layout.looseCount} {layout.looseCount === 1 ? "pop isolé" : "pops isolés"}
        </div>
      )}
    </>
  );
}
export type Apply = (change: BoardAction) => Promise<boolean>;
type Props = {
  board: Board;
  byId: Map<string, Pop & { ordinal: number }>;
  ids: string[];
  apply: Apply;
  close: () => void;
  error: string;
};
export function GroupDetail({
  board,
  byId,
  ids,
  apply,
  close,
  group,
  select,
  error,
  hasTheme,
  openTheme,
}: Props & {
  group: Group;
  select: (value: Set<string>) => void;
  hasTheme: boolean;
  openTheme: () => void;
}) {
  const outside = ids.filter((id) => !group.ids.includes(id));
  const code = (id: string) => String(byId.get(id)!.ordinal).padStart(3, "0");
  const name = (id: string) => byId.get(id)!.keyword;
  const move = (id: string, to: number, after: boolean) =>
    apply({ kind: "order", target: group.number, ids: [id], anchor: group.ids[to]!, after });
  return (
    <Dialog wide title={groupName(group.number)} close={close}>
      <div className="group-summary" style={tileColor(group.number)}>
        <MiniGraph group={group} />
        <strong>
          {group.ids.length} pops · {group.links.length} lien{group.links.length === 1 ? "" : "s"}
        </strong>
      </div>
      <button
        className="primary"
        onClick={() => {
          select(new Set(group.ids));
          close();
        }}
      >
        <CheckCheck />
        Sélectionner ce groupe
      </button>
      <button className="subtle group-theme" onClick={openTheme}>
        <Layers />
        {hasTheme ? "Voir le thème" : "Synthétiser ce groupe"}
      </button>
      <div className="member-list">
        {group.ids.map((id, i) => (
          <div className="group-member" key={id}>
            <small>{code(id)}</small>
            <div>
              <strong>{name(id)}</strong>
              <span>{byId.get(id)!.text}</span>
            </div>
            <button
              aria-label={"Monter le pop " + code(id)}
              disabled={!i}
              onClick={() => move(id, i - 1, false)}
            >
              <ArrowUp />
            </button>
            <button
              aria-label={"Descendre le pop " + code(id)}
              disabled={i === group.ids.length - 1}
              onClick={() => move(id, i + 1, true)}
            >
              <ArrowDown />
            </button>
            <button
              title="Sortir du groupe"
              aria-label={"Sortir le pop " + code(id) + " du groupe"}
              onClick={() => apply({ kind: "detach", ids: [id] })}
            >
              <MoveUpRight />
            </button>
          </div>
        ))}
      </div>
      <h3 className="link-heading">Liens</h3>
      {group.links.map(([a, b]) => (
        <div key={a + b} className="group-link">
          <span>
            <b>{code(a)}</b> {name(a)} <Link2 /> <b>{code(b)}</b> {name(b)}
            {board.repaired.some((link) => isLink(link, a, b)) && <small> · Lien rétabli</small>}
          </span>
          {outside.length > 0 && (
            <button
              title="Rattacher la sélection à ce lien"
              aria-label={"Rattacher la sélection au lien " + code(a) + " et " + code(b)}
              onClick={() => apply({ kind: "transfer", target: group.number, ids: outside, anchor: a })}
            >
              <Plus />
            </button>
          )}
          <button
            title="Supprimer le lien"
            aria-label={"Supprimer le lien " + code(a) + " et " + code(b)}
            onClick={() => apply({ kind: "unlink", ids: [a, b] })}
          >
            <Unlink />
          </button>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      <button
        className="subtle dissolve"
        onClick={() => apply({ kind: "dissolve", target: group.number })}
      >
        <Split />
        Dissoudre le groupe
      </button>
    </Dialog>
  );
}
export function MoveDialog({ board, ids, apply, close, error }: Props) {
  const grouped = membership(board.groups);
  const hasMembers = ids.some((id) => grouped.has(id));
  const destinations = board.groups.filter((g) => ids.some((id) => !g.ids.includes(id)));
  const names = [
    "En haut à gauche",
    "En haut",
    "En haut à droite",
    "À gauche",
    "Au centre",
    "À droite",
    "En bas à gauche",
    "En bas",
    "En bas à droite",
  ];
  return (
    <Dialog title={"Déplacer " + ids.length + " pop" + (ids.length > 1 ? "s" : "")} close={close}>
      <div className="move-list">
        {destinations.map((g) => (
          <button
            key={g.number}
            style={tileColor(g.number)}
            onClick={() => apply({ kind: "transfer", target: g.number, ids })}
          >
            <i />
            <strong>{groupName(g.number)}</strong>
            <span>{g.ids.length} pops</span>
            <ArrowUpRight />
          </button>
        ))}
        {hasMembers && (
          <button onClick={() => apply({ kind: "detach", ids })}>
            <SquareDashed />
            Sortir du groupe
          </button>
        )}
      </div>
      {!hasMembers && (
        <>
          <p>Choisissez une zone du plateau pour déplacer la sélection.</p>
          <div className="move-grid">
            {names.map((label, i) => (
              <button
                key={label}
                aria-label={label}
                title={label}
                onClick={() => {
                  const root = document.querySelector<HTMLElement>(".word-surface");
                  if (root)
                    void apply({
                      kind: "move",
                      positions: placeSelection(
                        root,
                        ids,
                        (i % 3) * 0.4 + 0.1,
                        Math.floor(i / 3) * 0.4 + 0.1,
                      ),
                    });
                }}
              >
                {i === 4 ? (
                  <span />
                ) : (
                  <ArrowUp
                    style={{
                      transform: "rotate(" + [-45, 0, 45, -90, 0, 90, -135, 180, 135][i] + "deg)",
                    }}
                  />
                )}
              </button>
            ))}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}
