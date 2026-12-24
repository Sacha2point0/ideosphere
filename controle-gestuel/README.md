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
| Deux poings qui glissent ensemble de gauche à droite | Actif | Séquence suivante (`Maj + →`) |
| Deux poings qui glissent ensemble de droite à gauche | Actif | Séquence précédente (`Maj + ←`) |
| Signe JuL tenu 0,5 s : sur chaque main, index et majeur tendus, annulaire et auriculaire repliés, mains côte à côte | Actif | Confettis (`C`) |
| Cadre de cinéaste qui s'ouvre : deux mains ouvertes en L, l'une verticale, l'autre horizontale, qu'on écarte | Actif | Zoom avant (`=`), un cran de 10 points à chaque palier |
| Cadre de cinéaste qui se referme | Actif | Zoom arrière (`-`), de la même façon |
| Deux mains ouvertes, doigts écartés et vers le haut, qu'on rapproche | Actif | Regrouper les pops sélectionnés (`G`, au moins deux pops) |
| Une main ouverte, de face, qu'on retourne pour montrer le dos | Actif | Retourner la bulle du pop survolé : source et auteur, ou retour au détail (`Maj + R`) |
| Deux poings fermés sans bouger, puis les deux mains ouvertes tenues 1 s | Actif | Alterner mots-clés et détails, ou retourner les cartes (`R`) |
| Une main ouverte qui passe vite de gauche à droite | Actif | Suivant (`→`) : thèmes en lecture, fiches action, cartes de vote |
| Une main ouverte qui passe vite de droite à gauche | Actif | Précédent (`←`) |
| Un poing fermé, qu'on déplace (saisie après 0,3 s) | Actif | Déplace la vue (`Espace` + glisser) ; ouvrir la main la relâche |
| Main ouverte | Actif | Posture neutre : rien ne bouge |
| Main absente pendant 5 s | Actif | Retour en veille |
| Deux poings fermés, immobiles 4 s | Veille ou actif | Lance la calibration (ou l'annule si elle est en cours) |

Pour le balayage à deux poings, glissez d'environ un huitième de la largeur de l'image en moins de 1 s, en gardant les poings écartés l'un de l'autre. Rouvrez les mains entre deux balayages : tant qu'elles restent fermées, ramener les poings ne déclenche rien.

Pour le zoom, formez le cadre, tenez-le un quart de seconde, puis écartez ou rapprochez les mains. Pour zoomer encore, défaites le cadre (repliez les doigts ou baissez les mains), rapprochez les mains et recommencez : tant que le cadre reste formé, rapprocher les mains réduit le zoom.

Pour `R`, ouvrez les mains assez vite : deux poings immobiles 4 s lancent la calibration. Rouvrir les mains après un balayage n'envoie rien. Le poing ne déplace la vue que si le zoom dépasse 100 %. Le curseur se place d'abord à la hauteur de la main, sans jamais s'approcher à moins de 10 % des bords de l'écran (Dock, barre de menus). Si le second poing se ferme, la vue est relâchée et les gestes à deux poings prennent le relais.

Pour les flèches, une seule main doit être visible, ouverte depuis un court instant. Parcourez environ un quart de la largeur de l'image en moins d'une demi-seconde. Le sens inverse est ignoré pendant 1,5 s, pour ramener la main ; plus tard, ramenez-la lentement.

Pour retourner une bulle, placez d'abord le curseur sur le pop avec l'index, puis ouvrez la main : le curseur reste en place. Une seule main doit être visible. Montrez-la de face un court instant, puis retournez-la d'un geste franc (moins de 0,8 s de profil). La remettre de face n'envoie rien : cela prépare simplement le geste suivant.

Les raccourcis partent vers l'application au premier plan : Idéosphère doit être devant, sans champ de texte actif.

Seule la zone encadrée au centre de l'image est mappée sur l'écran entier : il n'est pas nécessaire de bouger le bras jusqu'aux bords.

Le curseur s'arrête à 12 pixels des quatre coins de l'écran, pour ne pas déclencher les « coins actifs » de macOS (Mission Control, Note rapide...). Les bords restent atteignables : barre de menus, Dock.

## Ce qu'affiche la fenêtre vidéo

- Quand un geste est reconnu, un bandeau indique pendant 2 secondes sa signification, le geste et le raccourci envoyé. En veille, un balayage reconnu est signalé, mais rien n'est envoyé.
- La posture lue s'affiche sous chaque main. En bas à droite : le nombre de mains vues, et « DEUX POINGS », « SIGNE JUL », « CADRE » ou « MAINS OUVERTES » quand ils sont reconnus.

## Calibrer la zone de contrôle

La calibration fait correspondre l'amplitude de vos mouvements à votre écran. Refaites-la quand vous changez de place, de distance à la caméra ou d'écran.

1. Fermez les deux poings et gardez-les immobiles pendant 4 secondes (une jauge s'affiche en bas de la fenêtre), ou appuyez sur `c`. Le contrôle passe en veille.
2. Un cadre vert s'affiche, plus petit que l'image. Il limite le point suivi (le centre de la paume, en orange), car la détection se dégrade près des bords de la caméra. Une cible orange indique le coin à viser ; en mode réel, le curseur se place aussi près de ce coin de l'écran.
3. Placez la main là où vous voulez que soit ce coin, puis pincez pouce-index pendant un quart de seconde. Le coin est toujours enregistré : s'il est hors du cadre (le cadre devient orange), il y est ramené automatiquement.
4. Rouvrez la main et recommencez pour les 4 coins : haut-gauche, haut-droit, bas-droit, bas-gauche.

Inutile d'aller loin : la zone calibrée est toujours étirée sur tout l'écran. Une zone plus petite rend le curseur un peu plus rapide, mais pas moins étendu. La taille du cadre se règle avec `cadre_calibration` dans `config.json`.

La nouvelle zone est appliquée tout de suite et enregistrée dans `config.json`. Une petite marge est retirée pour que les bords de l'écran restent faciles à atteindre. Pour annuler en cours de route, refaites les deux poings ou appuyez de nouveau sur `c`.

Deux mains sont suivies : celle qui pilote reste la même d'une image à l'autre. La seconde main, dessinée en bleu, ne sert qu'aux gestes à deux poings.

## Réglages (`config.json`)

- Délais : `delai_activation`, `delai_perte_main` (retour en veille, 5 s), `delai_glisser`, `delai_raccourci`, `delai_saisie` (poing, 0.3 s), `delai_poings_ouverts` (`R`, 1 s), `anti_repetition`.
- Sensibilité de la pince : `seuil_pince` (fermeture) et `seuil_relache` (ouverture). Ces valeurs sont rapportées à la taille de la paume, donc indépendantes de la distance.
- Zoom : `zoom_pas` (écart des mains pour un cran, en tailles de paume, 0.35 par défaut ; plus petit = zoom plus rapide), `zoom_delai` (0.25 s).
- Regrouper : `regrouper_rapprochement` (1.2) et `regrouper_ecart_final` (2.2), en tailles de paume, `regrouper_duree` (1.5 s), `doigts_ecartes` (1.3 ; plus bas = doigts moins écartés acceptés).
- `retourner_duree` : temps maximal passé de profil en retournant la main (0.8 s).
- Une main qui balaie : `main_distance` (0.22, en fraction de la largeur de l'image), `main_duree` (0.5 s), `main_retour` (sens inverse ignoré, 1.5 s).
- `jul_ecart_max` : écart maximal entre les deux mains pour le signe JuL, en tailles de paume (2.5 par défaut).
- Détection : `confiance_detection` et `confiance_suivi` (0.4 par défaut). Plus bas, les poings sont mieux trouvés, mais avec plus de fausses mains.
- `significations` : texte affiché pour chaque raccourci, par exemple `"shift+right": "Séquence suivante"`.
- `zone` : rectangle de contrôle dans l'image (x0, y0, x1, y1, valeurs entre 0 et 1).
- Lissage du curseur : `filtre_min_cutoff` (plus bas = plus stable mais plus lent), `filtre_beta` (plus haut = plus réactif dans les mouvements rapides).
- Deux poings : `balayage_distance` (glissement minimal, en fraction de la largeur de l'image, 0.12 par défaut), `balayage_duree` (1 s), `delai_deux_poings` (calibration, 4 s), `poings_immobiles` (tremblement toléré, 0.04).
- `raccourcis` : geste associé à une combinaison de touches, par exemple `"poings_droite": "shift+right"`. Gestes disponibles : `poings_droite`, `poings_gauche`, `jul`, `cadre_ouvre`, `cadre_ferme`, `mains_rapprochees`, `main_retournee`, `poings_ouverts`, `main_droite`, `main_gauche`, et les postures tenues `v` et `trois` (reconnues, mais sans raccourci associé). Noms de touches : `cmd`, `ctrl`, `alt`, `shift`, `right`, `left`, `up`, `down`, `space`, `enter`, `esc`, `tab`, `page_up`, `page_down`, `f1` à `f12`, ou un caractère.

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
