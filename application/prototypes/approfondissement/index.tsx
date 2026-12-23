import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
  Atom,
  Monitor,
  Smartphone,
  SlidersHorizontal,
  LayoutGrid,
  PanelsTopLeft,
  Columns3,
  Users,
  ChevronRight,
  ChevronLeft,
  Undo2,
  Redo2,
  Download,
  Check,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  PenLine,
  Play,
  Square,
  X,
  AudioLines,
  ArrowRight,
  Save,
} from "lucide-react";
import { emblems } from "../../apps/web/collect/emblems";
const names = [
  "Préparer l’ordre du jour",
  "Respecter les horaires",
  "Partager la parole",
  "Choisir les participants",
  "Suivre les décisions",
  "Réinventer les formats",
];
const colors = ["#55dfb0", "#ffa451", "#b092ff", "#415ed6", "#ff91b9", "#ffe378"];
const icons = [12, 1, 6, 14, 3, 11];
const answers = [
  [
    "Partager un ordre du jour 48 h avant chaque réunion.",
    "Préparer un modèle avec une décision attendue par sujet.",
    "Léa",
    "Dès lundi",
    "Tous les sujets ont un objectif clair.",
  ],
  ["Tester des réunions de 25 minutes.", "Nommer un gardien du temps et afficher le minuteur.", "Yanis"],
  ["Donner la parole à chacun dès le début.", "Ouvrir avec un tour de table de 30 secondes."],
  [
    "Inviter uniquement les personnes concernées.",
    "Distinguer les décideurs des personnes à informer.",
    "Maya",
    "Au prochain comité",
  ],
  [
    "Tenir un registre partagé des décisions.",
    "Réserver les cinq dernières minutes pour le remplir.",
    "Noé",
    "Chaque vendredi",
    "Chaque décision a un responsable.",
  ],
  ["Expérimenter les points d’équipe en marchant."],
];
const fields = [
  "Quelle action lancer ?",
  "Par quoi commencer ?",
  "Qui s’en charge ?",
  "Pour quand ?",
  "Comment mesurer le succès ?",
].map((title, id) => ({
  title,
  id,
  hint: [
    "Formulez votre proposition en une phrase.",
    "Décrivez le premier geste concret.",
    "Indiquez les personnes volontaires.",
    "Précisez une date ou une fréquence.",
    "Choisissez un signe observable.",
  ][id],
}));
const blank = () => ({ title: "", people: 0, values: {}, sources: {} });
const initial = {
  title: "Fiche action",
  question: "Comment améliorer nos réunions ?",
  fields,
  n: 6,
  mode: 2,
  groups: names.map((title, i) => ({
    ...blank(),
    title,
    people: [4, 3, 5, 4, 3, 4][i],
    values: { ...answers[i] },
  })),
};
const key = "ideo-fiches-demo-1";
function read() {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") || initial;
  } catch {
    return initial;
  }
}
const num = (i) => String(i + 1).padStart(2, "0");
function paint(i) {
  return {
    "--tile-fill": colors[i % 6],
    "--ink": i % 6 === 3 ? "#fff9ee" : "#270e32",
  } as React.CSSProperties;
}
function App() {
  const [data, set] = useState(read),
    [page, go] = useState(innerWidth < 650 ? 1 : 2),
    [view, show] = useState(0),
    [idx, focus] = useState(2),
    [field, pick] = useState(0),
    [joined, join] = useState(false),
    [notice, say] = useState(""),
    [draft, edit] = useState<any>(),
    [preview, propose] = useState<any[]>([]),
    [playing, play] = useState(false),
    [saved, save] = useState(true);
  const past = useRef<any[]>([]),
    future = useRef<any[]>([]),
    touch = useRef(0);
  const groups = data.groups.slice(0, data.n),
    i = Math.min(idx, data.n - 1),
    g = groups[i],
    fs = data.fields,
    f = fs.find((x) => x.id === field) || fs[0];
  const done = (x) => fs.filter((t) => x.values[t.id]?.trim()).length;
  function commit(next) {
    past.current.push(data);
    future.current = [];
    set(next);
  }
  function change(fn) {
    let next = structuredClone(data);
    fn(next);
    commit(next);
  }
  function resetUI() {
    play(false);
    propose([]);
    edit(null);
  }
  function undo(back) {
    const [from, to] = back ? [past, future] : [future, past];
    if (from.current.length) {
      to.current.push(data);
      set(from.current.pop());
      resetUI();
    }
  }
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(data));
      save(true);
    } catch {
      save(false);
    }
  }, [data]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => say(""), 2400);
    return () => clearTimeout(t);
  }, [notice]);
  function open(x, v = 1) {
    focus(x);
    show(v);
    resetUI();
    window.scrollTo(0, 0);
  }
  function switchTo(p) {
    go(p);
    if (p === 1) join(false);
    resetUI();
    window.scrollTo(0, 0);
  }
  function advance(by) {
    open((i + by + groups.length) % groups.length);
  }
  useEffect(() => {
    function keyboard(e) {
      if (page === 2 && view === 1 && !draft && ["ArrowRight", "ArrowLeft"].includes(e.key))
        advance(e.key === "ArrowRight" ? 1 : -1);
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  function startEdit(j, t) {
    edit({ j, t, text: groups[j].values[t.id] || "" });
  }
  function put(j, id, text, source = "") {
    change((d) => {
      d.groups[j].values[id] = text;
      if (source) d.groups[j].sources[id] = source;
    });
    edit(null);
  }
  function download() {
    let text = [
      data.question,
      data.title,
      ...groups.flatMap((x, j) => [
        "",
        "Groupe " + num(j) + " · " + x.title,
        ...fs.map(
          (t) =>
            t.title +
            "\n" +
            (x.values[t.id] || "—") +
            (x.sources[t.id] ? "\nExtrait audio · " + x.sources[t.id] : ""),
        ),
      ]),
    ].join("\n\n");
    let a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    a.download = "Fiches-atelier.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const segments = (labels, active, on) => (
    <div className="segments">
      {labels.map(([Icon, text], j) => (
        <button key={text} aria-pressed={j === active} onClick={() => on(j)}>
          <Icon />
          {text}
        </button>
      ))}
    </div>
  );
  function progress(x) {
    return (
      <div className="progress">
        <div>
          {fs.map((t) => (
            <i key={t.id} className={x.values[t.id]?.trim() ? "yes" : ""} />
          ))}
        </div>
        <b>
          {done(x)} / {fs.length}
        </b>
        {done(x) === fs.length && <Check />}
      </div>
    );
  }
  function cap(x, j) {
    return (
      <div className="row cap">
        <span>Groupe {num(j)}</span>
        <span>
          <Users />
          {x.people}
        </span>
      </div>
    );
  }
  function mosaic() {
    return (
      <div className="grid">
        {groups.map((x, j) => (
          <button className="tile" key={j} style={paint(j)} onClick={() => open(j)}>
            {cap(x, j)}
            <div className="headline">
              <h2>{x.title || "Groupe " + num(j)}</h2>
              {emblems[icons[j % 6]]}
            </div>
            <div className="excerpt">{x.values[fs[0].id] || "En attente d’une première réponse"}</div>
            {progress(x)}
          </button>
        ))}
      </div>
    );
  }
  function answer(x, j, t) {
    return (
      <div className="answer" key={t.id}>
        <button onClick={() => startEdit(j, t)}>
          <small>
            {t.title}
            <PenLine size={16} />
          </small>
          {x.values[t.id] || <em>À compléter</em>}
        </button>
        {x.sources[t.id] && (
          <details>
            <summary>Source audio simulée</summary>« {x.sources[t.id]} »
          </details>
        )}
      </div>
    );
  }
  function present() {
    return (
      <>
        <div className="row pager">
          <button disabled={groups.length === 1} onClick={() => advance(-1)}>
            <ChevronLeft />
            Précédent
          </button>
          <span>
            {i + 1} / {groups.length}
          </span>
          <button disabled={groups.length === 1} onClick={() => advance(1)}>
            Suivant
            <ChevronRight />
          </button>
        </div>
        <article
          key={i}
          style={paint(i)}
          onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            let dx = e.changedTouches[0].clientX - touch.current;
            if (Math.abs(dx) > 65) advance(dx > 0 ? -1 : 1);
          }}
        >
          <aside>
            {cap(g, i)}
            {emblems[icons[i % 6]]}
            <h2>{g.title}</h2>
            {progress(g)}
          </aside>
          <section>{fs.map((t) => answer(g, i, t))}</section>
        </article>
      </>
    );
  }
  function compare() {
    return (
      <>
        <label className="compare">
          Champ à comparer
          <select value={f.id} onChange={(e) => pick(+e.target.value)}>
            {fs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
        <div className="grid">
          {groups.map((x, j) => (
            <div className="tile short" key={j} style={paint(j)}>
              <button onClick={() => open(j)}>
                Groupe {num(j)}
                <ChevronRight />
              </button>
              <h2>{x.title}</h2>
              {answer(x, j, f)}
            </div>
          ))}
        </div>
      </>
    );
  }
  const audio = [
    {
      id: 1,
      quote: "Pour commencer, on va faire un essai à la prochaine réunion d’équipe.",
      text: "Faire un essai à la prochaine réunion d’équipe.",
    },
    {
      id: 2,
      quote: "Camille a proposé de s’en charger, mais elle doit encore confirmer.",
      text: "Camille, sous réserve de confirmation.",
    },
    {
      id: 3,
      quote: "On se donne jusqu’à vendredi prochain pour le premier essai.",
      text: "Vendredi prochain pour le premier essai.",
    },
  ].filter((a) => fs.some((t) => t.id === a.id && t.title === fields[a.id].title));
  const [step, stepTo] = useState(0);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (data.mode === 2) propose((p) => [...p, audio[step]]);
      if (step + 1 >= audio.length) {
        if (data.mode === 1) propose(audio);
        play(false);
      } else stepTo(step + 1);
    }, 1300);
    return () => clearTimeout(timer);
  }, [playing, step]);
  function audioDemo() {
    return (
      <div className="audio">
        <b>
          <AudioLines />
          Extrait simulé · {data.mode === 2 ? "En direct" : "En différé"}
        </b>
        {!audio.length ? (
          <p>L’extrait de démonstration concerne les champs d’origine de la fiche action.</p>
        ) : (
          <>
            <button
              className="solid"
              onClick={() => {
                if (playing) {
                  play(false);
                  if (data.mode === 1) propose(audio.slice(0, step + 1));
                } else {
                  propose([]);
                  stepTo(0);
                  play(true);
                }
              }}
            >
              {playing ? (
                <>
                  <Square />
                  Arrêter
                </>
              ) : (
                <>
                  <Play />
                  Simuler la discussion
                </>
              )}
            </button>
            {playing && <p role="status">« {audio[step].quote} »</p>}
            {preview.map((a) => (
              <div key={a.id} className="suggest">
                <small>{fs.find((t) => t.id === a.id).title}</small>
                <p>« {a.quote} »</p>
                {g.values[a.id] && <p>Réponse actuelle · {g.values[a.id]}</p>}
                <strong>{a.text}</strong>
                <div>
                  <button onClick={() => propose(preview.filter((v) => v !== a))}>Écarter</button>
                  <button
                    className="solid"
                    onClick={() => {
                      put(i, a.id, a.text, a.quote);
                      propose(preview.filter((v) => v !== a));
                    }}
                  >
                    {g.values[a.id] ? "Remplacer" : "Appliquer"}
                  </button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    );
  }
  function phone() {
    return (
      <div className="phone">
        <div className="row">
          <small>{data.title}</small>
          {joined && (
            <button
              onClick={() => {
                join(false);
                resetUI();
              }}
            >
              Changer de groupe
            </button>
          )}
        </div>
        {!joined ? (
          <>
            <p className="prompt">{data.question}</p>
            <h2>Quel est ton groupe ?</h2>
            {groups.map((x, j) => (
              <button
                className="pick"
                key={j}
                style={paint(j)}
                onClick={() => {
                  focus(j);
                  join(true);
                  window.scrollTo(0, 0);
                }}
              >
                {num(j)} · {x.title}
                <ChevronRight />
              </button>
            ))}
          </>
        ) : (
          <>
            <p className="prompt">{data.question}</p>
            <div className="mobilecap" style={paint(i)}>
              <small>Groupe {num(i)}</small>
              <h2>{g.title}</h2>
              {progress(g)}
            </div>
            {data.mode > 0 && audioDemo()}
            {fs.map((t) => answer(g, i, t))}
            <button
              className="solid"
              onClick={() => {
                switchTo(2);
                open(i);
              }}
            >
              Voir la fiche sur grand écran
              <ArrowRight />
            </button>
          </>
        )}
      </div>
    );
  }
  function storeTemplate() {
    const title = data.title.trim();
    if (!title) return;
    change((d) => {
      d.templates ??= [];
      const existing = d.templates.find((t) => t.title === title);
      if (existing) existing.fields = structuredClone(fs);
      else d.templates.push({ title, fields: structuredClone(fs) });
    });
    say("Modèle enregistré");
  }
  function prep() {
    return (
      <div className="prep">
        <div className="row">
          <h1>Préparer l’approfondissement</h1>
          <button className="solid" onClick={() => switchTo(1)}>
            Tester sur téléphone
            <Smartphone />
          </button>
        </div>
        <div className="columns">
          <section>
            <label>
              Question de travail
              <input value={data.question} onChange={(e) => change((d) => (d.question = e.target.value))} />
            </label>
            <div className="row">
              <h3>Sous-groupes</h3>
              <span>
                <button disabled={data.n <= 1} onClick={() => change((d) => d.n--)}>
                  −
                </button>
                {data.n}
                <button
                  disabled={data.n >= 60}
                  onClick={() =>
                    change((d) => {
                      if (!d.groups[d.n]) d.groups.push({ ...blank(), title: "Groupe " + num(d.n) });
                      d.n++;
                    })
                  }
                >
                  <Plus />
                </button>
              </span>
            </div>
            <p>Attribuez un sujet à chaque groupe. Les effectifs de cette maquette sont fictifs.</p>
            {groups.map((x, j) => (
              <label className="subject" key={j} style={paint(j)}>
                <b>{num(j)}</b>
                <input
                  aria-label={"Sujet du groupe " + (j + 1)}
                  value={x.title}
                  onChange={(e) => change((d) => (d.groups[j].title = e.target.value))}
                />
              </label>
            ))}
            <label>
              Contribution
              <select value={data.mode} onChange={(e) => change((d) => (d.mode = +e.target.value))}>
                {["Écrit", "Écrit et audio différé", "Écrit et audio en direct"].map((l, k) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </section>
          <section>
            <div className="library">
              <label>
                Modèles de fiches
                <select
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const model = e.target.value === "start" ? initial : data.templates[+e.target.value];
                    change((d) => {
                      d.fields = structuredClone(model.fields);
                      d.title = model.title;
                    });
                    say("Modèle appliqué aux groupes");
                  }}
                >
                  <option disabled value="">
                    Charger un modèle…
                  </option>
                  <option value="start">Fiche action · modèle initial</option>
                  {(data.templates || []).map((t, j) => (
                    <option key={j} value={j}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Nom du modèle
                <input value={data.title} onChange={(e) => change((d) => (d.title = e.target.value))} />
              </label>
              <button
                className="soft"
                disabled={!data.title.trim() || fs.some((t) => !t.title.trim())}
                onClick={storeTemplate}
              >
                <Save />
                {data.templates?.some((t) => t.title === data.title.trim())
                  ? "Mettre à jour le modèle"
                  : "Enregistrer le modèle"}
              </button>
              <p>
                Seuls les intitulés et les consignes sont enregistrés dans le modèle. Les réponses restent
                liées à leur champ dans chaque groupe.
              </p>
            </div>
            <h3>Champs de la fiche</h3>
            {fs.map((t, j) => (
              <div className="field" key={t.id}>
                <div className="row">
                  <b>Champ {j + 1}</b>
                  <span>
                    {[-1, 1].map((by) => (
                      <button
                        key={by}
                        title={by < 0 ? "Monter" : "Descendre"}
                        disabled={!fs[j + by]}
                        onClick={() =>
                          change((d) => {
                            d.fields.splice(j + by, 0, ...d.fields.splice(j, 1));
                          })
                        }
                      >
                        {by < 0 ? <ArrowUp /> : <ArrowDown />}
                      </button>
                    ))}
                    <button
                      title="Retirer ce champ"
                      disabled={fs.length === 1}
                      onClick={() => change((d) => d.fields.splice(j, 1))}
                    >
                      <Trash2 />
                    </button>
                  </span>
                </div>
                <input
                  aria-label="Intitulé"
                  placeholder="Intitulé"
                  value={t.title}
                  onChange={(e) => change((d) => (d.fields[j].title = e.target.value))}
                />
                <input
                  aria-label="Consigne"
                  placeholder="Consigne facultative"
                  value={t.hint}
                  onChange={(e) => change((d) => (d.fields[j].hint = e.target.value))}
                />
              </div>
            ))}
            <button
              className="soft"
              onClick={() =>
                change((d) => d.fields.push({ id: Date.now(), title: "Nouvelle question", hint: "" }))
              }
            >
              <Plus />
              Ajouter un champ
            </button>
          </section>
        </div>
      </div>
    );
  }
  return (
    <div className={"page p" + page}>
      <header>
        <div className="brand">
          <Atom />
          Idéosphère <small>Maquette</small>
        </div>
        {segments(
          [
            [SlidersHorizontal, "Préparation"],
            [Smartphone, "Téléphone"],
            [Monitor, "Grand écran"],
          ],
          page,
          switchTo,
        )}
      </header>
      <main>
        {page === 0 ? (
          prep()
        ) : page === 1 ? (
          phone()
        ) : (
          <>
            <div className="row top">
              <div>
                <div className="meta">Approfondissement · {data.title}</div>
                <h1>{data.question}</h1>
              </div>
              {segments(
                [
                  [LayoutGrid, "Mosaïque"],
                  [PanelsTopLeft, "Présentation"],
                  [Columns3, "Comparaison"],
                ],
                view,
                (v) => show(v),
              )}
            </div>
            {view === 0 ? mosaic() : view === 1 ? present() : compare()}
          </>
        )}
      </main>
      <footer>
        <span>
          {page === 2 ? (
            <>
              <Users />
              {groups.reduce((n, x) => n + x.people, 0)} participants ·{" "}
              {groups.filter((x) => done(x) === fs.length).length} / {groups.length} fiches complètes
            </>
          ) : saved ? (
            "Enregistré sur ce navigateur"
          ) : (
            "Session en mémoire"
          )}
        </span>
        <div>
          <button title="Annuler" disabled={!past.current.length || playing} onClick={() => undo(true)}>
            <Undo2 />
          </button>
          <button title="Rétablir" disabled={!future.current.length || playing} onClick={() => undo(false)}>
            <Redo2 />
          </button>
          <button className="solid" onClick={download}>
            <Download />
            Exporter
          </button>
        </div>
      </footer>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {draft && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => edit(null)}
        >
          <div className="row">
            <small>Groupe {num(draft.j)}</small>
            <button aria-label="Fermer" onClick={() => edit(null)}>
              <X />
            </button>
          </div>
          <h2>{draft.t.title}</h2>
          <p>{draft.t.hint}</p>
          <textarea
            autoFocus
            value={draft.text}
            onChange={(e) => edit({ ...draft, text: e.target.value })}
          />
          <div className="row">
            <button onClick={() => edit(null)}>Annuler</button>
            <button className="solid" onClick={() => put(draft.j, draft.t.id, draft.text)}>
              <Check />
              Enregistrer
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
