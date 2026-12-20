/** A projection plan only. No sources, labels, embeddings or workshop groups. */
export type Proximity = {
  neighbors: Record<string, string[]>;
  areas: string[][];
};
type Idea = { id: string; text: string };

const stop = new Set(
  (
    "afin ainsi alors apres assez aussi autre autres aucun aucune aux avec avoir avions avons beaucoup bien car cela " +
    "ces cet cette chez comme comment contre dans des doit donc dont elle elles encore entre est ete etre eux faire fait " +
    "faut fois font ici ils leur leurs lui mais meme mes moins mon nos notre nous ont par parfois pas pendant peut " +
    "peu plus pour pourquoi quand que quel quelle quelles quels qui quoi sans ses sera ses son sont sous sur " +
    "tout tous toute toutes tres une vers vos votre vous vraiment veux faudrait peuvent pouvoir permettre " +
    "idee idees chose choses souvent chaque besoin trop mieux certains certaines deja devrait pourraient pourrait " +
    "leurs celles ceux comment certains notamment souhaite souhaitons aimerais"
  ).split(" "),
);

// Light French normalization and a small, deliberately explicit synonym lexicon.
// The offline mode cannot infer arbitrary meanings. Keep distinct lexical evidence.
const families = [
  /^(appren|appris|formati|former|forme[rzs]|enseign|pedagog|tutor|cours$|apprent|perfectionn)/,
  /^(competenc|savoirs$|expertis|maitris|connaissanc|capacite)/,
  /^(productiv|efficac|efficien|rendement|performan|rapid|acceler|gagn|gain|vitess|vite$)/,
  /^(automati|repetit|routin|ressaisi|manuell|fastidieu)/,
  /^(echange|discut|discussion|dialogu|convers|communiqu|communication|partag|parl|ecout|debat)/,
  /^(collectif|collectiv|commun$|collabor|cooper|entraide|ensemble$|equipe|collegu)/,
  /^(reunion|meeting|visio|conference|seance|atelier)/,
  /^(tarif|prix|cout|coutent|cher$|chere|financ|depens|budget|economi|argent)/,
  /^(confident|securi|protect|protege|secret|prive|anonym|rgpd|fuite)/,
  /^(erreur|errone|fiab|faute|hallucin|inexact|exactit|faux$|fausse)/,
  /^(verifi|control|supervis|valid|relect|relire|relis|surveill)/,
  /^(saisi|ecri|redig|redact|orthogra|grammai|reformul)/,
  /^(mail|courriel|email|messager)/,
  /^(salarie|employe|collaborateur)/,
  /^(client|usager|consommateur|utilisateur|beneficiai)/,
  /^(metier|emploi|recrut|embauch|poste$|postes$|chomag)/,
  /^(environnem|ecologi|carbone|climat|energi|electri|pollu|empreinte)/,
  /^(stress|fatigu|epuis|tension|angoiss|surcharg|pressi)/,
  /^(deplac|trajet|transport|mobilite|voiture|velo$|bus$|train$)/,
  /^(delai|retard|attent|attendre|patienter)/,
  /^(acces|inclus|handicap|exclus|inegal)/,
  /^(autonom|independan|dependan)/,
  /^(innov|creativ|invent|imagin|inspir)/,
  /^(regle|reglement|norme|juridi|loi$|legal|obligati|interdi|autoris)/,
  /^(document|ressource|recherch|cherch|retrouv|bibliothe|archive)/,
  /^(heberg|stock|serveur|infrastructur|local$|locaux$|souverain)/,
  /^(chiffr|indicateur|mesur|evalu|statisti|comptabil)/,
  /^(panne|dysfonction|bug$|incident|anomal|plantage|defaill)/,
  /^(sante|maladie|bienetre|epanou|motivation|moral$)/,
  /^(lien$|humain|relation|contact|proximite)/,
];
function tokens(text: string) {
  return (
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[a-z0-9]+/g) ?? []
  ).filter((w) => (w.length > 2 || w === "ia" || w === "rh") && !stop.has(w));
}
function features(text: string) {
  const values = new Map<string, number>();
  const words = tokens(text);
  words.forEach((word, index) => {
    const concept = families.findIndex((pattern) => pattern.test(word));
    const stem =
      word.length > 4
        ? word
            .replace(/aux$/, "al")
            .replace(/s$/, "")
            .replace(/(?<=[a-z]{3})(ement|ation|eur|euse|ee|er|ent)$/, "")
        : word;
    const generic =
      /^(utilis(er|e|ent|ation|ant|ons)|permet|amelior|aide|donne[rn]|deveni|garde|mettre|temps$|savoir$|travail$)/.test(
        word,
      );
    values.set(stem, generic ? 0.25 : concept < 0 ? 1 : 0.82);
    if (concept >= 0) values.set("#" + concept, 1.3);
    if (index) values.set(words[index - 1] + " " + word, 0.45);
  });
  return values;
}

export function vocabularySimilarity(ideas: Idea[], context: string) {
  const background = features(context);
  const documents = ideas.map((idea) => features(idea.text));
  const counts = new Map<string, number>();
  for (const doc of documents) for (const key of doc.keys()) counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const doc of documents) {
    let squared = 0;
    for (const [key, weight] of doc) {
      const count = counts.get(key)!;
      const scale = Math.log(1 + (documents.length + 0.5) / (count + 0.5));
      const v = weight * scale * (background.has(key) ? 0.32 : 1) * (count === 1 ? 0.7 : 1);
      doc.set(key, v);
      squared += v * v;
    }
    if (squared) for (const [key, v] of doc) doc.set(key, v / Math.sqrt(squared));
  }
  return (i: number, j: number) => {
    let dot = 0;
    for (const [term, v] of documents[i]!) dot += v * (documents[j]!.get(term) ?? 0);
    return dot;
  };
}

export function vocabulary(ideas: Idea[], context: string): Proximity {
  return plan(
    ideas.map((p) => p.id),
    vocabularySimilarity(ideas, context),
    0.145,
  );
}

export function vectorProximity(ids: string[], vectors: number[][]): Proximity {
  if (vectors.length !== ids.length) throw new Error("Missing vectors");
  const unit = vectors.map((row) => {
    const norm = Math.sqrt(row.reduce((sum, v) => sum + v * v, 0));
    if (!norm || !Number.isFinite(norm) || row.length !== vectors[0]!.length)
      throw new Error("Invalid vector");
    return row.map((v) => v / norm);
  });
  return plan(
    ids,
    (i, j) => {
      const a = unit[i]!,
        b = unit[j]!;
      let dot = 0;
      for (let k = 0; k < a.length; k++) dot += a[k]! * b[k]!;
      return dot;
    },
    0.25,
  );
}

type Edge = { i: number; j: number; score: number };
// Keep just four suggestions per idea, even for large workshops. Build short
// sequences from the strongest edges, without assigning any editorial category.
function plan(ids: string[], similarity: (i: number, j: number) => number, minimum: number): Proximity {
  const best = ids.map(() => [] as Edge[]);
  function offer(i: number, j: number, score: number) {
    const row = best[i]!;
    if (row.length === 4 && row[3]!.score >= score) return;
    const at = row.findIndex((e) => e.score < score);
    row.splice(at < 0 ? row.length : at, 0, { i, j, score });
    if (row.length > 4) row.pop();
  }
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const score = similarity(i, j);
      if (score >= minimum) {
        offer(i, j, score);
        offer(j, i, score);
      }
    }
  const neighbors = Object.fromEntries(best.map((row, i) => [ids[i]!, row.map((e) => ids[e.j]!)]));
  const lines = ids.map((_, i) => [i]);
  const limit = Math.max(3, Math.ceil(Math.sqrt(ids.length) * 1.25));
  for (const { i, j } of best.flat().sort((a, b) => b.score - a.score)) {
    const a = lines[i]!,
      b = lines[j]!;
    if (a === b || a.length + b.length > limit) continue;
    // A single shared word must not chain several unrelated neighborhoods.
    // For two established sequences require evidence from another pair.
    if (
      a.length > 1 &&
      b.length > 1 &&
      !a.some((left) => best[left]!.some((edge) => b.includes(edge.j) && (left !== i || edge.j !== j)))
    )
      continue;
    if (a.indexOf(i) < (a.length - 1) / 2) a.reverse();
    if (b.indexOf(j) > (b.length - 1) / 2) b.reverse();
    a.push(...b);
    for (const k of b) lines[k] = a;
  }
  return { neighbors, areas: [...new Set(lines)].map((line) => line.map((i) => ids[i]!)) };
}
