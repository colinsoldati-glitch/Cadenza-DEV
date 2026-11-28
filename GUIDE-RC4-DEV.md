# Cadenza v23.0.0-rc4 DEV — espace personnel

## Installation (uniquement DEV)
1. Exporter `quatuorsync` en JSON avant les tests de suppression. Conserver les règles précédentes (rc3).
2. Sur Realtime Database → Règles, publier `database.rules.json` de cette archive, dans `quatuorsync` uniquement. La différence concerne la suppression volontaire du compte et de ses propres absences répliquées, ainsi que le verrouillage définitif des profils concernés. Les anciennes règles ne permettent pas cette opération.
3. Remplacer les fichiers dans le dépôt GitHub DEV. Garder CNAME = dev.cadenzaapp.ch. Ne pas effacer localStorage, ne pas réinitialiser Firebase.
4. Après déploiement, recharger l'application; version affichée dans Compte : v23.0.0-rc4-DEV. Le cache du service worker a changé de version.
5. Aucun changement Cloudflare, DNS, VAPID, IAM, KV ou URL de service n'est nécessaire pour ce cycle de design DEV. Les deux services restent ceux de la rc3. Ne pas publier en production.

## Nouveautés
- Accueil et Compte : deux onglets persistants, accessibles après connexion. Les sous-onglets Agenda, Disponibilités et Ensemble sont sous l'en-tête une fois un groupe ouvert.
- Sélecteur des ensembles dans l'en-tête. La création/reprise de profil reste accessible. Un rappel de migration apparaît sur Accueil si des profils locaux restent à récupérer.
- Accueil : prénom (Firebase Auth displayName), compteurs, cartes d'ensemble, votes manquants avec accès direct au détail du créneau, agenda global chronologique, couleurs distinctes. Actualisation par écoute Firebase avec regroupement des rendus; arrêt des abonnements quand on ouvre un groupe.
- Compte : prénom, adresse e-mail, changement de mot de passe après réauthentification, changement d'e-mail via confirmation envoyée à la nouvelle adresse, langue, absences futures/passées, notifications par groupe (et rappel collectif), guide d'installation, aide et déconnexion. Le prénom d'affichage ne renomme pas les profils historiques des groupes.
- Les anciennes vues et actions de groupe, votes, archives, événements, invitations et calendrier restent en place. Les notifications conservent le modèle rc3 (un jeton FCM par profil).

## Suppression de compte : tester sur un compte jetable exclusivement
La réauthentification par mot de passe et une confirmation explicite sont nécessaires dans l'interface. Les données privées (accounts), les absences des profils liés et les préférences/jetons push sont effacés dans une écriture multipath. Les profils, événements, sondages et votes collectifs ne sont pas supprimés. Les propriétaires liés sont remplacés par le marqueur __deleted__, non récupérable; si la personne était responsable d'un ensemble, la gestion redevient partagée. Les profils restent dans la liste de musiciens: ils ne sont pas automatiquement retirés des nouveaux sondages. Il faudra définir une politique d'archivage des anciens membres avant la production. Le compte Firebase Auth est ensuite supprimé. RTDB et Auth ne constituent pas une transaction unique; si la suppression Auth échoue après la purge RTDB, le message invite à réessayer. Les liens ICS v23 (uid) sont invalidés par l'absence de membership; les liens ICS hérités sans uid peuvent encore fonctionner et nécessitent une adaptation du service calendrier avant production. Les données collaboratives et historiques (notamment anciens commentaires/retours) ne sont pas anonymisées. Les propriétaires orphelins d'anciens profils non présents dans les memberships ne sont pas parcourus. Cette fonctionnalité est à valider en DEV, pas une procédure de droit à l'effacement intégral prête pour production.

## Tests proposés
- Accueil sur connexion sans invitation; reprise d'un ancien profil, puis vérification du lien dans le sélecteur.
- Trois groupes aux couleurs distinctes; agenda chronologique; accès à un sondage précis et vote; compteur mis à jour en revenant à Accueil.
- Mise à jour de nom, reconnexion sur un autre appareil; changement de langue; mot de passe actuel erroné puis correct; changement e-mail et confirmation avec une adresse accessible.
- Absence nouvelle, suppression, synchronisation dans tous les ensembles, conservation des dates et motifs historiques.
- Activation/désactivation et test de notification depuis Compte; notification en arrière-plan et au premier plan (Accueil/Compte).
- Accès aux trois vues de groupe, invitation, calendrier ICS, vote rapide, archive, gestion des membres, réglages, bouton retour Accueil.
- Test de suppression avec un compte fictif isolé: refus du mauvais mot de passe, suppression confirmée, compte absent d'Authentication, données accounts effacées, absences et jetons retirés, votes collectifs conservés, profils verrouillés, manager libéré. Ne pas tester avec son compte principal.
- Vérifier le rendu sur iPhone/Android et ordinateur, clavier, menus, grands noms, langues, zoom, défilement.

## Vérifications locales et limites
12 tests Node de modèle/isolation réussis (8 historiques, 4 nouveaux). Vérification syntaxique JS et JSON, structure HTML (IDs uniques, navigation) réussie. Les nouveaux cas de règles sont inclus dans tests/rules.test.mjs mais l'émulateur Firebase n'était pas disponible. Le navigateur automatisé a refusé le chargement des pages (ERR_BLOCKED_BY_ADMINISTRATOR); aucun test visuel ni Auth/RTDB/FCM réel n'a été exécuté ici. L'audit global des règles, le stockage confidentiel multi-appareils des jetons et la gestion stricte des doublons de notifications restent des chantiers distincts. Aucune production modifiée.
