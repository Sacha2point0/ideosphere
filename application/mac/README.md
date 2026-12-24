# Idéosphère sur Mac

## Avant la séance

Ouvrir **Idéosphère** depuis le Bureau ou Applications. Sa fenêtre embarque l’interface et le serveur Node 24, y compris les polices. La projection démarre sur **Ateliers**. Cliquer sur **Sur ce Mac** pour contrôler les modèles, le Wi-Fi et la sauvegarde. **Vérifier à nouveau** relance le diagnostic et essaie de redémarrer Ollama si nécessaire.

Le serveur écoute sur 127.0.0.1, port 4317, en HTTPS. La fenêtre valide le certificat local avec une autorité dédiée à cette adresse, sans modifier le trousseau du Mac. Utiliser cette fenêtre pour animer la séance. Un navigateur externe ne connaît pas cette autorité. La fenêtre de test d’un participant s’ouvre depuis l’atelier. Quitter avec ⌘Q coupe les invitations. Fermer uniquement la fenêtre laisse le serveur accessible dans le Dock.

L’application requiert Ollama et les deux modèles locaux déjà téléchargés. Le contrôle lance une demande fictive sur chaque modèle de Collect et de réécriture configuré dans Ollama. Aucune API distante n’est testée au démarrage. La base conserve les contributions même si le calcul d’un mot-clé doit être réessayé. Le Mac doit rester éveillé et alimenté.

## Icebreaker · La météo du jour

Dans le déroulé, ajoutez un **Icebreaker** et choisissez l’icône soleil. Réglez la consigne et la durée. L’aperçu mobile utilise le même sélecteur que les téléphones et n’envoie rien. Les autres icônes correspondent à des consignes projetées.

1. Cliquez sur **Accéder à la météo**. Affichez le QR code de l’atelier puis lancez la météo. Les personnes déjà connectées suivent automatiquement.
2. Sur le téléphone, balayez à gauche ou à droite pour choisir Soleil, Nuage, Pluie, Orage ou Tornade. Touchez **Choisir ma région**, sélectionnez une des 18 régions sur la carte ou dans la liste, puis **Envoyer ma météo**. Aucun accès GPS n’est demandé.
3. Sur l’écran collectif, les pictogrammes apparaissent au fil des réponses. Les choix identiques d’une région sont comptés ensemble. Survolez la région ou utilisez la touche Tab pour lire les prénoms ou pseudos et leur météo. Faites défiler si nécessaire. Les téléphones ne reçoivent pas cette liste.
4. **Modifier ma météo** remplace la réponse du participant. **Terminer la météo** ferme les envois et conserve la carte. Reprendre cette séquence conserve les réponses. Pour repartir à zéro, dupliquez la séquence dans le déroulé.

Les contours sont intégrés hors ligne. Source cartographique [IGN Admin Express COG 2018, via france-geojson](https://github.com/gregoiredavid/france-geojson), Licence ouverte. Les cinq encarts ultramarins ont des échelles distinctes. Les couleurs de relief sont illustratives.

## Raccourcis en atelier

Au-delà de 100 %, maintenir **Espace** et cliquer-glisser déplace la vue sans déplacer ni sélectionner les éléments. Le curseur devient une main ouverte puis fermée pendant le glissement.

Dans l’écran d’animation, **?** ou le menu **…** affiche les raccourcis. Les champs de saisie gardent le clavier.

- **G** regroupe au moins deux pops sélectionnés. **L** bascule le lasso, **⌘ A** sélectionne tout.
- **R** alterne mot-clé et détail uniquement sur les pops sélectionnés. Sans sélection, cette touche ne change rien en collecte. **Maj + R** retourne la bulle du pop survolé pour lire sa source et son auteur, ou la carte thématique ouverte pour lire sa version rédigée. Un second appui revient au recto. Sans carte ouverte, **Maj + R** laisse la mosaïque inchangée. Dans la vue Cartes, **R** retourne la carte en lecture ou l’ensemble des cartes.
- Dans les résultats de priorisation, une fois une carte ouverte, **←** et **→** parcourent les thèmes en boucle. Les boutons et les gestes équivalents suivent le même ordre.
- **Maj + ←** et **Maj + →** naviguent entre les séquences sans changer la diffusion sur les téléphones.
- **C** ou **… → Confettis** lance les confettis et le son de fête intégré sur le Mac. Un nouvel appui reprend le son au début. Le volume et la commande « Couper le son » de la collecte s’appliquent aux confettis.
- **T** ou **… → Mode gestuelle** affiche l’indicateur en haut à droite. Le curseur reste invisible tant que le contrôleur n’est pas actif ou qu’aucune main n’est détectée. Le triangle réapparaît dès la détection en mode actif. Appuyez de nouveau sur **T** pour retrouver la souris habituelle. Lancez le contrôleur séparément sur le même Mac. Le bandeau indique « Actif », « En veille », « Simulation », « Calibration » ou « Accès refusé », avec zéro, une ou deux mains. « Déconnecté » signifie que le contrôleur ne transmet plus son état depuis deux secondes ou qu’il est arrêté. Masquer cet indicateur ne désactive pas le contrôleur externe.
- Seuls l’état, le nombre de mains et l’horodatage transitent par un fichier temporaire local. L’application ne reçoit ni image, ni coordonnées, ni historique de gestes. Les téléphones ne peuvent pas consulter cet état.
- **+**, **−** et **0** règlent le zoom de 60 à 180 % ou reviennent à 100 %. Les mêmes commandes restent dans le bandeau inférieur.

Le filtre de collecte distingue chaque session participante par son prénom et un numéro local à la collecte. Les contributions écrites et audio d’une même session restent ensemble. Sélectionner un téléphone ou tous les téléphones atténue les autres pops sans les déplacer. Le filtre est visuel et conserve la sélection en cours.

## Dicter une modification de thème

Dans **Modifier le thème**, cliquez sur le micro du titre ou d’une idée clé. Autorisez l’accès au microphone si macOS le demande. Parlez dès que le niveau sonore s’affiche. Cliquez sur **Terminer** ou attendez l’arrêt automatique après une minute. Whisper transcrit la prise sur le Mac, même si les collectes utilisent une API distante.

Dans **Modifier le thème**, le micro est la seule commande à côté de chaque champ. Après **Terminer**, corrigez si besoin le **Texte dicté**. **Annuler** laisse le champ intact. **Valider** remplace son contenu. **IA** utilise la dictée comme consigne pour le champ et ses sources. **Appliquer** reprend la proposition et **Écarter** revient au texte dicté. Cliquez sur **Enregistrer** pour conserver les modifications du thème.

Si le niveau ne bouge pas, vérifiez l’entrée choisie dans **Réglages Système → Son** et l’autorisation d’Idéosphère dans **Confidentialité et sécurité → Microphone**.

## Modifier une carte entière

Sur une carte, **Assistant** permet de revoir le titre, les idées clés et la version rédigée ensemble. Choisissez **Plus synthétique**, **Plus détaillé**, **Reformuler** ou saisissez une consigne. Le micro permet de dicter la consigne et de la relire. Appuyez sur **Entrée** ou cliquez sur la flèche dans le champ pour l’envoyer. **Maj + Entrée** insère un saut de ligne. Comparez **Version actuelle** et **Proposition**, puis choisissez **Écarter** ou **Appliquer et enregistrer**. L’historique conserve la version précédente. L’assistant utilise le modèle réglé pour **Reformuler un texte**. Un envoi externe nécessite une confirmation.

Dans **Modifier le thème**, utilisez **Annuler** et **Rétablir** en bas de la fenêtre pour parcourir les modifications en cours. Les frappes rapprochées dans un champ comptent comme une correction. Chaque dictée validée, proposition appliquée, changement de source ou déplacement d’idée constitue une étape distincte. L’éditeur garde jusqu’à 50 étapes de travail.

À la réouverture de **Modifier le thème**, **Annuler** et **Rétablir** retrouvent les versions enregistrées du thème. Les retouches en cours passent en premier. Lorsque vous annulez ou rétablissez une modification déjà enregistrée, l’application sauvegarde immédiatement le résultat sans rappeler l’IA et affiche une confirmation dans la fenêtre. Les flèches à côté de **Modifier** utilisent le même historique en vue cartes, en vue classique et en carte mentale. Une nouvelle correction après annulation ouvre une nouvelle suite de modifications. Les versions antérieures restent accessibles par **Historique**.

Sur Mac, **⌘Z** annule et **⇧⌘Z** rétablit dans l’éditeur ou sur la carte ouverte.

L’IA choisit parmi dix-neuf dessins en privilégiant ceux encore disponibles dans la collecte. Une fois le catalogue épuisé, elle choisit parmi les moins utilisés. La variation est automatique. À l’ouverture d’une ancienne collecte, les icônes en double sont différenciées localement à partir des mots du thème. Les trois vues partagent cette répartition, sans nouvel appel au modèle ni modification des versions enregistrées. Seuls le titre et la synthèse rédigée sont transmis au modèle d’illustration.

## Préparer et enchaîner les collectes

1. Dans **Ateliers**, nommer l’atelier et choisir **Préparer l’atelier**. Pour un atelier existant, cliquer sur **Modifier le déroulé**.
2. Préparer deux collectes, par exemple « Les irritants » et « Les solutions ». Activer **Texte** sur chacune, régler leurs questions et leurs durées. Le déroulé s’enregistre automatiquement.
3. Choisir la première collecte, cliquer sur **Ouvrir la collecte** puis **Inviter**. Les participants scannent le QR code de l’atelier et saisissent leur prénom ou pseudo une seule fois. Recueillir quelques idées.
4. Dans la projection, cliquer sur **Déroulé**, ouvrir la deuxième collecte et confirmer la clôture de la première. Les téléphones affichent la nouvelle question automatiquement. Pour les retardataires, afficher le même **QR code** depuis la projection.
5. Revenir à la première collecte depuis **Déroulé** pour retrouver son nuage, ses groupes et ses thèmes. Sur le téléphone, chaque brouillon réapparaît avec sa question.

Le QR code reste identique pendant le partage. Sur le Mac, un nouveau partage après arrêt, expiration au bout de trois heures ou redémarrage crée un nouveau lien.

## Approfondir en sous-groupes

Dans **Déroulé**, ajoutez une activité **Approfondissement**. Préparez les sujets des groupes et les champs. **Enregistrer le modèle** conserve le nom, les champs et leurs consignes dans le stockage local du navigateur utilisé. Les fiches de l’atelier sont enregistrées dans la base du Mac. Vous pouvez changer de modèle et d’origine même après ouverture. Les champs de même nom conservent leurs réponses. Les autres réponses réapparaissent au retour du champ correspondant.

Dans **Mosaïque**, ajoutez un groupe ou utilisez le crayon pour décrire son sujet et lui affecter des thèmes ou des idées. La corbeille retire la fiche et **Rétablir le groupe supprimé** la replace à la fin avec ses réponses. Avant une suppression ou un changement de champs, demandez aux groupes d’enregistrer leur travail. Ils devront rejoindre leur groupe avec les nouveaux QR ou depuis l’accueil de l’activité.

Dans **Origine des sujets**, choisissez les sujets libres, les thématiques d’une collecte précédente ou les résultats d’une priorisation précédente. En séance, choisissez un tour clôturé avec des résultats visibles. **Affecter les premières priorités** propose les sujets dans l’ordre du classement, dans l’ordre du bulletin à égalité. Sélectionnez un groupe et cochez un ou plusieurs éléments. Vous pouvez partager un sujet entre plusieurs groupes et modifier les intitulés. La répartition peut être appliquée à la mosaïque avant ou après ouverture. Modifier l’origine seule conserve les affectations existantes.

Le téléphone affiche les idées et permet de consulter les textes des pops associés. Ces textes, sans identifiants ni noms d’auteurs ajoutés, peuvent servir de contexte aux services IA configurés en cas de reformulation ou de traitement d’une discussion. Les groupes restent accessibles à tous les participants.

Choisissez **Accéder aux fiches**, puis **Ouvrir les fiches**. Sur le même QR code, chacun choisit son groupe. Les effectifs comptent les personnes affectées, même après déconnexion. Les participants peuvent changer de groupe. Cette activité est conçue pour un atelier partagé, sans confidentialité entre groupes. Un changement simultané sur le même champ est signalé avant enregistrement.

Dans **Mosaïque**, activez le partage si nécessaire. Le QR figure en bas de chaque fiche. Cliquez dessus pour l’agrandir. En cas de scan anticipé, le téléphone attend l’ouverture des fiches. Après identification, le téléphone rejoint la fiche correspondante. Le QR général laisse le choix du groupe. Ces raccourcis ne verrouillent pas les groupes.

Avec l’audio activé, choisissez une discussion ou une dictée ciblée. Le direct traite des segments autonomes de 30 secondes, le différé une prise de 10 minutes maximum et la dictée une minute. La discussion utilise les réglages de transcription et de reformulation. Les services distants reçoivent les contenus concernés lorsqu’ils sont sélectionnés. Obtenez l’accord du groupe avant la prise. Le niveau du micro et la durée sont visibles pendant la prise. Validez les propositions une par une ou avec **Tout valider**. En cas de variantes ou de réponse modifiée, résolvez le conflit au préalable. Gardez le téléphone ouvert jusqu’à la fin du traitement et réessayez les envois en échec avant de fermer les fiches. Les prises en attente sont en mémoire sur le téléphone. Elles ne survivent pas à un rechargement.

La mosaïque ouvre un carrousel de fiches éditables. Utilisez les flèches ou balayez pour changer de groupe. Enregistrez ou annulez la saisie avant de changer de fiche. Échap revient à la mosaïque. En édition, saisissez une consigne IA sur une réponse enregistrée pour la reformuler. L’historique permet d’annuler ou rétablir les modifications par champ. **Exporter** télécharge un fichier texte des réponses validées et des extraits associés. Après **Fermer les fiches**, le facilitateur peut continuer à les modifier et les rouvrir.

## Voter par jugement majoritaire

Dans **Déroulé**, ajoutez une **Priorisation** après une collecte. Choisissez la collecte, puis **Jugement majoritaire**. Saisissez une mention par ligne, de la plus favorable à la moins favorable. Une activité ayant déjà servi à voter garde sa méthode. Dupliquez-la pour en changer.

Cliquez sur **Accéder au vote**, choisissez les thèmes entiers ou les idées à évaluer, puis ouvrez le vote. Sur le téléphone, balayez les cartes et donnez une mention à chaque choix. La même mention peut être utilisée plusieurs fois. **Valider mon vote** s’active une fois le bulletin complet.

**Afficher les votes** révèle les distributions en colonnes. **En %** bascule des effectifs aux pourcentages. La courbe relie les mentions majoritaires sur une échelle séparée. Le détail sous la courbe donne tous les effectifs et les pourcentages, même pour les segments étroits. Le rang est calculé par médiane, en prenant la moins favorable des deux mentions centrales pour un effectif pair. Les égalités sont départagées par retrait successif des médianes. Les distributions identiques sont ex æquo.

Chaque tour conserve ses mentions, son bulletin et ses résultats agrégés. Le scrutin peut être masqué, clôturé ou relancé comme les gommettes.

## Voter par gommettes

1. Dans le **Déroulé**, ajoutez une **Priorisation** après une collecte, choisissez la collecte source, la méthode **Gommettes** et le nombre de points par personne.
2. En séance, cliquez sur **Accéder au vote**. Les thèmes à jour sont cochés par défaut. Les thèmes archivés et ceux dont le groupe a changé restent sélectionnables dans leur dernière version enregistrée. Gardez-en un, plusieurs ou tous. Pour chacun, choisissez **Thème entier** ou **Idées clés**. Dans ce dernier cas, décochez les idées à écarter. Le compteur indique le nombre de choix que verront les participants.
3. Vérifiez le capital affiché. Il est plafonné au nombre de choix. Vous pouvez le réduire pour ce tour sans changer le déroulé. Si le nombre de points est égal au nombre de choix, tout le monde devra cocher les mêmes éléments.
4. Cliquez sur **Ouvrir le vote**. La collecte en cours se clôture et les téléphones connectés affichent les cartes. Les autres participants peuvent scanner le **QR code** de l’atelier.
5. Sur le téléphone, balayez les cartes horizontalement ou utilisez les flèches. Touchez une carte entière ou une idée pour lui attribuer un point. Touchez de nouveau le même élément pour le retirer. Le compteur est en haut. **Valider mon vote** devient disponible quand tous les points sont placés. Un seul envoi définitif est compté par participant et par tour.
6. Sur la projection, une enveloppe apparaît dans l’isoloir à chaque bulletin. **Afficher les votes** ouvre le rideau et **Masquer les votes** revient à l’isoloir, même pendant le vote. Choisissez **Cartes**, **Carte mentale**, **Classique** ou **Classement**. Les trois premières vues agrandissent les éléments les plus votés et affichent leur score. Le classement présente les choix par ordre décroissant.
7. Le minuteur reste indicatif. **Clôturer le vote** bloque immédiatement les nouveaux envois, sans demander confirmation ni changer la visibilité. **Nouveau tour** conserve les tours précédents et démarre avec les résultats masqués. **Reprendre les choix du tour** rétablit la sélection affichée et son budget si les versions correspondent. Vous pouvez ajuster cette sélection avant de lancer le vote.

Les icebreakers restent en simulation.

Dans **Reprendre un atelier**, **Modifier le déroulé** ouvre la préparation. **Jouer** reprend la collecte ouverte ou la dernière séquence de vote active. Sinon, l’atelier démarre à la première séquence. Les flèches permettent de passer d’une séquence à l’autre. Pour les activités sans participation mobile, seule la consigne est projetée. **Supprimer** demande confirmation, arrête le partage de cet atelier et retire ses séquences, contributions, participants et audios en attente. Les sauvegardes déjà créées suivent leur durée de conservation habituelle.

## Collecter un enregistrement sur téléphone

1. Dans **Déroulé**, sélectionner une collecte. Activer **Audio**, choisir **En différé** et laisser **Texte** actif pour une collecte mixte. Ouvrir ou reprendre la collecte pour appliquer les réglages.
2. Partager le QR code de l’atelier. Sur le téléphone, indiquer son prénom ou le nom du groupe. En mode mixte, choisir **Enregistrer**. Avec l’audio seul, la page d’enregistrement s’affiche directement.
3. Vérifier l’accord des personnes présentes et les informer d’un éventuel traitement par une IA externe. Toucher **Démarrer l’enregistrement**, autoriser le micro et parler. Vérifier le niveau sonore. Garder la page visible et le téléphone déverrouillé.
4. Appuyer sur **Arrêter** et réécouter la prise. **Télécharger** permet de garder une copie indépendante. Appuyer sur **Valider et envoyer** puis attendre **Audio bien envoyé !**. Si la connexion tombe, revenir au même réseau et choisir **Reprendre l’envoi**. Attendre la réception avant de changer de collecte ou d’arrêter le partage.
5. Le téléphone affiche **Audio bien envoyé !** après confirmation de la réception complète. Sur la projection, **Suivi audio** détaille la durée et les étapes **Transcription** puis **Création des pops** pour chaque prise. Les nouveaux envois sont traités automatiquement selon les réglages IA, avec deux appels potentiellement payants. Les prises de groupes différents peuvent être traitées en parallèle. La publication ne demande aucune validation. Chaque pop conserve les citations exactes et le pseudo du participant. Si la collecte est fermée, si le traitement échoue, si aucune idée n’est identifiée ou si une citation manque, la prise reste disponible jusqu’à 24 h. Utiliser **Relancer** pour recommencer le traitement ou **Consulter** pour reprendre la main. Un nouvel essai peut engendrer de nouveaux frais. Les anciennes prises en attente ne sont pas envoyées automatiquement. Dans **Audios reçus**, choisir **Créer et publier les pops** pour les traiter. L’import de fichiers du Mac garde sa relecture manuelle.

Le téléphone tente de sauvegarder la prise toutes les cinq secondes. En cas de rechargement, rouvrir **Enregistrer** sur le même navigateur avec le même lien et la même identité. Une interruption brutale peut rendre le dernier fragment illisible. La récupération dépend du stockage du navigateur. Les fragments locaux de plus de 24 h sont nettoyés à l’ouverture du module. L’application demande le maintien de l’écran éveillé quand le navigateur le permet.

La limite par prise est de 25 Mo. L’approche de cette limite déclenche l’arrêt de la prise. Gemini accepte 14 Mo pour la transcription. Une prise reçue est conservée sur le Mac jusqu’à publication, suppression ou expiration au bout de 24 h. L’audio brut est exclu des sauvegardes d’atelier. Les pops publiés conservent leurs extraits et le nom du groupe ou du participant qui a enregistré.

## Essayer l’audio en direct

1. Dans **Déroulé**, ouvrir ou reprendre une collecte avec **Audio → En direct**. Garder **Texte** si les participants doivent aussi pouvoir écrire.
2. Sur un téléphone connecté au même réseau, scanner le QR code HTTPS. Après identification, choisir **Enregistrer** si les deux modes sont proposés. Prévenir les personnes présentes et obtenir leur accord avant de toucher **Démarrer le direct**. Selon les réglages, chaque lot peut être traité par des API payantes.
3. Parler pendant au moins 45 secondes. Garder la page visible et le téléphone déverrouillé. Le premier lot part à 30 secondes. Sur le Mac, suivre la transcription puis la création des pops. Le délai dépend des modèles et du nombre de prises en cours.
4. Appuyer sur **Arrêter et envoyer**. **Audio envoyé** confirme que le Mac a reçu le dernier lot. Attendre la fin du traitement avant de changer de collecte. Au dos d’un pop, vérifier la citation, le pseudo et le repère du lot.
5. Pour tester une coupure, désactiver le Wi-Fi pendant un lot, puis le réactiver sans quitter la page. L’envoi reprend. En cas de rechargement, choisir **Terminer l’envoi** depuis le même navigateur et le même lien. Si le traitement IA échoue, utiliser **Relancer** sur le Mac.

Une prise est limitée à une heure. Les essais prolongés sur iPhone et Android restent à réaliser. Le passage en arrière-plan peut interrompre la prise. La sauvegarde locale dépend du stockage disponible.

## Suivre plusieurs groupes

Dans **Intelligence artificielle → Traitements audio simultanés**, régler le nombre de prises à traiter en parallèle, de 1 à 10. La valeur initiale est de 4. Le choix est enregistré immédiatement pour tous les ateliers. Les traitements déjà lancés se terminent normalement si la limite baisse. Avec une étape audio locale, le Mac traite une seule prise à la fois et garde le réglage pour le retour aux API. Cette limite concerne les envois automatiques des téléphones. Le facilitateur choisit le direct ou le différé pour toute la collecte.

Pour tester, donner à chaque téléphone un pseudo différent, par exemple « Table 1 » et « Table 2 ». Envoyer les prises ensemble. Le bandeau indique le nombre d’audios en cours, en attente ou à vérifier. **Suivi audio** affiche les pseudos sur l’écran de projection, la durée reçue, l’étape de chaque prise et les lots restants en direct. Les lots d’une même prise sont analysés dans l’ordre. Le groupe qui finit en premier peut voir ses pops en premier. Les prises terminées quittent la liste.

Si une API signale une limite de débit, Idéosphère attend puis retente l’étape refusée deux fois au maximum. Au-delà de deux minutes d’attente annoncées ou après épuisement des essais, vérifier les réglages et le quota du fournisseur avant de cliquer sur **Relancer**. Une perte de connexion pendant un appel ne déclenche pas de répétition automatique de cet appel. Une relance manuelle peut être facturée.

## Importer un enregistrement

Dans **Intelligence artificielle → Transcrire l’audio**, choisir **GPT-Transcribe** ou **Whisper local** puis **Enregistrer**. Sur un nouveau Mac, GPT-Transcribe est sélectionné. Les réglages précédents sont conservés lors d’une mise à jour. La transcription locale nécessite FFmpeg dans `/opt/homebrew/bin/ffmpeg` ainsi que `whisper-cli` et `ggml-large-v3-turbo-q5_0.bin` dans `~/Library/Application Support/Ideosphere/Whisper`.

**Extraire les pops** utilise par défaut `gpt-6.2-sol` chez OpenAI, indépendamment de la transcription. La transcription et l’extraction par OpenAI sont deux appels payants distincts. Un traitement mobile interrompu peut reprendre au lancement.

Dans **Intelligence artificielle**, ouvrir le fournisseur et choisir **Importer depuis le Trousseau** pour copier une ancienne clé ou la saisir une fois en laissant **Mémoriser sur ce Mac** coché. Seul l’import peut demander une autorisation macOS. L’original reste dans le Trousseau. Les appels suivants utilisent un fichier par fournisseur, non chiffré, dans le dossier privé `~/Library/Application Support/Ideosphere/Cles-API` (dossier 0700, fichiers 0600). Un logiciel exécuté sous le même compte peut lire ces fichiers. Ils sont exclus des sauvegardes d’Idéosphère. La clé est commune aux tâches et ateliers. La retirer dans l’application ne la révoque pas chez le fournisseur.

1. Dans une collecte ouverte, choisir **Importer un audio**, puis un fichier en français de 25 Mo maximum (M4A, MP3, MP4, WAV, FLAC, OGG ou WebM).
2. Vérifier la destination et lancer la transcription. Whisper garde le fichier sur le Mac. GPT-Transcribe reçoit l’audio.
3. Lire le texte, puis choisir **Extraire les pops** pour envoyer ce texte à Sol. Ce second appel nécessite Internet même avec Whisper local.
4. Vérifier chaque proposition et sa source, surtout les sigles et les négations. Désélectionner les idées douteuses, puis publier la sélection. La correspondance exacte des extraits est contrôlée automatiquement. Elle ne garantit pas la fidélité de la reformulation.

Idéosphère ne conserve pas le fichier audio. La relecture est disponible une heure au maximum et prend fin à la fermeture de l’import, à la publication ou au redémarrage. Conserver le fichier source pour le réécouter. Les citations publiées restent accessibles au verso des pops.

## Choisir les modèles des thèmes

Dans **Intelligence artificielle**, les lignes **Synthétiser un groupe** et **Choisir l’illustration** proposent chacune **GPT-6.2 Sol** (OpenAI) et **Qwen local** (Ollama, `qwen3.5:4b-mlx`). Sur un nouveau Mac, les deux lignes démarrent sur Sol. Pour travailler hors ligne sur les thèmes, sélectionner Qwen sur les deux lignes, puis **Enregistrer**.

Aucun redémarrage n’est nécessaire. Fermer puis rouvrir **Synthétiser** si la fenêtre était déjà ouverte. Le changement s’applique aux nouvelles synthèses et aux actualisations. Les cartes existantes restent intactes.

La première tâche utilise les phrases du groupe avec le titre, la question et le contexte éventuel de l’atelier. La deuxième choisit l’un des dix-neuf dessins à partir du titre et du texte de la synthèse. Si les deux utilisent Sol, la confirmation déclenche deux appels payants par groupe. Aucun basculement automatique en cas d’erreur.

## QR code direct sans Internet

1. Préparer en amont un certificat de serveur public valide pour un nom de domaine contrôlé. Les téléphones utilisent leurs autorités habituelles. Aucune racine privée à installer.
2. Sur un routeur qui fonctionne sans liaison Internet, réserver au Mac une adresse IPv4 stable. Le serveur DNS distribué aux appareils par DHCP doit résoudre le nom du certificat vers cette adresse. Pour un routeur utilisant dnsmasq, la règle de type `host-record=atelier.example.org,192.168.10.20` illustre les deux valeurs à remplacer. Éviter les réponses IPv6 concurrentes. Vérifier la résolution sans liaison extérieure.
3. Relier le Mac et les participants au même réseau. Autoriser les communications locales entre appareils et le port TCP 4318 du Mac. Ne pas rediriger de port vers Internet. Certains réseaux invités et DNS chiffrés indépendants empêchent la résolution locale.
4. Sur le Mac, ouvrir une collecte, choisir **Inviter** et, si nécessaire, choisir l’adresse utilisée par les téléphones. Le diagnostic vérifie le certificat, sa chaîne et le DNS du Mac. Une erreur bloque l’invitation. Le diagnostic ne connaît pas les réglages propres à chaque téléphone.
5. Choisir **Activer le QR code sur ce réseau**. Le téléphone rejoint l’atelier en HTTPS, avec notifications WSS. Tester un envoi sur iPhone et Android avant une séance. Si le navigateur présente un avertissement, arrêter et contrôler le nom, l’heure, le certificat et le réseau.
6. Arrêter le partage après la séance. Chaque activation ou transfert crée une invitation aléatoire. L’ancien lien est refusé. Un arrêt ou un redémarrage invalide tous les liens. Le partage expire aussi après trois heures.

## Certificat public

Les données de la version installée se trouvent dans `~/Library/Application Support/Ideosphere`. Dans le sous-dossier privé `HTTPS`, conserver le seul nom de domaine dans `domaine.txt` et les fichiers `fullchain.pem` et `privkey.pem`. Ils peuvent être des liens vers le dossier de certificats actifs de Certbot. Ne jamais déposer de clés dans Git ou dans le dossier partagé avec les téléphones.

Pour la validation manuelle DNS-01 avec un Certbot installé sur le Mac, utiliser la même arborescence à chaque renouvellement. La procédure nécessite Internet avant l’atelier. Elle ne modifie aucun enregistrement de routage. Publier exclusivement la valeur TXT demandée, contrôler sa propagation, terminer la validation et retirer uniquement cette valeur. Le renouvellement manuel reste à lancer avant la date d’expiration affichée. Fermer puis rouvrir le partage après renouvellement.

```bash
umask 077
racine="$HOME/Library/Application Support/Ideosphere"
nom="$(cat "$racine/HTTPS/domaine.txt")"
certbot certonly --manual --preferred-challenges dns --key-type ecdsa \
  --config-dir "$racine/ACME/config" --logs-dir "$racine/ACME/logs" \
  --work-dir "$racine/ACME/work" --cert-name "$nom" -d "$nom"
```

[Validation DNS-01](https://letsencrypt.org/fr/docs/challenge-types/) · [Certbot en mode manuel](https://eff-certbot.readthedocs.io/en/stable/using.html#manual)

## Données, sauvegarde et reprise

Le dossier **Ateliers** contient la base PGlite active du Mac. Elle est indépendante du VPS et de la base de développement. Une seule instance ouvre cette base. La commande **Idéosphère → Ouvrir les sauvegardes** affiche les copies. **Sauvegarder maintenant** force une copie. Les sauvegardes automatiques ont lieu à l’ouverture, puis toutes les cinq minutes après modification et à la fermeture normale si nécessaire. Les douze plus récentes et une copie de chacun des quatorze derniers jours d’activité sont conservées.

Les archives JSON compressées contiennent les chartes, les réglages, les ateliers, les sources et les identités de participation. Elles n’incluent ni les clés d’API ni les certificats. Les permissions limitent l’accès au compte macOS. Une copie sur le même disque ne protège pas de sa perte. Utiliser un support chiffré pour une sauvegarde indépendante.

La commande ci-dessous restaure une archive dans un **nouveau dossier**. Elle refuse toute destination existante. Contrôler la copie obtenue, quitter Idéosphère avant toute bascule, conserver l’ancienne base à part et placer la copie vérifiée dans **Ateliers**. Lancer ensuite l’application et contrôler les nombres d’ateliers et de pops.

```bash
app="$HOME/Applications/Idéosphère.app/Contents"
racine="$HOME/Library/Application Support/Ideosphere"
"$app/MacOS/node" "$app/Resources/service/dist/apps/api/snapshots.js" \
  "$racine/Sauvegardes/NOM_DE_L_ARCHIVE.json.gz" "$racine/Reprise"
```

## Construire et vérifier

Sur macOS avec les outils de développement Apple et Node 24, depuis le dossier application, installer les dépendances avec `npm ci --ignore-scripts`. La reconstruction du paquet utilise le cache npm local. Exécuter `bash mac/build.sh`, puis placer le paquet produit dans Applications. La signature locale convient à ce Mac. Une distribution à d’autres postes nécessite un processus de signature et de notarisation adapté.

`npm test` utilise des fournisseurs simulés. Pour la vérification d’intégration, exécuter `npm run build` puis `node mac/test-offline.cjs` sur un Mac provisionné. Le test utilise Qwen, le certificat public, les deux serveurs HTTPS, un client WSS et une base éphémère. Le routeur DNS et le téléphone sont simulés sur la boucle locale. Il n’ouvre pas la base de travail et n’envoie pas d’idées vers Internet.

## Naviguer pendant l’atelier

Les chevrons séparent les séquences du déroulé. Cliquez sur un titre ou utilisez les flèches du clavier quand un onglet a le focus. Le fond coloré suit la projection. Le point repère la séquence ouverte sur les téléphones. Changer d’onglet laisse la collecte ou le vote en cours. Pour changer l’activité sur les téléphones, utilisez « Diffuser sur les téléphones », « Clôturer et diffuser » ou « Ouvrir le vote ». Terminez un vote ouvert avant de diffuser une autre collecte.

Le logo ouvre le déroulé. Le menu à trois points donne accès aux ateliers et aux réglages. Cliquez sur le minuteur pour ajuster ou réinitialiser sa durée. Les minuteurs des consignes projetées sont locaux à la fenêtre et conservés lors d’un changement d’onglet. La collecte et le vote gardent leurs propres minuteurs synchronisés.

En collecte, la barre du bas permet de retrouver la constellation, les proximités entre pops isolés, les groupes et les thèmes. Revoir la constellation ne supprime aucun groupe. Les proximités nécessitent au moins deux pops hors groupe.


## Ajouter un thème pendant la collecte

Ouvrir **Thèmes** puis **Ajouter un thème** dans la vue Cartes, Classique ou Carte mentale. Seul le titre est obligatoire. Les idées clés peuvent être soumises au vote séparément. La version rédigée apparaît au verso. Un thème manuel conserve son historique et reste indépendant des groupes et de leur synthèse automatique.

### Son local des confettis

Pour une nouvelle construction, placer l’extrait autorisé dans `apps/web/collect/confetti-samba.mp3` avant de compiler. Le fichier reste hors du dépôt public. En son absence, seule l’animation est jouée.
