# Cadenza v23.0.0-rc9 DEV

## Installation
- Sauvegarder les données de test par précaution.
- Remplacer les fichiers du dépôt GitHub DEV par le contenu de l'archive, à la racine.
- Ne modifier ni Firebase (quatuorsync), ni Cloudflare, ni Infomaniak. Le fichier database.rules.json est inchangé.
- Ouvrir https://dev.cadenzaapp.ch/app/ ; contrôler la version dans Compte. Le cache du service worker porte désormais le numéro rc9. Ne pas effacer les données locales.

## Interface
- Agenda d'ensemble : compteurs et raccourci Sondages redondants retirés ; filtres réunis dans une liste ; événements repliés par défaut. Toute la ligne ouvre les détails. Les informations de programme, de concert, les notes, les liens cartographiques et les actions historiques sont conservés. Itinéraire déplie Plans et Google Maps. L'abonnement individuel se trouve dans les réglages de l'ensemble accessibles par « … ».
- Sondages : synthèse compacte avec vote rapide, réponses attendues en premier ; comparaison, archives, vote groupé et actions avancées conservés.
- Membres : invitation directe, gestion collective repliable et menu unique par membre ; état des alertes et actions de gestion accessibles dans ce menu, nombre d'absences affiché lorsqu'il est non nul. Les droits et traitements existants ne changent pas.
- Les quatre écrans personnels, les services et la structure des données sont conservés.

## Validation
30 tests Node locaux réussis (22 applicatifs + 8 calendrier). Parcours Chromium avec Firebase simulé : détails repliés, ouverture/fermeture, itinéraire, filtre, fenêtre abonnement, accès au vote rapide/comparaison/archives, gestion des membres, absence de débordement horizontal à 320, 390, 768 et 1440 px sur les trois onglets internes. Aucune erreur JavaScript détectée pendant ce parcours. Syntaxe des modules à contrôler avec Node ; le fichier database.rules.json est inchangé par rapport à rc8 et rc6.

À valider sur appareils réels : Safari/iPhone et Android, vote réel, enregistrement/modification d'événement, invitation réelle, abonnement calendrier, notifications. Aucun audit de sécurité supplémentaire dans cette version. Aucun accès ou changement de production.

Retour arrière DEV : republier l'archive rc8 si nécessaire ; aucun changement de schéma ou de règles à rétablir.
