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
    t, a = jouer(m, t, 5.0, main_synthetique())
    assert m.etat == ACTIF, "le poing ne met pas en veille"
    t, a = jouer(m, t, 5.5, None)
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
    m = Moteur({"raccourcis": {"v": "right"}})
    t = activer(m)
    t, a = jouer(m, t, 3.0, main_synthetique(["index", "majeur"]))
    assert [x for x in a if x[0] == "raccourci"] == [("raccourci", "right")]


def test_anti_repetition():
    m = Moteur({"raccourcis": {"v": "right"}})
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
    t, a = jouer(m, t, 5.5, None)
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
        n += "calibration" == d.maj(t, poings, aspect=1.0)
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
            n += "calibration" == d.maj(t, serie, aspect=1.0)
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


def glisser_poings(d, t, x0, x1, duree=0.4, dy=0.0, perdre=(), une_seule=False):
    """Fait glisser deux poings ; `perdre` : images où une main n'est pas vue."""
    n, ev = round(duree * 30), []
    for k in range(n + 1):
        x = x0 + (x1 - x0) * k / n
        mains = [main_synthetique(dx=(x0 if une_seule else x) - 0.15, dy=dy * k / n),
                 main_synthetique(dx=x + 0.15, dy=dy * k / n)]
        if k in perdre:
            mains = mains[:1]
        elif k % 2:
            mains.reverse()  # MediaPipe peut changer l'ordre des mains
        ev.append(d.maj(t, mains, aspect=1.0))
        t += 1 / 30
    return t, [e for e in ev if e]


def test_balayage_deux_sens():
    from gestes import DeuxPoings
    assert glisser_poings(DeuxPoings(CONFIG_DEFAUT), 0, -0.15, 0.15)[1] == ["poings_droite"]
    assert glisser_poings(DeuxPoings(CONFIG_DEFAUT), 0, 0.15, -0.15)[1] == ["poings_gauche"]


def test_balayage_tolere_une_main_perdue():
    from gestes import DeuxPoings
    d = DeuxPoings(CONFIG_DEFAUT)
    assert glisser_poings(d, 0, -0.15, 0.15, perdre=(4, 5, 6))[1] == ["poings_droite"]


def test_balayage_refuse_vertical_lent_ou_un_seul_poing():
    from gestes import DeuxPoings
    assert not glisser_poings(DeuxPoings(CONFIG_DEFAUT), 0, 0, 0.05, dy=-0.3)[1]
    assert not glisser_poings(DeuxPoings(CONFIG_DEFAUT), 0, -0.15, 0.15, duree=3)[1]
    assert not glisser_poings(DeuxPoings(CONFIG_DEFAUT), 0, 0, 0.45, une_seule=True)[1]


def test_retour_des_poings_ne_declenche_rien():
    from gestes import DeuxPoings
    d = DeuxPoings(CONFIG_DEFAUT)
    t, a = glisser_poings(d, 0, -0.15, 0.15)
    t, b = glisser_poings(d, t, 0.15, 0.15, duree=1.5)   # immobiles : pas de calibration
    t, c = glisser_poings(d, t, 0.15, -0.15)             # retour, poings toujours fermés
    assert a == ["poings_droite"] and not b and not c
    for _ in range(12):                                  # on rouvre les mains
        d.maj(t, [main_synthetique(BASES, dx=-0.2), main_synthetique(BASES, dx=0.2)], aspect=1.0)
        t += 1 / 30
    assert glisser_poings(d, t, -0.15, 0.15)[1] == ["poings_droite"]


def test_deux_poings_ne_mettent_pas_en_veille():
    m = Moteur()
    t = activer(m)
    for _ in range(180):  # 6 s, plus que le délai de perte de la main
        assert not m.suspendre(t)
        t += 1 / 30
    assert m.etat == ACTIF


def test_v_et_trois_doigts_sans_effet():
    m = Moteur()
    t = activer(m)
    for doigts in (["index", "majeur"], ["index", "majeur", "annulaire"]):
        t, a = jouer(m, t, 1.5, main_synthetique(doigts))
        assert not a


def test_vrai_poing_pouce_sur_index():
    from gestes import DeuxPoings, poing_ferme
    p = main_synthetique()
    p[3], p[4] = (0.42, 0.60), p[8]        # le pouce touche le bout de l'index replié
    assert poing_ferme(p, CONFIG_DEFAUT)
    assert not poing_ferme(main_synthetique(pince=True), CONFIG_DEFAUT)
    d = DeuxPoings(CONFIG_DEFAUT)
    d.maj(0, [main_synthetique(), main_synthetique(dx=0.02)], aspect=1.0)
    assert not d.en_cours, "une même main détectée deux fois ne compte pas pour deux poings"


def test_libelles():
    from libelles import decrire
    assert decrire(("raccourci", "shift+right"), "poings_droite", CONFIG_DEFAUT) == (
        "Séquence suivante", "Deux poings vers la droite  =  Maj + flèche droite")
    assert decrire(("raccourci", "c"), "v", CONFIG_DEFAUT) == ("Confettis", "V  =  C")
    assert decrire(("deplacer", 0, 0), "index", CONFIG_DEFAUT) is None
    for r in CONFIG_DEFAUT["raccourcis"].values():
        assert r in CONFIG_DEFAUT["significations"], r


def test_signe_jul():
    from gestes import SigneJul
    v = ["index", "majeur"]
    jul = [main_synthetique(v, dx=-0.13), main_synthetique(v, dx=0.13)]

    def tenir(d, mains, t=0.0, n=60):
        return t + n / 30, [e for k in range(n) if (e := d.maj(t + k / 30, mains, aspect=1.0))]

    d = SigneJul(CONFIG_DEFAUT)
    t, a = tenir(d, jul)
    t, vide = tenir(d, [main_synthetique(BASES)], t, 15)
    t, b = tenir(d, jul, t)
    assert a == b == ["jul"] and not vide, "une fois par signe"
    assert not tenir(SigneJul(CONFIG_DEFAUT), jul, n=12)[1], "trop court"
    for autre in (
        [jul[0]],                                                             # une seule main
        [jul[0], jul[0]],                                                     # même main vue deux fois
        [main_synthetique(v, dx=-0.4), main_synthetique(v, dx=0.4)],          # mains éloignées
        [jul[0], main_synthetique(BASES, dx=0.13)],                           # une main ouverte
        [main_synthetique(dx=-0.13), main_synthetique(dx=0.13)],              # deux poings
    ):
        assert not tenir(SigneJul(CONFIG_DEFAUT), autre)[1]


def main_cadre(cx, cy, horizontale=False):
    """Main ouverte en L ; `horizontale` : doigts vers la gauche, pouce vers le bas."""
    p = main_synthetique(BASES)
    p[2], p[3], p[4] = (0.42, 0.70), (0.35, 0.70), (0.28, 0.70)   # pouce à angle droit
    p = [(x - 0.5, y - 0.65) for x, y in p]
    if horizontale:
        p = [(y, -x) for x, y in p]
    else:
        p = [(-x, y) for x, y in p]                               # pouce vers la droite
    return [(cx + x, cy + y) for x, y in p]


def jouer_cadre(d, t, e0, e1, duree, perdre=()):
    n, ev = round(duree * 30), []
    for k in range(n):
        e = e0 + (e1 - e0) * k / (n - 1)
        mains = [main_cadre(0.5 - e / 2, 0.6), main_cadre(0.5 + e / 2, 0.6, horizontale=True)]
        if k in perdre:
            mains.pop()
        elif k % 2:
            mains.reverse()
        ev.append(d.maj(t, mains, aspect=1.0))
        t += 1 / 30
    return t, [e for e in ev if e]


def test_cadre_zoom_avant_puis_arriere():
    from gestes import CadreZoom
    d = CadreZoom(CONFIG_DEFAUT)
    t, a = jouer_cadre(d, 0, 0.25, 0.25, 0.5)
    t, b = jouer_cadre(d, t, 0.25, 0.75, 1.0, perdre=(10, 11, 12))
    t, c = jouer_cadre(d, t, 0.75, 0.75, 1.0)
    t, e = jouer_cadre(d, t, 0.75, 0.25, 1.0)
    t, f = jouer_cadre(d, t, 0.25, 0.25, 0.5)
    assert not a, "un cadre immobile ne zoome pas"
    assert set(b + c) == {"cadre_ouvre"} and 5 <= len(b + c) <= 8, b + c
    assert set(e + f) == {"cadre_ferme"} and abs(len(e + f) - len(b + c)) <= 1


def test_cadre_ignore_les_mains_ordinaires():
    from gestes import CadreZoom
    d, t = CadreZoom(CONFIG_DEFAUT), 0.0
    for k in range(60):  # deux mains ouvertes, doigts vers le haut, qui s'écartent
        e = 0.2 + 0.01 * k
        for mains in ([main_synthetique(BASES, dx=-e / 2), main_synthetique(BASES, dx=e / 2)],):
            assert d.maj(t, mains, aspect=1.0) is None and not d.en_cours
        t += 1 / 30


def test_poing_saisit_et_deplace_la_vue():
    m = Moteur()
    t = activer(m)
    t, a = jouer(m, t, 0.2, main_synthetique())
    assert not a, "poing trop bref"
    t, b = jouer(m, t, 0.4, main_synthetique())
    assert genres(b) == ["saisir"] and b[0][0] == "deplacer", "se place avant de saisir"
    t, c = jouer(m, t, 0.5, main_synthetique(dx=0.1))
    assert genres(c) == [] and c[-1][1] > b[-1][1], "la vue suit le poing"
    t, d = jouer(m, t, 0.1, None)                      # détection perdue un instant
    t, e = jouer(m, t, 0.3, main_synthetique(dx=0.1))
    assert not genres(d + e)
    t, f = jouer(m, t, 3.0, main_synthetique(BASES, dx=0.3))
    assert f == [("lacher",)], f


def test_vue_toujours_relachee():
    for fin in ("perte", "deux_poings", "veille"):
        m = Moteur()
        t = activer(m)
        t, _ = jouer(m, t, 0.6, main_synthetique())
        assert m.saisie
        a = (jouer(m, t, 0.5, None)[1] if fin == "perte" else
             m.suspendre(t) if fin == "deux_poings" else m.forcer_veille())
        assert genres(a)[0] == "lacher" and genres(a).count("lacher") == 1 and not m.saisie, fin


def deux(tendus=(), dx=0.0, e=0.4):
    return [main_synthetique(tendus, dx=dx - e / 2), main_synthetique(tendus, dx=dx + e / 2)]


def scenario(*etapes):
    """Joue des étapes (durée, mains) avec les deux détecteurs, comme la boucle."""
    from gestes import DeuxPoings, PoingsOuverts
    dp, po, t, ev = DeuxPoings(CONFIG_DEFAUT), PoingsOuverts(CONFIG_DEFAUT), 0.0, []
    for duree, mains in etapes:
        for k in range(round(duree * 30)):
            m = mains(k / 30) if callable(mains) else mains
            g = dp.maj(t, m, aspect=1.0)
            ev.append(g or po.maj(t, m, aspect=1.0, annule=dp.declenche))
            t += 1 / 30
    return [e for e in ev if e]


def test_deux_poings_puis_mains_ouvertes():
    moitie = [main_synthetique(dx=-0.2), main_synthetique(BASES, dx=0.2)]   # une main s'ouvre avant l'autre
    assert scenario((0.5, deux()), (0.2, moitie), (3, deux(BASES))) == ["poings_ouverts"]
    assert scenario((0.5, deux()), (0.5, deux(BASES)), (0.2, deux(BASES)[:1]), (0.8, deux(BASES))) == ["poings_ouverts"]
    un = [(0.5, deux()), (1.3, deux(BASES))]
    assert scenario(*un, *un) == ["poings_ouverts"] * 2


def test_calibration_delai_par_defaut():
    from gestes import DeuxPoings
    d = DeuxPoings(CONFIG_DEFAUT, CONFIG_DEFAUT["delai_deux_poings"])
    ev = [(k / 30, d.maj(k / 30, deux(), aspect=1.0)) for k in range(180)]
    quand = [t for t, e in ev if e == "calibration"]
    assert len(quand) == 1 and 3.95 <= quand[0] <= 4.1, quand


def test_deux_poings_puis_mains_ouvertes_refus():
    assert not scenario((3, deux(BASES))), "mains ouvertes sans poings avant"
    assert not scenario((0.5, deux()), (0.8, deux(BASES)), (2, [])), "trop court"
    assert not scenario((0.5, deux()), (1.0, []), (2, deux(BASES))), "trop d'attente"
    glisse = lambda v: lambda s: deux(dx=v * s - 0.1)
    assert scenario((0.5, glisse(0.6)), (3, deux(BASES, dx=0.2))) == ["poings_droite"], "balayage"
    assert not scenario((0.5, glisse(0.2)), (3, deux(BASES))), "balayage trop court"
    assert scenario((1.3, deux()), (3, deux(BASES))) == ["calibration"]
    cadre = [main_cadre(0.3, 0.6), main_cadre(0.7, 0.6, horizontale=True)]
    assert not scenario((0.5, deux()), (3, cadre)), "cadre du zoom"


def test_saisie_ordre_des_touches():
    from actions import Executeur
    journal = []

    class Faux:
        def __init__(self, nom): self.nom = nom
        def press(self, x): journal.append(("bas", self.nom))
        def release(self, x): journal.append(("haut", self.nom))

    e = Executeur(simulation=True)
    e.simulation, e._clavier, e._souris = False, Faux("espace"), Faux("clic")
    e.executer(("saisir",))
    e.executer(("lacher",))
    e.relacher()
    assert journal == [("bas", "espace"), ("bas", "clic"), ("haut", "clic"), ("haut", "espace")], journal


def main_ecartee(dx=0.0, dy=0.0, facteur=1.8):
    """Main ouverte, doigts en éventail."""
    p = main_synthetique(BASES)
    for bouts in ((6, 10, 14, 18), (7, 11, 15, 19), (8, 12, 16, 20)):
        avance = (0.6 - p[bouts[0]][1]) / 0.24
        for i in bouts:
            p[i] = (0.525 + (p[i][0] - 0.525) * (1 + (facteur - 1) * avance), p[i][1])
    return [(x + dx, y + dy) for x, y in p]


def rapprocher(d, t, e0, e1, duree=0.7, facteur=1.8, perdre=(), une_seule=False):
    n, ev = max(round(duree * 30), 2), []
    for k in range(n):
        e = e0 + (e1 - e0) * k / (n - 1)
        g, dr = (-e0 / 2, e - e0 / 2) if une_seule else (-e / 2, e / 2)
        mains = [main_ecartee(g, facteur=facteur), main_ecartee(dr, facteur=facteur)]
        if k in perdre:
            mains.pop()
        elif k % 2:
            mains.reverse()
        ev.append(d.maj(t, mains, aspect=1.0))
        t += 1 / 30
    return t, [e for e in ev if e]


def test_mains_rapprochees():
    from gestes import MainsRapprochees
    d = MainsRapprochees(CONFIG_DEFAUT)
    t, a = rapprocher(d, 0, 0.8, 0.32, perdre=(8, 9, 10))
    t, b = rapprocher(d, t, 0.32, 0.32, 1.0)            # mains tenues proches
    t, c = rapprocher(d, t, 0.32, 0.8)                  # on les écarte
    t, e = rapprocher(d, t, 0.8, 0.32)                  # on recommence
    assert a == e == ["mains_rapprochees"] and not b and not c, (a, b, c, e)


def test_mains_rapprochees_refus():
    from gestes import MainsRapprochees as M
    assert not rapprocher(M(CONFIG_DEFAUT), 0, 0.8, 0.32, facteur=1.0)[1], "doigts serrés"
    assert not rapprocher(M(CONFIG_DEFAUT), 0, 0.8, 0.32, duree=5)[1], "trop lent"
    assert not rapprocher(M(CONFIG_DEFAUT), 0, 0.9, 0.6)[1], "encore éloignées"
    assert not rapprocher(M(CONFIG_DEFAUT), 0, 0.8, 0.32, une_seule=True)[1], "une seule main bouge"


def test_deux_mains_ouvertes_activent_toujours():
    m = Moteur()
    _, a = jouer(m, 0, 1.2, main_ecartee())
    assert ("etat", ACTIF) in a


def main_tournee(degres, tendus=BASES):
    """Main tournée autour de son axe vertical : 0 = de face, 180 = de dos."""
    import math
    c = math.cos(math.radians(degres))
    return [(0.5 + (x - 0.5) * c, y) for x, y in main_synthetique(tendus)]


def tourner(d, t, a0, a1, duree, m=None):
    n, ev = max(round(duree * 30), 2), []
    for k in range(n):
        p = main_tournee(a0 + (a1 - a0) * k / (n - 1))
        ev.append(d.maj(t, [p], aspect=1.0))
        if m:
            ev += [x[0] for x in (m.suspendre(t) if d.en_rotation else m.maj(t, p, aspect=1.0))]
        t += 1 / 30
    return t, [e for e in ev if e]


def test_main_retournee():
    from gestes import MainRetournee
    m, d = Moteur(), MainRetournee(CONFIG_DEFAUT)
    t = activer(m)
    t, a = tourner(d, t, 0, 0, 0.5, m)
    t, b = tourner(d, t, 0, 180, 0.6, m)
    t, c = tourner(d, t, 180, 180, 1.5, m)
    t, e = tourner(d, t, 180, 0, 0.6, m)       # retour de face : rien
    t, f = tourner(d, t, 0, 0, 0.5, m)
    t, g = tourner(d, t, 0, 180, 0.6, m)
    t, h = tourner(d, t, 180, 180, 0.5, m)
    assert not a and b + c == ["main_retournee"] and not e and not f, (a, b, c, e, f)
    assert g + h == ["main_retournee"], "ni clic ni saisie pendant la rotation"


def test_main_retournee_refus():
    from gestes import MainRetournee as R
    t, a = tourner(R(CONFIG_DEFAUT), 0, 0, 60, 1)
    assert not a, "main simplement inclinée"
    d = R(CONFIG_DEFAUT)
    t, _ = tourner(d, 0, 0, 0, 0.5)
    t, a = tourner(d, t, 0, 180, 4)
    t, b = tourner(d, t, 180, 180, 0.5)
    assert not a and not b, "trop lent"
    d = R(CONFIG_DEFAUT)                       # deux mains visibles
    for k in range(40):
        q = main_tournee(0 if k < 15 else 180)
        assert not d.maj(k / 30, [q, main_synthetique(BASES, dx=0.3)], aspect=1.0)


def balayer(d, t, x0, x1, duree=0.3, tendus=BASES, dy=0.0, perdre=()):
    n, ev = max(round(duree * 30), 2), []
    for k in range(n):
        u = k / (n - 1)
        mains = [] if k in perdre else [main_synthetique(tendus, dx=x0 + (x1 - x0) * u, dy=dy * u)]
        ev.append(d.maj(t, mains, aspect=1.0))
        t += 1 / 30
    return t, [e for e in ev if e]


def test_balayage_main():
    from gestes import BalayageMain
    for x, sens in ((0.2, "main_droite"), (-0.2, "main_gauche")):
        d = BalayageMain(CONFIG_DEFAUT)
        t, a = balayer(d, 0, -x, -x, 0.5)
        t, b = balayer(d, t, -x, x, perdre=(3, 4, 5))    # flou au milieu du geste
        t, c = balayer(d, t, x, -x, 0.4)                 # retour de la main : ignoré
        t, e = balayer(d, t, -x, x)                      # deuxième balayage
        t, f = balayer(d, t, x, -x, 2.0)                 # retour lent : ignoré
        assert not a and b == [sens] and not c and e == [sens] and not f, (a, b, c, e, f)


def test_balayage_main_refus():
    from gestes import BalayageMain as B
    def essai(*args, avant=0.5, **kw):
        d = B(CONFIG_DEFAUT)
        t, _ = balayer(d, 0, args[0], args[0], avant, tendus=kw.get("tendus", BASES))
        return balayer(d, t, *args, **kw)[1]
    assert essai(-0.2, 0.2) == ["main_droite"]
    assert not essai(-0.2, 0.2, duree=1.5), "trop lent"
    assert not essai(-0.05, 0.1), "trop court"
    assert not essai(-0.15, 0.15, dy=0.3), "en diagonale"
    assert not essai(-0.2, 0.2, tendus=["index"]), "l'index déplace le curseur"
    assert not essai(-0.2, 0.2, tendus=()), "le poing déplace la vue"
    d = B(CONFIG_DEFAUT)
    assert not balayer(d, 0, -0.3, 0.1, 0.3)[1], "main qui entre dans l'image"
    d = B(CONFIG_DEFAUT)                                  # une des deux mains vient d'être perdue
    d.maj(0, deux(BASES), aspect=1.0)
    t, a = balayer(d, 1 / 30, -0.2, -0.2, 0.4)
    assert not a and not balayer(d, t, -0.2, 0.2)[1]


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
