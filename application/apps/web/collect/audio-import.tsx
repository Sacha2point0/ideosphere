import { useEffect, useRef, useState } from "react";
import {
  providers,
  type Connections,
  type ModelSettings,
  type RemoteProvider,
  type Route,
} from "../../../packages/contracts";
import {
  audioLimit,
  audioTypes,
  type Transcript,
  type AudioPreview,
  type MobileRecording,
} from "../../../packages/contracts/audio";
import { ApiKeys } from "../api-key";
import { api } from "../api";
import { Dialog, message } from "./shared";
import "./audio-import.css";

function destination(route: Route) {
  return providers[route.provider].local
    ? "sur cette machine"
    : "chez " + providers[route.provider].label + " (API payante)";
}
export function AudioImport({
  id,
  recordings,
  pending,
  close,
  refresh,
}: {
  id: string;
  recordings: MobileRecording[];
  pending: number;
  close: () => void;
  refresh: () => void;
}) {
  const path = "workshops/" + id + "/audio/";
  const [models, setModels] = useState<ModelSettings>();
  const [connections, setConnections] = useState<Connections>();
  const [addingKey, setAddingKey] = useState(false);
  const keyDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (addingKey) keyDialog.current?.showModal();
    else keyDialog.current?.close();
  }, [addingKey]);
  const [selected, choose] = useState(recordings[0]?.id ?? "");
  const recording = recordings.find((r) => r.id === selected);
  const [file, setFile] = useState<File>();
  const [result, setResult] = useState<Transcript>();
  const [preview, setPreview] = useState<AudioPreview>();
  const [indices, select] = useState<number[]>([]);
  const [busy, setBusy] = useState("");
  const [error, warn] = useState("");
  const ticket = useRef("");
  const lock = useRef(false);
  useEffect(() => {
    Promise.all([api<ModelSettings>("models"), api<Connections>("models/connections")])
      .then(([models, keys]) => {
        setModels(models);
        setConnections(keys);
      })
      .catch((e) => warn(message(e)));
    return () => {
      if (ticket.current) void api(path + "discard", "POST", { ticket: ticket.current }).catch(() => {});
    };
  }, [path]);
  const voice = models?.ai.routes.transcribe;
  const extract = models?.ai.routes.extract_pops;
  const route = result ? extract : voice;
  const provider =
    route && !providers[route.provider].local ? (route.provider as RemoteProvider) : undefined;
  const missing = provider && connections?.[provider] === "missing";
  const limit = voice?.provider === "gemini" ? 14_000_000 : audioLimit;
  const format = recording?.format ?? file?.name.split(".").pop()?.toLowerCase() ?? "";
  const validFile = recording
    ? recording.size <= limit
    : !selected && file && Object.hasOwn(audioTypes, format) && file.size > 0 && file.size <= limit;
  const eligible = preview?.pops.flatMap((p, i) => (p.verified ? [i] : [])) ?? [];
  async function run(label: string, task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    warn("");
    try {
      await task();
    } catch (e) {
      warn(message(e));
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  async function transcribe() {
    if (!models || !voice || !validFile) return;
    const response = await fetch("/api/" + path + "transcribe", {
      method: "POST",
      body: recording ? JSON.stringify({ recording: recording.id }) : file,
      headers: {
        "Content-Type": recording ? "application/json" : "application/octet-stream",
        "X-Audio-Format": format,
        "X-Model-Revision": String(models.revision),
        "X-Confirm-Remote": String(!providers[voice.provider].local),
      },
      signal: AbortSignal.timeout(900000),
    });
    if (!response.ok)
      throw Error(
        (await response.json().catch(() => null))?.message ||
          "Transcription impossible. Vérifiez le fichier et les réglages IA.",
      );
    const data: Transcript = await response.json();
    ticket.current = data.ticket;
    setResult(data);
  }
  async function propose() {
    if (!models || !extract || !result) return;
    const data = await api<AudioPreview>(
      path + "extract",
      "POST",
      {
        ticket: result.ticket,
        revision: models.revision,
        confirmRemote: !providers[extract.provider].local,
      },
      AbortSignal.timeout(450000),
    );
    setPreview(data);
    select(data.pops.flatMap((p, i) => (p.verified ? [i] : [])));
  }
  async function publish() {
    await api(path + "publish", "POST", {
      ticket: ticket.current,
      indices: [...indices].sort((a, b) => a - b),
    });
    ticket.current = "";
    refresh();
    close();
  }
  return (
    <Dialog
      wide
      title={
        preview
          ? "Relire les pops"
          : result
            ? "Transcription"
            : recordings.length || pending
              ? "Audios reçus"
              : "Importer un audio"
      }
      close={() => {
        if (lock.current) {
          warn("Traitement en cours. Attendez la fin avant de fermer.");
          return;
        }
        if (
          !result ||
          confirm("Fermer sans publier ? La transcription et les propositions seront effacées.")
        )
          close();
      }}
    >
      <div className="audio-import">
        {pending > 0 && !result && (
          <p role="status">
            {pending} audio{pending > 1 ? "s" : ""} en cours de traitement. Les pops apparaîtront
            automatiquement sur la projection.
          </p>
        )}
        {!models && !error && <p role="status">Lecture des réglages IA…</p>}
        {!preview && missing && provider && connections && (
          <>
            <button className="subtle" onClick={() => setAddingKey(true)}>
              Ajouter la clé {providers[provider].label}
            </button>
            <dialog ref={keyDialog} onCancel={() => setAddingKey(false)} aria-label="Clés d’API">
              {addingKey && (
                <ApiKeys
                  initial={provider}
                  connections={connections}
                  onChange={(v) => {
                    setConnections(v);
                    setAddingKey(false);
                  }}
                  close={() => setAddingKey(false)}
                />
              )}
            </dialog>
          </>
        )}
        {!result && (recordings.length > 0 || selected) && (
          <>
            <label htmlFor="mobile-recording">Enregistrement à traiter</label>
            <select
              id="mobile-recording"
              value={selected}
              disabled={!!busy}
              onChange={(e) => {
                choose(e.target.value);
                setFile(undefined);
                warn("");
              }}
            >
              {recordings.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.author} · {Math.floor(r.seconds / 60)} min {r.seconds % 60} s ·{" "}
                  {new Date(r.received).toLocaleTimeString("fr-FR")}
                </option>
              ))}
              {selected && !recording && (
                <option value={selected} disabled>
                  Prise indisponible
                </option>
              )}
              <option value="">Importer un fichier du Mac…</option>
            </select>
            {recording && (
              <>
                <small>
                  Reçu du téléphone de {recording.author}. L’audio sera effacé après publication ou
                  suppression, sinon après 24 h. Il est exclu des sauvegardes.
                </small>
                <button
                  className="subtle"
                  disabled={!!busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Supprimer définitivement la prise de " +
                          recording.author +
                          " sans publier de pop ?",
                      )
                    )
                      void run("Suppression…", async () => {
                        await api(path + "remove", "POST", { recording: recording.id });
                        choose(recordings.find((r) => r.id !== recording.id)?.id ?? "");
                        refresh();
                      });
                  }}
                >
                  Supprimer la prise
                </button>
                {recording.size > limit && (
                  <p className="row-error">
                    Cette prise dépasse la limite du modèle ({limit / 1000000} Mo). Choisissez un autre
                    modèle de transcription.
                  </p>
                )}
              </>
            )}
          </>
        )}
        {models && !voice && <p>Activez « Transcrire l’audio » dans les réglages IA.</p>}
        {voice && !result && (
          <>
            {!selected && (
              <>
                <label htmlFor="recording">Enregistrement en français</label>
                <input
                  id="recording"
                  type="file"
                  disabled={!!busy}
                  accept={Object.keys(audioTypes)
                    .map((s) => "." + s)
                    .join(",")}
                  onChange={(e) => {
                    setFile(e.target.files?.[0]);
                    warn("");
                  }}
                />
                <small>M4A, MP3, MP4, WAV, FLAC, OGG ou WebM · {limit / 1000000} Mo maximum</small>
                {file && !validFile && (
                  <p role="alert" className="row-error">
                    Choisissez un fichier non vide respectant ces formats et cette taille.
                  </p>
                )}
              </>
            )}
            <p>
              Le fichier sera transcrit {destination(voice)} avec <strong>{voice.model}</strong>.
              {!selected && " Idéosphère ne conserve pas le fichier importé."}
            </p>
            {extract && (
              <p>
                Pour créer les pops, vous pourrez ensuite faire analyser le texte par{" "}
                <strong>{extract.model}</strong>.
              </p>
            )}
            {recording && extract && !busy && (
              <>
                <p>
                  Pour publier directement, le texte sera analysé {destination(extract)}. Les idées
                  accompagnées de leurs sources apparaîtront sur la projection.
                </p>
                <button
                  className="primary"
                  disabled={!validFile || !!missing}
                  onClick={() =>
                    void run("Mise en file…", async () => {
                      await api(path + "retry", "POST", { recording: recording.id });
                      refresh();
                      close();
                    })
                  }
                >
                  Créer et publier les pops
                </button>
              </>
            )}
            {!busy && (
              <button
                className={recording && extract ? "subtle" : "primary"}
                disabled={!validFile || !!missing}
                onClick={() => run("Transcription en cours…", transcribe)}
              >
                Transcrire{" "}
                {providers[voice.provider].local
                  ? "en local"
                  : "avec " + providers[voice.provider].label}
              </button>
            )}
          </>
        )}
        {result && (
          <>
            <details open={!preview}>
              <summary>Texte intégral</summary>
              <p className="raw">{result.transcript}</p>
            </details>
            {!preview &&
              (extract ? (
                <>
                  <p>
                    Le texte sera analysé {destination(extract)} avec <strong>{extract.model}</strong>.
                    Vous choisirez les pops à publier.
                  </p>
                  {!busy && (
                    <button
                      className="primary"
                      disabled={!!missing}
                      onClick={() => run("Extraction des idées et des mots-clés…", propose)}
                    >
                      Extraire les pops
                    </button>
                  )}
                </>
              ) : (
                <p>Activez « Extraire les pops » dans les réglages IA.</p>
              ))}
          </>
        )}
        {preview && (
          <>
            <p>
              {preview.pops.length
                ? "Vérifiez le sens, les sigles et les citations avant publication."
                : "Aucune idée extraite de cet enregistrement."}
            </p>
            {eligible.length < preview.pops.length && (
              <p className="row-error">
                Les propositions sans citation exacte ou au format invalide ne peuvent pas être publiées.
              </p>
            )}
            {!!eligible.length && (
              <button
                className="subtle"
                disabled={!!busy}
                onClick={() => select(indices.length === eligible.length ? [] : eligible)}
              >
                {indices.length === eligible.length ? "Tout désélectionner" : "Tout sélectionner"}
              </button>
            )}
            <div className="audio-list">
              {preview.pops.map((p, i) => (
                <div key={i}>
                  <label>
                    <input
                      type="checkbox"
                      checked={indices.includes(i)}
                      disabled={!p.verified || !!busy}
                      onChange={(e) =>
                        select(e.target.checked ? [...indices, i] : indices.filter((j) => j !== i))
                      }
                    />
                    <span>
                      <strong>{p.keyword}</strong>
                      {p.text}
                    </span>
                  </label>
                  {!p.verified && <small>À vérifier · publication bloquée</small>}
                  <details>
                    <summary>Voir la source</summary>
                    {p.sources.map((v, j) => (
                      <blockquote key={j}>{v}</blockquote>
                    ))}
                  </details>
                </div>
              ))}
            </div>
            {!busy && !!eligible.length && (
              <button
                className="primary"
                disabled={!indices.length}
                onClick={() => run("Publication…", publish)}
              >
                Publier {indices.length} pop{indices.length === 1 ? "" : "s"}
              </button>
            )}
          </>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && (
          <p role="alert" className="row-error">
            {error}
          </p>
        )}
        {result && (
          <small>
            Relecture disponible pendant une heure. Seuls les pops publiés et leurs citations sont
            sauvegardés.
          </small>
        )}
      </div>
    </Dialog>
  );
}
