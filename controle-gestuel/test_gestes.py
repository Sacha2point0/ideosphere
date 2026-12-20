"""Tests du moteur gestuel avec des mains synthétiques (sans webcam).

    python test_gestes.py
"""

from gestes import ACTIF, VEILLE, CONFIG_DEFAUT, Moteur, classer_posture

BASES = {"index": 0.45, "majeur": 0.50, "annulaire": 0.55, "auriculaire": 0.60}


def main_synthetique(tendus=(), pince=False, dx=0.0, dy=0.0):
    """21 points d'une main droite, paume face caméra, doigts vers le haut."""
    p = [None] * 21
    p[0] = (0.5, 0.8)
    p[1], p[2] = (0.44, 0.76), (0.40, 0.72)
    p[3], p[4] = (0.37, 0.68), (0.33, 0.64)  # pouce écarté
    for nom, (mcp, pip, dip, bout) in {"index": (5, 6, 7, 8), "majeur": (9, 10, 11, 12),
                                       "annulaire": (13, 14, 15, 16),
                                       "auriculaire": (17, 18, 19, 20)}.items():
        x = BASES[nom]
        p[mcp] = (x, 0.6)
        if nom in tendus:
            p[pip], p[dip], p[bout] = (x, 0.5), (x, 0.43), (x, 0.36)
        else:  # replié vers la paume
            p[pip], p[dip], p[bout] = (x, 0.53), (x, 0.58), (x, 0.63)
    if pince:  # index fléchi, pouce sur le bout de l'index
        p[6], p[7], p[8] = (0.44, 0.52), (0.43, 0.47), (0.42, 0.44)
        p[3], p[4] = (0.40, 0.52), (0.415, 0.45)
    return [(x + dx, y + dy) for x, y in p]


def jouer(moteur, t, duree, main, pas=1 / 30):
    actions = []
    fin = t + duree
    while t < fin - 1e-9:
        actions += moteur.maj(t, main, aspect=1.0)
        t += pas
    return t, actions


def genres(actions):
    return [a[0] for a in actions if a[0] != "deplacer"]


def test_postures():
    c = CONFIG_DEFAUT
    assert classer_posture(main_synthetique(), c) == "poing"
    assert classer_posture(main_synthetique(BASES), c) == "main_ouverte"
    assert classer_posture(main_synthetique(["index"]), c) == "index"
    assert classer_posture(main_synthetique(["index", "majeur"]), c) == "v"
    assert classer_posture(main_synthetique(["index", "majeur", "annulaire"]), c) == "trois"
    assert classer_posture(main_synthetique(pince=True), c) == "pince"


def test_activation_et_veille():
    m = Moteur()
    t, a = jouer(m, 0, 0.5, main_synthetique(BASES))
    assert m.etat == VEILLE, "activation trop rapide"
    t, a = jouer(m, t, 0.7, main_synthetique(BASES))
    assert m.etat == ACTIF and ("etat", ACTIF) in a
    t, a = jouer(m, t, 0.3, main_synthetique())
    assert m.etat == ACTIF, "désactivation trop rapide"
    t, a = jouer(m, t, 0.5, main_synthetique())
    assert m.etat == VEILLE


def test_rien_en_veille():
    m = Moteur()
    _, a = jouer(m, 0, 2.0, main_synthetique(["index", "majeur"]))
    _, b = jouer(m, 2.0, 1.0, main_synthetique(pince=True))
    assert not [x for x in a + b if x[0] != "etat"], "aucune commande ne doit partir en veille"


def activer(m):
    t, _ = jouer(m, 0, 1.2, main_synthetique(BASES))
    assert m.etat == ACTIF
    return t


def test_curseur_suit_index():
    m = Moteur()
    t = activer(m)
    t, a = jouer(m, t, 0.5, main_synthetique(["index"]))
    t, b = jouer(m, t, 0.5, main_synthetique(["index"], dx=0.1))
    xa = [x for x in a if x[0] == "deplacer"][-1][1]
    xb = [x for x in b if x[0] == "deplacer"][-1][1]
    assert xb > xa, "le curseur doit aller à droite"


def test_clic_court():
    m = Moteur()
    t = activer(m)
    t, _ = jouer(m, t, 0.3, main_synthetique(["index"]))
    t, a = jouer(m, t, 0.15, main_synthetique(pince=True))
    t, b = jouer(m, t, 0.3, main_synthetique(["index"]))
    assert genres(a + b) == ["clic"]
    assert not [x for x in a if x[0] == "deplacer"], "curseur gelé pendant le clic"


def test_bruit_ignore():
    m = Moteur()
    t = activer(m)
    t, a = jouer(m, t, 0.3, main_synthetique(["index"]))
    a += m.maj(t, main_synthetique(pince=True), aspect=1.0)  # une seule image
    t, b = jouer(m, t + 1 / 30, 0.3, main_synthetique(["index"]))
    assert "clic" not in genres(a + b)


def test_glisser_deposer():
    m = Moteur()
    t = activer(m)
    t, a = jouer(m, t, 0.8, main_synthetique(pince=True))
    t, b = jouer(m, t, 0.3, main_synthetique(["index"]))
    assert genres(a + b) == ["bouton_bas", "bouton_haut"]


def test_raccourci_une_seule_fois():
    m = Moteur()
    t = activer(m)
    t, a = jouer(m, t, 3.0, main_synthetique(["index", "majeur"]))
    assert [x for x in a if x[0] == "raccourci"] == [("raccourci", "right")]


def test_anti_repetition():
    m = Moteur()
    t = activer(m)
    t, a = jouer(m, t, 0.6, main_synthetique(["index", "majeur"]))
    t, _ = jouer(m, t, 0.1, main_synthetique(BASES))
    t, b = jouer(m, t, 0.6, main_synthetique(["index", "majeur"]))
    assert len([x for x in a + b if x[0] == "raccourci"]) == 1


def test_perte_main_relache_et_veille():
    m = Moteur()
    t = activer(m)
    t, _ = jouer(m, t, 0.8, main_synthetique(pince=True))
    assert m.glisser
    t, a = jouer(m, t, 3.5, None)
    assert genres(a) == ["bouton_haut", "etat"] and m.etat == VEILLE


def calibrer(coins, pas=1 / 30):
    from calibration import Calibration
    c = Calibration(CONFIG_DEFAUT)
    t, zone = 0.0, None
    for dx, dy in coins:
        for _ in range(15):  # 0,5 s de pince
            zone = c.maj(t, main_synthetique(pince=True, dx=dx, dy=dy), aspect=1.0) or zone
            t += pas
        for _ in range(5):   # on rouvre la main
            c.maj(t, main_synthetique(BASES, dx=dx, dy=dy), aspect=1.0)
            t += pas
    return c, zone


def test_calibration_quatre_coins():
    c, zone = calibrer([(-0.2, -0.2), (0.2, -0.2), (0.2, 0.1), (-0.2, 0.1)])
    assert zone is not None and c.etape == 4
    x0, y0, x1, y1 = zone
    assert x0 < x1 and y0 < y1
    assert abs((x1 - x0) - 0.4 * 0.92) < 0.01, zone   # amplitude moins la marge
    assert abs((y1 - y0) - 0.3 * 0.92) < 0.01, zone


def test_calibration_pince_maintenue_ne_valide_qu_un_coin():
    from calibration import Calibration
    c, t = Calibration(CONFIG_DEFAUT), 0.0
    for _ in range(90):  # 3 s de pince sans rouvrir la main
        c.maj(t, main_synthetique(pince=True), aspect=1.0)
        t += 1 / 30
    assert c.etape == 1


def test_calibration_hors_cadre_acceptee_et_ramenee():
    from gestes import centre_paume
    # Coins visés très loin : tous enregistrés, puis la zone est ramenée dans le cadre
    c, zone = calibrer([(-0.4, -0.5), (0.4, -0.5), (0.4, 0.3), (-0.4, 0.3)])
    assert c.etape == 4 and zone is not None
    X0, Y0, X1, Y1 = CONFIG_DEFAUT["cadre_calibration"]
    x0, y0, x1, y1 = zone
    assert X0 <= x0 < x1 <= X1 and Y0 <= y0 < y1 <= Y1, zone


def test_calibration_incoherente_refusee():
    from calibration import CalibrationEchouee
    try:
        calibrer([(0, 0), (0.01, 0), (0.01, 0.01), (0, 0.01)])
    except CalibrationEchouee:
        return
    raise AssertionError("une calibration minuscule doit être refusée")


def test_sauver_zone_garde_le_reste(tmp=None):
    import json, tempfile
    from pathlib import Path
    from calibration import sauver_zone
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "config.json"
        f.write_text(json.dumps({"delai_activation": 2.0, "zone": [0, 0, 1, 1]}))
        sauver_zone(f, [0.1, 0.2, 0.8, 0.9])
        cfg = json.loads(f.read_text())
        assert cfg == {"delai_activation": 2.0, "zone": [0.1, 0.2, 0.8, 0.9]}


def test_deux_poings_declenche_une_fois():
    from gestes import DeuxPoings
    d, t, n = DeuxPoings(CONFIG_DEFAUT, 1.0), 0.0, 0
    poings = [main_synthetique(dx=-0.2), main_synthetique(dx=0.2)]
    for _ in range(90):  # 3 s
        n += d.maj(t, poings, aspect=1.0)
        t += 1 / 30
    assert n == 1


def test_deux_poings_trop_court_ou_une_main():
    from gestes import DeuxPoings
    d, t = DeuxPoings(CONFIG_DEFAUT, 1.0), 0.0
    poings = [main_synthetique(dx=-0.2), main_synthetique(dx=0.2)]
    for _ in range(20):  # 0,66 s seulement
        assert not d.maj(t, poings, aspect=1.0)
        t += 1 / 30
    d.maj(t, [poings[0], main_synthetique(BASES, dx=0.2)], aspect=1.0)  # une main s'ouvre
    for _ in range(60):  # 2 s avec un seul poing
        assert not d.maj(t, [poings[0]], aspect=1.0)
        t += 1 / 30


def test_deux_poings_rearme_apres_relache():
    from gestes import DeuxPoings
    d, t, n = DeuxPoings(CONFIG_DEFAUT, 1.0), 0.0, 0
    poings = [main_synthetique(dx=-0.2), main_synthetique(dx=0.2)]
    for serie in (poings, [main_synthetique(BASES)], poings):
        for _ in range(40):
            n += d.maj(t, serie, aspect=1.0)
            t += 1 / 30
    assert n == 2


def test_choisir_main_suit_la_meme_main():
    from gestes import centre_paume, choisir_main
    gauche, droite = main_synthetique(dx=-0.2), main_synthetique(dx=0.2)
    assert choisir_main([gauche, droite], centre_paume(droite)) == 1
    assert choisir_main([droite, gauche], centre_paume(droite)) == 0
    assert choisir_main([], None) is None


def test_curseur_evite_les_coins_actifs():
    from actions import Executeur
    e = Executeur(simulation=True)
    e.largeur, e.hauteur = 1728, 1117
    m = e.MARGE_COIN
    for nx, ny in [(0, 0), (1, 0), (0, 1), (1, 1)]:
        x, y = e.position_ecran(nx, ny)
        assert m <= x <= 1727 - m and m <= y <= 1116 - m, (nx, ny, x, y)
    assert e.position_ecran(0.5, 0) == (863.5, 0)        # barre de menus atteignable
    assert e.position_ecran(0.5, 1) == (863.5, 1116)     # Dock atteignable
    assert e.position_ecran(0, 0.5)[0] == 0              # bord gauche atteignable


if __name__ == "__main__":
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_")]
    echecs = 0
    for nom, f in tests:
        try:
            f()
            print(f"ok     {nom}")
        except AssertionError as e:
            echecs += 1
            print(f"ÉCHEC  {nom} : {e}")
    print(f"\n{len(tests) - echecs}/{len(tests)} tests réussis")
    raise SystemExit(1 if echecs else 0)
