# Bulletin pour l'assistant

Option des Réglages, **par appareil**, **désactivée par défaut** (clé `twrc.drive.bulletin`, préfixe `twrc.drive.*` : jamais synchronisée).

## Ce qui est écrit

Un seul Google Doc, « Bulletin Race Control », toujours le même, réécrit sur place après une sauvegarde Drive réussie (état `SYNCED`), dans le dossier « Race Control - Bulletin ». Au plus une réécriture toutes les 10 minutes quand le contenu ne change pas.

Liste fermée de champs (`src/app/bulletin-core.js`) :

| Ligne | Source dans l'app |
|---|---|
| Calculé le [jour date] à [heure] | horloge de Paris au moment du calcul |
| Véhicule actif | `appActiveCar()` |
| Pneus montés (été / hiver / 4 saisons / non renseignés) | `car.tire.type` |
| Kilométrage (et date du relevé) | `lastOdo(car)` |
| Prochain départ prévu (date et heure) | `APP_CONTEXT.snapshot.nextTrip.dep` |
| Niveau | `riskName(tripRisk(t))`, la même fonction que « Risque global du trajet » du briefing |
| Température de chaussée estimée | `t.sum.TrMin` (minimum prévu pendant le trajet) |
| État de la chaussée (sèche / humide / inconnue) | `tripRoadState(t)` : `roadWet()` du moteur, point par point ; « inconnue » seulement si une donnée de pluie manque |
| Valable jusqu'à [heure]. Au-delà, ouvre Race Control. | heure du départ si le calcul a lieu moins de 12 h avant, sinon calcul + 2 h |

Le briefing affiche désormais « Chaussée prévue sur le trajet : … » avec la même fonction.

## Ce qui n'est jamais écrit

Lieu, adresse, itinéraire, coordonnées, extrait du journal, réglage privé, jeton, identifiant. Le garde-fou (`BulletinPure.check`) refuse le texte entier si un nom de lieu ou de trajet connu de l'app, une adresse, des coordonnées, une flèche d'itinéraire, un code postal, un lien, une adresse électronique ou un jeton y apparaît. Rien n'est alors écrit et l'échec est affiché.

## Écriture Drive

`GoogleDriveSession.writeBulletin(text)` est la seule fonction ajoutée à la session. Elle ne prend que le texte (aucun fichier ni dossier choisi par l'appelant) :

1. elle cherche le dossier étiqueté `rc_bulletin=folder-v1` appartenant au compte approuvé, sans l'étiquette `cv_contract` et hors des dossiers de synchronisation connus ; sinon elle le crée ;
2. elle cherche dans ce dossier le document étiqueté `rc_bulletin=doc-v1` ; sinon elle le crée (texte converti en Google Doc) ;
3. elle réécrit ce document (`PATCH` en téléversement simple) et vérifie que la réponse est bien ce document, dans ce dossier.

Le jeton reste dans la session (en-tête `Authorization` seulement). Pas d'appel à `fileAccess()` : la synchronisation en cours n'est pas interrompue. Une écriture à la fois, 15 s au plus ; une déconnexion pendant l'écriture l'annule.

## Jamais bloquant

`driveOnChange` programme l'écriture (`setTimeout`) et rend la main immédiatement. Une erreur est captée et affichée dans les Réglages (« Bulletin : échec à HH:MM (motif). La synchronisation n'est pas affectée. »).

Désactiver l'option arrête toute écriture. Le document déjà écrit reste dans Google Drive : on le supprime depuis Drive si besoin.

## Tests

- `tests/test_bulletin.js` : texte, validité, champs fermés, garde-fou, équivalence avec `roadWet` sur 2 000 séries fictives, écriture Drive simulée.
- `tests/e2e165-bulletin.js` : 10 contrôles dans la vraie app (Chromium : PC ; WebKit : iPhone), données fictives.

À vérifier sur un vrai compte Google : réécriture sur place d'un Google Doc par téléversement `text/plain`, et lecture du document par l'assistant.
