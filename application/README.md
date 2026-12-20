# Idéosphère · Réglages client

Ce premier lot prépare un atelier en choisissant la charte du client et les traitements d’intelligence artificielle autorisés. La projection et le mobile sont des aperçus interactifs sur des exemples fictifs. L’atelier collaboratif en temps réel, l’authentification, les traitements métier et la captation audio appartiennent aux lots suivants.

## Démarrer sur le poste local

Depuis le dossier `application`, avec Node.js 24 et npm, exécuter les commandes suivantes.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm start
```

Ouvrir [les réglages](http://127.0.0.1:4317). La première exécution crée un profil Idéosphère et une base [PGlite](https://pglite.dev/docs/) dans `.data`. Un seul processus doit ouvrir cette base. Avec `DATABASE_URL`, l’application utilise PostgreSQL via le même schéma. Les tests emploient des bases temporaires et des fournisseurs simulés, sans dépense d’IA.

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

Pour un essai, choisir le fournisseur et l’identifiant du modèle, puis **Ajouter une clé** ou **Clés d’API**. Les clés temporaires sont isolées par client et fournisseur. Elles restent en mémoire dans le processus serveur jusqu’à leur retrait ou au redémarrage. Elles ne sont ni renvoyées au navigateur ni enregistrées dans la base. L’ajout et le retrait s’appliquent immédiatement, sans appel au fournisseur. Enregistrer les réglages, puis utiliser **Tester** pour vérifier la connexion. Seuls les services compatibles avec la tâche apparaissent.

Pour un accès permanent partagé par les profils autorisés, définir une clé sur le serveur. Elle ne peut pas être remplacée depuis l’interface. Les adresses de destination sont définies uniquement côté serveur. Copier `.env.example` dans `.env` et compléter uniquement les valeurs utiles. Relancer le serveur après une modification. Ne jamais intégrer les clés aux profils, aux noms de modèles ni au code du navigateur.

| Fournisseur | Configuration serveur | Opérations proposées |
| --- | --- | --- |
| [Ollama](https://docs.ollama.com/openai) | `OLLAMA_BASE_URL` sur la boucle locale, par défaut `http://127.0.0.1:11434/v1` | Texte et vecteurs |
| Autre service local | `LOCAL_AI_BASE_URL` et éventuellement `LOCAL_AI_KEY` | Texte, vecteurs et transcription selon le service |
| OpenAI | `OPENAI_API_KEY` | Texte, vecteurs et transcription |
| [Mistral](https://docs.mistral.ai/api/endpoint/chat) | `MISTRAL_API_KEY` | Texte et vecteurs |
| [Kimi (Moonshot)](https://platform.kimi.ai/docs/get-your-api-key) | `MOONSHOT_API_KEY` | Texte |
| Autre API compatible OpenAI | `CUSTOM_AI_BASE_URL` en HTTPS et clé temporaire ou `CUSTOM_AI_KEY` | Texte, vecteurs et transcription selon le service |

Utiliser l’identifiant exact d’un modèle disponible sur le service choisi. Le routeur cible les chemins `chat/completions`, `embeddings` et `audio/transcriptions`. L’adaptateur vérifie la forme des réponses. L’extraction de pops, leur provenance et les autres sorties métier restent à intégrer. Le bouton **Tester** vérifie la réponse d’un modèle texte ou vectoriel sur une phrase fictive fixée côté serveur. Un essai externe demande confirmation et peut être facturé. Le contrôle audio actuel emploie une doublure dans la suite de tests.

L’application interdit la redirection et le remplacement automatique d’un fournisseur. Le mode local limite les destinations directes à la boucle locale du serveur. L’opérateur doit également désactiver le relais cloud dans le service d’inférence et vérifier les modèles installés. Dans Docker, la boucle locale appartient au conteneur. Un moteur sur un autre ordinateur nécessite une liaison privée terminée dans ce contexte. Aucun modèle n’est installé avec l’application.

## Cible Hostinger KVM 2

Le fichier `compose.yaml` prépare un service applicatif et une base PostgreSQL persistante. Pour un essai privé, renseigner dans `.env` une valeur `POSTGRES_PASSWORD` aléatoire, longue et alphanumérique, compatible avec une URL. Vérifier la configuration avec `docker compose config --quiet`, puis démarrer avec `docker compose up --build -d`. La base ne publie aucun port. L’interface d’administration reste liée à la boucle locale de l’hôte. Un tunnel SSH permet d’y accéder depuis le poste du facilitateur.

Cette console s’adresse à un opérateur local de confiance. Elle n’a pas encore de gestion de comptes. Avant une ouverture en ligne, intégrer l’authentification et les autorisations par client, HTTPS, les sauvegardes hors serveur et un test de restauration. Le volume de données seul ne constitue pas une sauvegarde. Tester la charge avant d’envisager une montée en gamme. L’inférence lourde est dimensionnée séparément du VPS.

## Organisation

- `apps/web` contient l’interface React et l’aperçu.
- `apps/api` expose les profils et le test de connexion via NestJS.
- `packages/contracts` partage les schémas de validation et les capacités.
- `packages/ai` choisit l’adaptateur côté serveur.
- `tests` vérifie les contrats, l’API, le routage et la persistance.

Les sources d’atelier, les profils réels, la base locale, les secrets et les maquettes privées restent hors du dépôt public.
