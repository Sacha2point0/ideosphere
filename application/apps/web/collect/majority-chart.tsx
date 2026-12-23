import { useState, useMemo } from "react";
import { majority, gradeColor } from "../../../packages/contracts/majority";
import type { Option } from "../../../packages/contracts/poll";
import { emblems } from "./emblems";
import { tileColor } from "./tile-color";
import "./majority-chart.css";

export function MajorityChart({
  options,
  labels,
  rows,
  count,
}: {
  options: Option[];
  labels: string[];
  rows: number[][];
  count: number;
}) {
  const [percent, showPercent] = useState(false);
  const results = useMemo(() => majority(rows), [rows]);
  const color = (i: number) => gradeColor(i, labels.length);
  const x = (i: number) => ((i + 0.5) * 100) / options.length;
  const y = (grade: number) => ((grade + 0.5) * 100) / labels.length;
  if (!count) return <p role="status">En attente du premier bulletin…</p>;
  return (
    <>
      <div className="majority-legend">
        <strong>
          {count} votant{count > 1 ? "s" : ""}
        </strong>
        {labels.map((label, i) => (
          <span key={i}>
            <i style={{ background: color(i) }} />
            {label}
          </span>
        ))}
        <button onClick={() => showPercent(!percent)}>{percent ? "En voix" : "En %"}</button>
      </div>
      <div
        className="majority-scroll"
        tabIndex={0}
        role="region"
        aria-label="Résultats du jugement majoritaire"
      >
        <div
          className="majority-chart"
          style={{
            minWidth: options.length * 204,
            gridTemplateColumns: "repeat(" + options.length + ",minmax(0,1fr))",
          }}
        >
          {options.map((option, i) => (
            <div className="majority-title" key={i} style={tileColor(option.group)}>
              <span>{emblems[option.symbol ?? 0]}</span>
              {option.parent && <small>{option.parent}</small>}
              {option.title}
            </div>
          ))}
          {rows.map((row, i) => (
            <div className="majority-stack" key={i}>
              {row.map((n, j) => {
                const pct =
                  ((100 * n) / count).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " %";
                const description = labels[j] + " · " + n + " voix · " + pct;
                return (
                  n > 0 && (
                    <div
                      key={j}
                      title={description}
                      aria-label={description}
                      role="img"
                      style={{ height: (100 * n) / count + "%", background: color(j) }}
                    >
                      <span>{percent ? pct : n}</span>
                    </div>
                  )
                );
              })}
            </div>
          ))}
          <div className="majority-line" style={{ height: "max(18vh," + labels.length * 35 + "px)" }}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {labels.map((_, j) => (
                <path
                  key={j}
                  d={"M0 " + y(j) + "h100"}
                  stroke="currentColor"
                  opacity=".22"
                  strokeDasharray="4 5"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              <polyline
                points={results.map(({ grade }, i) => x(i) + "," + y(grade!)).join(" ")}
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {results.map(({ grade }, i) => (
              <span
                key={i}
                style={{
                  left: x(i) + "%",
                  top: y(grade!) + "%",
                  background: color(grade!),
                  maxWidth: 96 / options.length + "%",
                }}
                title={labels[grade!]}
              >
                {labels[grade!]}
              </span>
            ))}
          </div>
          {results.map(({ rank, tied }, i) => (
            <strong key={i}>
              {rank}
              {rank === 1 ? "ᵉʳ" : "ᵉ"}
              {tied ? " ex æquo" : ""}
            </strong>
          ))}
        </div>
      </div>
      <details className="majority-table">
        <summary>Voir le détail des voix et des mentions majoritaires</summary>
        <p>
          La ligne relie les mentions médianes. Pour un nombre pair de votes, on retient la moins favorable
          des deux mentions centrales. En cas d’égalité, on retire une voix médiane à chaque proposition et
          on recommence jusqu’au départage.
        </p>
        <table>
          <thead>
            <tr>
              <th>Proposition</th>
              {labels.map((l) => (
                <th key={l}>{l}</th>
              ))}
              <th>Mention majoritaire</th>
            </tr>
          </thead>
          <tbody>
            {options.map((o, i) => (
              <tr key={i}>
                <th>{o.title}</th>
                {rows[i]!.map((n, j) => (
                  <td key={j}>
                    {n} ({((n * 100) / count).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %)
                  </td>
                ))}
                <td>{labels[results[i]!.grade!]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
