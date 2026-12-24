import { confettiVolume } from "./confetti-sound";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PopSounds } from "./sounds";
import { soundMovement, type MotionCue } from "./movement-sound";
import { spatialSound, waveCenter } from "./spatial";
import type { Point } from "./layout";
import type { Pop } from "../../../packages/contracts/collect";
import { read, remember } from "./shared";

export type Options = {
  animate: boolean;
  phrase: boolean;
  volume: number;
  tone: string;
  enabled: boolean;
};
export const initialOptions: Options = {
  animate: true,
  phrase: true,
  volume: 60,
  tone: "bubble",
  enabled: false,
};

function wordElements(pops: Pop[]) {
  return pops
    .map((pop) => document.getElementById("pop-" + pop.id))
    .filter((node): node is HTMLElement => !!node);
}

function play(settings: Options, position?: Point) {
  if (settings.volume > 0) {
    PopSounds.play(settings.tone, { volume: settings.volume / 100, ...spatialSound(position) });
  }
}

export function useEffects() {
  const [options, set] = useState<Options>(() => ({
    ...initialOptions,
    ...read("collect.effects", {}),
    enabled: false,
  }));
  useEffect(() => {
    confettiVolume(read("collect.confettiAllowed", true), options.volume);
  }, [options.volume]);
  const [soundError, setError] = useState("");
  const generation = useRef(0);
  function update(patch: Partial<Options>) {
    if (patch.volume === 0) PopSounds.stop();
    if (patch.enabled !== undefined) {
      remember("collect.confettiAllowed", patch.enabled);
      confettiVolume(patch.enabled, patch.volume ?? options.volume);
    }
    set((current) => {
      const next = { ...current, ...patch };
      remember("collect.effects", next);
      return next;
    });
  }
  async function enable(on: boolean, settings = options, position?: Point, cue?: MotionCue) {
    const version = ++generation.current;
    setError("");
    PopSounds.stop();
    if (!on) {
      update({ enabled: false });
      return;
    }
    try {
      const audio = PopSounds.prepare();
      await audio.resume();
      if (version !== generation.current) return;
      if (audio.state !== "running") throw new Error();
      if (cue) soundMovement({ ...settings, enabled: true }, cue);
      else play(settings, position);
      update({ enabled: true });
    } catch {
      setError("Son bloqué. Cliquez sur le haut-parleur pour réessayer.");
      update({ enabled: false });
    }
  }
  useEffect(
    () => () => {
      generation.current++;
      PopSounds.stop();
    },
    [],
  );
  return { options, update, enable, soundError };
}
export function Arrival({
  pops,
  options,
  offline,
}: {
  pops: Pop[];
  options: Options;
  offline: boolean;
}) {
  const seen = useRef<Set<string> | null>(null);
  const [wave, setWave] = useState<Pop[]>([]);
  const [small, setSmall] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const last = useRef(-Infinity);
  const cancel = useCallback(() => {
    PopSounds.stop();
    setWave([]);
  }, []);
  useEffect(() => {
    const ignore = () => cancel();
    document.addEventListener("visibilitychange", ignore);
    window.addEventListener("keydown", ignore);
    window.addEventListener("pointerdown", ignore);
    return () => {
      document.removeEventListener("visibilitychange", ignore);
      window.removeEventListener("keydown", ignore);
      window.removeEventListener("pointerdown", ignore);
    };
  }, [cancel]);
  useLayoutEffect(() => {
    const fresh = pops.filter((p) => !p.deleted && !seen.current?.has(p.id));
    const initial = seen.current === null;
    seen.current = new Set(pops.map((p) => p.id));
    if (initial || offline || document.hidden || !fresh.length) return;
    const now = performance.now(),
      batch = now - last.current < 390;
    const motion = options.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const single =
      !batch && motion && options.phrase && fresh.length === 1 && fresh[0]!.text.length < 155;
    setSmall(!single);
    setWave(fresh);
    if (!batch) {
      last.current = now;
      if (options.enabled && options.volume > 0) {
        try {
          if (PopSounds.prepare().state === "running") {
            // Constellation has laid out the final labels before this effect.
            // The transient sentence in the middle is not the sound source.
            const words = wordElements(fresh);
            const area = words[0]?.closest(".space")?.getBoundingClientRect();
            play(
              options,
              area &&
                waveCenter(
                  area,
                  words.map((word) => word.getBoundingClientRect()),
                ),
            );
          }
        } catch {
          /* The board remains usable without Web Audio. */
        }
      }
    }
  }, [pops, offline, options]);
  useLayoutEffect(() => {
    const sentence = box.current;
    if (!sentence || !sentence.parentElement) return;
    if (sentence.offsetHeight + 12 > sentence.parentElement.clientHeight) setSmall(true);
  }, [wave]);
  useEffect(() => {
    if (!wave.length) return;

    const targets = wordElements(wave);
    for (const node of targets) node.classList.add("just-in");
    const clear = () => {
      for (const node of targets) node.classList.remove("just-in");
    };
    const timeout = setTimeout(
      () => {
        clear();
        setWave([]);
      },
      small ? 820 : 2250,
    );
    const transport = small
      ? undefined
      : setTimeout(() => {
          const word = targets[0],
            sentence = box.current;
          if (!word || !sentence) return;
          const a = sentence.getBoundingClientRect(),
            b = word.getBoundingClientRect();
          sentence.animate(
            [
              { transform: "scale(1)", opacity: 1 },
              {
                transform:
                  "translate(" +
                  (b.x + b.width / 2 - a.x - a.width / 2) +
                  "px," +
                  (b.y + b.height / 2 - a.y - a.height / 2) +
                  "px) scale(.15)",
                opacity: 0,
              },
            ],
            { duration: 420, easing: "cubic-bezier(.58,0,.4,1)", fill: "forwards" },
          );
        }, 1730);
    return () => {
      clear();
      clearTimeout(timeout);
      clearTimeout(transport);
    };
  }, [wave, small]);
  const first = wave[0];
  return first && !small ? (
    <div className="arrival" aria-hidden="true">
      <div key={first.id} className="kinetic" ref={box}>
        {first.text.split(/\s+/).map((w, i, words) => (
          <span key={i} style={{ animationDelay: Math.min(700, (i * 720) / words.length) + "ms" }}>
            {w}{" "}
          </span>
        ))}
      </div>
    </div>
  ) : null;
}
