# Carte de situation · preuve locale (données fictives)

| Format | Avant (référence main) | Après (lot A) |
| --- | --- | --- |
| iPhone 390 × 844 | [Avant](a-before-iphone.webp) | [Après](a-after-iphone.webp) |
| Bureau 1440 × 900 | [Avant](a-before-pc.webp) | [Après](a-after-pc.webp) |

Captures Chromium Playwright, profil et adresses de démonstration, géocodeur simulé, aucune donnée personnelle ni appel autonome vers Internet. La référence est le SHA `3d95f57abfcf3729701fc3b96eb32e78e2449421`. Un repère numéroté situe une suggestion sans la choisir ; appuyer sur son adresse conserve le comportement historique.

Mesure indicative (horloge réelle de l'automate, clic Recherche → six boutons disponibles, une mesure par format) :

| Format | Avant | Après |
| --- | ---: | ---: |
| iPhone simulé | 183 ms | 156 ms |
| Bureau simulé | 171 ms | 185 ms |

Ce ne sont pas des mesures de latence réseau ni un test sur téléphone physique. Aucun fournisseur ou bibliothèque ajouté. Le fond officiel IGN, niveau petite échelle, est chargé dans l'assemblage statique de l'application existante ; aucune requête de tuiles pour cette mini-carte. Le fichier projeté et simplifié fait 68 033 octets.

Contrat de proximité : [Swagger Géoplateforme](https://data.geopf.fr/geocodage/openapi), biais arrondi au centième ; tri final par distance orthodromique côté appareil. Fond : [ADMIN EXPRESS COG CARTO PE, édition 2026](https://www.data.gouv.fr/datasets/admin-express-admin-express-cog-admin-express-cog-carto-admin-express-cog-carto-pe-admin-express-cog-carto-plus-pe), Licence Ouverte 2.0, crédit dans le fichier et la carte.
