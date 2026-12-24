import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChartNoAxesColumn, Layers, List, Network, LayoutGrid, EyeOff } from "lucide-react";
import { pollCards, ranking, type Round, type PollCard } from "../../../packages/contracts/poll";
import { CardIcon, PollDeck } from "./poll-deck";
import { MajorityChart } from "./majority-chart";
import { tileColor } from "./tile-color";
import { PopSounds } from "./sounds";
import { read } from "./shared";
import "./vote-results.css";

function Booth({ count }: { count: number }) {
  const initial = useRef(count);
  const last = useRef(count);
  const effects = read("collect.effects", { enabled: true, volume: 60, tone: "bubble", animate: true });
  useEffect(() => {
    const delta = count - last.current;
    last.current = count;
    if (!effects.enabled || !delta || document.hidden) return;
    try {
      if (PopSounds.prepare().state === "running") {
        for (let i = 0; i < Math.min(delta, 8); i++)
          PopSounds.play(effects.tone, {
            volume: effects.volume / 100,
            pitchMultiplier: 1 + 0.05 * ((count + i) % 5),
            delay: i * 0.08,
          });
      }
    } catch {
      /* La projection continue sans son. */
    }
  }, [count]);
  const cols = Math.max(5, Math.ceil(Math.sqrt(Math.min(count, 120) * 2)));
  const size = 196 / cols;
  return (
    <div className="vote-booth">
      <svg
        viewBox="0 0 420 340"
        role="img"
        aria-label="Isoloir et urne"
        fill="var(--paper)"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <ellipse cx="210" cy="324" rx="187" ry="9" opacity=".12" />
        <path
          d="M66 320V40H354V320M49 321H85M335 321H371"
          stroke="var(--paper)"
          fill="none"
          strokeWidth="9"
        />
        <path
          d="M82 42H338L348 243Q325 264 301 246Q278 264 255 246Q232 264 210 246Q188 264 165 246Q142 264 119 246Q95 264 72 243Z"
          fill="var(--word)"
        />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path
            key={i}
            d={`M${84 + i * 42} 47L${72 + i * 46} 243q9 9 23 10L${98 + i * 42} 47Z`}
            fill="var(--board)"
            opacity=".27"
          />
        ))}
        <path d="M45 39H375" stroke="var(--hi)" strokeWidth="12" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <path key={i} d={`M${84 + i * 42} 33v18`} stroke="var(--paper)" strokeWidth="7" />
        ))}
        <g transform="translate(210 100) rotate(-8)">
          <rect
            x="-40"
            y="-35"
            width="80"
            height="70"
            rx="15"
            fill="var(--hi)"
            stroke="var(--board)"
            strokeWidth="5"
          />
          <path d="M-19 0l13 13L20 -14" fill="none" stroke="var(--board)" strokeWidth="10" />
        </g>
        <path d="M156 85q-22 0-22-23q0 23-22 23q22 0 22 23q0-23 22-23M314 126q-20 0-20-20q0 20-20 20q20 0 20 20q0-20 20-20" />
        <rect x="101" y="188" width="218" height="134" rx="16" stroke="var(--board)" strokeWidth="6" />
        <rect x="109" y="195" width="202" height="118" rx="10" fill="var(--board)" />
        <rect
          x="88"
          y="164"
          width="244"
          height="38"
          rx="10"
          fill="var(--hi)"
          stroke="var(--board)"
          strokeWidth="6"
        />
        <path d="M154 182H266" stroke="var(--board)" strokeWidth="8" />
        {Array.from({ length: Math.min(count, 120) }, (_, i) => {
          const n = count - Math.min(count, 120) + i;
          const x = 112 + (i % cols) * size,
            y = 310 - (1 + Math.floor(i / cols)) * size * 0.74;
          return (
            <g key={n} transform={`translate(${x} ${y}) scale(${size / 40})`} style={tileColor(n + 1)}>
              <g
                className={n >= initial.current && effects.animate ? "vote-slip" : ""}
                style={{ animationDelay: Math.min(7, Math.max(0, n - last.current)) * 0.08 + "s" }}
              >
                <rect x="1" y="1" width="37" height="27" rx="4" fill="var(--tile-fill)" />
                <path d="M3 4L19.5 16L36 4" stroke="var(--tile-ink)" strokeWidth="2.5" fill="none" />
              </g>
            </g>
          );
        })}
      </svg>
      <div role="status" className="vote-count">
        <b key={count}>{count}</b>
        <span>
          bulletin{count > 1 ? "s" : ""} reçu{count > 1 ? "s" : ""}
        </span>
        <small>
          <EyeOff /> Résultats masqués
        </small>
      </div>
    </div>
  );
}

const views = [
  ["Cartes", Layers],
  ["Carte mentale", Network],
  ["Classique", List],
  ["Classement", ChartNoAxesColumn],
] as const;
type View = (typeof views)[number][0];
export function VoteResults({ round }: { round: Round }) {
  const [view, setView] = useState<View>("Cartes");
  const [focus, open] = useState<number>();

  if (round.scale && round.distributions)
    return <div className="vote-scene">
      <MajorityChart options={round.options} labels={round.scale} rows={round.distributions} count={round.count}/>
      <div className="vote-curtain" aria-hidden="true"><i/><i/></div>
    </div>;
  if (!round.scores)
    return (
      <div className="vote-scene">
        <Booth count={round.count} />
      </div>
    );
  const scores = round.scores;
  const list = ranking(round);
  const cards = pollCards(round.options);
  const peak = list[0]?.score || 1;
  const total = scores.reduce((a, b) => a + b, 0);
  function label(text: string, index?: number, title = false) {
    const value = index === undefined ? undefined : scores[index];
    return (
      <span
        className={title ? "result-title" : "result-idea"}
        style={{ "--priority": (value || 0) / peak } as CSSProperties}
      >
        <span>{text}</span>
        {value !== undefined && <b aria-label={value + " vote" + (value > 1 ? "s" : "")}>{value}</b>}
      </span>
    );
  }
  function content(card: PollCard) {
    return (
      <>
        <span className="result-cap">
          <CardIcon card={card} />
          {label(card.title, card.whole, true)}
        </span>
        {card.items.map(({ text, index }, i) => (
          <span className="result-line" key={i}>
            {label(text, index)}
          </span>
        ))}
      </>
    );
  }
  function node(card: PollCard) {
    return (
      <div key={card.group} style={tileColor(card.group)} className="result-node">
        {content(card)}
      </div>
    );
  }
  return (
    <div className="vote-scene">
      <div className="vote-toolbar">
        <span>
          {round.count} votant{round.count > 1 ? "s" : ""} · {total} point{total > 1 ? "s" : ""} attribué
          {total > 1 ? "s" : ""}
        </span>
        <div role="group" aria-label="Présentation des votes">
          {views.map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={name === view}
              onClick={() => {
                setView(name);
                open(undefined);
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
      </div>
      {view === "Classement" ? (
        list.map(({ option, rank, score, tied }) => (
          <div className="vote-result" key={option.group + "-" + option.idea}>
            <b>
              {rank}
              {tied && <small>ex æquo</small>}
            </b>
            <div>
              {option.parent && <span className="vote-parent">{option.parent}</span>}
              {option.title}
              <div className="vote-track">
                <div style={{ width: (100 * score) / peak + "%" }} />
              </div>
            </div>
            <strong>
              {score} pt{score > 1 ? "s" : ""}
            </strong>
          </div>
        ))
      ) : view === "Carte mentale" ? (
        <div className="result-map">
          <div>{cards.filter((_, i) => !(i % 2)).map(node)}</div>
          <strong>{round.title}</strong>
          <div>{cards.filter((_, i) => i % 2).map(node)}</div>
        </div>
      ) : view === "Classique" ? (
        <div className="result-list">{cards.map(node)}</div>
      ) : focus !== undefined ? (
        <div className="result-reader">
          <button onClick={() => open(undefined)}>
            <LayoutGrid />
            Toutes les cartes
          </button>
          <PollDeck
            projected
            cards={cards}
            start={focus}
            render={(card) => <div className="ballot-reading">{content(card)}</div>}
          />
        </div>
      ) : (
        <div className="result-cards">
          {cards.map((card, i) => (
            <button
              className="result-node"
              style={tileColor(card.group)}
              key={card.group}
              onClick={() => open(i)}
            >
              {content(card)}
            </button>
          ))}
        </div>
      )}
      <div className="vote-curtain" aria-hidden="true">
        <i />
        <i />
      </div>
    </div>
  );
}
