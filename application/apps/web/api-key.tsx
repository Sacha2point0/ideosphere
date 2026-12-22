import { useRef, useState, type FormEvent } from "react";
import { KeyRound, X } from "lucide-react";
import {
  providers,
  remoteProviderSchema,
  primaryProviders,
  type Connections,
  type KeyChange,
  type RemoteProvider,
} from "../../packages/contracts";
import { api } from "./api";

export function ApiKeys({
  initial,
  connections,
  onChange,
  close,
}: {
  initial: RemoteProvider;
  connections: Connections;
  onChange: (next: Connections) => void;
  close: () => void;
}) {
  const [id, setId] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const state = connections[id];
  const name = providers[id].label;

  const available = connections.keyStorage === "available" && id !== "custom";
  const [remember, setRemember] = useState(true);
  const [replacing, setReplacing] = useState(false);
  const saved = state === "saved";
  const active = saved || state === "temporary";
  const persist = saved || (available && remember);

  async function save(change: KeyChange) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const result = await api<Connections>(
        "models/connections",
        "PUT",
        change,
        "action" in change && change.action === "import" ? AbortSignal.timeout(65000) : undefined,
      );
      setReplacing(false);
      if (input.current) input.current.value = "";
      onChange(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      autoComplete="off"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        const key = input.current?.value.trim();
        if (!key) return;
        void save(persist ? { provider: id, key, action: "save" } : { provider: id, key });
      }}
    >
      <div className="line">
        <h2 id="modal-title">Clés d’API</h2>
        <button type="button" className="square" onClick={close} disabled={pending} aria-label="Fermer">
          <X />
        </button>
      </div>
      <p>Une seule clé par fournisseur suffit pour toutes les tâches et tous les ateliers.</p>
      <label htmlFor="key-provider">Fournisseur</label>
      <select
        id="key-provider"
        value={id}
        disabled={pending}
        onChange={(event) => {
          setId(event.target.value as RemoteProvider);
          setReplacing(false);
          setRemember(true);
          setError("");
        }}
      >
        <optgroup label="Vos fournisseurs">
          {primaryProviders.map((provider) => (
            <option value={provider} key={provider}>
              {providers[provider].label}
            </option>
          ))}
        </optgroup>
        <optgroup label="Autres fournisseurs">
          {remoteProviderSchema.options
            .filter((id) => !primaryProviders.some((preferred) => preferred === id))
            .map((provider) => (
              <option value={provider} key={provider}>
                {providers[provider].label}
              </option>
            ))}
        </optgroup>
      </select>
      {state === "noEndpoint" ? (
        <p>
          Pour utiliser un autre fournisseur compatible avec OpenAI, renseignez son adresse HTTPS dans{" "}
          <code>CUSTOM_AI_BASE_URL</code> sur le serveur et redémarrez Idéosphère.
        </p>
      ) : state === "server" ? (
        <p>
          La clé de {name} est déjà configurée sur le serveur. Seul l’administrateur du serveur peut la
          modifier.
        </p>
      ) : active && !replacing ? (
        <>
          <p role="status">
            {saved
              ? `La clé de ${name} est enregistrée dans le dossier privé de ce compte Mac.`
              : `La clé de ${name} est active pour cette session uniquement.`}
          </p>
          <div className="key-actions">
            {!saved && available && (
              <button
                className="primary"
                type="button"
                disabled={pending}
                onClick={() => save({ provider: id, action: "remember" })}
              >
                <KeyRound /> Mémoriser sur ce Mac
              </button>
            )}
            <button
              type="button"
              className="key-button"
              disabled={pending}
              onClick={() => setReplacing(true)}
            >
              Remplacer la clé
            </button>
            <button
              type="button"
              className="remove-key"
              disabled={pending}
              onClick={() => {
                if (
                  saved &&
                  !confirm(
                    `Supprimer la clé de ${name} du dossier privé de ce Mac pour tous les ateliers ?`,
                  )
                )
                  return;
                void save(saved ? { provider: id, action: "forget" } : { provider: id, key: null });
              }}
            >
              Retirer la clé
            </button>
          </div>
        </>
      ) : (
        <>
          {available && connections.canImport && !active && (
            <>
              <button
                type="button"
                className="key-button"
                disabled={pending}
                onClick={() => void save({ provider: id, action: "import" })}
              >
                <KeyRound /> Importer depuis le Trousseau
              </button>
              <p>
                Pour une ancienne clé, macOS peut demander une dernière autorisation. L’original reste
                dans le Trousseau. Tu peux aussi saisir ta clé ci-dessous.
              </p>
            </>
          )}
          <label htmlFor="api-key">
            {replacing ? "Nouvelle clé" : "Clé d’API"} · {name}
          </label>
          <input
            ref={input}
            key={id}
            type="password"
            id="api-key"
            autoComplete="new-password"
            spellCheck={false}
            required
            disabled={pending}
            maxLength={2048}
            aria-describedby="key-info"
          />
          {available && !saved && (
            <label className="key-remember">
              <input
                type="checkbox"
                checked={remember}
                disabled={pending}
                onChange={(e) => setRemember(e.target.checked)}
              />
              Mémoriser sur ce Mac
            </label>
          )}
          <p id="key-info">
            {connections.keyStorage === "unavailable" && "Stockage privé indisponible. "}
            {persist
              ? "La clé est stockée dans un fichier non chiffré réservé à ton compte Mac, hors des sauvegardes d’Idéosphère."
              : "La clé sera oubliée au redémarrage."}{" "}
            Aucun appel API à l’enregistrement.
          </p>
          <button type="submit" className="primary" disabled={pending}>
            <KeyRound />{" "}
            {replacing
              ? "Remplacer la clé"
              : persist
                ? "Enregistrer la clé"
                : "Utiliser pour cette session"}
          </button>
          {replacing && (
            <button
              type="button"
              className="key-button"
              disabled={pending}
              onClick={() => {
                setReplacing(false);
                setError("");
              }}
            >
              Annuler
            </button>
          )}
        </>
      )}
      {error && (
        <p className="row-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
