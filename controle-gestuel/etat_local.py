"""Présence locale éphémère pour le bandeau d'Idéosphère. Aucune image."""
import json
import os
from pathlib import Path
import time


class EtatLocal:
    def __init__(self, dossier=None):
        self.dossier = dossier or Path.home() / "Library/Caches/Ideosphere"
        self.fichier = self.dossier / "gestes.json"
        self.temp = self.dossier / f".gestes-{os.getpid()}.tmp"
        self.dernier = None
        self.prochain = 0

    def publier(self, actif, mains, simulation, autorise, calibration):
        mode = ("calibration" if calibration else "simulation" if simulation else
                "blocked" if not autorise else "active" if actif else "standby")
        etat = (mode, mains)
        instant = time.monotonic()
        if etat == self.dernier and instant < self.prochain:
            return
        self.dernier, self.prochain = etat, instant + 0.5
        try:
            self.dossier.mkdir(mode=0o700, parents=True, exist_ok=True)
            self.temp.write_text(json.dumps({"mode": mode, "hands": mains, "at": int(time.time()*1000)}))
            self.temp.replace(self.fichier)
        except OSError:
            pass  # Une erreur d'affichage ne doit jamais interrompre le contrôle.

    def fermer(self):
        try:
            self.fichier.unlink(missing_ok=True)
            self.temp.unlink(missing_ok=True)
        except OSError:
            pass
