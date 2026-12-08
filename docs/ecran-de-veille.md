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
- **Conditions actuelles.** Ciel, température, ressenti, vent, humidité et visibilité. La température est exactement celle de
  Météo, car le snapshot `WeatherWatch` est le même que celui de la Station.
- **Route ici, maintenant.** Température de chaussée estimée et niveau du moteur Météo. Le motif est la règle gel quand elle
  alerte. Sinon, si la route est en alerte pour une autre cause, c'est le titre de Météo. Aucun calcul propre à l'écran.
- **Prochain départ.** Heure, niveau `tripRisk`, état de chaussée `tripRoadState` et minimum prévu sur le trajet. Aucun lieu ni
  itinéraire n'est affiché.
- **Pluie dans les 2 prochaines heures.** Huit pas de 15 minutes, tirés du nowcast du moteur.
- **Les 12 prochaines heures.** Courbe de température, ligne 0 °C quand elle est franchie et barres de pluie. Les trous de
  données coupent la courbe : rien n'est inventé.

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
- **Garder l'écran allumé.** Screen Wake Lock, seulement sur demande. Le navigateur rend le verrou quand l'onglet est masqué ;
  il est repris au retour s'il avait été demandé. Il est rendu en quittant l'onglet et n'est jamais mémorisé.

## Code

- `src/app/veille-core.js` (`VeillePure`) : module pur (moment de la journée, scène, pluie à 2 h, fraîcheur, courbe).
- `src/app/veille-view.js` : vue de l'onglet (`renderLive`), ciel SVG, commandes.
- L'ancien cockpit et la retransmission Live (`live-route-view.js`, `live-broadcast-*`, `live-world-*`, three.js) ne sont plus
  rendus ni chargés. Leur retrait du code et des fichiers sensibles (`src/shell.html`, `tools/web-assets.js`,
  `src/vendor/three`) fera l'objet d'un lot séparé.

## Tests

- `tests/test_veille.js` : cœur pur.
- `tests/e2e166-veille.js` : vraie app, sur PC (Chromium) et iPhone (WebKit).

Ils remplacent `e2e81-live-route.js` et `e2e164-live-3d.js`, qui couvraient la vue retirée. `test_live_route.js` reste, car le
code testé est toujours présent.
