"""Exécution des actions du moteur gestuel sur le système (souris, clavier).

En mode simulation, rien n'est envoyé au système : les actions sont
seulement affichées. Sur macOS, le contrôle réel exige l'autorisation
« Accessibilité » pour l'application qui lance le script (Terminal).
"""

from __future__ import annotations

import sys
import time


def taille_ecran():
    """Taille de l'écran principal, dans l'unité qu'utilise pynput."""
    try:
        if sys.platform == "darwin":
            from AppKit import NSScreen
            f = NSScreen.mainScreen().frame()
            return int(f.size.width), int(f.size.height)
        if sys.platform == "win32":
            import ctypes
            ctypes.windll.user32.SetProcessDPIAware()
            u = ctypes.windll.user32
            return u.GetSystemMetrics(0), u.GetSystemMetrics(1)
    except Exception:
        pass
    return 1920, 1080


def acces_controle(demander=True):
    """macOS : l'application qui lance le script (Terminal) a-t-elle l'autorisation
    Accessibilité ? Sans elle, macOS ignore silencieusement souris et clavier.
    Avec `demander`, macOS affiche sa fenêtre de demande d'autorisation."""
    if sys.platform != "darwin":
        return True
    try:
        from ApplicationServices import (AXIsProcessTrustedWithOptions,
                                         kAXTrustedCheckOptionPrompt)
        return bool(AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt: demander}))
    except Exception:
        return True  # vérification impossible : on ne bloque pas


class Executeur:
    def __init__(self, simulation=False):
        self.simulation = simulation
        self.largeur, self.hauteur = taille_ecran()
        from pynput.keyboard import Controller as Clavier, Key, KeyCode
        from pynput.mouse import Button, Controller as Souris
        self._souris, self._clavier = Souris(), Clavier()
        self._Key, self._KeyCode, self._gauche = Key, KeyCode, Button.left
        self.bouton_enfonce = self.espace_enfonce = False
        self.autorise = acces_controle(demander=not simulation)

    def _touche(self, nom):
        nom = nom.strip().lower()
        alias = {"ctrl": "ctrl", "control": "ctrl", "cmd": "cmd", "command": "cmd",
                 "win": "cmd", "alt": "alt", "option": "alt", "entree": "enter",
                 "echap": "esc", "espace": "space", "droite": "right", "gauche": "left",
                 "haut": "up", "bas": "down"}
        nom = alias.get(nom, nom)
        if hasattr(self._Key, nom):
            return getattr(self._Key, nom)
        if len(nom) == 1:
            return self._KeyCode.from_char(nom)
        raise ValueError(f"Touche inconnue : {nom}")

    def raccourci(self, combinaison):
        touches = [self._touche(n) for n in combinaison.split("+")]
        for k in touches:
            self._clavier.press(k)
        for k in reversed(touches):
            self._clavier.release(k)

    MARGE_COIN = 12  # pixels

    def position_ecran(self, nx, ny):
        """Convertit (0-1, 0-1) en pixels, sans jamais atteindre un coin exact de
        l'écran : sur macOS, les « coins actifs » (Mission Control, Note rapide...)
        se déclencheraient. Les bords restent atteignables (barre de menus, Dock)."""
        x, y = nx * (self.largeur - 1), ny * (self.hauteur - 1)
        m = self.MARGE_COIN
        pres_bord_x = x < m or x > self.largeur - 1 - m
        pres_bord_y = y < m or y > self.hauteur - 1 - m
        if pres_bord_x and pres_bord_y:
            x = min(max(x, m), self.largeur - 1 - m)
            y = min(max(y, m), self.hauteur - 1 - m)
        return x, y

    def executer(self, action):
        """Applique une action ; renvoie un texte lisible (sauf déplacements)."""
        genre = action[0]
        if genre == "etat":
            if action[1] == "VEILLE":
                self.relacher()
            return f"→ {action[1]}"
        if self.simulation:
            return None if genre == "deplacer" else f"[simulation] {' '.join(map(str, action))}"
        if genre == "deplacer":
            self._souris.position = self.position_ecran(action[1], action[2])
            return None
        if genre == "clic":
            self._souris.click(self._gauche)
        elif genre == "bouton_bas":
            self._souris.press(self._gauche)
            self.bouton_enfonce = True
        elif genre == "saisir":  # Espace maintenu + clic maintenu : déplacer la vue
            self._clavier.press(self._Key.space)
            self.espace_enfonce = True
            time.sleep(0.03)     # laisse l'application passer en mode déplacement
            self._souris.press(self._gauche)
            self.bouton_enfonce = True
        elif genre in ("bouton_haut", "lacher"):
            self.relacher()
        elif genre == "raccourci":
            self.raccourci(action[1])
        return " ".join(map(str, action))

    def relacher(self):
        if self.bouton_enfonce and not self.simulation:
            self._souris.release(self._gauche)
        if self.espace_enfonce and not self.simulation:
            self._clavier.release(self._Key.space)
        self.bouton_enfonce = self.espace_enfonce = False
