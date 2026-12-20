"""Lecture des touches tapées dans le Terminal, sans appuyer sur Entrée.

Les commandes (q, c, s, espace) fonctionnent ainsi que le focus soit sur
la fenêtre vidéo ou sur le Terminal.
"""

from __future__ import annotations

import queue
import sys
import threading


class ClavierTerminal:
    def __init__(self):
        self.file = queue.Queue()
        self._ancien = None
        self._actif = sys.stdin is not None and sys.stdin.isatty()
        if not self._actif:
            return
        if sys.platform == "win32":
            threading.Thread(target=self._lire_windows, daemon=True).start()
            return
        import termios
        import tty
        fd = sys.stdin.fileno()
        self._ancien = termios.tcgetattr(fd)
        tty.setcbreak(fd)  # touche par touche, sans écho de la ligne
        threading.Thread(target=self._lire_unix, daemon=True).start()

    def _lire_unix(self):
        # Lecture des octets bruts : le tampon de sys.stdin cacherait la suite
        # des séquences d'échappement à select().
        import os
        import select
        fd = sys.stdin.fileno()

        def octet(attente=None):
            if attente is not None and not select.select([fd], [], [], attente)[0]:
                return None
            b = os.read(fd, 1)
            return b.decode("latin-1") if b else ""

        while True:
            c = octet()
            if c == "":
                return
            if c != "\x1b":
                self.file.put(c)
                continue
            # Flèches et touches spéciales : « Échap [ C ». On ignore la séquence
            # entière, sinon le « C » de la flèche droite lancerait la calibration.
            c = octet(0.05)
            if c in ("[", "O"):
                while True:
                    c = octet(0.05)
                    if c is None or c == "" or "@" <= c <= "~":
                        break

    def _lire_windows(self):
        import msvcrt
        while True:
            c = msvcrt.getwch()
            self.file.put(c)

    def touches(self):
        """Touches reçues depuis le dernier appel (minuscules)."""
        sortie = []
        while True:
            try:
                sortie.append(self.file.get_nowait().lower())
            except queue.Empty:
                return sortie

    def fermer(self):
        if self._ancien is not None:
            import termios
            termios.tcsetattr(sys.stdin.fileno(), termios.TCSADRAIN, self._ancien)
            self._ancien = None
