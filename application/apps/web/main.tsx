import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  UsersRound,
  Check,
  ChevronDown,
  Cpu,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Undo2,
  X,
} from "lucide-react";
import {
  colors,
  fonts,
  lowContrast,
  nameSchema,
  original,
  updateSchema,
  type Bootstrap,
  type Color,
  type Profile,
  type Theme,
} from "../../packages/contracts";
import { api } from "./api";
import { Models } from "./ai";
import { Atom, Preview } from "./preview";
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
    : location.hash === "#apparence"
      ? "appearance"
      : "workshops";
}

const presets: [string, Theme][] = [
  ["Idéosphère", original],
  [
    "Océan",
    {
      background: "#092F48",
      words: "#8AD6FF",
      highlight: "#FFE66E",
      ink: "#F6FDFF",
      heading: "manrope",
      body: "dm",
    },
  ],
  [
    "Argile",
    {
      background: "#FFF1DB",
      words: "#973A17",
      highlight: "#185643",
      ink: "#381A19",
      heading: "fraunces",
      body: "manrope",
    },
  ],
];
function Appearance({
  draft,
  patch,
  invalid,
  flag,
}: {
  draft: Profile;
  patch: (p: Partial<Profile>) => void;
  invalid: Color[];
  flag: (key: Color, bad: boolean) => void;
}) {
  const { theme } = draft;
  const [values, setValues] = useState<Partial<Record<Color, string>>>({});
  const contrast = lowContrast(theme);
  function paint(key: Color, v: string) {
    const clean = "#" + v.replace(/^#/, "").toUpperCase();
    const valid = /^#[0-9A-F]{6}$/.test(clean);
    setValues((s) => ({ ...s, [key]: valid ? clean : v }));
    flag(key, !valid);
    if (valid) patch({ theme: { ...theme, [key]: clean } });
  }
  function preset(t: Theme) {
    setValues({});
    for (const key of invalid) flag(key, false);
    patch({ theme: t });
  }
  return (
    <section className="editor" aria-label="Apparence du client">
      <div className="group">
        <div className="line">
          <h2>Couleurs</h2>
          <button
            className="subtle"
            onClick={() => preset(original)}
            title="Rétablir les couleurs et les polices d’Idéosphère"
          >
            <RotateCcw /> Rétablir
          </button>
        </div>
        <div className="color-grid">
          {(Object.keys(colors) as Color[]).map((key) => (
            <div key={key}>
              <label htmlFor={"hex-" + key}>{colors[key]}</label>
              <div className="color-field">
                <input
                  type="color"
                  aria-label={"Choisir la couleur · " + colors[key]}
                  value={theme[key]}
                  onChange={(event) => paint(key, event.target.value)}
                />
                <input
                  id={"hex-" + key}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={7}
                  aria-invalid={invalid.includes(key)}
                  value={values[key] ?? theme[key]}
                  onFocus={(e) => e.target.select()}
                  onChange={(event) => paint(key, event.target.value)}
                />
              </div>
            </div>
          ))}
        </div>
        {!!invalid.length && (
          <p className="row-error">Utilisez six chiffres hexadécimaux, par exemple #E894FF.</p>
        )}
        {!!contrast.length && (
          <p className="row-error">
            Contraste insuffisant avec le fond pour{" "}
            {contrast.map((k) => colors[k].toLowerCase()).join(", ")}. Visez un rapport de 4,5 ou plus.
          </p>
        )}
      </div>
      <div className="group">
        <h2>Typographies</h2>
        {(["heading", "body"] as const).map((key) => (
          <div className="type-row" key={key}>
            <label htmlFor={key}>{key === "heading" ? "Titres et mots-clés" : "Texte courant"}</label>
            <div className={"select font-" + theme[key]}>
              <select
                id={key}
                value={theme[key]}
                onChange={(event) => patch({ theme: { ...theme, [key]: event.target.value } })}
              >
                {Object.entries(fonts)
                  .filter(([id]) => key !== "body" || id !== "anton")
                  .map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
              </select>
              <ChevronDown />
            </div>
          </div>
        ))}
      </div>
      <div className="group">
        <h2>Chartes de départ</h2>
        <div className="presets">
          {presets.map(([label, t]) => (
            <button
              key={label}
              aria-pressed={Object.entries(t).every(([k, v]) => theme[k as keyof Theme] === v)}
              onClick={() => preset(t)}
            >
              <span className="palette">
                {[t.background, t.words, t.highlight].map((c) => (
                  <i key={c} style={{ background: c }} />
                ))}
              </span>
              {label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function App({ initial }: { initial: Bootstrap }) {
  const [profiles, setProfiles] = useState(initial.profiles);
  const [draft, setDraft] = useState(
    () => initial.profiles.find((p) => p.id === localStorage.getItem("profile")) ?? initial.profiles[0]!,
  );
  const [tab, setTab] = useState(currentTab);
  useEffect(() => {
    document.title =
      { workshops: "Ateliers", appearance: "Apparence", models: "Intelligence artificielle" }[tab] +
      " · Idéosphère";
  }, [tab]);
  useEffect(() => {
    const navigate = () => setTab(currentTab());
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  function openTab(value: "appearance" | "models" | "workshops") {
    history.replaceState(
      null,
      "",
      value === "models" ? "#ia" : value === "appearance" ? "#apparence" : "#ateliers",
    );
    setTab(value);
  }
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<Color[]>([]);
  const [reset, setReset] = useState(0);
  const [newName, setNewName] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const saved = profiles.find((p) => p.id === draft.id)!;
  const { id, ...payload } = draft;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved) || !!invalid.length;
  const valid = !invalid.length && updateSchema.safeParse(payload).success;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    const timer = setTimeout(() => setFeedback(""), 3800);
    return () => clearTimeout(timer);
  }, [feedback]);
  function patch(data: Partial<Profile>) {
    setDraft({ ...draft, ...data });
    setFeedback("");
    setError("");
  }
  function choose(profile: Profile) {
    localStorage.setItem("profile", profile.id);
    setDraft(profile);
    setError("");
    setFeedback("");
    setInvalid([]);
    setReset((x) => x + 1);
  }
  function leave() {
    return !dirty || confirm("Abandonner les modifications non enregistrées de ce profil ?");
  }
  async function submit(create = false) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const result = await (create
        ? api<Profile>("clients", "POST", { name: newName })
        : api<Profile>("clients/" + id, "PUT", payload));
      setProfiles(create ? [...profiles, result] : profiles.map((p) => (p.id === id ? result : p)));
      choose(result);
      setNewName("");
      dialog.current?.close();
      setFeedback(create ? "Client créé" : "Modifications enregistrées");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function newClient(event: FormEvent) {
    event.preventDefault();
    if (nameSchema.safeParse(newName).success && leave()) void submit(true);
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
          <div className="client">
            <label htmlFor="client">Client</label>
            <div className="select">
              <select
                id="client"
                value={id}
                disabled={busy}
                onChange={(event) => {
                  if (leave()) choose(profiles.find((p) => p.id === event.target.value)!);
                }}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
            <button
              className="square"
              title="Créer un client"
              aria-label="Créer un client"
              disabled={busy}
              onClick={() => {
                setError("");
                dialog.current?.showModal();
              }}
            >
              <Plus />
            </button>
          </div>
          <div className="actions" hidden={tab === "workshops" && !dirty}>
            {dirty && (
              <button
                className="subtle cancel"
                disabled={busy}
                onClick={() => choose(saved)}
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
          <h1>{tab === "workshops" ? "Ateliers" : "Réglages client"}</h1>
          <nav aria-label="Navigation principale">
            <button aria-pressed={tab === "workshops"} onClick={() => openTab("workshops")}>
              <UsersRound /> Ateliers
            </button>
            <button aria-pressed={tab === "appearance"} onClick={() => openTab("appearance")}>
              <Palette /> Apparence
            </button>
            <button aria-pressed={tab === "models"} onClick={() => openTab("models")}>
              <Cpu /> Intelligence artificielle
            </button>
          </nav>
        </div>
        <div
          role="status"
          className={error || feedback || (dirty && !valid) ? "status" : "status empty"}
        >
          {error ||
            feedback ||
            (dirty && !valid
              ? "Vérifiez les réglages " +
                (invalid.length || lowContrast(draft.theme).length
                  ? "d’apparence"
                  : "d’intelligence artificielle") +
                " avant d’enregistrer."
              : "")}
        </div>
        <div inert={busy} className="workspace">
          <div hidden={tab !== "workshops"}>
            <Workshops key={id} profile={saved} dirty={dirty} />
          </div>
          <div className="layout" hidden={tab !== "appearance"}>
            <Appearance
              key={reset}
              draft={draft}
              patch={patch}
              invalid={invalid}
              flag={(key, bad) =>
                setInvalid((old) => [...old.filter((k) => k !== key), ...(bad ? [key] : [])])
              }
            />
            <Preview key={id} name={draft.name} theme={draft.theme} />
          </div>
          {tab === "models" && (
            <Models
              key={id + reset}
              draft={draft}
              configured={initial.configured}
              dirty={dirty}
              change={(ai) => patch({ ai })}
            />
          )}
        </div>
      </main>
      <dialog ref={dialog} onClose={() => setError("")} aria-labelledby="create-title">
        <form onSubmit={newClient}>
          <div className="line">
            <h2 id="create-title">Créer un client</h2>
            <button
              type="button"
              className="square"
              onClick={() => dialog.current?.close()}
              aria-label="Fermer"
            >
              <X />
            </button>
          </div>
          <label htmlFor="new-name">Nom du client</label>
          <input
            id="new-name"
            autoFocus
            maxLength={64}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
          />
          <p>
            Le nouveau profil reprend la charte Idéosphère et utilise Qwen en local pour les quatre
            tâches de Collect. Les API externes restent bloquées.
          </p>
          {error && (
            <p role="alert" className="row-error">
              {error}
            </p>
          )}
          <button className="primary" disabled={!newName.trim() || busy}>
            <Plus /> Créer le profil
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
