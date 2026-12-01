# Cadenza v23.0.0-rc8 DEV

## Installation
1. Conserver une copie de la rc7 et exporter les données fictives de quatuorsync par précaution.
2. Extraire le ZIP et publier son contenu à la racine du dépôt GitHub DEV, jamais sur le dépôt officiel.
3. Ouvrir https://dev.cadenzaapp.ch/app/ et vérifier la version dans Compte. Ne pas effacer le stockage local.
4. Aucun changement des règles Firebase, des services Cloudflare, des clés, du KV ou d'Infomaniak : la rc8 reprend la configuration de la rc7. Le cache PWA porte un nouveau numéro de version.

## Changements
- Accueil : semaine rapprochée du prochain rendez-vous, raccourcis compacts, action Voter explicite et suppression du raccourci agenda redondant.
- Agenda : bouton Abonnement, Aujourd'hui près du mois, points creux pour les propositions, périodes d'absence teintées, légende, filtres en panneau bas sur mobile, type d'événement en semaine, regroupement par jour en liste.
- Fiche événement globale en lecture seule (date, horaire, lieu, programme et détails concert disponibles), puis ouverture de l'événement exact dans l'ensemble. Les cartes des ensembles utilisent ce même parcours. Les conflits ouvrent une liste des événements concernés. Les liens cartographiques restent dans l'ensemble.
- Ensembles : personnalisation depuis le menu en haut de carte, raccourci vers un sondage en attente. Onglets internes nommés de manière cohérente. Réglages accessibles depuis le bouton « … » de l'en-tête (ouvre la section Réglages dans Membres). Le sélecteur d'ensemble de l'en-tête reste disponible ; le sélecteur redondant dans la fiche est masqué. Les actions historiques sont conservées.
- Sondages : cartes compactes, sélection multiple dans Plus d'options, avertissements visibles dans le vote rapide, vérification actualisée des conflits du vote groupé via une lecture mutualisée. Les votes restent volontaires.
- Formulaires : styles harmonisés, en-tête de fenêtre collant, champs plus lisibles, protection contre fermeture involontaire après modification, navigation clavier et restitution du focus améliorées.
- Compte : stockage hors connexion dans son propre sous-menu, interrupteurs de notifications, rappel collectif dans les réglages du groupe, textes d'abonnement mis à jour.
- Accueil des nouveaux membres : choix récupération / rejoindre / créer, accès au compte et retour à l'espace personnel. La récupération par code et les indices d'anciens profils restent disponibles.
- Styles : couche de finition compatible avec les anciens composants, traductions des nouveaux libellés FR/DE/EN, restauration de la position des pages principales, respect des préférences de réduction d'animations.

## Validation
- 30 tests Node locaux réussis (modèles, migration, agenda, démarrage, isolation, service calendrier simulé).
- Parcours Chromium simulé réussi : accueil, détail et accès à l'événement exact, fermeture d'un formulaire modifié (refus puis confirmation), sondages, filtres, favoris, modes d'agenda, compte, mode sombre, personnalisation d'une formation, connexion et inscription. Les services Firebase et Cloudflare sont simulés.
- Le dernier passage élargi sur toutes les tailles d'écran a dépassé le temps d'exécution ; ne pas considérer ce contrôle comme validé.
- Vérifier sur les appareils réels : parcours de migration, invitation par lien/code, récupération de profil, formulaires de sondage, vote individuel/rapide/groupé, archives, notifications, abonnements individuels/globaux, navigation, filtres, thème sombre, langues et clavier mobile.
- Le CSS n'a pas été entièrement réécrit et l'audit exhaustif de l'accessibilité, des traductions et de la sécurité reste à effectuer. Les règles Firebase sont identiques à celles de la rc6/rc7 ; aucun durcissement n'est annoncé ici. Les tests d'émulateur Firebase ne sont pas exécutés.
- En cas de régression, republier le ZIP rc7 dans GitHub DEV. Aucun changement de schéma n'est requis. Ne pas restaurer aveuglément les données.

## Production
Ne pas déployer cette archive sur cadenzaapp.ch. Elle est destinée uniquement à quatuorsync et dev.cadenzaapp.ch. La version officielle reste inchangée.
