import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, MapPin, Play, Square } from "lucide-react";
import {
  skies,
  type Sky,
  type Place,
  type Forecast,
  type WeatherView,
} from "../../../packages/contracts/weather";
import type { Activity, AgendaState } from "../../../packages/contracts/agenda";
import { api } from "../api";
import { Clock, Connection, message, useSession } from "./shared";
import { france } from "./france";
import "./weather.css";

export function WeatherIcon({ sky }: { sky: Sky }) {
  const id = useId(),
    sun = sky === "Soleil",
    dark = sky === "Orage",
    rain = sky === "Pluie";
  return (
    <svg className="wx-icon" width="100%" height="100%" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={sun ? "#fff99a" : dark ? "#bdc9ff" : "#fff"} />
          <stop offset="1" stopColor={sun ? "#ff9800" : dark ? "#5266ac" : "#a8dafa"} />
        </linearGradient>
      </defs>
      {sun ? (
        <g>
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              transform={"rotate(" + i * 30 + " 50 50)"}
              d="M50 7V14"
              stroke="#ffce39"
              strokeWidth="7"
              strokeLinecap="round"
            />
          ))}
          <circle cx="50" cy="50" r="28" fill={"url(#" + id + ")"} stroke="#ffcf36" strokeWidth="3" />
        </g>
      ) : sky === "Tornade" ? (
        <g transform="rotate(-9 50 50)" strokeLinecap="round" fill="none">
          {[78, 62, 47, 30, 15, 4].map((w, i) => (
            <path
              key={w}
              d={
                "M" + (50 - w / 2 + 6 * Math.sin(i)) + " " + (15 + i * 14) + "q" + w / 2 + " 6 " + w + " 0"
              }
              stroke={["#fff", "#e2f5ff", "#bde3ff", "#98c6ff", "#83a9e3", "#7794d8"][i]}
              strokeWidth={12 - i}
            />
          ))}
        </g>
      ) : (
        <g transform={rain || dark ? "translate(0 -11)" : ""}>
          <path fill={"url(#" + id + ")"} d="M25 76a20 20 0 0 1-3-40 27 27 0 0 1 51 3 19 19 0 1 1 2 37Z" />
          {rain &&
            [31, 51, 71].map((x) => (
              <path
                key={x}
                d={"M" + x + " 85l-6 13"}
                stroke="#39c8ff"
                strokeLinecap="round"
                strokeWidth="8"
              />
            ))}
          {dark && (
            <path d="M48 56h21L53 76h12L37 107l7-24H32Z" fill="#ffdc35" stroke="#ffe990" strokeWidth="2" />
          )}
        </g>
      )}
    </svg>
  );
}

type Answers = WeatherView["answers"];
const regionName = (key?: Place) => france.find((r) => r.id === key)?.name;
function France({
  answers = [],
  selected,
  choose,
  inspect,
}: {
  answers?: Answers;
  selected?: Place;
  choose?: (id: Place) => void;
  inspect?: (id?: Place) => void;
}) {
  const id = useId();
  return (
    <svg
      className="wx-france"
      viewBox="0 0 770 690"
      aria-label="Régions de France"
      onMouseLeave={() => inspect?.()}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.35" y2="1">
          <stop stopColor="#c3e89b" />
          <stop offset=".48" stopColor="#a4d986" />
          <stop offset="1" stopColor="#f1dd92" />
        </linearGradient>
        <radialGradient id={id + "hill"}>
          <stop stopColor="#537e60" />
          <stop offset="1" stopColor="#527759" stopOpacity="0" />
        </radialGradient>
        <clipPath id={id + "land"}>
          {france.map((r) => (
            <path key={r.id} d={r.d} />
          ))}
        </clipPath>
      </defs>
      <g pointerEvents="none" className="wx-land" clipPath={"url(#" + id + "land)"}>
        <rect width="770" height="690" fill={"url(#" + id + ")"} />
        {[
          [635, 405, 85, 155],
          [413, 409, 119, 107],
          [344, 574, 184, 49],
          [598, 221, 51, 115],
          [223, 244, 76, 45],
          [520, 322, 62, 51],
          [727, 584, 28, 63],
        ].map(([x, y, w, h]) => (
          <ellipse key={x} cx={x} cy={y} rx={w} ry={h} fill={"url(#" + id + "hill)"} opacity=".65" />
        ))}
      </g>
      {france.map((r) => {
        const local = answers.filter((a) => a.region === r.id),
          active = selected === r.id,
          overseas = r.id.startsWith("0");
        const groups = skies
          .map((sky) => ({ sky, n: local.filter((a) => a.sky === sky).length }))
          .filter((g) => g.n);
        const size = groups.length === 1 ? 68 : groups.length <= 3 ? 45 : 34;
        return (
          <g
            key={r.id}
            role="button"
            aria-label={r.name}
            aria-pressed={active}
            tabIndex={0}
            className="wx-zone"
            onMouseEnter={() => inspect?.(r.id)}
            onMouseLeave={() => inspect?.()}
            onFocus={() => inspect?.(r.id)}
            onBlur={() => inspect?.()}
            onClick={() => (choose ? choose(r.id) : inspect?.(r.id))}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                choose ? choose(r.id) : inspect?.(r.id);
              }
            }}
          >
            {overseas && (
              <rect
                x="3"
                y={r.y - 59}
                width="115"
                height="123"
                rx="13"
                fill="#082f6040"
                stroke="#ffffff55"
              />
            )}
            <path
              d={r.d}
              fill={active ? "#ffdf67" : "transparent"}
              stroke={active ? "#fff9c9" : "#f8ffed"}
              strokeWidth={active ? 4 : 1.55}
              strokeLinejoin="round"
            />
            <g transform={"translate(" + r.x + " " + r.y + ")"} pointerEvents="none">
              {!local.length && !overseas && <circle r="4" fill="#1e4652" stroke="white" strokeWidth="2" />}
              <text
                y={overseas ? 55 : local.length ? (groups.length > 3 ? 54 : 39) : 20}
                textAnchor="middle"
                fill={overseas ? "white" : "#173e43"}
                stroke={overseas ? "#154777" : "#f5ffe7"}
                strokeWidth="3"
                paintOrder="stroke"
              >
                {r.label}
              </text>
              {groups.map(({ sky, n }, i) => {
                const cols = groups.length <= 3 ? groups.length : 3;
                const rowCount = Math.min(cols, groups.length - Math.floor(i / cols) * cols);
                return (
                  <g
                    key={sky}
                    transform={
                      "translate(" +
                      ((i % cols) - rowCount / 2) * size +
                      " " +
                      ((Math.floor(i / cols) - (groups.length > 3 ? 1 : 0.5)) * size - 5) +
                      ")"
                    }
                  >
                    <g key={n} className="wx-pop">
                      <svg width={size} height={size} viewBox="0 0 100 100">
                        <WeatherIcon sky={sky} />
                      </svg>
                      {n > 1 && (
                        <g transform={"translate(" + (size - 6) + " 9)"}>
                          <circle r="13" fill="#10355c" stroke="white" strokeWidth="2" />
                          <text y="5" textAnchor="middle" fill="white">
                            {n}
                          </text>
                        </g>
                      )}
                    </g>
                  </g>
                );
              })}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

export function WeatherPhone({
  base,
  token,
  run,
  reset,
}: {
  base?: string;
  token?: string;
  run?: string;
  reset?: () => void;
}) {
  const [index, set] = useState(0),
    [step, go] = useState<"sky" | "map" | "sent">("sky"),
    [region, pick] = useState<Place>(),
    [busy, wait] = useState(!!base),
    [error, warn] = useState("");
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [shift, slide] = useState(0);
  const sky = skies[index]!;
  const change = (by: number) => set((i) => (i + by + skies.length) % skies.length);
  useEffect(() => {
    if (!base) return;
    let active = true;
    api<{ choice: Forecast | null }>(base + "/weather", "POST", { token, run })
      .then(({ choice }) => {
        if (active && choice) {
          set(skies.indexOf(choice.sky));
          pick(choice.region);
          go("sent");
        }
      })
      .catch((e) => {
        if (active) {
          if (e.status === 403) reset?.();
          else warn(message(e));
        }
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [base, run, token]);
  async function send() {
    if (!region || busy) return;
    wait(true);
    warn("");
    try {
      if (base) await api(base + "/weather", "POST", { token, run, choice: { sky, region } });
      go("sent");
    } catch (e) {
      if ((e as { status?: number }).status === 403) reset?.();
      else warn(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="wx-phone">
      {step === "sky" ? (
        <>
          <div
            className="wx-carousel"
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") change(-1);
              if (e.key === "ArrowRight") change(1);
            }}
            onPointerDown={(e) => {
              if (!busy && e.button === 0 && e.isPrimary && !(e.target as Element).closest("button")) {
                drag.current = { x: e.clientX, y: e.clientY };
                if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
              }
            }}
            onPointerMove={(e) => {
              if (drag.current) slide(Math.max(-85, Math.min(85, e.clientX - drag.current.x)));
            }}
            onPointerCancel={() => {
              drag.current = null;
              slide(0);
            }}
            onPointerUp={(e) => {
              if (!drag.current) return;
              const x = e.clientX - drag.current.x;
              if (Math.abs(x) > 32 && Math.abs(x) > Math.abs(e.clientY - drag.current.y))
                change(x < 0 ? 1 : -1);
              drag.current = null;
              slide(0);
            }}
          >
            <button disabled={busy} aria-label="Météo précédente" onClick={() => change(-1)}>
              <ChevronLeft />
            </button>
            <div style={{ transform: "translateX(" + shift + "px) rotate(" + shift / 10 + "deg)" }}>
              <div key={sky} className="wx-pop">
                <WeatherIcon sky={sky} />
              </div>
            </div>
            <button disabled={busy} aria-label="Météo suivante" onClick={() => change(1)}>
              <ChevronRight />
            </button>
            <strong aria-live="polite">{sky}</strong>
            <div className="wx-dots">
              {skies.map((s, i) => (
                <button
                  disabled={busy}
                  key={s}
                  aria-label={s}
                  aria-pressed={index === i}
                  onClick={() => set(i)}
                />
              ))}
            </div>
          </div>
          <button className="wx-next" disabled={busy} onClick={() => go("map")}>
            Choisir ma région <ArrowRight />
          </button>
        </>
      ) : step === "map" ? (
        <>
          <button className="wx-back" disabled={busy} onClick={() => go("sky")}>
            <ChevronLeft />
            <WeatherIcon sky={sky} />
            {sky}
          </button>
          <strong>Où vous situez-vous ?</strong>
          <France
            selected={region}
            choose={(id) => {
              if (!busy) pick(id);
            }}
          />
          <select
            disabled={busy}
            aria-label="Ma région"
            value={region ?? ""}
            onChange={(e) => pick(e.target.value as Place)}
          >
            <option value="" disabled>
              Choisir une région
            </option>
            {[...france]
              .sort((a, b) => a.name.localeCompare(b.name, "fr"))
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
          <button className="wx-next" disabled={!region || busy} onClick={send}>
            {busy ? "Envoi…" : "Envoyer ma météo"}
            <Check />
          </button>
        </>
      ) : (
        <div className="wx-sent" role="status">
          <WeatherIcon sky={sky} />
          <strong>{base ? "Météo envoyée !" : "Aperçu de votre météo"}</strong>
          <span>
            {sky} · {regionName(region)}
          </span>
          <button className="wx-next" onClick={() => go("sky")}>
            Modifier ma météo
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function WeatherHost({
  id,
  activity,
  agenda,
  refresh,
}: {
  id: string;
  activity: Activity;
  agenda: AgendaState;
  refresh: () => Promise<void>;
}) {
  const path = "workshops/" + id + "/agenda/weather/" + activity.id;
  const { session, reload, offline, offset, failure } = useSession<WeatherView>(path, "host:" + id);
  const [region, inspect] = useState<Place>(),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const open = agenda.sessions.find((s) => s.status === "open");
  if (!session) return <p>{failure || "Ouverture de la carte…"}</p>;
  const { answers, until } = session,
    local = answers.filter((a) => a.region === region);
  async function launch() {
    wait(true);
    warn("");
    try {
      await api(path, "POST", { revision: agenda.revision, open: !session?.open, replace: open?.id });
      reload();
      await refresh();
    } catch (e) {
      warn(message(e));
      await refresh();
      reload();
    } finally {
      wait(false);
    }
  }
  return (
    <div className="wx-host">
      <div className="wx-head">
        <h1>{activity.prompt || activity.title}</h1>
        {until && (
          <Clock offset={offset} session={{ minutes: activity.minutes, timer: { remaining: 0, until } }} />
        )}
        <button className="live-btn solid" disabled={busy} onClick={launch}>
          {session.open ? <Square /> : <Play />}
          {session.open
            ? "Terminer la météo"
            : open
              ? "Clôturer la collecte et lancer la météo"
              : session.channel === "ready"
                ? "Lancer la météo"
                : "Reprendre la météo"}
        </button>
      </div>
      <Connection offline={offline} />
      {error && <p role="alert">{error}</p>}
      <div className="wx-scene">
        <div
          className="wx-atlas"
          onWheel={(e) => {
            if (region) {
              const list = e.currentTarget.nextElementSibling;
              if (list && list.scrollHeight > list.clientHeight) list.scrollTop += e.deltaY;
            }
          }}
        >
          <France answers={answers} selected={region} inspect={inspect} />
        </div>
        <aside key={region} className="wx-report">
          <div className="wx-count">
            {region ? local.length : answers.length} réponse
            {(region ? local.length : answers.length) !== 1 ? "s" : ""}
          </div>
          {region ? (
            <>
              <h2>
                <MapPin />
                {regionName(region)}
              </h2>
              {local.length === 0 && <p>Aucune réponse dans cette région.</p>}
              {local.map((a, i) => (
                <div key={i}>
                  <WeatherIcon sky={a.sky} />
                  <strong>{a.name}</strong>
                  <span>{a.sky}</span>
                </div>
              ))}
            </>
          ) : (
            <>
              <h2>{activity.title}</h2>
              {skies.map((s) => (
                <div key={s}>
                  <WeatherIcon sky={s} />
                  <strong>{s}</strong>
                  <span>{answers.filter((a) => a.sky === s).length}</span>
                </div>
              ))}
              <p>
                {answers.length
                  ? "Survolez une région pour voir les prénoms."
                  : session.open
                    ? "Scannez le QR code de l’atelier pour participer."
                    : session.channel === "ready"
                      ? "Chaque participant choisit sa météo puis sa région."
                      : "Météo terminée."}
              </p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
