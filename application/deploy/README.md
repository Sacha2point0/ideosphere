# Premier déploiement sur un KVM 2

Cette configuration vise un VPS **dédié** avec Ubuntu 24.04, Docker Engine, le module Docker Compose et OpenSSL. Elle démarre une base PostgreSQL vide. Conserver les ateliers du Mac séparément. N’envoyer que les fichiers versionnés de l’application. Exclure les dossiers de données, les sauvegardes, les clés et les fichiers d’environnement du poste.

## Installation privée

Dans le dossier `application` de la version à déployer, sur le VPS, lancer la commande suivante avec un compte habilité à utiliser Docker.

```bash
bash deploy/install.sh
```

Le script crée au premier lancement un secret PostgreSQL dans `.env.kvm` avec des droits privés. Conserver ce fichier hors du dépôt, ne pas l’écraser entre deux installations. L’installation construit l’application et Whisper.cpp, récupère les deux modèles Qwen et vérifie les services sur des exemples fictifs. Laisser plusieurs gigaoctets disponibles. Les ports 4317, 4318, 5432, 8080 et 11434 ne doivent jamais être publiés sur Internet.

- L’application et PostgreSQL ont chacun leur volume ou leur image propre. Le volume `pgdata` conserve les ateliers.
- Ollama et Whisper partagent la boucle locale du conteneur applicatif. Ollama utilise les modèles Linux [Qwen 3.5 4B](https://ollama.com/library/qwen3.5:4b) et [Qwen3 Embedding 0.6B](https://ollama.com/library/qwen3-embedding:0.6b) et limite ses chargements à un modèle simultané. Les échanges entre les deux peuvent provoquer un délai.
- [Whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6) utilise le modèle multilingue base, avec le français et FFmpeg. Le serveur interne écoute sur le port 8080. Le contrôle initial vérifie sa disponibilité. Il reste à mesurer la transcription sur de véritables enregistrements autorisés et à raccorder la collecte audio longue.
- Les réglages du KVM s’appliquent à une base vierge. Une mise à jour conserve les réglages existants.

Depuis le Mac, ouvrir un tunnel avec le nom du compte et l’adresse du serveur vérifiée, puis consulter [la console privée](http://127.0.0.1:14317/). Le port local 14317 permet de laisser ouvert le serveur de développement.

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:14317:127.0.0.1:4317 utilisateur@serveur
```

## Activer les invitations HTTPS

Prévoir un sous-domaine dédié dont le DNS pointe sur le VPS. Vérifier la disponibilité des ports web 80 et 443 et l’absence de conflit avec un autre proxy. Seul le service participant est accessible à Caddy sur le port 4318. La console utilise le port privé 4317. Remplacer le nom d’exemple et conserver le même nom lors des mises à jour.

```bash
PARTICIPANT_HOST=participer.example.org bash deploy/install.sh
```

Ouvrir une collecte et activer l’invitation. Vérifier sur un téléphone en 4G le certificat HTTPS, la réception des idées et l’arrêt du partage. Tester uniquement avec des données fictives. Le QR code donne accès à son détenteur pendant le partage. L’arrêt ou le redémarrage du serveur coupe ce partage. Sans partage actif, une page d’accès fermé est attendue. Ne pas publier la console d’animation.

## Avant un atelier réel

Sur le serveur, examiner la santé, la mémoire et le temps de traitement. Vérifier séparément le délai de plusieurs groupes simultanés. Prévoir une sauvegarde externe chiffrée, une restauration d’essai sur une autre base, des règles de conservation et une protection contre les abus avant toute utilisation réelle. Un volume persistant seul ne protège pas de la perte du VPS.

```bash
docker compose --env-file .env.kvm -f compose.yaml -f deploy/compose.kvm.yaml --profile https ps
docker stats --no-stream
```
