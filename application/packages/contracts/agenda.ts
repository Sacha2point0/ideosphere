export const names = {
  ice: "Icebreaker",
  collect: "Collecte",
  vote: "Priorisation",
  sheet: "Approfondissement",
};
export type Kind = keyof typeof names;
export type Activity = {
  id: string;
  kind: Kind;
  title: string;
  minutes: number;
  prompt: string;
  context: string;
  timer: boolean;
  text: boolean;
  audio: "off" | "later" | "live";
  game: string;
  method: "points" | "mentions";
  points: number;
  scale: string;
  source: string;
  groups: number;
  fields: string[];
  hints?: string[];
  subjects?: string[];
  template?: string;
};
export type Plan = { title: string; start: string; context: string; theme: string; items: Activity[] };
export const games = [
  "La météo du jour",
  "Deux vérités et un mensonge",
  "Le portrait chinois",
  "Jeu personnalisé",
];
export const questions = [
  "Quel temps fait-il dans votre tête ce matin ?",
  "Racontez deux faits vrais et un fait inventé. Au groupe de deviner lequel est faux.",
  "Si votre équipe était un animal, lequel serait-elle et pourquoi ?",
  "",
];
export function activity(kind: Kind, id = crypto.randomUUID() as string): Activity {
  return {
    kind,
    id,
    title: {
      ice: games[0]!,
      collect: "Nouvelle collecte",
      vote: "Choisir nos priorités",
      sheet: "Construire un plan d’action",
    }[kind],
    minutes: { ice: 5, collect: 10, vote: 10, sheet: 30 }[kind],
    prompt: {
      ice: questions[0]!,
      collect: "",
      vote: "Quelles pistes devrions-nous tester en priorité ?",
      sheet: "Décrivez une action concrète à expérimenter dès la prochaine réunion.",
    }[kind],
    context: "",
    timer: true,
    text: true,
    audio: "off",
    game: games[0]!,
    method: "points",
    points: 3,
    scale:
      "Tout à fait prioritaire\nTrès prioritaire\nAssez prioritaire\nPeu prioritaire\nPas du tout prioritaire",
    source: "",
    groups: 6,
    fields: ["Action proposée", "Première étape", "Responsable", "Échéance", "Indicateur de réussite"],
    ...(kind === "sheet"
      ? {
          template: "Fiche action",
          hints: [
            "Formulez votre proposition en une phrase.",
            "Décrivez le premier geste concret.",
            "Indiquez les personnes volontaires.",
            "Précisez une date ou une fréquence.",
            "Choisissez un signe observable.",
          ],
        }
      : {}),
  };
}
export function example(): Plan {
  return {
    title: "Réinventer nos réunions",
    start: "09:00",
    theme: "Idéosphère",
    context: "Faire émerger les irritants des réunions d’équipe et choisir les changements à expérimenter.",
    items: [
      activity("ice", "weather"),
      {
        ...activity("collect", "issues"),
        title: "Identifier les irritants",
        prompt: "Qu’est-ce qui vous fait perdre du temps en réunion ?",
      },
      {
        ...activity("collect", "ideas"),
        title: "Imaginer des solutions",
        minutes: 20,
        prompt: "Comment rendre nos réunions plus utiles ?",
        audio: "live",
      },
      { ...activity("vote", "priorities"), source: "ideas" },
      activity("sheet", "actions"),
      {
        ...activity("collect", "commit"),
        title: "Mon engagement",
        minutes: 15,
        prompt: "Quel geste allez-vous essayer dès votre prochaine réunion ?",
      },
    ],
  };
}
export function lengthLabel(m: number) {
  return m < 60
    ? m + " min"
    : Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : "");
}
export function clock(start: string, offset: number) {
  const [h = 0, m = 0] = start.split(":").map(Number);
  const value = h * 60 + m + offset;
  return (
    [Math.floor(value / 60) % 24, value % 60].map((x) => String(x).padStart(2, "0")).join(":") +
    (value >= 1440 ? " +" + Math.floor(value / 1440) + " j" : "")
  );
}
export function mode(a: Activity) {
  return [
    a.text ? "Texte" : "",
    a.audio === "live" ? "audio en direct" : a.audio === "later" ? "audio différé" : "",
  ]
    .filter(Boolean)
    .join(" et ")
    .replace(/^a/, "A");
}
export function summary(a: Activity) {
  switch (a.kind) {
    case "ice":
      return "Icebreaker";
    case "collect":
      return "Collecte · " + mode(a);
    case "vote":
      return "Priorisation · " + (a.method === "points" ? "Gommettes" : "Jugement majoritaire");
    case "sheet":
      return "Approfondissement · " + a.groups + " groupe" + (a.groups > 1 ? "s" : "");
  }
}
export function issue(a: Activity, list: Activity[]) {
  if (!a.title.trim()) return "Donne un titre à cette activité.";
  if (!a.prompt.trim()) return "Complète la consigne de cette activité.";
  if (a.kind === "vote") {
    const i = list.findIndex((x) => x.kind === "collect" && x.id === a.source);
    if (i < 0) return "Choisis la collecte dont proviendront les thématiques.";
    if (i >= list.indexOf(a)) return "Place la collecte source avant ce vote.";
    if (a.method === "mentions") {
      const labels = a.scale
        .split("\n")
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
      if (labels.length < 2 || new Set(labels).size !== labels.length)
        return "Prévois au moins deux mentions distinctes, sans doublon.";
    }
  }
  if (
    a.kind === "sheet" &&
    a.source &&
    !list
      .slice(
        0,
        list.findIndex((x) => x.id === a.id),
      )
      .some((x) => x.id === a.source && (x.kind === "collect" || x.kind === "vote"))
  )
    return "Choisis une collecte ou une priorisation placée avant cette fiche.";
  if (a.kind === "sheet" && a.fields.some((x) => !x.trim())) return "Complète les intitulés de la fiche.";
  return "";
}
export function move(plan: Plan, from: number, to: number) {
  const items = plan.items.slice();
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved!);
  return { ...plan, items };
}

export type AgendaState = {
  colors: import("./index").Theme;
  revision: number;
  plan: Plan;
  sessions: {
    activity: string;
    id: string;
    count: number;
    status: "ready" | "open" | "closed";
    protected: boolean;
    shared: boolean;
  }[];
  pollActivities?: string[];
  playedWeather?: string[];
  weather?: string;
  voting?: string;
  sheet?: string;
  usedSheets?: string[];
  active?: string;
};
