import { symbols, type Themes } from "./themes";

export const categories: Record<(typeof symbols)[number], string> = {
  "Savoir-faire": "Apprentissage, formation, connaissances et compétences (main et étincelle)",
  Temps: "Gestion du temps, durée, retards, délais, surcharge de travail (sablier)",
  Énergie: "Environnement, mobilité, sobriété, énergie (éclair)",
  Vérification: "Vérification, fiabilité des informations, erreurs (loupe)",
  Protection: "Cybersécurité, protection de la vie privée et des données (cadenas)",
  Métiers: "Emploi, recrutement, industrie et usine (usine)",
  Échanges: "Prise de parole, dialogue, écoute, bruit (bulles de parole)",
  Connexions: "Innovation et réseaux (atome)",
  Budget: "Budget, coûts et dépenses (pièces de monnaie)",
  Règles: "Règles, droit et procédures (liste)",
  Bureautique: "Messagerie et bureautique (enveloppe)",
  Animation: "Brise-glace, icebreaker, jeux, inclusion, convivialité (dé)",
  Planification: "Préparation, préparer, ordre du jour, calendrier, invitations (agenda)",
  Objectifs: "Priorités, objectifs, cadrage, cap (cible)",
  Coopération: "Équipe, rôles, entraide, collectif (groupe)",
  Créativité: "Idées, inspiration, invention (ampoule)",
  "Supports visuels": "Affichage, supports visuels, présentation, projection, posters (écran)",
  Décision: "Vote, arbitrage, choix, engagement (urne)",
  Progression: "Suivi, amélioration continue, résultats, indicateurs (graphique)",
};

// Only old or restored versions may need a different drawing. Never change a saved
// symbol or run an inference when an operator simply opens or reorders cards.
function terms(text: string) {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[a-z]{4,}/g)
      ?.map((w) => w.replace(/s$/, "")),
  );
}
const hints = symbols.map((name) => [...terms(name + " " + categories[name])]);

export function symbolScores(titleText: string, bodyText: string) {
  const title = terms(titleText);
  const body = terms(bodyText);
  return hints.map((keywords) =>
    keywords.reduce((sum, w) => sum + (title.has(w) ? 3 : body.has(w) ? 1 : 0), 0),
  );
}

export function displaySymbols(groups: readonly { number: number }[], themes: Themes) {
  const cards = groups.flatMap((g) => {
    const v = themes[g.number]?.at(-1);
    return v ? [{ number: g.number, v }] : [];
  });
  const result = new Map<number, number>();
  const counts = symbols.map(() => 0);
  for (const { v } of cards) counts[v.symbol] = counts[v.symbol]! + 1;
  if (Math.max(...counts) - Math.min(...counts) <= 1)
    return new Map(cards.map(({ number, v }) => [number, v.symbol]));

  // Reserve every distinct original choice. Of cards sharing one drawing, keep it
  // on the card where it fits best relative to the available alternatives.
  const ranked = cards.map(({ number, v }) => {
    const scores = symbolScores(v.title, v.prose + " " + v.bullets.map((b) => b.text).join(" "));
    const priority = scores[v.symbol]! - Math.max(...scores.filter((_, i) => !counts[i]), 0);
    return { number, symbol: v.symbol, scores, priority };
  });
  const pending: typeof ranked = [];
  counts.fill(0);
  for (const card of ranked.sort((a, b) => b.priority - a.priority || a.number - b.number)) {
    if (counts[card.symbol]) pending.push(card);
    else {
      counts[card.symbol] = 1;
      result.set(card.number, card.symbol);
    }
  }
  for (const { number, symbol, scores } of pending.reverse()) {
    const min = Math.min(...counts);
    let pick = symbol;
    if (counts[pick] !== min) {
      let best = -1;
      scores.forEach((score, i) => {
        if (counts[i] === min && score > best) {
          pick = i;
          best = score;
        }
      });
    }
    counts[pick] = counts[pick]! + 1;
    result.set(number, pick);
  }
  return result;
}
