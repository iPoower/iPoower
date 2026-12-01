# Relais · mettre à jour la fiche des voitures

Les notifications du relais (alerte du matin, trajets de l'agenda) évaluent les voitures à partir de **leur propre fiche**, chiffrée dans `encrypted/relay-config.sealed.json` avec `RC_KEY`. Cette fiche ne suit **pas** les changements faits dans l'app : ni la monte confirmée (« Montage effectué »), ni les pressions, ni la profondeur.

Depuis le 01/12/2026, chaque notification le rappelle (« Pneus : fiche du relais, non mise à jour par l'app · le briefing de l'app fait foi »). Quand une pose hiver prévue est passée mais que la fiche est restée en pneus été, la notification affiche « monte à confirmer » avec le verdict des deux montes. Le niveau d'alerte reste celui de la fiche, c'est-à-dire le plus prudent.

## Procédure (poste du propriétaire, jamais dans un dépôt public)

1. Dans `private/relay-config.json`, mets à jour le tableau `cars`. Il doit correspondre à l'état réel : `tire.type`, marque, modèle, dimension ; `plan.on` à 0 une fois le montage fait.
2. Vérifie que `private/.rc_key` contient bien `RC_KEY`, distincte du code de l'app. Le build refuse deux clés identiques.
3. Lance `node tools/build.js`. Il rechiffre `encrypted/relay-config.sealed.json` seulement si la fiche a changé.
4. Lance `node tools/check-keys.js --enc encrypted` puis `node tools/check-secrets.js`.
5. Commite uniquement `encrypted/relay-config.sealed.json` sur une branche et ouvre une PR. C'est un chemin sensible (`encrypted/**`) : la PR exige le GO écrit du propriétaire.
6. Après la fusion, le prochain passage du relais (toutes les 10 min environ) doit indiquer `relay.cfg = "ok"` dans `obs.json`. Contrôle ensuite le texte de la notification suivante.

Le relais ne lit jamais le coffre de l'app. Synchroniser automatiquement la monte demanderait un canal chiffré de l'app vers le relais : c'est une décision d'architecture, qui n'est pas traitée ici.
