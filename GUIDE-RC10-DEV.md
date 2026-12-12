# Cadenza v23.0.0-rc10-DEV

Cette version reprend le projet RC9 fourni. Elle conserve le domaine de développement, le projet Firebase `quatuorsync`, les règles de données, les services de calendrier et de notifications et les clés de stockage local. Le passage de la RC9 à la RC10 ne requiert aucune migration.

## Essayer la nouvelle interface

1. Dans **Accueil**, ouvrir la prochaine répétition. Le bouton **Ouvrir dans l’ensemble** affiche le même événement dans son agenda.
2. Dans **À vous de répondre**, choisir **Voter** pour accéder au créneau concerné. Dans l’ensemble, **Vote rapide** permet de traiter les autres propositions.
3. Sur téléphone, toucher un jour de **Cette semaine**. Sur ordinateur, faire défiler les mois et choisir **Mon agenda**. La vue reprend le mois affiché.
4. Utiliser **Créer** pour planifier un événement, proposer des dates, déclarer une absence ou rejoindre un ensemble. Le sélecteur indique l’ensemble concerné. Sans ensemble, les actions personnelles restent disponibles.
5. Dans **Ensembles**, épingler un groupe et choisir sa couleur. Dans **Compte**, essayer les thèmes clair, sombre et automatique, puis les langues française, allemande et anglaise.

La navigation principale reste en bas de l’écran sur téléphone et en haut sur ordinateur. Les actions de l’ensemble restent regroupées sous son nom. Les animations suivent le réglage de réduction des mouvements de l’appareil.

## Utiliser les sources DEV

L’archive contient les fichiers du site directement à la racine. Pour une mise à jour depuis la RC9, conserver la version précédente, puis placer le contenu dans le dossier publié du **dépôt DEV**. Garder la structure `app/`, `assets/`, `js/`, `site/`, `icons/`, `en/`, `de/`, ainsi que `CNAME` et `.nojekyll`. Aucun outil de compilation n’est nécessaire.

Pour un essai local, à la racine extraite, exécuter `python3 -m http.server 8000 --bind 127.0.0.1`. Ouvrir [la page de présentation](http://127.0.0.1:8000/) ou [l’application](http://127.0.0.1:8000/app/). Utiliser un compte de test. Les sources de cette archive contactent les services DEV et les modifications y sont réelles. La démo privée avec des ensembles fictifs est séparée de cette archive.

Après une éventuelle publication sur [Cadenza DEV](https://dev.cadenzaapp.ch/app/), vérifier la version en bas de **Compte**. Si une ancienne version est encore visible, fermer les fenêtres de l’application, puis rouvrir la page. Le cache du service worker porte la version RC10. Conserver les données locales.

## Repères pour les modifications

| Partie | Fichiers principaux |
| --- | --- |
| Structure, thèmes et mises en page | `app/index.html`, `styles.css` |
| Accueil, mini-calendrier et menu Créer | `js/workspace.js`, `js/accounts.js` |
| Agenda, votes et ensembles | `js/agenda.js`, `js/polls.js`, `js/ensemble.js` |
| Fenêtres, gestion et textes | `js/ui.js`, `js/admin.js`, `js/translations.js` |
| Pages de présentation | `index.html`, `en/index.html`, `de/index.html`, `site/site.css` |
| Polices et illustration | `assets/`, avec les licences OFL de DM Sans et Fraunces |
| Installation et mode hors connexion | `icons/`, `manifest.dev.*.json`, `sw.js`, `offline.html`, `js/offline-page.js` |

## Contrôles et limites

- **39 tests automatisés réussis** avec Node.js, y compris les dates locales, les conflits, les sondages, les brouillons d’absence, le démarrage, l’isolation DEV, les calendriers simulés et les ressources du cache. Pour les rejouer, exécuter `npm test` dans `tests/`.
- Contrôle des dépendances JavaScript, des références d’interface, des fichiers JSON et des ressources locales. Vérification de plusieurs écrans avec des données fictives, notamment à 320, 390 et 1 200 pixels, en clair et en sombre. Ces contrôles reposent sur des rendus de navigateur.
- Les deux scénarios Playwright n’ont pas démarré faute de navigateur dans l’environnement de préparation. Ils sont disponibles dans `tests/browser_smoke.py` et `tests/browser_rc9.py`. Ils utilisent Playwright pour Python et Chromium. La variable `CADENZA_CHROMIUM` permet d’indiquer le navigateur installé.
- Les règles de données sont inchangées. Les tests avec émulateur Firebase restent distincts des 39 tests ci-dessus et n’ont pas été exécutés.

Avant toute diffusion, vérifier sur iPhone et Android l’installation depuis le navigateur, la reprise après fermeture, les saisies de date et d’heure avec le clavier ouvert, les invitations, les votes simultanés entre deux comptes DEV, les notifications et les abonnements calendrier. Pour le mode hors connexion, activer la copie sur un appareil de test, actualiser l’agenda, couper la connexion puis vérifier la lecture et l’effacement de la copie.

Seule la démo isolée a été mise à disposition. Aucune publication n’a eu lieu sur le domaine DEV ou en production.
