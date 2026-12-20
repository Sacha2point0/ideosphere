# Idéosphère · Collect et réglages client

Le facilitateur prépare une collecte écrite, reçoit les idées des participants en direct et pilote leur lecture sur grand écran. Chaque client dispose de sa charte et de ses réglages d’IA. Le facilitateur peut comparer les idées dans Proximités et les regrouper manuellement dans une grille bento. Il peut aussi examiner des propositions avec ou sans IA. Les groupes deviennent des thèmes consultables sous forme de cartes, de liste ou de carte mentale. La captation audio et la gestion des comptes restent à intégrer.

## Démarrer sur le poste local

Depuis le dossier `application`, avec Node.js 24 et npm, exécuter les commandes suivantes.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm start
```

Ouvrir [Ateliers](http://127.0.0.1:4317/#ateliers). La première exécution crée un profil Idéosphère et une base [PGlite](https://pglite.dev/docs/) dans `.data`. Un seul processus doit ouvrir cette base. Avec `DATABASE_URL`, l’application utilise PostgreSQL via le même schéma. Les tests emploient des bases temporaires et des fournisseurs simulés, sans dépense d’IA.

## Essayer la collecte écrite

1. Choisir le client, saisir le nom de l’atelier et, au besoin, ajouter une question et un minuteur. **Créer et ouvrir** démarre à vide. **Préparer pour plus tard** enregistre la séance en attente. L’atelier garde la charte enregistrée au moment de sa création.
2. Sur le même ordinateur, choisir **Tester l’écran participant**. Le formulaire s’ouvre dans un autre onglet. Pour voir les apparitions en direct, placer les deux fenêtres côte à côte. Activer le haut-parleur de la projection pour entendre les arrivées.
3. Saisir un prénom ou un pseudo. Envoyer une idée de 400 caractères maximum avec **Envoyer** ou en lançant la carte vers le haut. Un geste trop court laisse le texte en place. Pour un texte long, faire défiler la saisie et utiliser la bande sous le texte pour lancer la carte. Le brouillon reste sur l’appareil si le stockage local est disponible. En cas de coupure, **Réessayer l’envoi** réutilise le même identifiant pour éviter un doublon.
4. Survoler un mot ou maintenir le doigt dessus. La bulle s’ouvre en pointant vers le mot. **Source** retourne la bulle pour afficher la saisie d’origine, son auteur et l’heure. **Retour** redonne la phrase actuelle. Le crayon permet de la modifier en conservant la saisie initiale. Le mot-clé proposé suit une règle locale simple. La saisie et l’apparition des pops ne sollicitent aucun modèle.
5. Cliquer sur des mots ou les entourer à la souris. **Tout sélectionner** fonctionne aussi avec Cmd+A ou Ctrl+A. **Détail** (D) affiche les phrases, **Mot-clé** (M) les replie. Le déplacement individuel et le niveau de lecture sont enregistrés.
6. L’échéance du minuteur laisse la collecte ouverte. **Clôturer** bloque les envois et **Rouvrir** les autorise de nouveau. La flèche de retour mène aux ateliers du client.

### Lire le nuage de mots

Le nuage forme une silhouette arrondie sur grand écran. Les mots sont mesurés dans la police du client. Sept nuances et de légères variations de taille donnent du relief au nuage. Elles ne représentent ni la fréquence ni un vote. Chaque idée conserve sa propre place, même quand son mot-clé apparaît plusieurs fois. Pendant la lecture, les lettres du mot survolé s’animent et les autres mots non sélectionnés s’estompent. Déplacer la souris jusqu’à **Source** garde la bulle ouverte. Sur un petit écran, on peut faire défiler un texte long dans la bulle.

Au clavier, **Tab** passe d’un mot à l’autre, **Entrée** retourne la bulle, **↓** rejoint son bouton, **Espace** sélectionne le pop et **Échap** ferme la bulle en conservant la sélection. Désactiver **Animer les apparitions et les déplacements** ou réduire les animations dans le système coupe aussi le mouvement de la bulle et des lettres.

### Rapprocher et comparer

1. À partir de deux pops, choisir **Rapprocher par le sens**. Les idées se déplacent selon le contenu des phrases. Les espaces entre elles suggèrent des voisinages. Aucune catégorie n’est créée.
2. Survoler un mot pour repérer jusqu’à trois voisins. Sélectionner ce mot, ouvrir **Idées proches** et cocher une ou plusieurs des quatre suggestions possibles. **Comparer** affiche les phrases côte à côte. Chaque bouton **Source** retrouve le texte d’origine, son auteur et l’heure. On peut aussi comparer directement une sélection au lasso.
3. **Afficher en détail sur le plateau** garde les phrases ouvertes. Les déplacements manuels dans la vue Proximités sont propres à cette vue. **Retour au nuage** retrouve les positions de la constellation. Un nouveau calcul repart des phrases et réinitialise les déplacements de la vue Proximités.
4. Si les contributions ou la consigne changent, **Actualiser** relance le calcul. Les arrivées et les corrections ne déclenchent aucun envoi à un fournisseur. Le navigateur conserve la vue active, les identifiants, les versions et les positions de cette projection tant que le stockage local est disponible.

**Vocabulaire local** fonctionne sans clé. Le navigateur pondère les mots des phrases actuelles, tient compte de quelques familles de synonymes français et réduit le poids du vocabulaire de la consigne et du titre. Des formulations éloignées peuvent lui échapper. Pour essayer, saisir trois idées avec le mot-clé « Temps » sur le gain de productivité, la formation et les échanges, puis ajouter une idée voisine pour chacune.

Pour utiliser un modèle, configurer **Rapprocher les idées** dans les réglages IA du client. Au moment du calcul, le facilitateur choisit le modèle indiqué ou le vocabulaire local. Un envoi externe nécessite une confirmation à chaque lancement et peut être facturé. Le serveur transmet les phrases actuelles des pops actifs encore isolés, la question et le titre, par lots de 64 au maximum. Les auteurs, les sources et les mots-clés ne sont pas joints. Les phrases peuvent elles-mêmes contenir des données personnelles. Le serveur compare les vecteurs en mémoire et renvoie seulement les identifiants ordonnés. Si le profil ou la séance change pendant le calcul, il faut relancer la demande.

### Regrouper les pops dans le bento

1. Depuis le nuage ou les proximités, entourer des idées à la souris en partant du fond. Pour commencer sur un mot ou tracer au doigt, activer **Lasso** ou appuyer sur **L**. Le lasso retient les pops dont le centre est dans le tracé. **Maj** étend la sélection et **Échap** annule le geste. Un clic ou **Espace** ajoute ou retire un pop.
2. Choisir **Regrouper** pour réunir au moins deux pops dans un bloc numéroté. Les autres idées restent disponibles. **Groupes seuls** agrandit les blocs et **Tous les pops** réaffiche les idées isolées. Les nouveaux calculs de proximité portent sur les idées isolées.
3. Faire glisser un membre de la sélection pour déplacer l’ensemble. Déposer sur un mot du bloc le choisit comme point de rattachement. Déposer sur l’en-tête rattache les idées au premier membre. Sortir du bloc pour détacher les pops. **Déplacer** propose aussi les groupes et les zones accessibles au clavier.
4. **Relier** crée un lien explicite entre deux pops. Cliquer sur le numéro du groupe pour consulter ses liens, les modifier, changer l’ordre des idées ou dissoudre le bloc. Retirer un lien peut scinder un bloc. Un membre resté seul rejoint les idées isolées. Une fusion demande confirmation.
5. **Annuler** ou **Ctrl/⌘ + Z** défait le dernier geste en une fois. Le serveur garde jusqu’à 30 actions de structure par atelier. Dans Proximités, les déplacements des mots isolés restent propres à la projection.

Le regroupement manuel fonctionne sans appel à une IA. Les contributions arrivées pendant un geste apparaissent à son terme et restent hors de la sélection. Les groupes et les liens sont réservés au facilitateur. Le texte, la source, l’auteur et le choix **Mot-clé** ou **Détail** suivent chaque pop.

### Examiner les propositions de groupes

1. Après **Rapprocher par le sens**, choisir **Proposer des groupes**. Si un groupe existe déjà, choisir **Suggestions** dans la vue **Tous les pops**.
2. Le mode **Comparer le vocabulaire sans IA** reste disponible à chaque essai. Si la tâche **Suggérer des groupes** est désactivée, ce calcul s’ouvre directement. Il utilise les phrases et un seuil plus exigeant que les proximités du nuage.
3. Pour appeler un modèle, le paramétrer dans les réglages IA du client, puis confirmer le calcul dans la fenêtre. **Chercher aussi des liens avec les groupes existants** inclut leurs phrases pour proposer des rattachements. Avec un seul pop isolé, cette recherche est la seule possible.
4. Décocher les propositions à écarter. Cliquer sur une ligne pour lire les phrases, retirer un membre, ajouter un pop disponible et choisir le point de liaison. **Destination** permet de choisir un groupe existant. Le compteur récapitule la décision.
5. Valider pour créer les liens et les blocs en une seule fois. **Annuler** restaure le plateau précédent. Si une phrase a été modifiée, relancer les suggestions. Les nouveaux pops reçus pendant la relecture restent isolés.

Le modèle reçoit le titre, la question et les phrases actuelles avec des numéros temporaires. Un groupe inclus dans l’analyse est représenté par une seule entrée. Les champs auteur, source, mot-clé et les identifiants permanents sont exclus. Les textes peuvent eux-mêmes contenir des renseignements personnels. Un envoi externe peut être facturé. Un échec ne provoque aucun autre appel. La validation contrôle les versions, les appartenances et les liens. Les téléphones ne reçoivent aucune proposition.

### Transformer les groupes en thèmes

1. Dans la constellation, ouvrir **Thèmes**, puis **Synthétiser**. Les groupes sans thème sont cochés par défaut. Pour traiter un seul groupe, on peut aussi ouvrir sa fiche dans le bento et choisir **Synthétiser ce groupe**.
2. Cliquer sur **Créer un brouillon sans IA** pour assembler les mots-clés et les phrases. Pour obtenir une synthèse rédigée par un modèle, configurer **Synthétiser un groupe** dans [IA par tâche](http://127.0.0.1:4317/#ia). Ce réglage est indépendant de **Suggérer des groupes**. Le choix sans IA reste disponible à chaque essai.
3. Ouvrir une carte pour lire les idées clés. **Retourner** ou **R** affiche la version rédigée. Les flèches gauche et droite, les boutons, la molette ou le balayage passent au thème voisin. **Échap** revient à l’ensemble. Déposer une carte sur une autre échange leurs places pour cette consultation.
4. Cliquer sur une idée clé pour retrouver les pops cités ou choisir **Sources** pour consulter tout le groupe. **Source originale** affiche la saisie initiale et son auteur. **Modifier** permet de choisir une illustration, corriger le titre et le texte, réordonner les idées et préciser leurs références.
5. Passer à **Classique** ou **Carte mentale** et replier les branches. Les trois vues présentent le même contenu. Une modification de phrase ou de composition signale **À actualiser**. Une nouvelle version conserve les précédentes dans **Historique**. La dissolution d’un groupe synthétisé demande confirmation et archive le thème. **Annuler** restaure le groupe et son historique.

La synthèse avec IA transmet le titre, la question et les phrases actuelles du seul groupe traité, avec des numéros temporaires. Le serveur exclut les champs auteur et source. Les phrases peuvent elles-mêmes contenir des informations personnelles. La fenêtre indique la destination et demande une action explicite avant tout envoi externe. Les traitements se suivent groupe par groupe et peuvent être arrêtés après le groupe en cours. Les résultats déjà enregistrés restent disponibles. Le serveur refuse une référence hors groupe ou une réponse qui écraserait une correction plus récente.

### Lancer une idée sur téléphone

La carte suit le doigt et s’incline selon le point de prise. Glisser jusqu’à « Lâchez pour envoyer » ou donner une impulsion rapide vers le haut. Un geste interrompu ramène la carte en place. **Envoyer** déclenche le même mouvement. Au clavier, la touche ↑, Entrée ou Espace lance la carte depuis sa zone de prise. La réduction des animations de l’appareil conserve le geste sans mouvement de la carte.

La confirmation **Pop envoyé** attend la réponse du serveur. Si la connexion se coupe, **Réessayer l’envoi** reprend le texte et le même identifiant, même après rechargement.

### Écouter les pops

Dans la barre de projection, ouvrir **Apparition des pops**. Choisir un des huit timbres et régler le volume. Cliquer ou toucher plusieurs endroits dans **Activer et écouter**, ou placer le focus sur la zone et utiliser les flèches du clavier. Le premier essai active le son pour les prochaines contributions. Les essais ne créent aucune idée. Le haut-parleur de la projection permet de revenir au silence.

Un mot placé en haut produit un son plus aigu et un mot placé en bas un son plus grave. Un léger décalage aléatoire varie les répétitions. La balance suit la position horizontale sur une sortie stéréo. Les variations de hauteur restent audibles en mono. Une vague d’arrivées produit au plus un son. Une correction ou une reconnexion ne rejoue aucun son d’arrivée.

Dans **Apparition des pops**, les quatre boutons **1 pop**, **5 pops**, **Nuage** et **Groupe** permettent d’écouter les déplacements sans modifier l’atelier. L’essai active le son pour cette projection. Le haut-parleur et le volume commandent aussi bien les arrivées que les déplacements.

Le glisser-déposer, le rapprochement et le retour au nuage déclenchent une cascade avec le timbre choisi pour les arrivées. Jusqu’à cinq mots, on entend un pop par mot. Pour 15 mots on entend 9 pops, et pour 102 mots on en entend 16 au maximum. Le rythme accélère légèrement et la hauteur monte doucement. Un clic de sélection, le lasso et le redimensionnement de la fenêtre restent silencieux.

Avec **Regrouper**, les mots sélectionnés prennent la couleur de leur bloc, se déplacent et grandissent à l’approche de leur destination. La cascade se termine à l’arrivée du dernier mot. Les autres mots s’estompent le temps de faire de la place. Si les animations sont réduites et le son activé, la cascade commence immédiatement. La création du bloc ne déclenche aucune synthèse. Les couleurs vives du bento par défaut laissent la priorité à la charte du client.

### Inviter des téléphones sur le réseau local

Utiliser des exemples non confidentiels et un réseau de confiance. Le partage de test utilise HTTP sans chiffrement. Sur le même Wi-Fi, les appareils doivent pouvoir communiquer entre eux. La console de gestion reste sur la boucle locale.

- Dans une collecte ouverte, choisir **Inviter** puis **Activer le QR code sur ce réseau**. Scanner le code ou copier le lien. Le QR code est généré dans le navigateur.
- Un seul atelier à la fois peut ouvrir ce second accès. Le serveur utilise une adresse IPv4 privée du poste et le port 4318 par défaut, configurable par `PARTICIPANT_PORT`. Le serveur participant autorise uniquement la page et les ressources nécessaires, les notifications de cette séance, sa consigne, l’identification et l’envoi. Il ne distribue ni sources ni réglages d’administration.
- Dans **Reprendre un atelier**, **Wi-Fi actif** indique l’atelier partagé. Pour en changer, ouvrir l’atelier souhaité, choisir **Inviter**, puis **Transférer le partage Wi-Fi**. Vérifier les deux titres avant de confirmer. L’ancien lien réseau cesse de fonctionner, ses téléphones sont déconnectés et les pops sont conservés. Une confirmation périmée ne peut pas remplacer un autre partage.
- Pour essayer sur cet ordinateur sans déconnecter les autres téléphones, choisir **Tester dans un autre onglet**.
- **Arrêter le partage Wi-Fi** coupe cet accès. Le partage s’arrête aussi après trois heures ou au redémarrage du serveur. Quitter l’onglet ou clôturer la saisie laisse l’accès temporaire actif pour afficher la fin de la collecte et permettre sa réouverture. Le partage est désactivé dans le conteneur.
- Les données d’atelier, les identités de participation et les corrections sont conservées dans la base locale. Retirer un pop est réversible. L’effacement définitif et la politique de conservation restent à mettre en place avant utilisation avec des contenus sensibles.

## Essayer deux profils

1. Créer un client avec le bouton **+**. Le profil de départ reste indépendant.
2. Choisir une des trois chartes ou modifier les quatre couleurs et les deux polices. La projection et le formulaire mobile partagent ces réglages. Les polices sont fournies par les paquets Fontsource et les licences sont intégrées à la compilation.
3. Enregistrer et changer de client. Une nouvelle sauvegarde depuis un onglet périmé est refusée pour protéger la version la plus récente.
4. Dans **Intelligence artificielle**, choisir les tâches à activer. Chaque profil démarre avec les huit tâches désactivées et les API externes bloquées. L’enregistrement ne sollicite aucun fournisseur.

## Configurer les modèles

Ouvrir [IA par tâche](http://127.0.0.1:4317/#ia). Une tâche correspond à une action, par exemple la transcription ou la synthèse. Deux actions peuvent employer des services différents.

- **Désactivé** laisse l’action sans traitement par IA.
- **En local** utilise un modèle installé sur la machine du serveur. Ollama est l’un des logiciels possibles. Pour un autre logiciel compatible, régler `LOCAL_AI_BASE_URL` sur le serveur.
- **API externe** sollicite le fournisseur choisi. Au premier choix, confirmer l’autorisation pour le client. Le blocage reste disponible à tout moment. Enregistrer pour appliquer la modification.

### Trois fournisseurs principaux

Les raccourcis **Anthropic (Claude)**, **OpenAI** et **Google Gemini** permettent de saisir ou de retirer séparément les clés du client. **Voir la répartition** propose des modèles pour les tâches désactivées uniquement. La proposition ne modifie aucune tâche déjà configurée. Cliquer sur **Appliquer aux réglages**, ajuster les choix puis enregistrer. L’autorisation des API externes est explicite et ne déclenche aucun traitement.

| Usage | Fournisseur proposé | Modèle proposé |
| --- | --- | --- |
| Transcription | OpenAI | [gpt-transcribe](https://developers.openai.com/api/docs/guides/speech-to-text) |
| Rapprochement sémantique | OpenAI | [text-embedding-3-small](https://developers.openai.com/api/docs/models/text-embedding-3-small) |
| Extraction, mots-clés et fiches | Google Gemini | [gemini-3.5-flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash) |
| Groupes, synthèses et reformulations | Anthropic | [claude-sonnet-4-6](https://platform.claude.com/docs/en/about-claude/models/overview) |

Ces identifiants sont modifiables selon les droits et modèles disponibles sur le compte. Changer de fournisseur propose un identifiant adapté. Les autres fournisseurs restent disponibles dans un groupe séparé.

### Accès et vérification

Pour un essai, utiliser **Ajouter la clé** en haut des réglages. Les clés temporaires sont isolées par client et fournisseur. Elles restent en mémoire dans le processus serveur jusqu’à leur retrait ou au redémarrage. Elles ne sont ni renvoyées au navigateur ni enregistrées dans la base. L’ajout et le retrait s’appliquent immédiatement, sans appel au fournisseur. Enregistrer les réglages, puis utiliser **Tester** pour vérifier la connexion. Seuls les services compatibles avec la tâche apparaissent.

Pour un accès permanent partagé par les profils autorisés, définir une clé sur le serveur. Elle ne peut pas être remplacée depuis l’interface. Les adresses de destination sont définies uniquement côté serveur. Copier `.env.example` dans `.env` et compléter uniquement les valeurs utiles. Relancer le serveur après une modification. Ne jamais intégrer les clés aux profils, aux noms de modèles ni au code du navigateur.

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

Utiliser l’identifiant exact d’un modèle disponible sur le service choisi. Le serveur utilise Messages pour Anthropic, `generateContent` et [`batchEmbedContents`](https://ai.google.dev/gemini-api/docs/embeddings) pour Gemini, et `chat/completions`, `embeddings` et `audio/transcriptions` pour les API compatibles OpenAI. L’adaptateur vérifie la forme des réponses. L’extraction de pops depuis une transcription, leurs références audio et les autres sorties métier de l’IA restent à intégrer. Le bouton **Tester** vérifie la réponse d’un modèle texte ou vectoriel sur une phrase fictive fixée côté serveur. Un essai externe demande confirmation et peut être facturé. Pour la transcription, **Vérifier l’accès** consulte la fiche du modèle chez [OpenAI](https://developers.openai.com/api/reference/resources/models/methods/retrieve) ou [Gemini](https://ai.google.dev/api/models), sans envoyer d’audio. Cela vérifie la visibilité du modèle, sans évaluer la qualité d’une transcription. L’adaptateur Gemini accepte les [fragments audio intégrés](https://ai.google.dev/gemini-api/docs/audio) jusqu’à 14 Mo avant encodage. La capture et le découpage des séances restent à intégrer.

L’application interdit la redirection et le remplacement automatique d’un fournisseur. Le mode local limite les destinations directes à la boucle locale du serveur. L’opérateur doit également désactiver le relais cloud dans le service d’inférence et vérifier les modèles installés. Dans Docker, la boucle locale appartient au conteneur. Un moteur sur un autre ordinateur nécessite une liaison privée terminée dans ce contexte. Aucun modèle n’est installé avec l’application.

## Cible Hostinger KVM 2

Le fichier `compose.yaml` prépare un service applicatif et une base PostgreSQL persistante. Pour un essai privé, renseigner dans `.env` une valeur `POSTGRES_PASSWORD` aléatoire, longue et alphanumérique, compatible avec une URL. Vérifier la configuration avec `docker compose config --quiet`, puis démarrer avec `docker compose up --build -d`. La base ne publie aucun port. L’interface d’administration reste liée à la boucle locale de l’hôte. Un tunnel SSH permet d’y accéder depuis le poste du facilitateur.

Cette console s’adresse à un opérateur local de confiance. Elle n’a pas encore de gestion de comptes. Avant une ouverture en ligne, intégrer l’authentification et les autorisations par client, HTTPS, les sauvegardes hors serveur et un test de restauration. Le volume de données seul ne constitue pas une sauvegarde. Tester la charge avant d’envisager une montée en gamme. L’inférence lourde est dimensionnée séparément du VPS.

## Organisation

- `apps/web` contient les réglages, la projection et le formulaire participant en React.
- `apps/api` gère les profils, les séances et les accès avec NestJS. Socket.IO signale les changements, puis chaque écran relit les données autorisées.
- `packages/contracts` partage les schémas de validation et les capacités.
- `packages/ai` choisit l’adaptateur côté serveur.
- `tests` vérifie les contrats, la collecte, la séparation des accès, le routage et la persistance.

Les sources d’atelier, les profils réels, la base locale, les secrets et les maquettes privées restent hors du dépôt public.
