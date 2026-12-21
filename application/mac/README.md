# Idéosphère sur Mac

## Avant la séance

Ouvrir **Idéosphère** depuis le Bureau ou Applications. Sa fenêtre embarque l’interface et le serveur Node 24, y compris les polices. La projection démarre sur **Ateliers**. Cliquer sur **Sur ce Mac** pour contrôler les modèles, le Wi-Fi et la sauvegarde. **Vérifier à nouveau** relance le diagnostic et essaie de redémarrer Ollama si nécessaire.

Le serveur écoute sur 127.0.0.1, port 4317, en HTTPS. La fenêtre valide le certificat local avec une autorité dédiée à cette adresse, sans modifier le trousseau du Mac. Utiliser cette fenêtre pour animer la séance. Un navigateur externe ne connaît pas cette autorité. La fenêtre de test d’un participant s’ouvre depuis l’atelier. Quitter avec ⌘Q coupe les invitations. Fermer uniquement la fenêtre laisse le serveur accessible dans le Dock.

L’application requiert Ollama et les deux modèles locaux déjà téléchargés. Le contrôle lance une demande fictive sur chaque modèle de Collect et de réécriture configuré dans Ollama. Aucune API distante n’est testée au démarrage. La base conserve les contributions même si le calcul d’un mot-clé doit être réessayé. Le Mac doit rester éveillé et alimenté.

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
