# Cadenza v23.0.0-rc10-DEV

Pour la refonte de l’interface et la mise à jour depuis la RC9, lire le [guide RC10](GUIDE-RC10-DEV.md). La configuration des services et les règles de données restent inchangées.

Les consignes qui suivent sont conservées comme historique des versions précédentes.

---

# Cadenza DEV — protocole de test

Site : https://dev.cadenzaapp.ch/app/ — Firebase : `quatuorsync`.
Ces fichiers sont réservés au dépôt GitHub DEV. Ne jamais les publier sur le dépôt officiel. Aucun identifiant Firebase de production ne subsiste dans le code JavaScript. Les services calendrier et notifications utilisent exclusivement les endpoints DEV. Analytics reste désactivé. Le téléchargement ICS local reste disponible.

## Préparation (une seule fois)
1. Dans GitHub, vérifier le dépôt DEV, Settings > Pages, domaine dev.cadenzaapp.ch, Enforce HTTPS. Publier depuis la branche et le dossier configurés. Les fichiers index.html, CNAME, .nojekyll, app/ et js/ doivent être à la racine du dossier publié. Le ZIP contient directement ces fichiers (pas de dossier intermédiaire). Si l'interface d'envoi n'affiche pas .nojekyll, créer ce fichier vide manuellement sur GitHub.
2. Dans Firebase console, vérifier l'identifiant projet **quatuorsync** et l'URL RTDB `https://quatuorsync-default-rtdb.firebaseio.com`. Activer la base si nécessaire.
3. Authentication > Sign-in method : activer Email/Password. Authentication > Settings > Authorized domains : ajouter dev.cadenzaapp.ch. Utiliser une adresse e-mail de test que tu peux consulter, pas un mot de passe réel réutilisé.

## Phase 1 — v22.1.4 DEV
- Dans la console **quatuorsync** uniquement, Realtime Database > Règles, copier `database.rules.json` de la v22 et publier. Ces règles historiques permettent des lectures et écritures sans connexion : uniquement données fictives, pendant un test supervisé. Ne jamais importer de données de production. Le domaine DEV est public, le noindex n'est pas un contrôle d'accès.
- Publier les fichiers de la v22 dans le dépôt DEV et ouvrir https://dev.cadenzaapp.ch/app/. Créer au moins deux ensembles, avec un profil à récupérer dans chacun; créer votes, événements et absences (dont une période identique et une période différente). Noter les codes des ensembles et les IDs des profils; exporter la base de test JSON avant la mise à jour.
- Ne pas effacer les données du navigateur, ne pas changer d'adresse, ne pas utiliser un autre profil navigateur pour la première récupération. Si la phase 2 est reportée, publier les règles `database.rules.maintenance.json` pour verrouiller la base; les données restent intactes.

## Phase 2 — v23.0.0-rc1 DEV
- Fermer les autres onglets v22. Dans **quatuorsync** seulement, publier `database.rules.json` de la v23 (pas celui de la v22), puis remplacer les fichiers du dépôt DEV par ceux de la v23. Ne pas importer ni effacer la base de test. Ne jamais republier les anciennes règles après création de comptes, sauf restauration supervisée de la base de test.
- Ouvrir la même URL dans le même navigateur, actualiser jusqu'à voir v23.0.0-rc1-DEV. Si un ancien service worker reste actif, désinscrire le service worker et supprimer uniquement Cache Storage (ne pas effacer Local Storage). Créer et vérifier le compte, rattacher les profils proposés, vérifier les votes, événements, archives et les absences fusionnées; tester ensuite la connexion avec le même compte dans un autre navigateur et vérifier qu'un autre compte ne peut pas revendiquer un profil déjà lié.
- Si nécessaire, ajouter via la console Firebase admin_users/<UID> = true (booléen), et admin_config/secret_pin = un PIN de test (chaîne). Ne jamais mettre le PIN dans GitHub.
- Exporter la base après migration, comparer avec l'export avant (les profils, votes, sondages, événements et archives doivent rester présents). Si une erreur apparaît, noter le message et conserver les données de test. Ne rien modifier sur le Firebase officiel.

## Contrôles locaux
`node --test tests/dev-isolation.test.mjs` teste le bloc d'initialisation avec des doublures, pas le réseau réel. Les deux versions passent 3 tests d'isolation chacune. La v23 passe en plus les 5 tests du modèle d'absences (`node --test tests/model.test.mjs`). Les règles Firebase réelles, la délivrabilité des e-mails, le navigateur et la migration complète restent à valider sur quatuorsync. La v23 n'est pas validée pour la production.

## RC3
Le bouton de test utilise FCM. Le Worker DEV doit être configuré (voir son guide). Les règles Firebase restent celles de la RC2. Un seul token par profil est conservé, comme dans la version historique.

## RC4 — interface personnelle
Le guide `GUIDE-RC4-DEV.md` remplace les instructions d'installation des versions précédentes pour cette RC. Publier les nouvelles règles uniquement dans quatuorsync; ne modifier aucun service Cloudflare. La suppression définitive est à tester uniquement avec un compte jetable. Voir les limites dans le guide.

## RC5
Voir GUIDE-RC5-DEV.md pour les instructions actuelles. Le déploiement du calendrier DEV est nécessaire pour le nouvel abonnement global. Les règles rc5 ajoutent uniquement les couleurs personnelles à celles de rc4.

## RC6 DEV
Consultez GUIDE-RC6-DEV.md pour les modifications et la procédure actuelle.

## RC7 DEV
Consultez GUIDE-RC7-DEV.md. Seul GitHub DEV doit être actualisé depuis la rc6 ; règles Firebase et services Cloudflare inchangés.
