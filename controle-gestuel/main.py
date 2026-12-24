"""Idéosphère — contrôle gestuel de l'ordinateur par webcam (prototype local).

Lancement :
    python main.py                 # contrôle réel
    python main.py --simulation    # affiche les actions sans toucher au système
    python main.py --camera 1      # autre caméra
    python main.py --journal essais.csv

Touches dans la fenêtre : q / Échap = quitter, espace = forcer la veille,
s = basculer simulation / réel, c = calibrer la zone (viser les 4 coins de l'écran).
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from pathlib import Path

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_tasks
from mediapipe.tasks.python import vision

from actions import Executeur, acces_controle
from clavier_terminal import ClavierTerminal
from etat_local import EtatLocal
from calibration import COINS, Calibration, CalibrationEchouee, sauver_zone
from gestes import ACTIF, DeuxPoings, Moteur, centre_paume, choisir_main

ICI = Path(__file__).resolve().parent
MODELE = ICI / "modeles" / "hand_landmarker.task"

CONNEXIONS = [(0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8),
              (5, 9), (9, 10), (10, 11), (11, 12), (9, 13), (13, 14), (14, 15),
              (15, 16), (13, 17), (17, 18), (18, 19), (19, 20), (0, 17)]

# Couleurs BGR
VERT, GRIS, ORANGE, BLANC, NOIR = (90, 200, 90), (150, 150, 150), (40, 160, 255), (255, 255, 255), (20, 20, 20)


def sans_accents(texte):
    """OpenCV n'affiche pas les accents."""
    import unicodedata
    return unicodedata.normalize("NFKD", texte).encode("ascii", "ignore").decode()


def charger_config(chemin):
    if chemin and Path(chemin).exists():
        return json.loads(Path(chemin).read_text(encoding="utf-8"))
    return {}


def ouvrir_camera(index, largeur, hauteur):
    """Ouvre la caméra en réessayant : au premier lancement sur Mac, l'autorisation
    arrive après la première tentative, qui échoue."""
    backend = cv2.CAP_AVFOUNDATION if sys.platform == "darwin" else cv2.CAP_ANY
    for essai in range(15):
        cam = cv2.VideoCapture(index, backend)
        if cam.isOpened():
            cam.set(cv2.CAP_PROP_FRAME_WIDTH, largeur)
            cam.set(cv2.CAP_PROP_FRAME_HEIGHT, hauteur)
            ok, _ = cam.read()
            if ok:
                return cam
        cam.release()
        if essai == 0:
            print("Caméra pas encore disponible (autorisation en attente ?), nouvel essai...")
        time.sleep(1)
    sys.exit(f"Impossible d'ouvrir la caméra {index}.\n"
             "- Vérifiez Réglages Système > Confidentialité et sécurité > Caméra : Terminal doit être coché.\n"
             "- Essayez une autre caméra : python main.py --camera 1")


def creer_detecteur():
    options = vision.HandLandmarkerOptions(
        base_options=mp_tasks.BaseOptions(model_asset_path=str(MODELE)),
        running_mode=vision.RunningMode.VIDEO,
        num_hands=2,  # deux mains : le geste « deux poings » lance la calibration
        min_hand_detection_confidence=0.6,
        min_hand_presence_confidence=0.6,
        min_tracking_confidence=0.5,
    )
    return vision.HandLandmarker.create_from_options(options)


def dessiner_autres_mains(img, autres):
    h, w = img.shape[:2]
    for main_ in autres:
        pts = [(int(x * w), int(y * h)) for x, y in main_]
        for a, b in CONNEXIONS:
            cv2.line(img, pts[a], pts[b], GRIS, 1)


def dessiner_jauge_poings(img, progression):
    if progression <= 0:
        return
    h, w = img.shape[:2]
    cv2.rectangle(img, (0, h - 110), (w, h - 70), (120, 40, 18), -1)
    cv2.rectangle(img, (0, h - 76), (int(w * progression), h - 70), ORANGE, -1)
    cv2.putText(img, "Deux poings : calibration...", (16, h - 84), cv2.FONT_HERSHEY_SIMPLEX, 0.7, BLANC, 2)


def dessiner(img, points, moteur, executeur, fps, journal_actions):
    h, w = img.shape[:2]
    info, cfg = moteur.info, moteur.cfg
    actif = info.etat == ACTIF
    couleur = VERT if actif else GRIS

    # Zone de contrôle
    x0, y0, x1, y1 = cfg["zone"]
    cv2.rectangle(img, (int(x0 * w), int(y0 * h)), (int(x1 * w), int(y1 * h)), couleur, 1)

    # Squelette de la main
    if points:
        pts = [(int(x * w), int(y * h)) for x, y in points]
        for a, b in CONNEXIONS:
            cv2.line(img, pts[a], pts[b], couleur, 2)
        for p in pts:
            cv2.circle(img, p, 4, BLANC, -1)
        cv2.circle(img, pts[4], 7, ORANGE if info.posture == "pince" else BLANC, 2)
        cv2.circle(img, pts[8], 7, ORANGE if info.posture == "pince" else BLANC, 2)

    # Bandeau d'état
    cv2.rectangle(img, (0, 0), (w, 64), NOIR, -1)
    mode = "SIMULATION" if executeur.simulation else "REEL"
    etat = "ACTIF" + (" - GLISSER" if info.glisser else "") if actif else "VEILLE (main ouverte 1 s pour activer)"
    cv2.putText(img, etat, (16, 42), cv2.FONT_HERSHEY_SIMPLEX, 1.0, couleur, 2)
    cv2.putText(img, f"{mode}  {fps:4.1f} img/s", (w - 290, 42), cv2.FONT_HERSHEY_SIMPLEX, 0.7,
                ORANGE if executeur.simulation else BLANC, 2)

    # Alerte : contrôle réel demandé mais macOS ne l'autorise pas
    if not executeur.simulation and not executeur.autorise:
        cv2.rectangle(img, (0, 72), (w, 150), (40, 40, 200), -1)
        cv2.putText(img, "SOURIS BLOQUEE PAR MACOS : autorisez Terminal dans", (16, 104),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.75, BLANC, 2)
        cv2.putText(img, "Reglages > Confidentialite et securite > Accessibilite, puis relancez Terminal",
                    (16, 136), cv2.FONT_HERSHEY_SIMPLEX, 0.65, BLANC, 2)

    # Jauge de maintien
    if info.progression > 0:
        cv2.rectangle(img, (0, 64), (int(w * info.progression), 72), ORANGE, -1)

    # Posture et journal
    cv2.putText(img, f"posture : {info.posture}", (16, h - 20 - 26 * len(journal_actions)),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, BLANC, 2)
    for i, texte in enumerate(journal_actions):
        cv2.putText(img, texte, (16, h - 16 - 26 * (len(journal_actions) - 1 - i)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, ORANGE, 1)


def dessiner_calibration(img, calib, points):
    h, w = img.shape[:2]
    nom, cx, cy = calib.coin
    # Cadre de calibration : limite pour le centre de la paume (point orange)
    X0, Y0, X1, Y1 = calib.cadre
    cv2.rectangle(img, (int(X0 * w), int(Y0 * h)), (int(X1 * w), int(Y1 * h)),
                  ORANGE if calib.hors_cadre else VERT, 2)
    # Cible : près du coin visé du cadre (le cadre limite le centre de la paume)
    ix = X0 + (0.08 + cx * 0.84) * (X1 - X0)
    iy = Y0 + (0.08 + cy * 0.84) * (Y1 - Y0)
    tx, ty = int(ix * w), int(iy * h)
    cv2.circle(img, (tx, ty), 22, ORANGE, 3)
    cv2.circle(img, (tx, ty), 4, ORANGE, -1)
    for x, y in calib.points:
        cv2.drawMarker(img, (int(x * w), int(y * h)), VERT, cv2.MARKER_CROSS, 24, 3)
    if points:
        x, y = centre_paume(points)
        cv2.circle(img, (int(x * w), int(y * h)), 10, ORANGE, -1)
    cv2.rectangle(img, (0, 0), (w, 64), (120, 40, 18), -1)
    texte = f"CALIBRATION {calib.etape + 1}/{len(COINS)} : visez le coin {nom} de l'ecran, puis pincez"
    if calib.attente_relache:
        texte = "Coin enregistre. Rouvrez la main."
    elif calib.hors_cadre:
        texte = f"CALIBRATION {calib.etape + 1}/{len(COINS)} : coin {nom} (hors cadre : il y sera ramene)"
    cv2.putText(img, texte, (16, 42), cv2.FONT_HERSHEY_SIMPLEX, 0.8, BLANC, 2)
    if calib.progression > 0:
        cv2.rectangle(img, (0, 64), (int(w * calib.progression), 72), ORANGE, -1)
    cv2.putText(img, "c ou deux poings = annuler", (w - 380, h - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.7, BLANC, 2)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--largeur", type=int, default=1280)
    ap.add_argument("--hauteur", type=int, default=720)
    ap.add_argument("--simulation", action="store_true")
    ap.add_argument("--config", default=str(ICI / "config.json"))
    ap.add_argument("--journal", help="fichier CSV où noter les événements (protocole de test)")
    args = ap.parse_args()

    moteur = Moteur(charger_config(args.config))
    executeur = Executeur(simulation=args.simulation)
    cam = ouvrir_camera(args.camera, args.largeur, args.hauteur)
    detecteur = creer_detecteur()

    journal = None
    if args.journal:
        f_journal = open(args.journal, "a", newline="", encoding="utf-8")
        journal = csv.writer(f_journal)
        journal.writerow(["horodatage", "etat", "posture", "action", "latence_ms"])

    fenetre = "Ideosphere - controle gestuel"
    cv2.namedWindow(fenetre, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(fenetre, 640, 360)
    cv2.setWindowProperty(fenetre, cv2.WND_PROP_TOPMOST, 1)

    derniers, t_prec, fps, t0 = [], time.monotonic(), 0.0, time.monotonic()
    print(f"Écran détecté : {executeur.largeur}x{executeur.hauteur}. "
          f"Mode {'simulation' if executeur.simulation else 'réel'}. q pour quitter.")
    if not executeur.simulation and not executeur.autorise:
        print("\n⚠️  macOS bloque le contrôle de la souris et du clavier.\n"
              "   Réglages Système > Confidentialité et sécurité > Accessibilité :\n"
              "   activez « Terminal », puis quittez Terminal (Cmd+Q) et relancez.\n")
    etat_local = EtatLocal()
    t_verif = time.monotonic()
    calib, message, fin_message = None, "", 0.0
    clavier = ClavierTerminal()
    main_precedente = None
    deux_poings = DeuxPoings(moteur.cfg, moteur.cfg["delai_deux_poings"])

    def basculer_calibration(calib):
        if calib:
            print("Calibration annulée.")
            return None
        for a in moteur.forcer_veille():
            executeur.executer(a)
        print("Calibration : visez chaque coin de l'écran avec la main, puis pincez.")
        return Calibration(moteur.cfg)

    print("Commandes (dans ce Terminal ou dans la fenêtre vidéo) :\n"
          "  c = calibrer   s = simulation/réel   espace = veille   q = quitter\n")
    try:
        while True:
            ok, img = cam.read()
            if not ok:
                print("Image caméra perdue.")
                break
            t_capture = time.monotonic()
            img = cv2.flip(img, 1)  # effet miroir : la main droite va à droite
            h, w = img.shape[:2]
            rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
            image_mp = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            res = detecteur.detect_for_video(image_mp, int((t_capture - t0) * 1000))

            mains = [[(lm.x, lm.y) for lm in m] for m in res.hand_landmarks]
            i = choisir_main(mains, main_precedente)
            points = mains[i] if i is not None else None
            autres = [m for j, m in enumerate(mains) if j != i]
            main_precedente = centre_paume(points) if points else None

            t = time.monotonic()
            if deux_poings.maj(t, mains, aspect=w / h):
                calib = basculer_calibration(calib)
            if calib:
                try:
                    zone = calib.maj(t, points, aspect=w / h)
                except CalibrationEchouee as e:
                    zone, calib = None, None
                    message, fin_message = sans_accents(str(e)), t + 5
                    print(message)
                if calib and zone:
                    moteur.cfg["zone"] = zone
                    sauver_zone(args.config, zone)
                    calib = None
                    message, fin_message = "Calibration enregistree. Main ouverte 1 s pour activer.", t + 4
                    print(f"Zone calibrée : {zone} (enregistrée dans {args.config})")
                elif calib and not executeur.simulation and executeur.autorise:
                    # Le curseur montre le coin d'écran à viser
                    _, cx, cy = calib.coin
                    executeur.executer(("deplacer", 0.03 + cx * 0.94, 0.03 + cy * 0.94))
            actions_moteur = [] if calib else moteur.maj(t, points, aspect=w / h)
            for action in actions_moteur:
                texte = executeur.executer(action)
                if texte:
                    latence = (time.monotonic() - t_capture) * 1000
                    derniers = (derniers + [texte])[-4:]
                    print(texte)
                    if journal:
                        journal.writerow([f"{time.time():.3f}", moteur.etat, moteur.info.posture,
                                          texte, f"{latence:.0f}"])

            if not executeur.autorise and t - t_verif > 2:
                executeur.autorise = acces_controle(demander=False)
                t_verif = t

            etat_local.publier(moteur.etat == ACTIF, len(mains), executeur.simulation,
                               executeur.autorise, bool(calib))
            fps = 0.9 * fps + 0.1 / max(t - t_prec, 1e-3)
            t_prec = t
            if calib:
                dessiner_calibration(img, calib, points)
                dessiner_autres_mains(img, autres)
            else:
                dessiner(img, points, moteur, executeur, fps, derniers)
                dessiner_autres_mains(img, autres)
                if t < fin_message:
                    cv2.rectangle(img, (0, 72), (w, 112), (120, 40, 18), -1)
                    cv2.putText(img, message, (16, 100), cv2.FONT_HERSHEY_SIMPLEX, 0.7, BLANC, 2)
            dessiner_jauge_poings(img, deux_poings.progression)
            cv2.imshow(fenetre, img)

            touche = cv2.waitKey(1) & 0xFF
            # Échap n'est accepté que dans la fenêtre vidéo : dans le Terminal, les
            # flèches (envoyées par les raccourcis gestuels) commencent aussi par Échap.
            touches = [c for c in clavier.touches() if c != "\x1b"]
            if touche != 255:
                touches.append(chr(touche).lower())
            if "q" in touches or "\x1b" in touches:
                break
            if " " in touches:
                for a in moteur.forcer_veille():
                    executeur.executer(a)
            if "c" in touches:
                calib = basculer_calibration(calib)
            if "s" in touches:
                executeur.relacher()
                executeur.simulation = not executeur.simulation
                if not executeur.simulation:
                    executeur.autorise = acces_controle(demander=True)
    finally:
        etat_local.fermer()
        clavier.fermer()
        executeur.relacher()
        cam.release()
        cv2.destroyAllWindows()
        detecteur.close()
        if journal:
            f_journal.close()


if __name__ == "__main__":
    main()
