# Idéosphère : contrôle gestuel (prototype local)

Ce prototype pilote la souris et le clavier de l'ordinateur à partir des gestes d'une main filmée par la webcam. Tout le traitement est **local** : aucune image n'est enregistrée ni envoyée.

Chaîne de traitement : webcam → MediaPipe Hand Landmarker (21 points) → moteur de gestes (`gestes.py`) → souris et clavier (`actions.py`, via pynput).

## Lancer

- `lancer-simulation.command` (double-clic) : affiche les actions reconnues sans toucher à la souris ni au clavier. **C'est par là qu'il faut commencer.**
- `lancer.command` : contrôle réel.

En ligne de commande :

```bash
~/.venvs/ideosphere-gestes/bin/python main.py --simulation
```

Options : `--camera 1` (autre caméra), `--journal essais.csv` (note les événements pour le protocole de test), `--config autre.json`.

Touches, à taper dans le Terminal ou dans la fenêtre vidéo, sans appuyer sur Entrée : `q` pour quitter, `espace` pour forcer la veille, `s` pour basculer entre simulation et contrôle réel, `c` pour calibrer. `Échap` quitte aussi, mais seulement depuis la fenêtre vidéo.

### Autorisations macOS (au premier lancement)

Dans **Réglages Système > Confidentialité et sécurité** :
- **Caméra** : autoriser Terminal.
- **Accessibilité** : autoriser Terminal. C'est nécessaire pour déplacer la souris et taper au clavier. Sans cette autorisation, le curseur ne bouge pas et aucune erreur n'apparaît.

Relancez Terminal après avoir donné les autorisations.

## Gestes

| Geste | État | Effet |
|---|---|---|
| Main ouverte tenue 1 s | Veille | Active le contrôle |
| Index pointé, en déplaçant la main | Actif | Déplace le curseur (suit le centre de la paume) |
| Pincer pouce-index, puis relâcher (< 0,35 s) | Actif | Clic (le curseur est gelé pendant la pince) |
| Pincer et tenir, puis déplacer | Actif | Glisser-déposer |
| V (index et majeur) tenu 0,5 s | Actif | Raccourci : flèche droite |
| Trois doigts tenus 0,5 s | Actif | Raccourci : flèche gauche |
| Main ouverte | Actif | Posture neutre : rien ne bouge |
| Poing tenu 0,6 s | Actif | Retour en veille |
| Main absente pendant 3 s | Actif | Retour en veille |
| Deux poings fermés tenus 1 s | Veille ou actif | Lance la calibration (ou l'annule si elle est en cours) |

Seule la zone encadrée au centre de l'image est mappée sur l'écran entier : il n'est pas nécessaire de bouger le bras jusqu'aux bords.

Le curseur s'arrête à 12 pixels des quatre coins de l'écran, pour ne pas déclencher les « coins actifs » de macOS (Mission Control, Note rapide...). Les bords restent atteignables : barre de menus, Dock.

## Calibrer la zone de contrôle

La calibration fait correspondre l'amplitude de vos mouvements à votre écran. Refaites-la quand vous changez de place, de distance à la caméra ou d'écran.

1. Fermez les deux poings pendant 1 seconde (une jauge s'affiche en bas de la fenêtre), ou appuyez sur `c`. Le contrôle passe en veille.
2. Un cadre vert s'affiche, plus petit que l'image. Il limite le point suivi (le centre de la paume, en orange), car la détection se dégrade près des bords de la caméra. Une cible orange indique le coin à viser ; en mode réel, le curseur se place aussi près de ce coin de l'écran.
3. Placez la main là où vous voulez que soit ce coin, puis pincez pouce-index pendant un quart de seconde. Le coin est toujours enregistré : s'il est hors du cadre (le cadre devient orange), il y est ramené automatiquement.
4. Rouvrez la main et recommencez pour les 4 coins : haut-gauche, haut-droit, bas-droit, bas-gauche.

Inutile d'aller loin : la zone calibrée est toujours étirée sur tout l'écran. Une zone plus petite rend le curseur un peu plus rapide, mais pas moins étendu. La taille du cadre se règle avec `cadre_calibration` dans `config.json`.

La nouvelle zone est appliquée tout de suite et enregistrée dans `config.json`. Une petite marge est retirée pour que les bords de l'écran restent faciles à atteindre. Pour annuler en cours de route, refaites les deux poings ou appuyez de nouveau sur `c`.

Deux mains sont suivies : celle qui pilote reste la même d'une image à l'autre. La seconde main, dessinée en gris fin, ne sert qu'au geste des deux poings.

## Réglages (`config.json`)

- Délais : `delai_activation`, `delai_desactivation`, `delai_glisser`, `delai_raccourci`, `anti_repetition`.
- Sensibilité de la pince : `seuil_pince` (fermeture) et `seuil_relache` (ouverture). Ces valeurs sont rapportées à la taille de la paume, donc indépendantes de la distance.
- `zone` : rectangle de contrôle dans l'image (x0, y0, x1, y1, valeurs entre 0 et 1).
- Lissage du curseur : `filtre_min_cutoff` (plus bas = plus stable mais plus lent), `filtre_beta` (plus haut = plus réactif dans les mouvements rapides).
- `raccourcis` : posture associée à une combinaison de touches, par exemple `"v": "cmd+z"` ou `"trois": "ctrl+shift+p"`. Postures disponibles : `v`, `trois`, `index`, `main_ouverte`. Noms de touches : `cmd`, `ctrl`, `alt`, `shift`, `right`, `left`, `up`, `down`, `space`, `enter`, `esc`, `tab`, `page_up`, `page_down`, `f1` à `f12`, ou un caractère.

## Tests

```bash
~/.venvs/ideosphere-gestes/bin/python test_gestes.py
```

Ces tests utilisent des mains synthétiques et ne demandent pas de webcam.

## Environnement

L'environnement Python 3.12 est installé dans `~/.venvs/ideosphere-gestes`, hors du Drive, pour ne pas synchroniser les bibliothèques. Pour le recréer :

```bash
uv venv --python 3.12 ~/.venvs/ideosphere-gestes
VIRTUAL_ENV=~/.venvs/ideosphere-gestes uv pip install -r requirements.txt
```

Le modèle `modeles/hand_landmarker.task` vient de Google : `storage.googleapis.com/mediapipe-models/hand_landmarker/`.
