"""Calibration de la zone de contrôle.

On vise successivement les quatre coins de l'écran avec la main et on pince
pour valider chaque coin. La zone de l'image qui correspond à l'écran est
alors ajustée à l'amplitude réelle de vos mouvements, puis enregistrée dans
config.json.
"""

from __future__ import annotations

import json
from pathlib import Path

from gestes import centre_paume, classer_posture, mise_a_echelle

COINS = [("HAUT-GAUCHE", 0.0, 0.0), ("HAUT-DROIT", 1.0, 0.0),
         ("BAS-DROIT", 1.0, 1.0), ("BAS-GAUCHE", 0.0, 1.0)]

DUREE_PINCE = 0.25   # pince tenue pour valider un coin (évite les validations parasites)
MARGE = 0.04         # rétrécit la zone pour atteindre les bords sans forcer
TAILLE_MIN = 0.08    # amplitude minimale (fraction de l'image) pour accepter la calibration


class CalibrationEchouee(ValueError):
    pass


def dans_cadre(point, cadre):
    x0, y0, x1, y1 = cadre
    return x0 <= point[0] <= x1 and y0 <= point[1] <= y1


class Calibration:
    def __init__(self, cfg):
        self.cfg = cfg
        self.cadre = cfg["cadre_calibration"]
        self.hors_cadre = False
        self.etape = 0
        self.points = []
        self.pince_debut = None
        self.attente_relache = False
        self.progression = 0.0

    @property
    def coin(self):
        return COINS[min(self.etape, len(COINS) - 1)]

    def maj(self, t, points, aspect=16 / 9):
        """Renvoie la nouvelle zone quand les 4 coins sont validés, sinon None.
        Lève CalibrationEchouee si les coins sont incohérents."""
        self.progression = 0.0
        self.hors_cadre = False
        if points is None:
            self.pince_debut = None
            return None
        # Indication seulement : un coin hors du cadre sera ramené dedans.
        self.hors_cadre = not dans_cadre(centre_paume(points), self.cadre)
        posture = classer_posture(mise_a_echelle(points, aspect), self.cfg,
                                  pince_en_cours=self.pince_debut is not None)
        pince = posture == "pince"
        if self.attente_relache:  # il faut rouvrir la main entre deux coins
            self.attente_relache = pince
            return None
        if not pince:
            self.pince_debut = None
            return None
        if self.pince_debut is None:
            self.pince_debut = t
        self.progression = min((t - self.pince_debut) / DUREE_PINCE, 1.0)
        if t - self.pince_debut < DUREE_PINCE:
            return None
        self.points.append(centre_paume(points))
        self.etape += 1
        self.pince_debut = None
        self.attente_relache = True
        if self.etape == len(COINS):
            return self.zone()
        return None

    def zone(self):
        (hg, hd, bd, bg) = self.points
        x0, x1 = (hg[0] + bg[0]) / 2, (hd[0] + bd[0]) / 2
        y0, y1 = (hg[1] + hd[1]) / 2, (bg[1] + bd[1]) / 2
        # On ramène la zone dans le cadre, où la main reste bien détectée.
        X0, Y0, X1, Y1 = self.cadre
        x0, y0, x1, y1 = max(x0, X0), max(y0, Y0), min(x1, X1), min(y1, Y1)
        if x1 - x0 < TAILLE_MIN or y1 - y0 < TAILLE_MIN:
            raise CalibrationEchouee(
                "Coins trop proches ou dans le désordre : écartez davantage la main et recommencez.")
        mx, my = (x1 - x0) * MARGE, (y1 - y0) * MARGE
        return [round(v, 3) for v in (x0 + mx, y0 + my, x1 - mx, y1 - my)]


def sauver_zone(chemin, zone):
    chemin = Path(chemin)
    cfg = json.loads(chemin.read_text(encoding="utf-8")) if chemin.exists() else {}
    cfg["zone"] = zone
    chemin.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
