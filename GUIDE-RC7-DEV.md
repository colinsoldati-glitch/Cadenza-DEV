# Cadenza v23.0.0-rc7 DEV

## Installation (uniquement GitHub DEV)
- Faire une sauvegarde de la base de test `quatuorsync` par précaution.
- Remplacer les fichiers du dépôt GitHub DEV par le contenu du ZIP, directement à la racine publiée. Conserver le domaine `dev.cadenzaapp.ch`.
- Attendre le déploiement GitHub Pages, rouvrir https://dev.cadenzaapp.ch/app/ et vérifier dans Compte la version v23.0.0-rc7-DEV. Actualiser si nécessaire. Ne pas effacer les données locales ni la base Firebase.
- Les règles Firebase sont identiques, octet pour octet, à celles de la rc6. Ne rien modifier dans Firebase, Cloudflare Calendar, Cloudflare Notifications, Google Cloud IAM ni Infomaniak. Ne pas toucher à la production.

## Changements
- Compte : disposition conservée.
- Ensembles : bloc « Prochain rendez-vous » avec type d'événement, date complète, horaires, lieu, repère de couleur et accès à l'agenda de l'ensemble. État des votes distinct. Le type de formation est affiché avec le nom du groupe.
- Agenda : navigation Événements / Indisponibilités soulignée, choix Mois / Semaine / Liste compact, action Synchroniser discrète. Filtres regroupés dans un panneau avec liste verticale, couleurs, sélection/désélection de tous les groupes, compteur et option dates proposées. Sur petits écrans, la semaine s'affiche sur une ligne par jour pour éviter les textes illisibles. Plans et Maps sont retirés de l'accueil et de l'agenda global, mais conservés dans les détails des événements de chaque ensemble.
- Accueil : titre en double supprimé, horaires séparés du type d'événement, lieu visible dans les sondages et raccourcis plus discrets.
- Connexion : identité visuelle harmonisée, écran de création de compte distinct (mêmes champs, minimum de 8 caractères), affichage facultatif du mot de passe, lien de réinitialisation, état occupé des boutons, vérification e-mail. L'écran de lancement rc6 est conservé.
- Types d'ensembles : option Autre formation… à la création et à la modification, champ texte de 80 caractères maximum côté interface. Les choix prédéfinis restent disponibles. Le texte est enregistré dans le champ `formation` existant, sans migration de données. Les libellés fixes sont traduits en français, allemand et anglais ; le type libre reste tel que saisi. Un nom de type personnalisé est collectif, à la différence des couleurs et icônes personnelles.

## Validation
30 tests Node (modèle, planification, isolation DEV, démarrage et calendrier simulé) et syntaxe des modules JavaScript ; aucun identifiant HTML dupliqué. Le parcours Chromium simule Firebase et les services externes : navigation, filtres, favoris, modes d'affichage, sous-pages de compte, création puis modification d'une formation libre, connexion/inscription (interface), demande de réinitialisation simulée et visibilité du mot de passe. Il ne valide pas les échanges réels, l'envoi de mails, les règles Firebase côté serveur, Safari/iOS ni la livraison FCM. La validation de sécurité globale avant production reste à faire.

## Tests sur ton DEV
1. Vérifier l'accueil et les cartes d'ensembles, en particulier une date longue, un concert et un ensemble sans prochain événement.
2. Agenda : tester les trois vues, filtres multiples, tout sélectionner/désélectionner, dates proposées, absence depuis une date, synchronisation globale ; vérifier les liens Plans/Maps dans le détail d'un événement d'ensemble.
3. Créer un ensemble avec un type libre, le modifier, revenir à une formation prédéfinie et vérifier le résultat après reconnexion. Tester FR/DE/EN et thèmes clair/sombre.
4. Utiliser un compte de test pour l'inscription, la vérification e-mail, la connexion, le mot de passe oublié et l'ouverture sans flash de connexion. Tester aussi les anciennes fonctionnalités de calendrier et notifications.
5. En cas de retour arrière, republier le ZIP rc6 sur le DEV uniquement. Les règles et services n'ont pas changé. Ne pas restaurer aveuglément la base ou effacer les comptes.
