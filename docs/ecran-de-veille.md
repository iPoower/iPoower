# Écran de veille météo (onglet « Veille »)

Mis en place le 08/12/2026. L'onglet « Veille » remplace la retransmission Live. Il garde l'identifiant de vue `live`, le
raccourci clavier 4 et l'adresse `?vue=live`.

## But

Laisser un PC allumé sur la météo de l'endroit où il se trouve, avec une page qui se met à jour toute seule. Il n'y a rien à
toucher.

## Ce qui est affiché

- **Lieu.** La position de ce PC (« Ma position » de l'app) dès qu'elle est connue et qu'aucun lieu n'est confirmé. Sinon, le
  lieu choisi dans Météo, avec un bouton « Utiliser la position de ce PC ». L'autorisation de localisation n'est demandée qu'à
  ce clic.
- **Fraîcheur.** L'heure de la dernière réception et la prochaine échéance (« Mis à jour à 06:22 · prochaine vers 06:27 »).
  L'anneau devient ambre si les données sont en cache, hors ligne ou trop anciennes.
- **Horloge-pluie (Veille 2.0, 09/12/2026).** L'heure au centre d'un anneau qui représente les 2 prochaines heures de pluie :
  8 arcs de 15 minutes, la résolution réelle du nowcast. Couleur et épaisseur suivent l'intensité ; la neige est blanche. Un
  trait marque « maintenant » et un point marque l'heure du prochain départ quand elle tombe dans la fenêtre.
- **En une phrase.** Le conseil tiré du nowcast d'abord (« Pour rester au sec, pars avant 07:30 », « elle cesse vers 08:15 si
  tu peux attendre », « Sec à ton départ »), puis le niveau du trajet (`tripRisk`) et la règle gel si elle alerte. Aucun conseil
  si le départ est hors des 2 h couvertes ou si la donnée du quart d'heure manque.
- **Conditions actuelles.** Ciel, température, ressenti, vent, humidité et visibilité. La température est exactement celle de
  Météo, car le snapshot `WeatherWatch` est le même que celui de la Station.
- **Grille de départ.** Cinq feux : un de plus toutes les 10 minutes dans les 50 dernières minutes avant le départ, tous
  allumés une fois en route. La couleur et le verdict sont le niveau `tripRisk` ; viennent ensuite le motif, l'état de chaussée
  `tripRoadState` et la préparation (`tripPrepTips`, par exemple le dégivrage). Aucun lieu ni itinéraire n'est affiché.
  **Prévision du trajet** (09/12/2026) : la météo horaire au passage du premier et du dernier point du parcours (« Au départ
  (16:00) : 7,6 °C, pluie modérée », « À l'arrivée (16:40) : … »), puis le résumé du moteur sur tout le parcours (minimum,
  chaussée, pluie maximale, brouillard). Heures et valeurs seulement, jamais de lieu. Le prochain trajet est celui de l'app
  (`APP_CONTEXT.snapshot`) : passé le dernier départ du jour, c'est celui du prochain jour travaillé.
  Sans départ prévu, la carte montre la route ici et maintenant (chaussée estimée et niveau du moteur Météo).
- **Mesuré autour.** Les 3 stations du relais (`obs.json`) les plus proches, à moins de 35 km et mesurées depuis moins de
  100 minutes, comme la règle de recalage du moteur. Quand le moteur a recalé la prévision sur la plus proche, l'écart
  « mesuré − prévu » est affiché. Relais en retard ou aucune station : le texte le dit, rien n'est extrapolé.
- **Ruban du temps.** Les 12 prochaines heures (température, barre de pluie, pastille du niveau). Un clic sur une heure
  recale le ciel, l'anneau (prévision horaire, signalée « PRÉVISION »), la température et la phrase sur ce moment. L'écran
  revient seul à maintenant après 1 minute, pour qu'un écran oublié ne reste pas sur une heure future.
- **Lecture à 3 m.** Bouton qui ne garde que l'horloge-pluie, la phrase, la température et la grille de départ, en grand.
  Non mémorisé.

## Mise à jour

L'écran n'ajoute aucune requête ni aucun minuteur réseau. Il s'appuie sur le cycle existant de l'app :

- la météo est relancée toutes les 5 minutes (`AUTO_MS`) tant que la page est visible ;
- le rendu se refait à chaque minute (`renderTemporalWeather`).

Après une mise en veille de Windows, la reprise de l'onglet relance le contrôle de fraîcheur.

## Fond animé et sobriété

- Le ciel suit l'heure (nuit, aube, jour, crépuscule) et la météo (dégagé, nuageux, pluie, neige, brouillard).
- Seules la position (transformations) et l'opacité sont animées, sans aucun flou animé.
- Le ciel n'est redessiné que lorsque la scène, l'heure ou la taille change.
- Tout se met en pause quand l'onglet est masqué.
- Aucune animation si le système demande de réduire les animations.
- Le contenu se décale de quelques pixels chaque minute, pour éviter le marquage des écrans OLED.

## Commandes

- **Plein écran.** API Fullscreen. En plein écran, les commandes disparaissent après 4 s sans mouvement de souris.
- **Lecture à 3 m / Vue complète.** Bascule de la vue épurée (voir plus haut).
- **Garder l'écran allumé.** Screen Wake Lock, seulement sur demande. Le navigateur rend le verrou quand l'onglet est masqué ;
  il est repris au retour s'il avait été demandé. Il est rendu en quittant l'onglet et n'est jamais mémorisé.

## Code

- `src/app/veille-core.js` (`VeillePure`) : module pur (moment de la journée, scène, pluie à 2 h, fraîcheur, anneau, conseil de
  départ, feux, stations, phrases, ruban du temps).
- `src/app/veille-view.js` : vue de l'onglet (`renderLive`), ciel SVG, commandes.
- L'ancien cockpit et la retransmission Live (`live-route-view.js`, `live-broadcast-*`, `live-world-*`, three.js) ne sont plus
  rendus ni chargés. Leur retrait du code et des fichiers sensibles (`src/shell.html`, `tools/web-assets.js`,
  `src/vendor/three`) fera l'objet d'un lot séparé.

## Tests

- `tests/test_veille.js` : cœur pur.
- `tests/e2e166-veille.js` : vraie app, sur PC (Chromium) et iPhone (WebKit).

Ils remplacent `e2e81-live-route.js` et `e2e164-live-3d.js`, qui couvraient la vue retirée. `test_live_route.js` reste, car le
code testé est toujours présent.
