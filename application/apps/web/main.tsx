import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  UsersRound,
  Check,
  ChevronDown,
  Cpu,
  Palette,
  Plus,
  Save,
  Undo2,
  X,
  Pencil,
} from "lucide-react";
import {
  nameSchema,
  updateCharterSchema,
  modelSettingsSchema,
  type Charter,
  type Bootstrap,
  type ModelSettings,
} from "../../packages/contracts";
import { Appearance } from "./appearance";
import { api } from "./api";
import { Models } from "./ai";
import { Atom, Preview, type View } from "./preview";
import "@fontsource/anton/latin-400.css";
import "@fontsource/anton/latin-ext-400.css";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/manrope";
import "@fontsource-variable/fraunces";
import "./style.css";
import "./collect/collect.css";
import { Workshops } from "./collect/home";
import { Participant } from "./collect/participant";
function currentTab() {
  return location.hash === "#ia"
    ? "models"
    : ["#apparence", "#chartes"].includes(location.hash)
      ? "appearance"
      : "workshops";
}

function rememberedCharter() {
  try {
    return localStorage.getItem("charter");
  } catch {
    return null;
  }
}
function App({ initial }: { initial: Bootstrap }) {
  const [charters, setCharters] = useState(initial.charters);
  const [draft, setDraft] = useState(
    () => initial.charters.find((c) => c.id === rememberedCharter()) ?? initial.charters[0]!,
  );
  const saved = charters.find((c) => c.id === draft.id)!;
  const [models, setModels] = useState(initial.models);
  const [savedModels, rememberModels] = useState(initial.models);
  const [tab, setTab] = useState(currentTab);
  const [view, show] = useState<View>("groups");
  const [index, pick] = useState(0);
  const [busy, working] = useState(false);
  const [invalid, flag] = useState(false);
  const [reset, remount] = useState(0);
  const [feedback, notify] = useState("");
  const [error, report] = useState("");
  const [newName, name] = useState("");
  const [renaming, rename] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const { id, ...payload } = draft;
  const editingModels = tab === "models";
  const dirty = editingModels
    ? JSON.stringify(models) !== JSON.stringify(savedModels)
    : invalid || JSON.stringify(saved) !== JSON.stringify(draft);
  const valid = editingModels
    ? modelSettingsSchema.safeParse(models).success
    : !invalid && updateCharterSchema.safeParse(payload).success;
  const title = {
    workshops: "Ateliers",
    appearance: "Chartes graphiques",
    models: "Intelligence artificielle",
  }[tab];
  const urlFor = (page: typeof tab) =>
    page === "models" ? "#ia" : page === "appearance" ? "#chartes" : "#ateliers";
  function resetMessages() {
    notify("");
    report("");
  }
  function choose(c: Charter) {
    try {
      localStorage.setItem("charter", c.id);
    } catch {
      /* The current selection also works without browser storage. */
    }
    setDraft(c);
    flag(false);
    remount((x) => x + 1);
    resetMessages();
  }
  function cancel() {
    setModels(savedModels);
    choose(saved);
  }
  function leave() {
    return !dirty || confirm("Abandonner les modifications non enregistrées ?");
  }
  function navigate(page: typeof tab) {
    if (page !== tab && !busy && leave()) {
      cancel();
      setTab(page);
    } else page = tab;
    history.replaceState(null, "", urlFor(page));
  }
  useEffect(() => {
    document.title = title + " · Idéosphère";
  }, [title]);
  useEffect(() => {
    function change() {
      navigate(currentTab());
    }
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("hashchange", change);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("beforeunload", warn);
    };
  });
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => notify(""), 3800);
    return () => clearTimeout(timer);
  }, [feedback]);
  function openName(edit = false) {
    resetMessages();
    rename(edit);
    name(edit ? draft.name : "");
    dialog.current?.showModal();
    const input = dialog.current?.querySelector("input");
    input?.focus();
    input?.select();
  }
  const duplicate = charters.some(
    (c) =>
      c.name.trim().toLocaleLowerCase("fr") === newName.trim().toLocaleLowerCase("fr") &&
      (!renaming || c.id !== id),
  );
  async function submit(create = false) {
    if (busy || !valid) return;
    working(true);
    resetMessages();
    try {
      if (editingModels) {
        const result = await api<ModelSettings>("models", "PUT", models);
        setModels(result);
        rememberModels(result);
        notify("Réglages IA enregistrés pour tous les ateliers.");
      } else {
        const result = await (create
          ? api<Charter>("charters", "POST", { name: newName.trim(), theme: draft.theme })
          : api<Charter>("charters/" + id, "PUT", payload));
        setCharters(create ? [...charters, result] : charters.map((c) => (c.id === id ? result : c)));
        choose(result);
        if (create) {
          dialog.current?.close();
          setTab("appearance");
          history.replaceState(null, "", "#chartes");
        }
        notify(
          create
            ? "Charte créée. Vous pouvez ajuster les couleurs et les polices."
            : "Charte enregistrée. Les ateliers existants gardent leur apparence.",
        );
      }
    } catch (e) {
      report((e as Error).message);
    } finally {
      working(false);
    }
  }
  function confirmName(event: FormEvent) {
    event.preventDefault();
    if (duplicate || !nameSchema.safeParse(newName).success) return;
    if (renaming) {
      setDraft({ ...draft, name: newName.trim() });
      dialog.current?.close();
    } else void submit(true);
  }
  return (
    <>
      <header className="top">
        <div className="shell">
          <div className="brand">
            <Atom />
            <b>
              IDÉO
              <br />
              SPHÈRE
            </b>
          </div>
          <nav aria-label="Navigation principale">
            <button aria-pressed={tab === "workshops"} onClick={() => navigate("workshops")}>
              <UsersRound /> Ateliers
            </button>
            <button
              aria-label="Chartes graphiques"
              aria-pressed={tab === "appearance"}
              onClick={() => navigate("appearance")}
            >
              <Palette />{" "}
              <span>
                Chartes<span className="nav-full"> graphiques</span>
              </span>
            </button>
            <button
              aria-label="Intelligence artificielle"
              aria-pressed={editingModels}
              onClick={() => navigate("models")}
            >
              <Cpu />
              <span className="nav-full">Intelligence artificielle</span>
              <span className="nav-brief">IA</span>
            </button>
          </nav>
          <div className="actions" hidden={tab === "workshops"}>
            {dirty && (
              <button
                className="subtle cancel"
                disabled={busy}
                onClick={cancel}
                aria-label="Annuler les modifications"
              >
                <Undo2 />
                <span>Annuler</span>
              </button>
            )}
            <button
              className="primary"
              onClick={() => submit()}
              disabled={!dirty || !valid || busy}
              aria-label="Enregistrer"
            >
              {feedback ? <Check /> : <Save />}
              <span>{busy ? "Enregistrement…" : "Enregistrer"}</span>
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        <div className="intro">
          <h1>{title}</h1>
          {tab === "appearance" && (
            <div className="charter-tools">
              <div className="select">
                <select
                  id="charter"
                  aria-label="Charte à modifier"
                  disabled={busy}
                  value={id}
                  onChange={(e) => {
                    if (leave()) choose(charters.find((c) => c.id === e.target.value)!);
                  }}
                >
                  {charters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id === id ? draft.name : c.name}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </div>
              <button
                className="square"
                onClick={() => openName(true)}
                disabled={busy}
                title="Renommer la charte"
                aria-label="Renommer la charte"
              >
                <Pencil />
              </button>
              <button
                className="new-charter"
                onClick={() => openName()}
                disabled={busy || !valid}
                aria-label="Nouvelle charte"
              >
                <Plus />
                <span>Nouvelle charte</span>
              </button>
            </div>
          )}
        </div>
        <div
          role="status"
          className={error || feedback || (dirty && !valid) ? "status" : "status empty"}
        >
          {error || feedback || (dirty && !valid ? "Vérifiez les réglages avant d’enregistrer." : "")}
        </div>
        <div inert={busy} className="workspace">
          <div hidden={tab !== "workshops"}>
            <Workshops
              desktop={initial.desktop}
              charter={saved}
              charters={charters}
              choose={choose}
              add={() => openName()}
            />
          </div>
          {tab === "appearance" && (
            <div className="layout">
              <Appearance
                key={reset}
                draft={draft}
                patch={(theme) => {
                  setDraft({ ...draft, theme });
                  resetMessages();
                }}
                flag={flag}
                show={show}
                view={view}
                index={index}
                pick={pick}
              />
              <Preview
                name={draft.name}
                theme={draft.theme}
                view={view}
                show={show}
                index={index}
                pick={pick}
              />
            </div>
          )}
          {editingModels && (
            <Models
              key={reset}
              draft={models}
              configured={initial.configured}
              dirty={dirty}
              change={(ai) => {
                setModels({ ...models, ai });
                resetMessages();
              }}
            />
          )}
        </div>
      </main>
      <dialog
        ref={dialog}
        onClose={() => report("")}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        aria-labelledby="create-title"
      >
        <form onSubmit={confirmName}>
          <div className="line">
            <h2 id="create-title">{renaming ? "Renommer la charte" : "Nouvelle charte"}</h2>
            <button
              type="button"
              className="square"
              onClick={() => dialog.current?.close()}
              disabled={busy}
              aria-label="Fermer"
            >
              <X />
            </button>
          </div>
          <label htmlFor="new-name">Nom de la charte</label>
          <input
            id="new-name"
            autoFocus
            maxLength={64}
            value={newName}
            disabled={busy}
            onChange={(e) => {
              name(e.target.value);
              report("");
            }}
            required
            placeholder="Ex. Séminaire de rentrée"
          />
          <p>
            {renaming
              ? "Le nouveau nom sera appliqué à l’enregistrement."
              : "La nouvelle charte reprend les couleurs et les polices de « " +
                draft.name +
                " ». Vous pourrez ensuite les modifier."}
          </p>
          {(error || duplicate) && (
            <p role="alert" className="row-error">
              {error || "Une charte porte déjà ce nom."}
            </p>
          )}
          <button className="primary" disabled={!newName.trim() || busy || duplicate}>
            {renaming ? (
              <>
                <Check />
                Renommer
              </>
            ) : (
              <>
                <Plus />
                Créer la charte
              </>
            )}
          </button>
        </form>
      </dialog>
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
root.render(<p className="loading">Ouverture d’Idéosphère…</p>);
const query = new URLSearchParams(location.search);
if (query.has("participer")) root.render(<Participant code={query.get("participer") || ""} />);
else {
  // Participant phones do not need the facilitator's layout and comparison tools.
  const screen = query.has("atelier")
    ? import("./collect/projection").then(({ Projection }) => (
        <Projection id={query.get("atelier") || ""} />
      ))
    : query.has("jouer")
      ? import("./collect/player").then(({ Player }) => <Player />)
      : api<Bootstrap>("settings").then((data) => <App initial={data} />);
  screen
    .then((page) => root.render(page))
    .catch((error) =>
      root.render(
        <div className="loading" role="alert">
          <p>{error.message}</p>
          <button className="primary" onClick={() => location.reload()}>
            Réessayer
          </button>
        </div>,
      ),
    );
}
