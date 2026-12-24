"""Textes affichés dans la fenêtre vidéo quand un geste est reconnu."""

GESTES = {
    "poings_droite": "Deux poings vers la droite",
    "poings_gauche": "Deux poings vers la gauche",
    "jul": "Signe JuL",
    "main_droite": "Main ouverte vers la droite", "main_gauche": "Main ouverte vers la gauche",
    "poings_ouverts": "Deux poings, puis mains ouvertes 1 s",
    "main_retournee": "Main retournée",
    "mains_rapprochees": "Deux mains ouvertes rapprochées",
    "cadre_ouvre": "Cadre qui s'ouvre", "cadre_ferme": "Cadre qui se referme",
    "calibration": "Deux poings immobiles",
    "v": "V", "trois": "Trois doigts", "index": "Index pointé", "main_ouverte": "Main ouverte",
}

TOUCHES = {"shift": "Maj", "cmd": "Cmd", "ctrl": "Ctrl", "alt": "Option", "right": "flèche droite",
           "left": "flèche gauche", "up": "flèche haut", "down": "flèche bas", "space": "Espace",
           "enter": "Entrée", "esc": "Échap",
           "=": "touche =", "-": "touche -"}

ACTIONS = {
    "clic": ("Clic", "Pincer puis relâcher"),
    "bouton_bas": ("Glisser : début", "Pincer et tenir"),
    "bouton_haut": ("Glisser : fin", "Pince relâchée"),
    "saisir": ("Déplacer la vue", "Poing fermé  =  Espace + glisser"),
    "lacher": ("Vue relâchée", "Main ouverte"),
}


def nom_raccourci(combinaison):
    return " + ".join(TOUCHES.get(t, t.upper()) for t in combinaison.split("+"))


def decrire(action, geste, cfg):
    """(titre, détail) à afficher pour une action du moteur, ou None."""
    genre = action[0]
    if genre == "raccourci":
        touche = action[1]
        nom = nom_raccourci(touche)
        titre = cfg["significations"].get(touche, nom)
        return titre, f"{GESTES.get(geste, geste)}  =  {nom}"
    if genre == "etat":
        if action[1] == "ACTIF":
            return "Contrôle actif", "Main ouverte tenue"
        return "Veille", "Main ouverte 1 s pour réactiver"
    return ACTIONS.get(genre)
