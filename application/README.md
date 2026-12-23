# Idéosphère · Collect et chartes graphiques

Le facilitateur prépare une collecte écrite, reçoit les idées des participants en direct et pilote leur lecture sur grand écran. La liste rassemble tous les ateliers. Chaque atelier dispose de sa propre copie d’une charte graphique. Les réglages d’IA sont communs. Le facilitateur peut comparer les idées dans Proximités et les regrouper manuellement dans une grille bento. Quatre opérations utilisent systématiquement l’IA configurée pour Collect. Le facilitateur reste responsable de la composition des groupes. Les groupes deviennent des thèmes consultables sous forme de cartes, de liste ou de carte mentale. Le facilitateur peut importer un enregistrement et relire les propositions avant leur publication. La captation mobile et la gestion des comptes restent à intégrer.

## Animer sur le Mac

L’application macOS est le mode principal en présentiel. Ouvrir **Idéosphère** et déplier **Sur ce Mac**. Le [guide Mac](mac/README.md) décrit le lancement, la préparation du Wi-Fi hors ligne, les sauvegardes, la récupération et le test d’intégration. Les données de l’application installée sont distinctes des données de développement et du VPS.

## Démarrer le serveur de développement

Depuis le dossier `application`, avec Node.js 24 et npm, exécuter les commandes suivantes.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm start
```

Ouvrir [Ateliers](http://127.0.0.1:4317/#ateliers). La première exécution crée la charte Idéosphère et une base [PGlite](https://pglite.dev/docs/) dans `.data`. Un seul processus doit ouvrir cette base. Avec `DATABASE_URL`, l’application utilise PostgreSQL via le même schéma. Les tests emploient des bases temporaires et des fournisseurs simulés, sans dépense d’IA.

### Préparer les deux modèles locaux

Sur la machine qui exécute le serveur, démarrer Ollama et vérifier les modèles disponibles. La configuration locale de développement reprend le modèle texte du poste de développement et la variante 0,6 milliard de paramètres de Qwen3 Embedding.

```sh
ollama list
ollama pull qwen3-embedding:0.6b
```

| Opération | Modèle Ollama par défaut | Déclenchement |
| --- | --- | --- |
| Extraire le mot-clé | `qwen3.5:4b-mlx` | Automatique à la réception de chaque nouvelle phrase |
| Rapprocher les idées | `qwen3-embedding:0.6b` | À la demande, sur les phrases des pops isolés |
| Synthétiser un groupe | `qwen3.5:4b-mlx` | Pour chaque groupe choisi par le facilitateur |
| Choisir l’illustration | `qwen3.5:4b-mlx` | Après la synthèse, à partir de son titre et de son texte |

Si la variante texte installée porte un autre nom, renseigner son identifiant exact pour les trois tâches de texte dans [IA par tâche](http://127.0.0.1:4317/#ia). Enregistrer, puis utiliser **Tester**. Sur le serveur de développement, les API externes restent bloquées par défaut. Sur le Mac, la synthèse des groupes et le choix de l’illustration utilisent GPT-6.2 Sol par défaut et peuvent revenir séparément à Qwen local. La boucle locale désigne la machine du serveur ou son conteneur. Un serveur distant ne voit pas spontanément les modèles du poste du facilitateur.

## Préparer plusieurs activités

Dans **Ateliers**, choisir **Préparer le déroulé** pour un nouvel atelier ou **Déroulé** sur un atelier existant. Les ateliers antérieurs gardent leur collecte d’origine. Ajouter, déplacer et régler les activités, puis utiliser **Simuler l’atelier** pour vérifier les consignes et le parcours sur téléphone. Le déroulé s’enregistre automatiquement dans la base de l’atelier. Le bouton **Enregistrer** en bas de chaque fiche permet de sauvegarder immédiatement les modifications du déroulé sans ouvrir ni reprendre la collecte. La confirmation **Séquence enregistrée** apparaît dans la fiche. Un modèle enregistré à la demande reste propre au navigateur.

Pour animer, choisir une collecte avec **Texte**, **Audio → En différé** ou les deux et cliquer sur **Ouvrir la collecte**. Revenir au **Déroulé** depuis la projection pour passer à la suivante. Confirmer la clôture de la collecte en cours. Les participants déjà connectés passent automatiquement à la nouvelle question. Chaque collecte conserve ses pops, groupes, thèmes et son historique. Les réglages de la projection sont appliqués à l’ouverture ou à la reprise de la collecte.

Dans **Reprendre un atelier**, **Modifier le déroulé** ouvre la préparation. **Jouer** reprend la collecte ouverte ou la dernière séquence de vote active. Sinon, l’atelier démarre à la première séquence. Les flèches permettent de passer d’une séquence à l’autre. Pour les activités sans participation mobile, seule la consigne est projetée. **Supprimer** demande confirmation, arrête le partage de cet atelier et retire ses séquences, contributions, participants et audios en attente. Les sauvegardes déjà créées suivent leur durée de conservation habituelle.

## Voter par gommettes

1. Dans le **Déroulé**, ajoutez une **Priorisation** après une collecte, choisissez la collecte source, la méthode **Gommettes** et le nombre de points par personne.
2. En séance, cliquez sur **Accéder au vote**. Les thèmes à jour sont cochés par défaut. Gardez-en un, plusieurs ou tous. Pour chacun, choisissez **Thème entier** ou **Idées clés**. Dans ce dernier cas, décochez les idées à écarter. Le compteur indique le nombre de choix que verront les participants.
3. Vérifiez le capital affiché. Il est plafonné au nombre de choix. Vous pouvez le réduire pour ce tour sans changer le déroulé. Si le nombre de points est égal au nombre de choix, tout le monde devra cocher les mêmes éléments.
4. Cliquez sur **Ouvrir le vote**. La collecte en cours se clôture et les téléphones connectés affichent les cartes. Les autres participants peuvent scanner le **QR code** de l’atelier.
5. Sur le téléphone, balayez les cartes horizontalement ou utilisez les flèches. Touchez une carte entière ou une idée pour lui attribuer un point. Touchez de nouveau le même élément pour le retirer. Le compteur est en haut. **Valider mon vote** devient disponible quand tous les points sont placés. Un seul envoi définitif est compté par participant et par tour.
6. Sur la projection, une enveloppe apparaît dans l’isoloir à chaque bulletin. **Afficher les votes** ouvre le rideau et **Masquer les votes** revient à l’isoloir, même pendant le vote. Choisissez **Cartes**, **Carte mentale**, **Classique** ou **Classement**. Les trois premières vues agrandissent les éléments les plus votés et affichent leur score. Le classement présente les choix par ordre décroissant.
7. Le minuteur reste indicatif. **Clôturer le vote** bloque immédiatement les nouveaux envois, sans demander confirmation ni changer la visibilité. **Nouveau tour** conserve les tours précédents et démarre avec les résultats masqués.

## Enregistrer sur téléphone

Depuis le **Déroulé**, ouvrir ou reprendre une collecte avec **Audio → En différé**. Conserver **Texte** pour proposer les deux modes. Sur le téléphone, le choix **Enregistrer** affiche la notice. Seul **Démarrer l’enregistrement** sollicite le microphone. La question et le minuteur restent visibles. **Arrêter** permet de réécouter, de télécharger ou d’effacer la prise. **Valider et envoyer** transmet l’audio au Mac.

Le téléphone affiche **Audio bien envoyé !** après confirmation de la réception complète. Sur la projection, **Suivi audio** détaille la durée et les étapes **Transcription** puis **Création des pops** pour chaque prise. Les nouveaux envois sont traités automatiquement selon les réglages IA, avec deux appels potentiellement payants. Les prises de groupes différents peuvent être traitées en parallèle. La publication ne demande aucune validation. Chaque pop conserve les citations exactes et le pseudo du participant. Si la collecte est fermée, si le traitement échoue, si aucune idée n’est identifiée ou si une citation manque, la prise reste disponible jusqu’à 24 h. Utiliser **Relancer** pour recommencer le traitement ou **Consulter** pour reprendre la main. Un nouvel essai peut engendrer de nouveaux frais. Les anciennes prises en attente ne sont pas envoyées automatiquement. Dans **Audios reçus**, choisir **Créer et publier les pops** pour les traiter. L’import de fichiers du Mac garde sa relecture manuelle.

Les fragments du navigateur sont sauvegardés dans IndexedDB si possible. L’envoi utilise des blocs de 512 Kio et reprend au premier octet manquant après vérification du premier bloc. Les prises complètes et partielles restent dans deux tables distinctes des données exportées par les sauvegardes. Une prise complète en attente survit au redémarrage du serveur. L’accès expire après 24 h. Le serveur purge les prises expirées au démarrage puis toutes les 15 minutes. Publier ou supprimer une prise retire ses octets immédiatement de la base. Les citations publiées restent dans l’atelier.

Limites de l’audio différé en 0.4.38 : 25 Mo par fichier, 14 Mo pour la transcription avec Gemini, 100 prises en attente et 500 Mo par collecte. L’enregistrement en arrière-plan n’est pas garanti. Le jugement majoritaire, l’approfondissement et les icebreakers restent en simulation. [Guide d’essai sur Mac](mac/README.md).

## Audio en direct

Dans le déroulé, choisir **Audio → En direct**. Le participant lance le micro. Toutes les cinq secondes, le navigateur sauvegarde le son localement. Il transmet six fragments par lot et envoie le reliquat à l’arrêt. Chaque lot complet représente 960 ko en PCM mono 16 kHz, soit environ 115 Mo par heure sur le réseau local. Le téléphone conserve le dernier lot confirmé et les suivants jusqu’à la confirmation finale. L’utilisation en arrière-plan peut interrompre la prise.

Le Mac traite les lots dans l’ordre avec les modèles configurés. Chaque lot peut entraîner des frais de transcription et d’extraction. L’extraction tient compte des deux lots précédents. À l’arrêt, elle relit la transcription disponible et cherche les idées manquantes. La position des citations distingue les occurrences et limite les doublons. Les appels IA restent à évaluer en salle. **Relancer** reprend un traitement interrompu. Après transcription, le Mac retire les octets audio. Après publication finale, il retire aussi la transcription de travail. Les citations publiées restent dans l’atelier. Les reçus et les prises inachevées sont purgés 24 h après le dernier lot, au prochain nettoyage.

## Suivre plusieurs groupes

Dans **Intelligence artificielle → Traitements audio simultanés**, régler le nombre de prises à traiter en parallèle, de 1 à 10. La valeur initiale est de 4. Le choix est enregistré immédiatement pour tous les ateliers. Les traitements déjà lancés se terminent normalement si la limite baisse. Avec une étape audio locale, le Mac traite une seule prise à la fois et garde le réglage pour le retour aux API. Cette limite concerne les envois automatiques des téléphones. Le facilitateur choisit le direct ou le différé pour toute la collecte.

Pour tester, donner à chaque téléphone un pseudo différent, par exemple « Table 1 » et « Table 2 ». Envoyer les prises ensemble. Le bandeau indique le nombre d’audios en cours, en attente ou à vérifier. **Suivi audio** affiche les pseudos sur l’écran de projection, la durée reçue, l’étape de chaque prise et les lots restants en direct. Les lots d’une même prise sont analysés dans l’ordre. Le groupe qui finit en premier peut voir ses pops en premier. Les prises terminées quittent la liste.

Si une API signale une limite de débit, Idéosphère attend puis retente l’étape refusée deux fois au maximum. Au-delà de deux minutes d’attente annoncées ou après épuisement des essais, vérifier les réglages et le quota du fournisseur avant de cliquer sur **Relancer**. Une perte de connexion pendant un appel ne déclenche pas de répétition automatique de cet appel. Une relance manuelle peut être facturée.

## Essayer la collecte écrite

1. Choisir une charte graphique, saisir le nom de l’atelier et, au besoin, activer le minuteur. Dans le **Déroulé**, chaque collecte a sa propre **Question de travail**. **Créer et ouvrir** démarre à vide. **Préparer le déroulé** ouvre la préparation sans lancer la collecte. L’atelier garde la charte enregistrée au moment de sa création.
2. Sur le même ordinateur, choisir **Tester l’écran participant**. Le formulaire s’ouvre dans un autre onglet. Pour voir les apparitions en direct, placer les deux fenêtres côte à côte. Activer le haut-parleur de la projection pour entendre les arrivées.
3. Saisir un prénom ou un pseudo. Envoyer une idée de 400 caractères maximum avec **Envoyer** ou en lançant la carte vers le haut. Un geste trop court laisse le texte en place. Pour un texte long, faire défiler la saisie et utiliser la bande sous le texte pour lancer la carte. Le brouillon reste sur l’appareil si le stockage local est disponible. En cas de coupure, **Réessayer l’envoi** réutilise le même identifiant pour éviter un doublon.
4. Survoler un mot ou maintenir le doigt dessus. La bulle s’ouvre en pointant vers le mot. **Source** retourne la bulle pour afficher la saisie d’origine, son auteur et l’heure. **Retour** redonne la phrase actuelle. Le crayon permet de la modifier en conservant la saisie initiale. Le serveur enregistre la phrase avant de confirmer l’envoi. Le pop apparaît dès que le modèle a fourni son mot-clé. Le facilitateur peut ensuite le corriger.
5. Cliquer sur des mots ou les entourer à la souris. **Tout sélectionner** fonctionne aussi avec Cmd+A ou Ctrl+A. Un clic sur **Détail** déplie la sélection, y compris si certaines phrases sont déjà visibles. Un second clic la replie. **D** déplie et **M** replie au clavier. Le déplacement individuel et le niveau de lecture sont enregistrés.
6. L’échéance du minuteur laisse la collecte ouverte. **Clôturer** bloque les envois et **Rouvrir** les autorise de nouveau. La flèche de retour mène à la liste complète des ateliers.

Le serveur traite jusqu’à huit phrases par appel, sans transmettre les champs auteur et heure. Les nouveaux envois restent possibles pendant le calcul. En cas d’échec, les idées restent enregistrées et le facilitateur peut choisir **Réessayer**. Les ressources déjà publiées ne sont pas recalculées à l’ouverture. Si un modèle externe a été choisi pour les mots-clés, **Vérifier l’envoi** demande une confirmation pour chaque lot.

### Lire le nuage de mots

Le nuage forme une silhouette arrondie sur grand écran. Les mots sont mesurés dans la police de la charte. Sept nuances et de légères variations de taille donnent du relief au nuage. Elles ne représentent ni la fréquence ni un vote. Chaque idée conserve sa propre place, même quand son mot-clé apparaît plusieurs fois. Pendant la lecture, les lettres du mot survolé s’animent et les autres mots non sélectionnés s’estompent. Déplacer la souris jusqu’à **Source** garde la bulle ouverte. Sur un petit écran, on peut faire défiler un texte long dans la bulle.

Au clavier, **Tab** passe d’un mot à l’autre, **Entrée** retourne la bulle, **↓** rejoint son bouton, **Espace** sélectionne le pop et **Échap** ferme la bulle en conservant la sélection. Désactiver **Animer les apparitions et les déplacements** ou réduire les animations dans le système coupe aussi le mouvement de la bulle et des lettres.

### Rapprocher et comparer

1. À partir de deux pops, choisir **Rapprocher par le sens**. Les idées se déplacent selon le contenu des phrases. Les espaces entre elles suggèrent des voisinages. Aucune catégorie n’est créée.
2. Survoler un mot pour repérer jusqu’à trois voisins. Sélectionner ce mot, ouvrir **Idées proches** et cocher une ou plusieurs des quatre suggestions possibles. **Comparer** affiche les phrases côte à côte. Chaque bouton **Source** retrouve le texte d’origine, son auteur et l’heure. Pour lire ensemble des phrases sélectionnées au lasso, cliquer sur **Détail** dans la barre du bas.
3. **Afficher en détail sur le plateau** garde les phrases ouvertes. Les déplacements manuels dans la vue Proximités sont propres à cette vue. **Retour au nuage** retrouve les positions de la constellation. Un nouveau calcul repart des phrases et réinitialise les déplacements de la vue Proximités.
4. Si les contributions ou la consigne changent, **Actualiser** relance le calcul. Les arrivées et corrections ne relancent pas automatiquement le rapprochement. Le navigateur conserve la vue active, les identifiants, les versions et les positions de cette projection tant que le stockage local est disponible.

Le serveur demande au modèle de représenter les phrases actuelles des pops isolés sous forme de vecteurs, par lots de 64 au plus. Les libellés, auteurs, sources, titres et consignes sont exclus. La proximité dépend des similarités entre ces vecteurs. Si le calcul échoue, le plateau reste inchangé. Un envoi externe requiert une confirmation.

### Regrouper les pops dans le bento

1. Depuis le nuage ou les proximités, entourer des idées à la souris en partant du fond. Pour commencer sur un mot ou tracer au doigt, activer **Lasso** ou appuyer sur **L**. Le lasso retient les pops dont le centre est dans le tracé. **Maj** étend la sélection et **Échap** annule le geste. Un clic ou **Espace** ajoute ou retire un pop.
2. Choisir **Regrouper** pour réunir au moins deux pops dans un bloc numéroté. Les autres idées restent disponibles. **Groupes seuls** agrandit les blocs et **Tous les pops** réaffiche les idées isolées. Les nouveaux calculs de proximité portent sur les idées isolées.
3. Faire glisser un membre de la sélection pour déplacer l’ensemble. Déposer sur un mot du bloc le choisit comme point de rattachement. Déposer sur l’en-tête rattache les idées au premier membre. Sortir du bloc pour détacher les pops. **Maj + D** ouvre au clavier le choix d’un groupe ou d’une zone de destination.
4. **Relier** crée un lien explicite entre deux pops. Cliquer sur le numéro du groupe pour consulter ses liens, les modifier, changer l’ordre des idées ou dissoudre le bloc. Retirer un lien peut scinder un bloc. Un membre resté seul rejoint les idées isolées. Une fusion demande confirmation.
5. **Annuler** ou **Ctrl/⌘ + Z** défait le dernier geste en une fois. Le serveur garde jusqu’à 30 actions de structure par atelier. Dans Proximités, les déplacements des mots isolés restent propres à la projection.

Le regroupement manuel fonctionne sans appel à une IA. Les contributions arrivées pendant un geste apparaissent à son terme et restent hors de la sélection. Les groupes et les liens sont réservés au facilitateur. Le texte, la source, l’auteur et le choix **Mot-clé** ou **Détail** suivent chaque pop.

### Transformer les groupes en thèmes

1. Dans la constellation, ouvrir **Thèmes**, puis **Synthétiser**. Les groupes sans thème sont cochés par défaut. Pour traiter un seul groupe, on peut aussi ouvrir sa fiche dans le bento et choisir **Synthétiser ce groupe**.
2. Vérifier les modèles affichés et cliquer sur **Synthétiser en local**. Le modèle rédige un titre, des idées clés reliées aux sources et une synthèse. Un deuxième appel choisit un dessin parmi les dix-neuf illustrations vectorielles de l’application. La carte est enregistrée quand les deux résultats sont valides.
3. Ouvrir une carte pour lire les idées clés. **Retourner** ou **R** affiche la version rédigée. Les flèches gauche et droite, les boutons, la molette ou le balayage passent au thème voisin. **Échap** revient à l’ensemble. Déposer une carte sur une autre échange leurs places pour cette consultation.
4. Cliquer sur une idée clé pour retrouver les pops cités ou choisir **Sources** pour consulter tout le groupe. **Source originale** affiche la saisie initiale et son auteur. **Modifier** permet de corriger le titre et le texte, réordonner les idées et préciser leurs références.
5. Passer à **Classique** ou **Carte mentale** et replier les branches. Les trois vues présentent le même contenu. Une modification de phrase ou de composition signale **À actualiser**. Une nouvelle version conserve les précédentes dans **Historique**. La dissolution d’un groupe synthétisé demande confirmation et archive le thème. **Annuler** restaure le groupe et son historique.

La synthèse transmet le titre, la question, le contexte facultatif et les phrases actuelles du seul groupe traité, avec des numéros temporaires. Le serveur exclut les champs auteur et source. Les phrases peuvent elles-mêmes contenir des informations personnelles. Le choix du dessin utilise seulement le titre et la synthèse. La fenêtre indique les destinations et demande confirmation avant le premier appel si l’une des tâches utilise une API externe. Les traitements se suivent groupe par groupe et peuvent être arrêtés après le groupe en cours. Les résultats déjà enregistrés restent disponibles. Le serveur refuse une référence hors groupe ou une réponse qui écraserait une correction plus récente.

### Lancer une idée sur téléphone

La carte suit le doigt et s’incline selon le point de prise. Glisser jusqu’à « Lâchez pour envoyer » ou donner une impulsion rapide vers le haut. Un geste interrompu ramène la carte en place. **Envoyer** déclenche le même mouvement. Au clavier, la touche ↑, Entrée ou Espace lance la carte depuis sa zone de prise. La réduction des animations de l’appareil conserve le geste sans mouvement de la carte.

La confirmation **Pop envoyé** attend la réponse du serveur. Si la connexion se coupe, **Réessayer l’envoi** reprend le texte et le même identifiant, même après rechargement.

### Écouter les pops

Dans la barre de projection, ouvrir **Apparition des pops**. Choisir un des huit timbres et régler le volume. Cliquer ou toucher plusieurs endroits dans **Activer et écouter**, ou placer le focus sur la zone et utiliser les flèches du clavier. Le premier essai active le son pour les prochaines contributions. Les essais ne créent aucune idée. Le haut-parleur de la projection permet de revenir au silence.

Un mot placé en haut produit un son plus aigu et un mot placé en bas un son plus grave. Un léger décalage aléatoire varie les répétitions. La balance suit la position horizontale sur une sortie stéréo. Les variations de hauteur restent audibles en mono. Une vague d’arrivées produit au plus un son. Une correction ou une reconnexion ne rejoue aucun son d’arrivée.

Dans **Apparition des pops**, les quatre boutons **1 pop**, **5 pops**, **Nuage** et **Groupe** permettent d’écouter les déplacements sans modifier l’atelier. L’essai active le son pour cette projection. Le haut-parleur et le volume commandent aussi bien les arrivées que les déplacements.

Le glisser-déposer, le rapprochement et le retour au nuage déclenchent une cascade avec le timbre choisi pour les arrivées. Jusqu’à cinq mots, on entend un pop par mot. Pour 15 mots on entend 9 pops, et pour 102 mots on en entend 16 au maximum. Le rythme accélère légèrement et la hauteur monte doucement. Un clic de sélection, le lasso et le redimensionnement de la fenêtre restent silencieux.

Avec **Regrouper**, les mots sélectionnés prennent la couleur de leur bloc, se déplacent et grandissent à l’approche de leur destination. La cascade se termine à l’arrivée du dernier mot. Les autres mots s’estompent le temps de faire de la place. Si les animations sont réduites et le son activé, la cascade commence immédiatement. La création du bloc ne déclenche aucune synthèse. Les couleurs vives du bento par défaut laissent la priorité à la palette choisie pour l’atelier.

### Inviter des téléphones sur le réseau local

Utiliser l’application Mac pour le partage en HTTPS. Le serveur de développement conserve l’essai sur la boucle locale. Le partage sur le Wi-Fi exige un certificat public et une résolution DNS vers l’adresse privée du Mac. Les appareils doivent pouvoir communiquer entre eux. La console de gestion reste sur la boucle locale.

- Dans une collecte ouverte, choisir **Inviter** puis **Activer le QR code sur ce réseau**. Scanner le code ou copier le lien. Le navigateur génère un QR code pour tout l’atelier. Pendant le partage, les participants gardent le même lien et le même pseudo. Une personne qui arrive en cours de route rejoint la collecte active. Les brouillons restent associés à leur collecte sur le téléphone. Si la question change pendant l’envoi, le serveur refuse de placer l’idée dans la collecte suivante.
- Un seul atelier à la fois peut ouvrir ce second accès. Le serveur utilise une adresse IPv4 privée du poste et le port 4318 par défaut, configurable par `PARTICIPANT_PORT`. Le serveur participant autorise uniquement la page et les ressources nécessaires, les notifications de cette séance, sa consigne, l’identification et l’envoi de contributions écrites ou audio. Il ne distribue ni sources ni réglages d’administration.
- Dans **Reprendre un atelier**, **Partage actif** indique l’atelier partagé. Pour en changer, ouvrir l’atelier souhaité, choisir **Inviter**, puis **Transférer le partage Wi-Fi**. Vérifier les deux titres avant de confirmer. L’ancien lien réseau cesse de fonctionner, ses téléphones sont déconnectés et les pops sont conservés. Une confirmation périmée ne peut pas remplacer un autre partage.
- Pour essayer sur cet ordinateur sans déconnecter les autres téléphones, choisir **Tester dans un autre onglet**.
- **Arrêter le partage Wi-Fi** coupe cet accès. Le partage s’arrête aussi après trois heures ou au redémarrage du serveur. Quitter l’onglet ou clôturer la saisie laisse l’accès temporaire actif pour afficher la fin de la collecte et permettre sa réouverture. Dans le conteneur, seul le partage en ligne configuré derrière le relais HTTPS est disponible.
- Les données d’atelier, les identités de participation et les corrections sont conservées dans la base locale. Retirer un pop est réversible. L’effacement définitif et la politique de conservation restent à mettre en place avant utilisation avec des contenus sensibles.

## Créer et appliquer une charte graphique

1. Dans [Chartes graphiques](http://127.0.0.1:4317/#chartes), sélectionner une charte et cliquer sur **Nouvelle charte**. Lui donner un nom unique. La nouvelle charte reprend les couleurs et les polices affichées. Le crayon permet de la renommer. Les modèles Idéosphère, Océan et Argile fournissent trois points de départ.
2. Régler le fond, les mots-clés, la sélection, le texte et les deux polices. Le nuage décline la couleur des mots en sept nuances. Le contraste des trois couleurs de lecture avec le fond doit atteindre 4,5 pour 1.
3. Dans **Groupes et thèmes**, choisir un numéro ou cliquer sur un bloc du bento. Utiliser le sélecteur ou saisir un code hexadécimal. La première modification personnalise la palette entière. **Mode auto** rétablit les onze couleurs calculées à partir de la charte. Le texte de chaque bloc s’adapte à sa couleur. Les cartes des thèmes reprennent la couleur du groupe.
4. Comparer les aperçus **Nuage**, **Groupes** et **Mobile**, puis cliquer sur **Enregistrer**. Les polices sont fournies par les paquets Fontsource et les licences sont intégrées à la compilation.
5. Dans **Ateliers**, choisir la charte du nouvel atelier. Les anciens ateliers restent tous visibles et gardent leur apparence. Pour changer la charte d’un atelier existant, ouvrir **Réglages de l’atelier** sur la projection, choisir la charte ou sa dernière version et enregistrer. Les contenus et le minuteur restent intacts si seule la charte change.

### Données locales et mise à jour

En développement, le navigateur du facilitateur contacte le serveur du poste sur la boucle locale. Le partage temporaire donne aux participants un accès limité via le réseau local existant. Il ne crée aucun réseau Wi-Fi. Le serveur et le poste doivent rester actifs. Les ateliers sont conservés dans PGlite ou dans la base PostgreSQL configurée. Pour sauvegarder PGlite, arrêter le serveur, copier intégralement le dossier de données dans un emplacement protégé et redémarrer. Les bases et les sauvegardes sont exclues de Git.

À la première ouverture après la révision 20, les anciennes chartes et les copies utilisées par les ateliers sont conservées. Avec un seul ancien profil, ses réglages IA valides sont repris. En présence de plusieurs anciens profils, la configuration commune démarre en local pour éviter de généraliser une autorisation d’envoi externe.

## Configurer les modèles

Ouvrir [IA par tâche](http://127.0.0.1:4317/#ia). Une tâche correspond à une action, par exemple la transcription ou la synthèse. Deux actions peuvent employer des services différents.

- **Désactivé** est réservé aux tâches facultatives. Les quatre opérations de Collect exigent un modèle.
- **En local** utilise un modèle installé sur la machine du serveur. Ollama est l’un des logiciels possibles. Pour un autre logiciel compatible, régler `LOCAL_AI_BASE_URL` sur le serveur.
- **API externe** sollicite le fournisseur choisi. Au premier choix, confirmer l’autorisation pour l’ensemble des ateliers. Le blocage reste disponible à tout moment. Enregistrer pour appliquer la modification.

### Enregistrement vers les pops

Le [guide Mac](mac/README.md) détaille les choix de modèles et le parcours. La configuration initiale du paquet Mac utilise GPT-Transcribe et GPT-6.2 Sol. Les réglages déjà enregistrés sont conservés. Les serveurs de développement restent locaux par défaut. Pour reproduire la configuration du Mac, choisir ces deux modèles dans **Intelligence artificielle**. Pour Whisper, définir `WHISPER_DIR` sur un dossier contenant `whisper-cli` et `ggml-large-v3-turbo-q5_0.bin`, et `FFMPEG_BIN` sur le chemin absolu de FFmpeg. Le service local HTTP compatible reste une option distincte.

### Trois fournisseurs principaux

Les raccourcis **Anthropic (Claude)**, **OpenAI** et **Google Gemini** permettent de saisir ou de retirer séparément les clés des fournisseurs. **Voir la répartition** propose des modèles pour les tâches désactivées uniquement. La proposition ne modifie aucune tâche déjà configurée. Cliquer sur **Appliquer aux réglages**, ajuster les choix puis enregistrer. L’autorisation des API externes est explicite et ne déclenche aucun traitement.

| Usage | Fournisseur proposé | Modèle proposé |
| --- | --- | --- |
| Transcription | OpenAI | [gpt-transcribe](https://developers.openai.com/api/docs/guides/speech-to-text) |
| Rapprochement sémantique | OpenAI | [text-embedding-3-small](https://developers.openai.com/api/docs/models/text-embedding-3-small) |
| Extraction des pops audio, synthèses et choix des illustrations | OpenAI | [gpt-6.2-sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) |
| Mots-clés des contributions écrites et fiches | Google Gemini | [gemini-3.5-flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash) |
| Reformulations | Anthropic | [claude-sonnet-4-6](https://platform.claude.com/docs/en/about-claude/models/overview) |

Ces identifiants sont modifiables selon les droits et modèles disponibles sur le compte. Changer de fournisseur propose un identifiant adapté. Les autres fournisseurs restent disponibles dans un groupe séparé.

### Accès et vérification

Dans **Intelligence artificielle**, ouvrir le fournisseur et choisir **Importer depuis le Trousseau** pour copier une ancienne clé ou la saisir une fois en laissant **Mémoriser sur ce Mac** coché. Seul l’import peut demander une autorisation macOS. L’original reste dans le Trousseau. Les appels suivants utilisent un fichier par fournisseur, non chiffré, dans le dossier privé `~/Library/Application Support/Ideosphere/Cles-API` (dossier 0700, fichiers 0600). Un logiciel exécuté sous le même compte peut lire ces fichiers. Ils sont exclus des sauvegardes d’Idéosphère. La clé est commune aux tâches et ateliers. La retirer dans l’application ne la révoque pas chez le fournisseur.

Pour un essai, décocher la mémorisation. Chaque clé temporaire sert à un seul fournisseur et s’applique à tous les ateliers. Elle reste en mémoire dans le processus serveur jusqu’à son retrait ou au redémarrage. Elle ne figure ni dans les réponses au navigateur ni dans la base. L’ajout et le retrait s’appliquent immédiatement, sans appel au fournisseur. Enregistrer les réglages, puis utiliser **Tester** pour vérifier la connexion. Seuls les services compatibles avec la tâche apparaissent.

Pour l’installation serveur hors application Mac, définir une clé permanente sur le serveur. Elle ne peut pas être remplacée depuis l’interface. Les adresses de destination sont définies uniquement côté serveur. Copier `.env.example` dans `.env` et compléter uniquement les valeurs utiles. Relancer le serveur après une modification. Ne jamais intégrer les clés aux chartes, aux noms de modèles ni au code du navigateur.

| Fournisseur | Configuration serveur | Opérations proposées |
| --- | --- | --- |
| [Ollama](https://docs.ollama.com/openai) | `OLLAMA_BASE_URL` sur la boucle locale, par défaut `http://127.0.0.1:11434/v1` | Texte et vecteurs |
| Autre service local | `LOCAL_AI_BASE_URL` et éventuellement `LOCAL_AI_KEY` | Texte, vecteurs et transcription selon le service |
| [Anthropic (Claude)](https://platform.claude.com/docs/en/api/messages/create) | `ANTHROPIC_API_KEY` | Texte |
| [OpenAI](https://developers.openai.com/api/docs/models) | `OPENAI_API_KEY` | Texte, vecteurs et transcription |
| [Google Gemini](https://ai.google.dev/api/generate-content) | `GEMINI_API_KEY` | Texte, vecteurs et transcription |
| [Mistral](https://docs.mistral.ai/api/endpoint/chat) | `MISTRAL_API_KEY` | Texte et vecteurs |
| [Kimi (Moonshot)](https://platform.kimi.ai/docs/get-your-api-key) | `MOONSHOT_API_KEY` | Texte |
| Autre API compatible OpenAI | `CUSTOM_AI_BASE_URL` en HTTPS et clé temporaire ou `CUSTOM_AI_KEY` | Texte, vecteurs et transcription selon le service |

Utiliser l’identifiant exact d’un modèle disponible sur le service choisi. Le serveur utilise Messages pour Anthropic, `generateContent` et [`batchEmbedContents`](https://ai.google.dev/gemini-api/docs/embeddings) pour Gemini, et `chat/completions`, `embeddings` et `audio/transcriptions` pour les API compatibles OpenAI. L’adaptateur vérifie la forme des réponses. GPT-6.2 Sol utilise Responses avec sortie structurée et stockage de la réponse désactivé. L’import conserve les citations des pops publiés. Les horodatages audio et le remplissage de fiches restent à intégrer. Le bouton **Tester** vérifie la réponse d’un modèle texte ou vectoriel sur une phrase fictive fixée côté serveur. Un essai externe demande confirmation et peut être facturé. Pour la transcription, **Vérifier l’accès** consulte la fiche du modèle chez [OpenAI](https://developers.openai.com/api/reference/resources/models/methods/retrieve) ou [Gemini](https://ai.google.dev/api/models), sans envoyer d’audio. Cela vérifie la visibilité du modèle, sans évaluer la qualité d’une transcription. L’adaptateur Gemini accepte les [fragments audio intégrés](https://ai.google.dev/gemini-api/docs/audio) jusqu’à 14 Mo avant encodage. La capture et le découpage des séances restent à intégrer.

L’application interdit la redirection et le remplacement automatique d’un fournisseur. Le mode local limite les destinations directes à la boucle locale du serveur. L’opérateur doit également désactiver le relais cloud dans le service d’inférence et vérifier les modèles installés. Dans Docker, la boucle locale appartient au conteneur. Un moteur sur un autre ordinateur nécessite une liaison privée terminée dans ce contexte. Aucun modèle n’est installé avec l’application.

## Éditeur des thèmes

Dans la préparation ou les réglages, **Contexte pour l’IA** précise le secteur, les objectifs ou des termes métier. Il reste privé côté facilitateur. Le titre, la question et le contexte sont versionnés ensemble. Les anciennes synthèses gardent leurs références et leur version de contexte. Les mots-clés et les proximités continuent à utiliser les phrases seules.

Sur une carte, **Assistant** permet de revoir le titre, les idées clés et la version rédigée ensemble. Choisissez **Plus synthétique**, **Plus détaillé**, **Reformuler** ou saisissez une consigne. Le micro permet de dicter la consigne et de la relire. Appuyez sur **Entrée** ou cliquez sur la flèche dans le champ pour l’envoyer. **Maj + Entrée** insère un saut de ligne. Comparez **Version actuelle** et **Proposition**, puis choisissez **Écarter** ou **Appliquer et enregistrer**. L’historique conserve la version précédente. L’assistant utilise le modèle réglé pour **Reformuler un texte**. Un envoi externe nécessite une confirmation.

Dans **Modifier le thème**, le micro est la seule commande à côté de chaque champ. Après **Terminer**, corrigez si besoin le **Texte dicté**. **Annuler** laisse le champ intact. **Valider** remplace son contenu. **IA** utilise la dictée comme consigne pour le champ et ses sources. **Appliquer** reprend la proposition et **Écarter** revient au texte dicté. Cliquez sur **Enregistrer** pour conserver les modifications du thème.

Dans **Modifier le thème**, utilisez **Annuler** et **Rétablir** en bas de la fenêtre pour parcourir les modifications en cours. Les frappes rapprochées dans un champ comptent comme une correction. Chaque dictée validée, proposition appliquée, changement de source ou déplacement d’idée constitue une étape distincte. L’éditeur garde jusqu’à 50 étapes de travail.

À la réouverture de **Modifier le thème**, **Annuler** et **Rétablir** retrouvent les versions enregistrées du thème. Les retouches en cours passent en premier. Lorsque vous annulez ou rétablissez une modification déjà enregistrée, l’application sauvegarde immédiatement le résultat sans rappeler l’IA et affiche une confirmation dans la fenêtre. Les flèches à côté de **Modifier** utilisent le même historique en vue cartes, en vue classique et en carte mentale. Une nouvelle correction après annulation ouvre une nouvelle suite de modifications. Les versions antérieures restent accessibles par **Historique**.

Sur Mac, **⌘Z** annule et **⇧⌘Z** rétablit dans l’éditeur ou sur la carte ouverte.

L’IA choisit parmi dix-neuf dessins en privilégiant ceux encore disponibles dans la collecte. Une fois le catalogue épuisé, elle choisit parmi les moins utilisés. La variation est automatique. À l’ouverture d’une ancienne collecte, les icônes en double sont différenciées localement à partir des mots du thème. Les trois vues partagent cette répartition, sans nouvel appel au modèle ni modification des versions enregistrées. Seuls le titre et la synthèse rédigée sont transmis au modèle d’illustration.

Le serveur conserve en mémoire les références des 1 024 dernières propositions, sans leurs textes ni les consignes. Un redémarrage ou une proposition expirée peut nécessiter de relancer l’assistant ou d’enregistrer explicitement une correction manuelle. Seules les versions enregistrées sont persistantes.

## Cible Hostinger KVM 2

Déploiement privé sur un VPS Linux dédié, avec Docker Compose, PostgreSQL, Ollama et Whisper.cpp. Voir le [guide d’installation](deploy/README.md). La console reste accessible par tunnel SSH. Un nom DNS optionnel permet de servir uniquement l’accès participant en HTTPS. Les comptes d’animation, les sauvegardes hors site et les essais de charge restent à mettre en place avant une mise en production.

## Organisation

- `apps/web` contient les réglages, la projection et le formulaire participant en React.
- `apps/api` gère les chartes, les réglages IA, les séances et les accès avec NestJS. Socket.IO signale les changements, puis chaque écran relit les données autorisées.
- `packages/contracts` partage les schémas de validation et les capacités.
- `packages/ai` choisit l’adaptateur côté serveur.
- `tests` vérifie les contrats, la collecte, la séparation des accès, le routage et la persistance.

Les sources d’atelier, les chartes privées, la base locale, les secrets et les maquettes privées restent hors du dépôt public.
