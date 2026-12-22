# Préparer un atelier

Maquette interactive autonome du déroulé. Elle utilise les dépendances de l’application, sans connexion au serveur, aux données d’atelier, au microphone ni à une API externe.

Depuis le répertoire `application`, après installation des dépendances du projet, exécuter `node prototypes/deroule/build.mjs`. Ouvrir le fichier généré `../Telechargements/Ideosphere-Deroule.html` dans un navigateur. Les polices et leurs licences sont intégrées.

Le navigateur conserve un seul brouillon et un seul modèle, selon ses règles de stockage local. Les versions ouvertes directement depuis le disque et via un serveur local ont des espaces de stockage distincts. Le menu **Préparer l’atelier** permet de repartir de l’exemple, de créer un déroulé vierge et d’exporter les réglages au format JSON. La simulation illustre la navigation et les modalités de contribution, sans créer de session.
