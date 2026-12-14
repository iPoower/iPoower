# Carte du trajet · preuve locale (données fictives)

| Format | Avant (référence main) | Après (lot B + C) |
| --- | --- | --- |
| iPhone 390 × 844 | [Avant](b-before-iphone.webp) | [Après](b-after-iphone.webp) |
| Bureau 1440 × 900 | [Avant](b-before-pc.webp) | [Après](b-after-pc.webp) |

Captures Chromium Playwright, données exclusivement fictives. Le fond IGN est simulé (tuiles vectorielles vides) : les tracés et marqueurs sont rendus par le vrai MapLibre CSP embarqué. L'écran bureau montre les mêmes couleurs et le même numéro sélectionné dans la carte et les lignes du Tour du parcours. Le format mobile montre l'intégralité de la carte de 200 px et du résumé.

| Mesure indicative, une exécution par format | iPhone simulé | Bureau simulé |
| --- | ---: | ---: |
| Avant : trajet programmé → géométrie et météo prêtes | 455 ms | 1183 ms |
| Après : même contrôle, panneau fermé | 306 ms | 953 ms |
| Après : ouverture → MapLibre et marqueurs prêts | 1035 ms | 436 ms |

Chronométrage par l'automate local avec services simulés ; aucune extrapolation de performance réseau ou de téléphone physique.

- MapLibre et le style PLAN.IGN ne sont chargés qu'à l'ouverture du panneau ; l'instance est libérée à la fermeture. Préférence booléenne mémorisée, communes en cache mémoire borné.
- Le résumé reprend le trajet et son heure déjà analysés. Aucun recalcul d'itinéraire ; changement de brouillon : retrait du tracé précédent. Avant programmation ou lorsque la géométrie canonique n'est pas disponible, aucun tracé estimé n'est inventé.
- Communes aux points météo, indicatives et non exhaustives. Niveaux repris directement de `F1Pure.routeTower` ; aucun seuil ajouté.
- Le jeu de données IGN 2026 commun au lot A et au lot B est identique. Les branches partent du même main, la fusion du lot A doit précéder le lot B.
- Référence : `3d95f57abfcf3729701fc3b96eb32e78e2449421`. Aucun déploiement demandé.
