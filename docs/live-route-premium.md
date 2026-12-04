# LIVE ROUTE · onglet Live

Depuis le 03/12/2026, le cockpit cartographique TRAJET EN DIRECT a son propre onglet, « 🏎️ Live », placé juste après Trajet (raccourci clavier 4 ; GPS, Garage et Analyse passent à 5, 6 et 7). L'onglet affiche le trajet actif, sinon le prochain trajet (départ → destination, horaires, voiture), puis le cockpit. Il lit le même contexte partagé que le Garage : aucun second contexte de destination, aucune donnée, requête ni stockage nouveaux. Le Garage garde ses fiches, ses silhouettes SVG et sa scène illustrative du prochain trajet ; un bouton « 🏎️ Ouvrir le Live » y mène.

## Comportement

- Carte Leaflet locale chargée lorsque le panneau devient visible ; fond Esri sombre/clair et secours OpenStreetMap déjà autorisés par l'app. Tracé OSRM existant uniquement. Une ligne droite estimée n'est jamais présentée comme une route. Sans géométrie, la scène 2D et un message restent accessibles.
- Simulation avant départ : curseur, lecture de quarante secondes, pause, trois secteurs de distance égale, distance restante, heure prévue et passage simulé. La chronologie suit la vitesse prévue par tronçon (profil OSRM, voir ci-dessous) ; sans profil, l'allure moyenne est annoncée. Ces valeurs ne sont pas des mesures de conduite. Mouvement réduit : curseur disponible et lecture automatique désactivée.
- Profil de vitesse prévu : tiré des points OSRM que le trajet porte déjà (`pts[].f` = fraction du temps de parcours, `pts[].km` = distance cumulée), interpolé linéairement entre deux points. Aucun nouveau champ, aucune requête, aucun stockage. Points absents, incohérents ou `byTime: false` : profil nul et allure moyenne, dite comme telle.
- Position estimée (mode par défaut du cockpit, bouton « Position estimée ») : départ prévu du trajet + durée prévue + profil OSRM, avec l'heure murale de Paris (convention de l'app) fournie au cœur pur. Avant le départ : compte à rebours et cinq feux, un par minute sur les cinq dernières minutes, véhicule au départ. En route : point kilométrique, vitesse moyenne prévue du tronçon, distance restante et arrivée estimée. Après la durée prévue : arrivée estimée. Le signal, le mode et la note de confiance disent « estimation, pas une position » : un départ décalé, un arrêt ou un bouchon ne sont pas vus. Désactivé pendant un trajet actif (le mode GPS reste imposé). « Simulation » reste à un appui pour rejouer le parcours en accéléré ; quitter le Garage ramène le mode par défaut. Aucun watch GPS, aucune requête, aucun stockage.
- Bandeau façon F1 (simulation et estimation seulement, masqué en mode GPS) : feux, départ / passage, vitesse prévue, PK. Les trois secteurs affichent leur durée prévue (« ≈ 9 min 12 s »), jamais un temps mesuré.
- Pendant un trajet actif canonique : mode GPS, simulation désactivée, utilisation exclusive de `FIX` déjà accepté. Précision maximale 60 m, âge maximal 15 s, garde des confirmations et du début de trajet, refus des réponses anciennes, déplacements incohérents, positions hors tracé et ambiguïtés. Aucun nouveau watch ou appel de géolocalisation.
- Une perte de position fige le véhicule et retire la distance/ETA courantes. Après suspension, un nouveau relevé est nécessaire. Aucun déplacement réel n'est extrapolé de l'horloge.
- Prévisions ponctuelles de Route Radar : les points géolocalisés gardent leurs coordonnées météo et sont reprojetés sur le tracé affiché pour estimer la distance. L'écart au tracé est indiqué au-delà de 60 m ; un point distant de plus de 1 km ou une projection ambiguë restent exclus du cockpit. Les points non comparables restent dans les prévisions historiques du Garage. Aucune fraction d'une route restante n'est réutilisée sur une route complète. Pluie, visibilité, neige, rafales et vigilance sont nommées comme des prévisions ; réception et cache restent visibles.
- Road Intelligence : lecture des événements vérifiés déjà disponibles, uniquement pour le trajet et le fix courants, avec source et date. Pas d'activation de fournisseur ni de nouvelle requête DATEX. Une absence d'événement ne devient jamais une affirmation de circulation fluide.

## Retransmission (vue Plan, 04/12/2026)

L'onglet s'ouvre sur une vue « retransmission de course » (habillage inspiré d'une course automobile, sans logo, police ni habillage officiel de la F1). Le cockpit cartographique ci-dessous reste disponible tel quel dans la vue **Carte** (bouton Plan / Carte, choix retenu en mémoire pour la session). Lectures pures dans `live-broadcast-core.js`, vue dans `live-broadcast-view.js`, styles confinés à `.bx` dans `live-broadcast-style.js`.

- **Circuit** : tracé OSRM du trajet projeté à plat (nord en haut), trois secteurs de distance égale colorés par niveau, repères kilométriques, points météo nommés du trajet, départ, drapeau à damier, échelle. Aucun décor inventé.
- **Feux, HUD, état** : compte à rebours depuis le départ prévu (heure murale de Paris), un feu par minute sur les cinq dernières minutes ; en route, temps écoulé, reste, point kilométrique et vitesse **prévue** du tronçon. Toujours une estimation d'après l'heure, jamais une position GPS.
- **Limitation** : panneau grisé « limitation non disponible ». Aucune limitation de vitesse n'est affichée tant que le gel GPS (docs/GPS_ASSEZ_BON.md) n'est pas levé.
- **Grille des départs** : même lecture que « Meilleur départ » (`F1Pure.departureOptions`, heures entières de −3 h à +3 h, prévisions déjà reçues, indisponible au-delà de 60 min d'âge), classée par niveau puis pluie puis décalage. Toucher une ligne **teste** ce départ à l'écran (secteurs, chaussée, pluie, radio, HUD) ; rien n'est enregistré, « Revenir à mon départ » rétablit l'horaire prévu.
- **Secteurs** : pire niveau des points météo réels du tiers (`F1Pure.routeTower`), point le plus proche signalé quand un tiers n'en a pas ; durée prévue au format chronométrage (14′36″), jamais une heure.
- **Télémétrie** : chaussée estimée (`Tr`) aux points météo, départ affiché contre la pole ; vitesse moyenne prévue par tronçon (profil OSRM) et moyenne du trajet.
- **Course contre la pluie** : première heure à 0,2 mm/h ou plus au point d'arrivée (série horaire déjà reçue), comparée à l'arrivée prévue ; précision à l'heure.
- **Radio** et **direction de course** : phrases composées des seules lectures ci-dessus et de la monte lue dans le Garage ; lecture vocale sur demande (synthèse du navigateur). Messages de transition (feux éteints, secteur bouclé, drapeau à damier), neuf au plus, sans répétition en boucle.
- **Rejouer en accéléré** : six secondes avant le départ en temps réel, puis le trajet en ≈ 40 s, puis retour au temps réel. Désactivé si l'appareil demande de réduire les animations.
- **Cycle de vie** : minuteur à la seconde seulement quand l'onglet Live est affiché, la page visible et l'app déverrouillée ; nettoyage complet en sortie d'onglet, verrouillage, changement de trajet ou expiration de session. Aucune requête (hors `tripGeo` existant pour le tracé du trajet de travail), aucun stockage.

Vues 3D (Embarquée, Hélico, Ensemble) : livraison séparée.

### Corrections après test iPhone (04/12/2026)

- Titre du circuit : longueur et phase réelle (« sur la grille », « relecture accélérée », « en course · position estimée », « arrivée estimée »). Plus jamais « en direct » avant le départ ; départ et destination ne sont plus répétés (ils restent dans l'en-tête du Live).
- Étiquettes du circuit (Départ, Arrivée, S1–S3, repères km, points nommés) : placées hors du tracé, hors des encarts (feux, état, vitesse, chrono) et sans se recouvrir ; une étiquette sans place libre est omise plutôt que superposée.
- Route allongée nord-sud sur téléphone : le circuit passe de 470 px jusqu'à 660 px de haut ; marges calculées sur les encarts mesurés ; échelle posée sous les encarts.
- Pastille « TOI » sur fond opaque, retournée près d'un bord.
- Test e2e81 : aucun chevauchement d'étiquettes à 320, 375, 414 et 1280 px, sur le trajet fictif et sur une route rectiligne fictive.

## État et durabilité

La carte, le curseur et la lecture vivent en mémoire. Aucune clé, migration, sauvegarde, autorisation, dépendance, règle de déploiement ou Service Worker supplémentaire. Le trajet domicile-travail réutilise `tripGeo` et son cache cartographique historique `twrc.croute`, avec les mêmes arrondis privés ; le nouveau cockpit ne crée pas de format persistant.

Le DOM du cockpit reste identique pendant les mises à jour météo : zoom, geste et focus sont conservés. Changer réellement de trajet invalide géométrie, anciennes positions et réponses asynchrones. Quitter l'onglet Live ou annuler le trajet nettoie carte, marqueurs, observateur et minuteurs. Effacer ou désactiver le GPS supprime aussi le dernier repère mémorisé par ce cockpit. La lecture s'arrête hors écran, en arrière-plan ou à l'expiration de session ; l'événement d'expiration du coffre déclenche son nettoyage.

Les ETA sont des estimations proportionnelles à la durée de l'itinéraire, sans trafic, et non un système de navigation. Si la géométrie courante est celle du parcours restant, le HUD le dit explicitement. Les distances issues d'une géométrie simplifiée sont approximatives.

## Validation

`test_live_route.js` couvre géométrie, immutabilité, distances, orientations, GPS périmé/imprécis, suspension, téléportation, croisements et météo ponctuelle, ainsi que le profil OSRM (réciprocité temps ↔ distance, vitesses par tronçon, secteurs, points incohérents écartés), la position estimée (feux, compte à rebours, en route, arrivée, heure toujours fournie) et l'indépendance du mode GPS vis-à-vis de l'horloge. `e2e81-live-route.js` exerce aussi la position estimée sur l'horloge de test (trois puis cinq feux, 8 puis 24 km/h prévus, arrivée, 320 px, aucun GPS ni réseau). `e2e81-live-route.js` exerce le vrai onglet Live (7 onglets, ordre, cockpit absent du Garage, bouton du Garage vers le Live) et Leaflet sur fixtures uniquement : PC/iPhone, deux thèmes, 320/375/414/1280 px, curseur/clavier, lecture/pause, réduction du mouvement, conservation du zoom/focus, GPS et nettoyage. Les deux suites sont inscrites dans le registre CI existant et ses contrôles de couverture : 121 suites, 180 exécutions applicables.

La matrice distante complète sur le SHA exact reste nécessaire avant fusion. L'environnement local refuse le démarrage Chromium (`socket(): Operation not permitted`) ; cet échec d'environnement ne vaut pas validation navigateur. Aucun essai Safari/PWA sur iPhone physique n'a été effectué.

Retour arrière : revert de la PR applicative ; aucune opération de restauration de données n'est nécessaire.
