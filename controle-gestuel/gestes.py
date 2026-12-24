"""Moteur gestuel Idéosphère : postures de la main et machine d'états.

Ce module ne dépend ni de la webcam, ni de MediaPipe, ni du système :
il reçoit 21 points de main (coordonnées normalisées 0-1, image déjà
en miroir) et renvoie une liste d'actions abstraites. On peut donc le
tester sans caméra.

États :
  VEILLE : rien ne se passe, sauf l'activation (main ouverte maintenue).
  ACTIF  : index pointé → curseur ; pincer → clic ; pincer tenu → glisser ;
           gestes configurés → raccourcis ; main absente → VEILLE.
           poing → saisir et déplacer la vue (Espace + glisser).
  En ACTIF, la main ouverte est neutre (le curseur ne bouge pas).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

# Indices des points MediaPipe
POIGNET = 0
POUCE_MCP, POUCE_IP, POUCE_BOUT = 2, 3, 4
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
    "delai_perte_main": 5.0,        # main absente → retour en veille
    "delai_glisser": 0.35,          # pince tenue au-delà → glisser-déposer
    "tolerance_relache": 0.08,      # une pince doit être relâchée ce temps pour compter
    "duree_min_pince": 0.05,        # une pince plus brève est ignorée (bruit)
    "delai_raccourci": 0.5,         # posture tenue avant de déclencher un raccourci
    "anti_repetition": 1.0,         # délai minimal entre deux raccourcis
    "delai_saisie": 0.3,            # poing tenu avant de saisir la vue (laisse venir le second)
    "delai_poings_ouverts": 1.0,    # deux poings, puis deux mains ouvertes tenues ce temps
    "delai_deux_poings": 4.0,       # deux poings immobiles pour lancer la calibration
    "balayage_duree": 1.0,          # temps maximal pour faire glisser les deux poings
    "stabilisation_posture": 0.06,  # une posture doit durer ce temps pour être prise en compte
    # Géométrie (rapportée à la taille de la paume)
    "ratio_doigt_tendu": 1.15,
    "seuil_pince": 0.28,
    "seuil_relache": 0.42,
    "garde_pince": 1.15,            # l'index doit dépasser sa base (évite poing = pince)
    # Deux poings, en fraction de l'image
    "balayage_distance": 0.12,      # glissement minimal pour changer de séquence
    "poings_immobiles": 0.04,       # au-delà, la jauge de calibration repart de zéro
    "poings_ecart_min": 0.08,       # plus proches : c'est la même main détectée deux fois
    "jul_ecart_max": 2.5,           # signe JuL : écart entre les mains, en tailles de paume
    "zoom_pas": 0.35,               # cadre : écart des mains pour un cran, en tailles de paume
    "zoom_delai": 0.25,             # cadre tenu avant que le zoom réagisse
    # Regrouper : deux mains ouvertes qui se rapprochent (distances en tailles de paume)
    "regrouper_rapprochement": 1.2,  # rapprochement minimal
    "regrouper_ecart_final": 2.2,    # les mains doivent finir au moins aussi proches
    "regrouper_duree": 1.5,          # temps maximal du geste, en secondes
    "doigts_ecartes": 1.3,           # écart bouts / bases de l'index et de l'auriculaire (serrés : environ 1)
    "retourner_duree": 0.8,         # temps maximal passé de profil en retournant la main, en secondes
    # Une main ouverte qui balaie (flèches)
    "main_distance": 0.22,          # trajet minimal, en fraction de la largeur de l'image
    "main_duree": 0.5,              # temps maximal : un geste plus lent est ignoré
    "main_retour": 1.5,             # temps pendant lequel le sens inverse est ignoré
    # Détection MediaPipe (0-1) : plus bas = trouve mieux les poings, mais plus d'erreurs
    "confiance_detection": 0.4,
    "confiance_suivi": 0.4,
    # Zone de contrôle dans l'image (x0, y0, x1, y1), mappée sur tout l'écran
    "zone": [0.25, 0.2, 0.75, 0.7],
    # Cadre de calibration : limite pour le centre de la paume. Les coins visés
    # hors du cadre y sont ramenés, car la détection se dégrade près des bords.
    "cadre_calibration": [0.12, 0.22, 0.88, 0.82],
    # Filtre One Euro (lissage du curseur)
    "filtre_min_cutoff": 1.2,
    "filtre_beta": 0.02,
    # Geste → raccourci clavier (format "cmd+shift+z", "right", "space"...)
    "raccourcis": {"poings_droite": "shift+right", "poings_gauche": "shift+left", "jul": "c",
                   "cadre_ouvre": "=", "cadre_ferme": "-",
                   "mains_rapprochees": "g", "main_retournee": "shift+r",
                   "poings_ouverts": "r",
                   "main_droite": "right", "main_gauche": "left"},
    # Raccourci → signification affichée dans la fenêtre vidéo
    "significations": {"shift+right": "Séquence suivante", "shift+left": "Séquence précédente",
                       "c": "Confettis", "=": "Zoom avant", "-": "Zoom arrière",
                       "g": "Regrouper la sélection", "shift+r": "Retourner la bulle",
                       "r": "Mots-clés / détails", "right": "Suivant", "left": "Précédent"},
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


def poing_ferme(p, cfg):
    """Aucun doigt tendu, où que soit le pouce. Plus tolérant que classer_posture :
    dans un vrai poing, le pouce touche souvent l'index et passerait pour une pince."""
    return not any(doigts_tendus(p, cfg["ratio_doigt_tendu"]).values())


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
    """Gestes à deux poings fermés. `maj` renvoie un événement, ou None :

    - "poings_droite" / "poings_gauche" : les deux poings glissent ensemble ;
    - "calibration" : les deux poings restent immobiles `duree` secondes.

    Un seul événement par fermeture : il faut rouvrir une main pour recommencer.
    Ramener les poings à leur place ne déclenche donc pas le geste inverse.
    """

    TROU = 0.25         # détection perdue tolérée (flou de mouvement), en secondes
    TROU_APRES = 1.0    # idem après un événement, si aucune main ouverte n'est vue

    def __init__(self, cfg, duree=1.0):
        self.cfg, self.duree = cfg, duree
        self.dernier_balayage = -1e9
        self._reinitialiser()

    def _reinitialiser(self):
        self.en_cours = False       # deux poings fermés (ou perdus depuis très peu)
        self.declenche = False
        self.progression = 0.0      # 0-1, jauge de calibration
        self.vu = None              # dernière image avec deux poings
        self.ancre = None           # (t, x, y) : début de l'immobilité
        self.trace = []             # [(t, x poing gauche, x poing droit, y moyen)]

    def maj(self, t, mains, aspect=16 / 9):
        poings = [poing_ferme(mise_a_echelle(m, aspect), self.cfg) for m in mains[:2]]
        distinctes = len(poings) == 2 and distance(
            centre_paume(mains[0]), centre_paume(mains[1])) >= self.cfg["poings_ecart_min"]
        if not distinctes or not all(poings):
            if self.en_cours:
                main_ouverte = not all(poings)
                limite = self.TROU_APRES if self.declenche and not main_ouverte else self.TROU
                if t - self.vu > limite:
                    self._reinitialiser()
            return None

        self.en_cours, self.vu = True, t
        if self.declenche:
            return None
        (xg, yg), (xd, yd) = sorted(centre_paume(m) for m in mains[:2])
        x, y = (xg + xd) / 2, (yg + yd) / 2

        c = self.cfg
        self.trace = [p for p in self.trace if t - p[0] <= c["balayage_duree"]] + [(t, xg, xd, y)]
        sens = self._balayage(xg, xd, y)
        if sens and t - self.dernier_balayage >= c["anti_repetition"]:
            self.declenche, self.progression, self.dernier_balayage = True, 0.0, t
            return sens

        if self.ancre is None or distance((x, y), self.ancre[1:]) > c["poings_immobiles"]:
            self.ancre = (t, x, y)
        self.progression = min((t - self.ancre[0]) / self.duree, 1.0)
        if t - self.ancre[0] >= self.duree:
            self.declenche, self.progression = True, 0.0
            return "calibration"
        return None

    def _balayage(self, xg, xd, y):
        seuil = self.cfg["balayage_distance"]
        for _, xg0, xd0, y0 in self.trace:
            dg, dd = xg - xg0, xd - xd0
            dx = (dg + dd) / 2
            if abs(dx) < seuil or abs(y - y0) > 0.6 * abs(dx):
                continue
            # Les deux poings doivent avancer, pas un seul
            if min(dg, dd) >= seuil / 2:
                return "poings_droite"
            if max(dg, dd) <= -seuil / 2:
                return "poings_gauche"
        return None


class SigneJul:
    """Signe JuL : sur les deux mains, index et majeur tendus, annulaire et
    auriculaire repliés, mains côte à côte. Tenu `delai_raccourci` secondes,
    `maj` renvoie "jul" une seule fois, jusqu'à ce que le signe soit défait."""

    TROU = 0.25  # détection perdue tolérée, en secondes

    def __init__(self, cfg):
        self.cfg = cfg
        self.debut = self.vu = None
        self.declenche = False
        self.dernier = -1e9

    @property
    def en_cours(self):
        return self.debut is not None

    def _reconnu(self, mains, aspect):
        if len(mains) < 2:
            return False
        a, b = (mise_a_echelle(m, aspect) for m in mains[:2])
        if any(classer_posture(p, self.cfg) != "v" for p in (a, b)):
            return False
        paume = (taille_paume(a) + taille_paume(b)) / 2
        # Trop proches : la même main détectée deux fois
        return 0.4 <= distance(centre_paume(a), centre_paume(b)) / paume <= self.cfg["jul_ecart_max"]

    def maj(self, t, mains, aspect=16 / 9):
        if not self._reconnu(mains, aspect):
            if self.en_cours and t - self.vu > self.TROU:
                self.debut, self.declenche = None, False
            return None
        self.vu = t
        if self.debut is None:
            self.debut = t
        if (self.declenche or t - self.debut < self.cfg["delai_raccourci"]
                or t - self.dernier < self.cfg["anti_repetition"]):
            return None
        self.declenche, self.dernier = True, t
        return "jul"


def angle_entre(u, v):
    """Angle entre deux vecteurs, de 0 à 180 degrés."""
    return abs(math.degrees(math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])))


class CadreZoom:
    """Cadre de cinéaste : deux mains ouvertes en L (pouce écarté), l'une aux
    doigts verticaux, l'autre aux doigts horizontaux. Quand le cadre s'ouvre,
    `maj` renvoie "cadre_ouvre" à chaque cran ; quand il se referme, "cadre_ferme"."""

    TROU = 0.3  # détection perdue tolérée, en secondes

    def __init__(self, cfg):
        self.cfg = cfg
        self.debut = self.vu = None
        self.ecart = self.repere = self.paume = None

    @property
    def en_cours(self):
        return self.debut is not None

    def _reconnu(self, mains):
        if len(mains) < 2:
            return False
        doigts = []
        for p in mains:
            if classer_posture(p, self.cfg) != "main_ouverte":
                return False
            d = (p[MAJEUR_BOUT][0] - p[MAJEUR_MCP][0], p[MAJEUR_BOUT][1] - p[MAJEUR_MCP][1])
            pouce = (p[POUCE_BOUT][0] - p[POUCE_MCP][0], p[POUCE_BOUT][1] - p[POUCE_MCP][1])
            if angle_entre(d, pouce) < 50:
                return False
            doigts.append(d)
        return 55 <= angle_entre(*doigts) <= 125

    def maj(self, t, mains, aspect=16 / 9):
        mains = [mise_a_echelle(m, aspect) for m in mains[:2]]
        if not self._reconnu(mains):
            if self.en_cours and t - self.vu > self.TROU:
                self.debut = None
            return None
        self.vu = t
        ecart = distance(centre_paume(mains[0]), centre_paume(mains[1]))
        if self.debut is None:
            self.debut, self.ecart = t, ecart
        self.ecart += 0.5 * (ecart - self.ecart)  # lissage
        if t - self.debut < self.cfg["zoom_delai"]:
            # Mise en place : le point de départ suit les mains
            self.repere = self.ecart
            self.paume = (taille_paume(mains[0]) + taille_paume(mains[1])) / 2
            return None
        cran = self.cfg["zoom_pas"] * self.paume
        if self.ecart - self.repere >= cran:
            self.repere += cran
            return "cadre_ouvre"
        if self.repere - self.ecart >= cran:
            self.repere -= cran
            return "cadre_ferme"
        return None


def ecartement_doigts(p):
    """Environ 1 quand les doigts sont serrés, 1,5 à 2 quand ils sont écartés."""
    return distance(p[INDEX_BOUT], p[AURICULAIRE_BOUT]) / (distance(p[INDEX_MCP], p[AURICULAIRE_MCP]) or 1e-6)


class MainsRapprochees:
    """Deux mains ouvertes, doigts écartés, qui se rapprochent : `maj` renvoie
    "mains_rapprochees" une fois. Il faut écarter ou refermer les mains pour
    recommencer."""

    TROU = 0.3  # détection perdue tolérée, en secondes

    def __init__(self, cfg):
        self.cfg = cfg
        self.vu = None
        self.trace = []         # [(t, écart, main de gauche, main de droite)]
        self.declenche = False

    @property
    def en_cours(self):
        return self.vu is not None

    def _reconnu(self, mains):
        if len(mains) < 2:
            return False
        for p in mains:
            if (classer_posture(p, self.cfg) != "main_ouverte"
                    or ecartement_doigts(p) < self.cfg["doigts_ecartes"]):
                return False
        a, b = ((p[MAJEUR_BOUT][0] - p[MAJEUR_MCP][0], p[MAJEUR_BOUT][1] - p[MAJEUR_MCP][1]) for p in mains)
        return angle_entre(a, b) < 50  # sinon, c'est le cadre du zoom

    def maj(self, t, mains, aspect=16 / 9):
        c = self.cfg
        mains = [mise_a_echelle(m, aspect) for m in mains[:2]]
        if not self._reconnu(mains):
            if self.en_cours and t - self.vu > self.TROU:
                self.vu, self.trace, self.declenche = None, [], False
            return None
        self.vu = t
        paume = (taille_paume(mains[0]) + taille_paume(mains[1])) / 2
        gauche, droite = sorted(centre_paume(m) for m in mains)
        ecart = distance(gauche, droite) / paume
        if self.declenche:
            if ecart > c["regrouper_ecart_final"] + 0.5:
                self.declenche, self.trace = False, []
            return None
        self.trace = [e for e in self.trace if t - e[0] <= c["regrouper_duree"]] + [(t, ecart, gauche, droite)]
        if ecart > c["regrouper_ecart_final"]:
            return None
        for _, ecart0, gauche0, droite0 in self.trace:
            # Chaque main doit faire sa part du chemin vers l'autre
            part = 0.25 * (ecart0 - ecart) * paume
            if (ecart0 - ecart >= c["regrouper_rapprochement"]
                    and gauche[0] - gauche0[0] >= part and droite0[0] - droite[0] >= part):
                self.declenche, self.trace = True, []
                return "mains_rapprochees"
        return None


class PoingsOuverts:
    """Deux poings fermés sans bouger, puis deux mains ouvertes tenues
    `delai_poings_ouverts` secondes : `maj` renvoie "poings_ouverts".

    `annule` : un autre geste à deux mains vient de partir (balayage,
    calibration...) ; rouvrir les mains ensuite ne doit rien envoyer."""

    TROU = 0.4       # temps pour ouvrir les mains, ou détection perdue
    POING_MIN = 0.15

    def __init__(self, cfg):
        self.cfg = cfg
        self.oublier()

    def oublier(self):
        self.vu = self.poings_debut = self.depart = self.ouvert_debut = None
        self.valide = False
        self.progression = 0.0

    @property
    def en_cours(self):
        return self.ouvert_debut is not None

    def maj(self, t, mains, aspect=16 / 9, annule=False):
        if self.vu is not None and t - self.vu > self.TROU:
            self.oublier()
        if annule and self.vu is not None:
            self.valide = False
        if len(mains) < 2:
            return None
        ps = [mise_a_echelle(m, aspect) for m in mains[:2]]
        centres = sorted(centre_paume(m) for m in mains[:2])

        if all(poing_ferme(p, self.cfg) for p in ps):
            if distance(*centres) < self.cfg["poings_ecart_min"]:
                return None  # la même main détectée deux fois
            if self.poings_debut is None or self.ouvert_debut is not None:
                self.oublier()
                self.poings_debut, self.depart, self.valide = t, centres, not annule
            self.vu = t
            if any(distance(a, b) > 0.08 for a, b in zip(centres, self.depart)):
                self.valide = False  # balayage, même raté
            return None

        if self.poings_debut is None or any(classer_posture(p, self.cfg) != "main_ouverte" for p in ps):
            return None
        a, b = ((p[MAJEUR_BOUT][0] - p[MAJEUR_MCP][0], p[MAJEUR_BOUT][1] - p[MAJEUR_MCP][1]) for p in ps)
        if angle_entre(a, b) > 50:
            return None      # cadre du zoom
        if not self.valide or self.vu - self.poings_debut < self.POING_MIN and self.ouvert_debut is None:
            self.oublier()
            return None
        self.vu = t
        if self.ouvert_debut is None:
            self.ouvert_debut = t
        duree = self.cfg["delai_poings_ouverts"]
        self.progression = min((t - self.ouvert_debut) / duree, 1.0)
        if t - self.ouvert_debut < duree:
            return None
        self.oublier()
        return "poings_ouverts"


def orientation(p):
    """Côté de la main tourné vers la caméra : le signe s'inverse quand la main se
    retourne, et la valeur passe par 0 quand elle est de profil."""
    u = (p[INDEX_MCP][0] - p[POIGNET][0], p[INDEX_MCP][1] - p[POIGNET][1])
    v = (p[AURICULAIRE_MCP][0] - p[POIGNET][0], p[AURICULAIRE_MCP][1] - p[POIGNET][1])
    return (u[0] * v[1] - u[1] * v[0]) / ((math.hypot(*u) * math.hypot(*v)) or 1e-6)


class MainRetournee:
    """Une seule main ouverte, tenue de face puis retournée : `maj` renvoie
    "main_retournee". La remettre de face ne renvoie rien, mais permet de
    recommencer. Le premier côté montré sert de référence."""

    TROU = 1.0      # au-delà, on oublie la référence (main absente ou autre posture)
    PROFIL = 0.25   # en dessous, la main est de profil
    STABLE = 0.15   # temps passé sur chaque côté, en secondes

    def __init__(self, cfg):
        self.cfg = cfg
        self._oublier()

    def _oublier(self):
        self.vu = self.cote = self.debut = self.face_vue = self.dos_debut = None
        self.declenche = self.rapide = False
        self.en_rotation = False    # main de profil : ses points se chevauchent

    def maj(self, t, mains, aspect=16 / 9):
        if self.vu is not None and t - self.vu > self.TROU:
            self._oublier()
        self.en_rotation = False
        if len(mains) != 1:
            return None
        p = mise_a_echelle(mains[0], aspect)
        o = orientation(p)
        if abs(o) < self.PROFIL:
            self.en_rotation = self.vu is not None and t - self.vu <= 0.6
            return None
        if classer_posture(p, self.cfg) != "main_ouverte":
            return None

        self.vu, cote = t, o > 0
        if self.cote is None:
            self.cote, self.debut = cote, t
        if cote == self.cote:
            if self.declenche:
                self.declenche, self.debut = False, t
            self.face_vue, self.dos_debut = t, None
            return None
        if self.declenche:
            return None
        if self.dos_debut is None:
            self.dos_debut = t
            self.rapide = (self.face_vue - self.debut >= self.STABLE
                           and t - self.face_vue <= self.cfg["retourner_duree"])
        if t - self.dos_debut < self.STABLE:
            return None
        self.declenche = True
        return "main_retournee" if self.rapide else None


class BalayageMain:
    """Une seule main ouverte qui passe vite d'un côté à l'autre : `maj` renvoie
    "main_droite" ou "main_gauche". Le sens inverse est ensuite ignoré pendant
    `main_retour` secondes, le temps de ramener la main."""

    TROU = 0.3        # détection perdue ou posture mal lue (flou de mouvement)
    PRESENCE = 0.2    # main ouverte visible depuis ce temps avant de partir
    DEUX_MAINS = 1.0  # délai après un geste à deux mains
    REPETITION = 0.6  # délai minimal entre deux balayages dans le même sens

    def __init__(self, cfg):
        self.cfg = cfg
        self.vu = self.debut = None
        self.trace = []                 # [(t, x, y)]
        self.deux_mains = self.dernier = -1e9
        self.dernier_sens = None

    def maj(self, t, mains, aspect=16 / 9):
        c = self.cfg
        if len(mains) > 1:
            self.deux_mains, self.vu, self.trace = t, None, []
            return None
        if self.vu is not None and t - self.vu > self.TROU:
            self.vu, self.trace = None, []
        if not mains or t - self.deux_mains < self.DEUX_MAINS:
            return None
        p = mise_a_echelle(mains[0], aspect)
        if classer_posture(p, c) != "main_ouverte" or abs(orientation(p)) < MainRetournee.PROFIL:
            return None
        if self.vu is None:
            self.debut = t
        self.vu = t
        x, y = centre_paume(mains[0])
        if t - self.debut < self.PRESENCE:
            return None  # la main vient d'entrer dans l'image
        self.trace = [e for e in self.trace if t - e[0] <= c["main_duree"]] + [(t, x, y)]
        for _, x0, y0 in self.trace:
            dx = x - x0
            if abs(dx) < c["main_distance"] or abs(y - y0) > 0.6 * abs(dx):
                continue
            sens = "main_droite" if dx > 0 else "main_gauche"
            attente = self.REPETITION if sens == self.dernier_sens else c["main_retour"]
            if t - self.dernier < attente:
                continue
            self.dernier, self.dernier_sens, self.trace = t, sens, []
            return sens
        return None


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
    progression: float = 0.0   # 0-1 pour la jauge d'activation ou de raccourci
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
        self.saisie = False            # vue saisie par le poing
        self.poing_vu = None
        self.raccourci_fait = False
        self.dernier_raccourci = -1e9
        self.dernier_curseur_t = None

    # -- utilitaires -------------------------------------------------------
    def _vers_ecran(self, x, y):
        x0, y0, x1, y1 = self.cfg["zone"]
        nx = min(max((x - x0) / (x1 - x0), 0.0), 1.0)
        ny = min(max((y - y0) / (y1 - y0), 0.0), 1.0)
        return nx, ny

    def _lacher(self, actions):
        if self.saisie:
            actions.append(("lacher",))
            self.saisie = False

    def _changer_etat(self, nouvel, actions):
        self._lacher(actions)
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

    def suspendre(self, t):
        """Pendant un geste à deux poings : la main qui pilote est ignorée, pour
        ne déclencher ni curseur ni clic, sans repasser en veille."""
        self.derniere_main = t
        actions = []
        self._lacher(actions)
        return self._noter(actions) + self.maj(t, None)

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
            if self.saisie and t - self.poing_vu > self.TROU_SAISIE:
                self._lacher(actions)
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
        if self._gerer_saisie(t, points, p, posture, duree, actions):
            self._remplir_info(t)
            return self._noter(actions)
        self._gerer_pince(t, brute, actions)
        self._gerer_curseur(t, points, posture, actions)
        self._gerer_raccourcis(t, posture, duree, actions)
        self._remplir_info(t)
        return self._noter(actions)

    TROU_SAISIE = 0.2   # poing mal vu pendant le mouvement : on ne lâche pas tout de suite
    MARGE_SAISIE = 0.1  # reste à distance des bords de l'écran (Dock, barre de menus)

    def _gerer_saisie(self, t, points, p, posture, duree, actions):
        """Poing fermé : saisit la vue, la déplace, la relâche quand la main s'ouvre.
        Renvoie True tant que la vue est saisie."""
        if self.saisie:
            if poing_ferme(p, self.cfg):
                self.poing_vu = t
            elif t - self.poing_vu > self.TROU_SAISIE:
                self._lacher(actions)
                return False
            else:
                return True  # main en train de s'ouvrir : la vue ne bouge plus
        elif (posture != "poing" or duree < self.cfg["delai_saisie"]
              or self.pince_debut is not None):
            return False
        nouvelle = not self.saisie
        if nouvelle:
            self.fx.reinitialiser()
            self.fy.reinitialiser()
        m = self.MARGE_SAISIE
        x, y = (min(max(v, m), 1 - m) for v in self._vers_ecran(*centre_paume(points)))
        x, y = self.fx(t, x), self.fy(t, y)
        self.info.curseur = (x, y)
        self.dernier_curseur_t = t
        actions.append(("deplacer", x, y))
        if nouvelle:
            self.saisie, self.poing_vu = True, t
            actions.append(("saisir",))
        return True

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
        elif self.etat == ACTIF and self.posture in c["raccourcis"] and not self.raccourci_fait:
            cible = c["delai_raccourci"]
        i.progression = min(i.duree / cible, 1.0) if cible else 0.0

    def _noter(self, actions):
        for a in actions:
            if a[0] != "deplacer":
                self.info.derniere_action = " ".join(str(x) for x in a)
        return actions
