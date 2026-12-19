# Widget iPhone et app : la voiture du jour

La voiture choisie sur l'écran d'accueil devient la voiture active de Race Control, et un choix fait dans l'app revient sur le widget. Option des Réglages, **par appareil**, absente tant que l'app n'a pas été associée (clé `twrc.drive.widget`, préfixe `twrc.drive.*` : jamais synchronisée).

## Le chemin

| Étape | Où | Ce qui se passe |
|---|---|---|
| 1 | Widget | appui sur « i20 N » ou « 308 » : `PUT /choice` |
| 2 | Relais (`tools/widget-relay`) | garde le choix du jour, le plus récent gagne |
| 3 | App, à l'ouverture, au retour au premier plan, au retour du réseau, puis toutes les 2 minutes à l'écran | `GET /state`, décision (`WidgetLink.decide`), voiture active changée par `appSetCar` |
| 4 | App | bandeau « choisie depuis le widget à HH:MM » avec « Annuler », puis `POST /ack` |
| 5 | Widget, à sa prochaine lecture | affiche que l'app a bien pris le choix |

Dans l'autre sens, `appSetCar` et un trajet programmé avec une voiture envoient le choix au relais (`PUT /choice`). Hors connexion, il part à la reprise avec son âge en secondes.

`appDay().activeCarId` reste la seule vérité de l'app. La liaison n'ajoute aucun second état de « voiture active ».

## Règles

- **Le plus récent gagne**, pour un même jour. Le relais est le seul à départager, avec sa propre horloge et l'âge annoncé du choix : un téléphone mal réglé ne fausse pas l'ordre.
- **Trajet en cours** : la voiture ne change jamais seule. L'app demande « Prendre » ou « Garder », et la question reste posée après l'arrivée.
- **Choix pour un jour à venir** : annoncé dans les Réglages, appliqué ce jour-là. **Jour passé** : jamais appliqué.
- **Choix retiré sur le widget** : la voiture précédente revient, sauf si la voiture a changé entre-temps.
- **Autre voiture choisie dans l'app** : le widget n'affiche aucune des deux.
- Les voitures de l'app associées à « i20 N » et « 308 » sont confirmées dans les Réglages. Rien n'est deviné ensuite.
- Aucune confirmation n'est envoyée sans enregistrement sûr dans l'app.

Limite : l'app se met à jour quand elle s'ouvre, pas pendant qu'elle est fermée.

## Le relais

Un Worker Cloudflare et un Durable Object avec stockage SQLite (inclus dans l'offre gratuite). Lecture et écriture sont cohérentes immédiatement, ce que le stockage KV ne garantit pas.

Données gardées : la voiture (`i20n`, `308` ou `none`), le jour, l'heure du choix, le côté qui l'a fait, un numéro et l'heure de confirmation. Rien d'autre. Un choix est effacé deux jours après son jour, une liaison sans échange au bout de 120 jours. Aucun journal (`observability` désactivée, aucun `console`). Comme pour toute requête, Cloudflare voit l'adresse réseau de l'iPhone. Le relais ne l'enregistre pas : il en garde une empreinte en mémoire pendant 10 minutes, seulement lors d'une association.

### Association

1. Le widget demande un code (`POST /pair`) et affiche 8 chiffres, valables 10 minutes.
2. Le code est saisi une fois dans Réglages → « Widget iPhone · voiture du jour » (`POST /link`).
3. Chaque côté reçoit son propre identifiant de 256 bits tiré au hasard. Le relais n'en garde que l'empreinte SHA-256. Le code s'éteint dès le premier échange de l'app.

L'adresse du relais est publique, comme ce dépôt : connaître l'adresse ne permet ni de lire ni d'écrire un choix.

| Menace | Réponse |
|---|---|
| Un inconnu écrit une fausse voiture | identifiant de 256 bits obligatoire, en en-tête, jamais dans une adresse |
| Codes essayés au hasard | 10 refus par adresse et 150 au total par tranche de 10 minutes, pour 100 millions de codes valables 10 minutes |
| Autre site web qui appelle le relais | seule l'origine de l'app est acceptée (`APP_ORIGINS`) |
| Réponse du relais piégée | liste fermée de champs, refus de la réponse entière, voiture inchangée |
| Vol du stockage du relais | empreintes seulement, aucun identifiant utilisable |
| Envoi en masse | 256 octets au plus, 200 liaisons au plus, quotas de l'offre gratuite |

## Mise en service (une seule fois)

Sans la variable `RC_WIDGET_RELAY`, l'app ne montre aucun réglage nouveau, n'ajoute aucune origine à sa CSP et n'envoie rien.

1. Cloudflare → Workers et Pages → Créer → importer ce dépôt, dossier racine `tools/widget-relay`, nom `race-control-widget-relay`, branche `main`.
2. Ouvrir `https://race-control-widget-relay.<compte>.workers.dev/` : la réponse attendue est `{"ok":true,…}`.
3. GitHub → Settings → Secrets and variables → Actions → **Variables** → `RC_WIDGET_RELAY` = cette adresse, « / » final compris.
4. GitHub → Actions → relancer le dernier run de `cloudflare.yml` (il relit la variable) : le réglage « Widget iPhone · voiture du jour » apparaît dans l'app.
5. Widget : « Relier », puis code à saisir dans l'app.

Retour en arrière : supprimer la variable et republier. La voiture active et les réglages ne changent pas.

## Tests

- `tests/test_widget_relay.js` : vrai code du Worker, stockage simulé.
- `tests/test_widget_link.js` : vrai code de liaison de l'app face au vrai code du relais, pannes comprises, 400 journées tirées au sort.
- `tests/e2e167-widget-voiture.js` : vraie app construite avec un relais fictif (Chromium : PC, WebKit : iPhone), données fictives.
- `tests/test_origin_build.js` : sans variable, rien ne change.

À vérifier en conditions réelles après déploiement : association et choix depuis un iPhone, délai de mise à jour du widget décidé par iOS.
