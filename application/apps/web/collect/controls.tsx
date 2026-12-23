import type { Charter } from "../../../packages/contracts";
import { api } from "../api";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Copy,
  ChevronDown,
  ExternalLink,
  AudioLines,
  Plus,
  Minus,
  Pause,
  Play,
  RotateCcw,
  Wifi,
  WifiOff,
  ArrowRightLeft,
  Trash2,
} from "lucide-react";
import QRCode from "qrcode";
import {
  remaining,
  type Fields,
  type Command,
  type HostSession,
  type Pop,
} from "../../../packages/contracts/collect";
import { Clock, Dialog, SetupFields, newRequest } from "./shared";
import type { Options } from "./arrival";
import type { Point } from "./layout";
import { NetworkInfo, useNetwork } from "./mac-status";
import { PopSounds } from "./sounds";
import type { MotionCue } from "./movement-sound";
import { relativePoint } from "./spatial";

type Base = {
  session: HostSession;
  command: (value: Command) => Promise<boolean>;
  close: () => void;
  error: string;
};
export function Settings({ session, command, close, error }: Base) {
  const [fields, setFields] = useState<Fields>({
    title: session.title,
    question: session.question,
    context: session.context,
    minutes: session.minutes,
  });
  const [contextRevision] = useState(session.contextRevision);
  const [charters, setCharters] = useState<Charter[]>([]);
  const [charterId, choose] = useState("");
  const [loadError, issue] = useState(false);
  useEffect(() => {
    let active = true;
    api<Charter[]>("charters")
      .then((list) => {
        if (active) setCharters(list);
      })
      .catch(() => {
        if (active) issue(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const selected = charters.find((c) => c.id === charterId);
  return (
    <Dialog title="Réglages de l’atelier" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await command({
              type: "configure",
              contextRevision,
              ...fields,
              ...(selected ? { charter: { id: selected.id, revision: selected.revision } } : {}),
            })
          )
            close();
        }}
      >
        <div className="workshop-charter">
          <label htmlFor="change-charter">Charte graphique</label>
          <div className="select">
            <select id="change-charter" value={charterId} onChange={(e) => choose(e.target.value)}>
              <option value="">{session.charterName} · Actuelle</option>
              {charters
                .filter((c) => c.id !== session.charterId || c.revision !== session.charterRevision)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.id === session.charterId ? " · Dernière version" : ""}
                  </option>
                ))}
            </select>
            <ChevronDown />
          </div>
          {loadError && (
            <p role="alert">Impossible de charger les autres chartes. Rouvrez les réglages.</p>
          )}
          {selected && <p>La nouvelle charte s’appliquera à la projection et aux téléphones.</p>}
        </div>
        {session.agendaId ? (
          <p>
            Pour modifier la question, la durée ou le contexte, ouvrez le{" "}
            <a href={"/deroule.html?id=" + session.agendaId + "&activity=" + session.activityId}>
              déroulé de l’atelier
            </a>
            .
          </p>
        ) : (
          <SetupFields fields={fields} onChange={setFields} showSequenceSettings />
        )}
        {session.minutes !== fields.minutes && (
          <p>Changer la durée réinitialise le minuteur pour tout le monde.</p>
        )}
        {error && (
          <p role="alert" className="row-error">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={!fields.title.trim()}>
          Enregistrer
        </button>
      </form>
    </Dialog>
  );
}

export function QR({ value }: { value: string }) {
  const { path, size } = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
    let path = "";
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++)
        if (modules.get(y, x)) path += "M" + (x + 4) + " " + (y + 4) + "h1v1h-1z";
    return { size: modules.size + 8, path };
  }, [value]);
  return (
    <svg
      className="join-code"
      viewBox={"0 0 " + size + " " + size}
      shapeRendering="crispEdges"
      aria-label="QR code de participation"
      role="img"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#19081c" stroke="none" />
    </svg>
  );
}
export function Invite({
  session,
  close,
  share,
  error,
}: {
  session: HostSession;
  close: () => void;
  share: (on: boolean, replace?: string, address?: string) => Promise<void>;
  error: string;
}) {
  const [copied, mark] = useState(false),
    [busy, setBusy] = useState(false),
    [transfer, setTransfer] = useState<string>();
  const [picked, pick] = useState<string>();
  const address = picked && session.lan?.addresses.includes(picked) ? picked : session.lan?.address;
  const network = useNetwork(session.sharing ? undefined : address);
  const sharing = session.online ? "partage en ligne" : "partage Wi-Fi";
  const url = session.sharing,
    other = !url && session.otherShare,
    confirming = other && transfer === other.version,
    local = "/?participer=" + session.code;
  useEffect(() => {
    mark(false);
    setTransfer(undefined);
  }, [url, session.otherShare?.version]);
  return (
    <Dialog
      title={confirming ? "Transférer le " + sharing + " ?" : "Faire participer le groupe"}
      close={close}
      wide
    >
      {url ? (
        <>
          <p>
            {session.online
              ? "Scannez ce code pour rejoindre l’atelier depuis une connexion Internet."
              : "Sur le même réseau Wi-Fi, scannez ce code pour rejoindre l’atelier en HTTPS."}
          </p>
          <p>Un seul scan suffit. Gardez cette page ouverte pour suivre les activités de l’atelier.</p>
          <QR value={url} />
          <div className="copy-link">
            <input
              readOnly
              aria-label="Lien de participation"
              value={url}
              onFocus={(e) => e.target.select()}
            />
            <button
              className="square"
              aria-label="Copier le lien"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  mark(true);
                } catch {
                  document.querySelector<HTMLInputElement>(".copy-link input")?.select();
                }
              }}
            >
              <Copy />
            </button>
          </div>
          {copied && <p role="status">Lien copié.</p>}
          <p>Le partage s’arrête automatiquement après 3 heures ou au redémarrage du serveur.</p>
        </>
      ) : (
        <>
          {other ? (
            <div className="share-change" aria-live="polite">
              <p>
                L’atelier <strong>« {other.title} »</strong> est déjà partagé{" "}
                {session.online ? "en ligne" : "en Wi-Fi"}.
                {confirming
                  ? " Les téléphones connectés à cet atelier perdront leur accès. Ses pops seront conservés."
                  : " Un seul atelier peut être partagé à la fois."}
              </p>
              <p>
                {confirming ? "Le nouveau QR code ouvrira " : "Vous pouvez transférer le partage à "}
                <strong>« {session.workshopTitle} »</strong>.
              </p>
            </div>
          ) : session.online ? (
            <p>
              Activez le lien HTTPS pour que les participants rejoignent cet atelier depuis leur
              téléphone.
            </p>
          ) : (
            <p>
              Pour afficher le QR code, autorisez les téléphones du même réseau à rejoindre cet atelier.
              Les réglages du facilitateur restent sur cet ordinateur.
            </p>
          )}
          {session.online ? (
            <p>
              Toute personne disposant du lien pourra participer pendant le partage. Gardez le QR code
              dans le groupe.
            </p>
          ) : session.lan ? (
            <div className="network-check">
              {session.lan.addresses.length > 1 && !other && (
                <label>
                  Adresse du Mac sur le réseau de l’atelier
                  <select value={address} onChange={(e) => pick(e.target.value)}>
                    {session.lan.addresses.map((ip) => (
                      <option key={ip}>{ip}</option>
                    ))}
                  </select>
                </label>
              )}
              <NetworkInfo address={address} network={network.result} />
              {address && network.result && !network.result.direct && (
                <button type="button" className="subtle" onClick={() => network.check()}>
                  Vérifier le réseau
                </button>
              )}
            </div>
          ) : (
            <p>Pour inviter les téléphones en HTTPS, ouvrez l’application Mac.</p>
          )}
          {!session.hasNetwork && <p role="alert">Aucun réseau local compatible détecté.</p>}
        </>
      )}
      <div className="share-actions">
        {confirming && (
          <button className="subtle" disabled={busy} onClick={() => setTransfer(undefined)}>
            Annuler
          </button>
        )}
        <button
          className="primary"
          disabled={
            busy ||
            (!url &&
              (!session.hasNetwork ||
                session.status !== "open" ||
                (!session.online && !network.result?.direct)))
          }
          onClick={async () => {
            if (other && !confirming) {
              setTransfer(other.version);
              return;
            }
            setBusy(true);
            try {
              await share(!url, confirming ? transfer : undefined, url ? undefined : address);
            } finally {
              setTransfer(undefined);
              setBusy(false);
            }
          }}
        >
          {url ? (
            <>
              <WifiOff />
              Arrêter le {sharing}
            </>
          ) : other ? (
            <>
              <ArrowRightLeft />
              {confirming ? "Confirmer le transfert" : "Transférer le " + sharing}
            </>
          ) : (
            <>
              <Wifi />
              {session.online ? "Activer le QR code en ligne" : "Activer le QR code sur ce réseau"}
            </>
          )}
        </button>
      </div>
      {error && (
        <p className="row-error" role="alert">
          {error}
        </p>
      )}
      <a className="test-link" target="_blank" rel="noopener noreferrer" href={local}>
        <ExternalLink /> Tester dans un autre onglet
      </a>
    </Dialog>
  );
}

export function PopEditor({ session, command, pop, close, error }: Base & { pop?: Pop }) {
  const [text, setText] = useState(pop?.text || ""),
    [keyword, setWord] = useState(pop?.keyword || "");
  const [busy, setBusy] = useState(false);
  const [request] = useState(newRequest);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    try {
      if (
        await command(
          pop
            ? { type: "edit", id: pop.id, text, keyword, version: pop.version }
            : { type: "write", text, requestId: request },
        )
      )
        close();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={pop ? "Modifier le pop" : "Ajouter un pop"} close={close}>
      <form onSubmit={save}>
        <label htmlFor="edit-pop">Idée</label>
        <textarea
          id="edit-pop"
          autoFocus
          maxLength={400}
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
        />
        {pop && (
          <>
            <label htmlFor="edit-key">Mot-clé</label>
            <input
              id="edit-key"
              maxLength={36}
              required
              value={keyword}
              onChange={(e) => setWord(e.target.value)}
            />
          </>
        )}
        <p>
          {pop
            ? "La source et l’auteur resteront intacts."
            : "L’IA choisira le mot-clé. L’idée apparaîtra sous le nom « Facilitateur »."}
        </p>
        {error && (
          <p className="row-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="primary"
          disabled={busy || !text.trim() || (pop ? !keyword.trim() : session.status !== "open")}
        >
          {pop ? "Enregistrer" : "Envoyer le pop"}
        </button>
        {pop && (
          <button
            type="button"
            className="remove-pop"
            onClick={async () => {
              if (
                confirm("Retirer ce pop de la constellation ?") &&
                (await command({ type: "remove", id: pop.id, deleted: true }))
              )
                close();
            }}
          >
            <Trash2 />
            Retirer le pop
          </button>
        )}
      </form>
    </Dialog>
  );
}

function SoundPad({ enabled, play }: { enabled: boolean; play: (point: Point) => void }) {
  const [marker, mark] = useState<Point & { key: number }>();
  const label = enabled ? "Écouter un pop" : "Activer et écouter";
  function preview(point: Point) {
    mark((last) => ({ ...point, key: (last?.key ?? 0) + 1 }));
    play(point);
  }
  return (
    <>
      <p id="sound-hint">Cliquez dans la zone ou utilisez les flèches du clavier.</p>
      <button
        className="sound-pad"
        type="button"
        aria-label={label}
        aria-describedby="sound-hint"
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        onClick={(event) => {
          const area = event.currentTarget.getBoundingClientRect();
          preview(
            event.detail === 0 ? { x: 0.5, y: 0.5 } : relativePoint(area, event.clientX, event.clientY),
          );
        }}
        onKeyDown={(event) => {
          const directions: Record<string, Point> = {
            ArrowUp: { x: 0.5, y: 0.08 },
            ArrowDown: { x: 0.5, y: 0.92 },
            ArrowLeft: { x: 0.06, y: 0.5 },
            ArrowRight: { x: 0.94, y: 0.5 },
          };
          const point = directions[event.key];
          if (!point) return;
          event.preventDefault();
          if (!event.repeat) preview(point);
        }}
      >
        <span className="pad-high">Aigu</span>
        <span className="pad-left">G</span>
        <strong>
          <AudioLines />
          {label}
        </strong>
        <span className="pad-right">D</span>
        <span className="pad-low">Grave</span>
        {marker && (
          <span
            key={marker.key}
            className="sound-mark"
            aria-hidden="true"
            style={{ left: marker.x * 100 + "%", top: marker.y * 100 + "%" }}
          />
        )}
      </button>
    </>
  );
}

export function Effects({
  options,
  update,
  enable,
  close,
  soundError,
}: {
  options: Options;
  update: (p: Partial<Options>) => void;
  enable: (on: boolean, settings?: Options, position?: Point, cue?: MotionCue) => Promise<void>;
  close: () => void;
  soundError: string;
}) {
  return (
    <Dialog title="Apparition des pops" close={close}>
      {(
        [
          ["enabled", "Activer le son"],
          ["phrase", "Montrer la phrase à l’arrivée"],
          ["animate", "Animer les apparitions et les déplacements"],
        ] as const
      ).map(([field, label]) => (
        <button
          key={field}
          className="effect-row"
          role="switch"
          aria-checked={options[field]}
          onClick={() =>
            field === "enabled" ? enable(!options.enabled) : update({ [field]: !options[field] })
          }
        >
          {label}
          <span className="switch" />
        </button>
      ))}
      <label htmlFor="tone">Son des arrivées et des déplacements</label>
      <select
        id="tone"
        value={options.tone}
        onChange={(e) => {
          const tone = e.target.value;
          update({ tone });
          if (options.enabled) void enable(true, { ...options, tone });
        }}
      >
        {PopSounds.presets.map((id) => (
          <option key={id} value={id}>
            {PopSounds.label(id)}
          </option>
        ))}
      </select>
      <label htmlFor="volume">Volume · {options.volume} %</label>
      <input
        id="volume"
        type="range"
        min="0"
        max="100"
        value={options.volume}
        onChange={(e) => update({ volume: Number(e.target.value) })}
      />
      <SoundPad enabled={options.enabled} play={(point) => void enable(true, options, point)} />
      <fieldset className="motion-try">
        <legend>{options.enabled ? "Écouter les déplacements" : "Activer le son et essayer"}</legend>
        {(
          [
            ["1 pop", "move", 1],
            ["5 pops", "move", 5],
            ["Nuage", "cloud", 102],
            ["Groupe", "group", 4],
          ] as const
        ).map(([label, kind, count]) => (
          <button
            type="button"
            key={kind + count}
            onClick={() =>
              void enable(true, options, undefined, {
                kind,
                count,
                reduced: !options.animate || matchMedia("(prefers-reduced-motion: reduce)").matches,
              })
            }
          >
            {label}
          </button>
        ))}
      </fieldset>
      {matchMedia("(prefers-reduced-motion: reduce)").matches && (
        <p>La réduction des animations de cet appareil est prioritaire.</p>
      )}
      {soundError && <p role="alert">{soundError}</p>}
    </Dialog>
  );
}

export function TimerControls({
  session,
  offset,
  command,
}: {
  session: Pick<HostSession,"status"|"minutes"|"timer">;
  offset: number;
  command: (cmd:Extract<Command,{type:"timer"}>)=>Promise<boolean>;
}) {
  const [, force] = useState(0);
  const left = remaining(session.timer, Date.now() + offset);
  const running = !!session.timer.until && left > 0;
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => force((x) => x + 1), left + 20);
    return () => clearTimeout(id);
  }, [session.timer.until, offset, running]);
  const action = (a: "plus" | "minus" | "pause" | "start" | "reset") =>
    void command({ type: "timer", action: a }).then(() => force((x) => x + 1));
  return (
    <div className="clock-tools">
      {session.status !== "open" ? (
        <Clock session={session} offset={offset} />
      ) : (
        <>
          <details
            className="timer-menu"
            onKeyDown={(e) => {
              if (e.key === "Escape") e.currentTarget.open = false;
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
            }}
          >
            <summary aria-label="Régler le minuteur">
              <Clock session={session} offset={offset} />
              <ChevronDown />
            </summary>
            <div onMouseDown={(e) => e.preventDefault()}>
              <button
                aria-label="Retirer une minute"
                title="Retirer une minute"
                onClick={() => action("minus")}
              >
                <Minus />
              </button>
              <button
                aria-label="Ajouter une minute"
                title="Ajouter une minute"
                onClick={() => action("plus")}
              >
                <Plus />
              </button>
              <button
                aria-label="Réinitialiser le minuteur"
                title="Réinitialiser"
                onClick={() => action("reset")}
              >
                <RotateCcw />
              </button>
            </div>
          </details>
          <button
            aria-label={running ? "Mettre en pause" : "Démarrer le minuteur"}
            title={running ? "Pause" : "Démarrer"}
            onClick={() => action(running ? "pause" : "start")}
          >
            {running ? <Pause /> : <Play />}
          </button>
        </>
      )}
    </div>
  );
}
