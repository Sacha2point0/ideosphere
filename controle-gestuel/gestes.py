"""Moteur gestuel Idéosphère : postures de la main et machine d'états.

Ce module ne dépend ni de la webcam, ni de MediaPipe, ni du système :
il reçoit 21 points de main (coordonnées normalisées 0-1, image déjà
en miroir) et renvoie une liste d'actions abstraites. On peut donc le
tester sans caméra.

États :
  VEILLE : rien ne se passe, sauf l'activation (main ouverte maintenue).
  ACTIF  : index pointé → curseur ; pincer → clic ; pincer tenu → glisser ;
           postures configurées → raccourcis ; poing maintenu → VEILLE.
  La main ouverte en ACTIF est une posture neutre (le curseur ne bouge pas).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

# Indices des points MediaPipe
POIGNET = 0
POUCE_IP, POUCE_BOUT = 3, 4
INDEX_MCP, INDEX_PIP, INDEX_BOUT = 5, 6, 8
MAJEUR_MCP, MAJEUR_PIP, MAJEUR_BOUT = 9, 10, 12
ANNULAIRE_MCP, ANNULAIRE_PIP, ANNULAIRE_BOUT = 13, 14, 16
AURICULAIRE_MCP, AURICULAIRE_PIP, AURICULAIRE_BOUT = 17, 18, 20

DOIGTS = {
    "index": (INDEX_PIP, INDEX_BOUT),
    "majeur": (MAJEUR_PIP, MAJEUR_BOUT),
    "annulaire": (ANNULAIRE_PIP, ANNULAIRE_BOUT),
    "auriculaire": (AURICULAIRE_PIP, AURICULAIRE_BOUT),
}

VEILLE, ACTIF = "VEILLE", "ACTIF"

CONFIG_DEFAUT = {
    # Durées (secondes)
    "delai_activation": 1.0,        # main ouverte tenue pour activer
    "delai_desactivation": 0.6,     # poing tenu pour désactiver
    "delai_perte_main": 3.0,        # main absente → retour en veille
    "delai_glisser": 0.35,          # pince tenue au-delà → glisser-déposer
    "tolerance_relache": 0.08,      # une pince doit être relâchée ce temps pour compter
    "duree_min_pince": 0.05,        # une pince plus brève est ignorée (bruit)
    "delai_raccourci": 0.5,         # posture tenue avant de déclencher un raccourci
    "anti_repetition": 1.0,         # délai minimal entre deux raccourcis
    "delai_deux_poings": 1.0,       # deux poings tenus pour lancer la calibration
    "stabilisation_posture": 0.06,  # une posture doit durer ce temps pour être prise en compte
    # Géométrie (rapportée à la taille de la paume)
    "ratio_doigt_tendu": 1.15,
    "seuil_pince": 0.28,
    "seuil_relache": 0.42,
    "garde_pince": 1.15,            # l'index doit dépasser sa base (évite poing = pince)
    # Zone de contrôle dans l'image (x0, y0, x1, y1), mappée sur tout l'écran
    "zone": [0.25, 0.2, 0.75, 0.7],
    # Cadre de calibration : limite pour le centre de la paume. Les coins visés
    # hors du cadre y sont ramenés, car la détection se dégrade près des bords.
    "cadre_calibration": [0.12, 0.22, 0.88, 0.82],
    # Filtre One Euro (lissage du curseur)
    "filtre_min_cutoff": 1.2,
    "filtre_beta": 0.02,
    # Posture → raccourci clavier (format "cmd+shift+z", "right", "space"...)
    "raccourcis": {"v": "right", "trois": "left"},
}


def distance(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def mise_a_echelle(points, aspect):
    """Corrige l'écrasement horizontal des coordonnées normalisées."""
    return [(x * aspect, y) for x, y in points]


def taille_paume(p):
    return distance(p[POIGNET], p[MAJEUR_MCP]) or 1e-6


def doigts_tendus(p, ratio):
    poignet = p[POIGNET]
    return {
        nom: distance(poignet, p[bout]) > distance(poignet, p[pip]) * ratio
        for nom, (pip, bout) in DOIGTS.items()
    }


def ecart_pince(p):
    return distance(p[POUCE_BOUT], p[INDEX_BOUT]) / taille_paume(p)


def classer_posture(p, cfg, pince_en_cours=False):
    """Renvoie : pince, poing, main_ouverte, index, v, trois ou autre.

    `p` : points déjà mis à l'échelle (voir mise_a_echelle).
    `pince_en_cours` : applique le seuil de relâche (hystérésis).
    """
    seuil = cfg["seuil_relache"] if pince_en_cours else cfg["seuil_pince"]
    index_avance = (
        distance(p[POIGNET], p[INDEX_BOUT])
        > distance(p[POIGNET], p[INDEX_MCP]) * cfg["garde_pince"]
    )
    if ecart_pince(p) < seuil and index_avance:
        return "pince"

    t = doigts_tendus(p, cfg["ratio_doigt_tendu"])
    signature = (t["index"], t["majeur"], t["annulaire"], t["auriculaire"])
    return {
        (False, False, False, False): "poing",
        (True, True, True, True): "main_ouverte",
        (True, False, False, False): "index",
        (True, True, False, False): "v",
        (True, True, True, False): "trois",
    }.get(signature, "autre")


def centre_paume(points):
    ids = (POIGNET, INDEX_MCP, MAJEUR_MCP, ANNULAIRE_MCP, AURICULAIRE_MCP)
    return (
        sum(points[i][0] for i in ids) / len(ids),
        sum(points[i][1] for i in ids) / len(ids),
    )


def choisir_main(mains, precedente=None):
    """Parmi les mains détectées, renvoie l'indice de celle qui pilote : la plus
    proche de la main qui pilotait à l'image précédente (MediaPipe peut changer
    l'ordre des mains d'une image à l'autre)."""
    if not mains:
        return None
    if precedente is None or len(mains) == 1:
        return 0
    return min(range(len(mains)), key=lambda i: distance(centre_paume(mains[i]), precedente))


class DeuxPoings:
    """Deux poings fermés tenus `duree` secondes : déclenche une seule fois,
    puis il faut desserrer au moins un poing pour pouvoir recommencer."""

    def __init__(self, cfg, duree=1.0):
        self.cfg, self.duree = cfg, duree
        self.debut = None
        self.declenche = False
        self.progression = 0.0

    def maj(self, t, mains, aspect=16 / 9):
        deux = len(mains) >= 2 and all(
            classer_posture(mise_a_echelle(m, aspect), self.cfg) == "poing" for m in mains[:2])
        if not deux:
            self.debut, self.declenche, self.progression = None, False, 0.0
            return False
        if self.declenche:
            self.progression = 0.0
            return False
        if self.debut is None:
            self.debut = t
        self.progression = min((t - self.debut) / self.duree, 1.0)
        if t - self.debut >= self.duree:
            self.declenche, self.progression = True, 0.0
            return True
        return False


class FiltreOneEuro:
    """Lissage adaptatif : stable à l'arrêt, réactif en mouvement."""

    def __init__(self, min_cutoff=1.0, beta=0.0, d_cutoff=1.0):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.x = self.dx = self.t = None

    @staticmethod
    def _alpha(cutoff, dt):
        tau = 1.0 / (2 * math.pi * cutoff)
        return 1.0 / (1.0 + tau / dt)

    def reinitialiser(self):
        self.x = self.dx = self.t = None

    def __call__(self, t, x):
        if self.t is None or t <= self.t:
            self.x, self.dx, self.t = x, 0.0, t
            return x
        dt = t - self.t
        dx = (x - self.x) / dt
        a_d = self._alpha(self.d_cutoff, dt)
        self.dx = a_d * dx + (1 - a_d) * self.dx
        cutoff = self.min_cutoff + self.beta * abs(self.dx) * 1000
        a = self._alpha(cutoff, dt)
        self.x = a * x + (1 - a) * self.x
        self.t = t
        return self.x


@dataclass
class Info:
    """Ce que l'interface affiche."""
    etat: str = VEILLE
    posture: str = "aucune"
    duree: float = 0.0
    progression: float = 0.0   # 0-1 pour la jauge d'activation, de désactivation ou de raccourci
    glisser: bool = False
    derniere_action: str = ""
    curseur: tuple | None = None


class Moteur:
    def __init__(self, config=None):
        self.cfg = {**CONFIG_DEFAUT, **(config or {})}
        c = self.cfg
        self.fx = FiltreOneEuro(c["filtre_min_cutoff"], c["filtre_beta"])
        self.fy = FiltreOneEuro(c["filtre_min_cutoff"], c["filtre_beta"])
        self.info = Info()
        self.etat = VEILLE
        self.posture = "aucune"        # posture stabilisée
        self.posture_debut = 0.0
        self._candidate = None
        self._candidate_debut = 0.0
        self.derniere_main = None
        self.pince_debut = None
        self.derniere_pince = None
        self.glisser = False
        self.raccourci_fait = False
        self.dernier_raccourci = -1e9
        self.dernier_curseur_t = None

    # -- utilitaires -------------------------------------------------------
    def _vers_ecran(self, x, y):
        x0, y0, x1, y1 = self.cfg["zone"]
        nx = min(max((x - x0) / (x1 - x0), 0.0), 1.0)
        ny = min(max((y - y0) / (y1 - y0), 0.0), 1.0)
        return nx, ny

    def _changer_etat(self, nouvel, actions):
        if self.glisser:
            actions.append(("bouton_haut",))
            self.glisser = False
        self.pince_debut = self.derniere_pince = None
        self.etat = nouvel
        actions.append(("etat", nouvel))

    def forcer_veille(self):
        actions = []
        if self.etat != VEILLE:
            self._changer_etat(VEILLE, actions)
        return actions

    def _stabiliser(self, t, brute):
        """Une posture n'est retenue qu'après `stabilisation_posture` secondes."""
        if brute != self._candidate:
            self._candidate, self._candidate_debut = brute, t
        if brute != self.posture and t - self._candidate_debut >= self.cfg["stabilisation_posture"]:
            self.posture, self.posture_debut = brute, self._candidate_debut
            self.raccourci_fait = False
        return self.posture

    # -- boucle principale ---------------------------------------------------
    def maj(self, t, points, aspect=16 / 9):
        """`points` : 21 tuples (x, y) normalisés, image en miroir, ou None."""
        c, actions = self.cfg, []

        if points is None:
            if self.glisser:
                actions.append(("bouton_haut",))
                self.glisser = False
            self.pince_debut = self.derniere_pince = None
            self._candidate = None
            self.posture = "aucune"
            if (self.etat == ACTIF and self.derniere_main is not None
                    and t - self.derniere_main > c["delai_perte_main"]):
                self._changer_etat(VEILLE, actions)
            self._remplir_info(t)
            return self._noter(actions)

        self.derniere_main = t
        p = mise_a_echelle(points, aspect)
        brute = classer_posture(p, c, pince_en_cours=self.pince_debut is not None)
        posture = self._stabiliser(t, brute)
        duree = t - self.posture_debut

        if self.etat == VEILLE:
            if posture == "main_ouverte" and duree >= c["delai_activation"]:
                self._changer_etat(ACTIF, actions)
            self._remplir_info(t)
            return self._noter(actions)

        # --- ACTIF ---
        if posture == "poing" and duree >= c["delai_desactivation"]:
            self._changer_etat(VEILLE, actions)
            self._remplir_info(t)
            return self._noter(actions)

        self._gerer_pince(t, brute, actions)
        self._gerer_curseur(t, points, posture, actions)
        self._gerer_raccourcis(t, posture, duree, actions)
        self._remplir_info(t)
        return self._noter(actions)

    def _gerer_pince(self, t, brute, actions):
        c = self.cfg
        if brute == "pince":
            if self.pince_debut is None:
                self.pince_debut = t
            self.derniere_pince = t
            if not self.glisser and t - self.pince_debut >= c["delai_glisser"]:
                actions.append(("bouton_bas",))
                self.glisser = True
        elif self.pince_debut is not None and t - self.derniere_pince > c["tolerance_relache"]:
            if self.glisser:
                actions.append(("bouton_haut",))
                self.glisser = False
            elif c["duree_min_pince"] <= self.derniere_pince - self.pince_debut < c["delai_glisser"]:
                actions.append(("clic",))
            self.pince_debut = self.derniere_pince = None

    def _gerer_curseur(self, t, points, posture, actions):
        pince = self.pince_debut is not None
        if posture != "index" and not pince:
            return
        # Pendant une pince courte, on gèle le curseur pour que le clic tombe juste.
        if pince and not self.glisser:
            return
        if self.dernier_curseur_t is None or t - self.dernier_curseur_t > 0.3:
            self.fx.reinitialiser()
            self.fy.reinitialiser()
        self.dernier_curseur_t = t
        x, y = self._vers_ecran(*centre_paume(points))
        x, y = self.fx(t, x), self.fy(t, y)
        self.info.curseur = (x, y)
        actions.append(("deplacer", x, y))

    def _gerer_raccourcis(self, t, posture, duree, actions):
        c = self.cfg
        touche = c["raccourcis"].get(posture)
        if (touche and not self.raccourci_fait and duree >= c["delai_raccourci"]
                and t - self.dernier_raccourci >= c["anti_repetition"]):
            actions.append(("raccourci", touche))
            self.raccourci_fait = True
            self.dernier_raccourci = t

    def _remplir_info(self, t):
        c, i = self.cfg, self.info
        i.etat, i.posture, i.glisser = self.etat, self.posture, self.glisser
        i.duree = t - self.posture_debut if self.posture != "aucune" else 0.0
        cible = None
        if self.etat == VEILLE and self.posture == "main_ouverte":
            cible = c["delai_activation"]
        elif self.etat == ACTIF and self.posture == "poing":
            cible = c["delai_desactivation"]
        elif self.etat == ACTIF and self.posture in c["raccourcis"] and not self.raccourci_fait:
            cible = c["delai_raccourci"]
        i.progression = min(i.duree / cible, 1.0) if cible else 0.0

    def _noter(self, actions):
        for a in actions:
            if a[0] != "deplacer":
                self.info.derniere_action = " ".join(str(x) for x in a)
        return actions
