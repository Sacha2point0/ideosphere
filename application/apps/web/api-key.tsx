import { useRef, useState, type FormEvent } from "react";
import { KeyRound, X } from "lucide-react";
import {
  providers,
  remoteProviderSchema,
  primaryProviders,
  type Connections,
  type Profile,
  type RemoteProvider,
} from "../../packages/contracts";
import { api } from "./api";

export function ApiKeys({
  client,
  initial,
  connections,
  onChange,
  close,
}: {
  client: Profile;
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

  async function save(remove: boolean) {
    if (pending) return;
    const key = remove ? null : input.current?.value.trim();
    if (!remove && !key) {
      input.current?.focus();
      return;
    }
    setPending(true);
    setError("");
    try {
      const result = await api<Connections>("clients/" + client.id + "/connections", "PUT", {
        provider: id,
        key,
      });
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
        void save(false);
      }}
    >
      <div className="line">
        <h2 id="modal-title">Clés d’API</h2>
        <button type="button" className="square" onClick={close} disabled={pending} aria-label="Fermer">
          <X />
        </button>
      </div>
      <p>
        Chaque clé temporaire est réservée à <strong>{client.name}</strong>. Elle sert à toutes les
        tâches confiées à ce fournisseur.
      </p>
      <label htmlFor="key-provider">Fournisseur</label>
      <select
        id="key-provider"
        value={id}
        disabled={pending}
        onChange={(event) => {
          setId(event.target.value as RemoteProvider);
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
      ) : state === "temporary" ? (
        <>
          <p role="status">
            Une clé temporaire est enregistrée pour {name}. Elle sera effacée au redémarrage du serveur.
          </p>
          <button type="button" className="remove-key" disabled={pending} onClick={() => save(true)}>
            Retirer cette clé
          </button>
        </>
      ) : (
        <>
          <label htmlFor="api-key">Clé d’API du fournisseur</label>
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
          <p id="key-info">
            La clé reste en mémoire sur le serveur jusqu’à son redémarrage ou son retrait. Cet ajout ne
            lance aucun appel.
          </p>
          <button className="primary" disabled={pending}>
            <KeyRound /> Ajouter la clé temporaire
          </button>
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
