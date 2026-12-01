# Exercice de restauration sur un coffre vierge

**À faire par le propriétaire, à la main. Rien ici n'est automatisé ni exécuté par la CI.**

Une sauvegarde Google Drive n'est **validée** qu'après une restauration réellement démontrée : une copie
« À jour » dans le badge prouve un envoi relu, pas qu'on saura la remettre sur un appareil neuf. Cet exercice
utilise uniquement le parcours existant `recovery.html` (voir [DRIVE_RECOVERY_20261025.md](DRIVE_RECOVERY_20261025.md))
et ne modifie ni l'appareil source ni les copies Drive.

Fréquence conseillée : après toute alerte « SAUVEGARDE DRIVE EN RETARD » résolue, et au moins une fois par saison.

## 1. Avant l'exercice (appareil source)

1. Ouvrir Race Control sur l'appareil habituel, déverrouiller, attendre la synchronisation.
2. Vérifier : badge **« À jour »** avec l'heure de la dernière copie, aucune alerte « SAUVEGARDE DRIVE EN RETARD »
   dans Pneus ni dans Trajet, aucun conflit dans Paramètres → Sauvegarde.
3. Noter hors ligne, sur papier ou dans un endroit privé (jamais dans une PR, un ticket ou un message public) :
   - l'heure de la dernière copie affichée par le badge ;
   - trois données de référence durables, par exemple le nom d'une voiture, son dernier relevé de compteur
     et le nombre d'entrées du journal des trajets.
4. Exporter aussi une copie complète chiffrée (Paramètres → Sauvegarde → Exporter) et la ranger hors du navigateur.

## 2. Coffre vierge

- Un navigateur ou un profil de navigateur **sans aucune donnée Race Control** sur l'origine Race Control dédiée
  (pas `github.io` : la page y refuse Google). Pas de PC professionnel ni d'appareil administré.
- Si la page répond « Race Control contient déjà des données sur cet appareil », l'installation n'est pas vierge :
  arrêter, ne rien effacer, prendre un autre profil.

## 3. Restauration (`<origine-RC-autorisée>/recovery.html`)

1. « Préparer la connexion Google », puis « Se connecter à Google ».
2. Vérifier le compte affiché, puis « Confirmer ce compte dédié ».
3. « Retrouver les dossiers dédiés » et choisir **le dossier déjà utilisé** (ou « Choisir le dossier dédié existant »).
4. Saisir le code Race Control. Facultatif : révision connue et son empreinte SHA-256, si un reçu indépendant existe.
5. « Vérifier les versions chiffrées ». Lire l'aperçu : date, révision, taille, SHA-256.
6. « Exporter une copie chiffrée indépendante », la ranger hors du navigateur, cocher la confirmation.
7. « Installer la copie vérifiée ».
8. **Fermer la page, la rouvrir**, saisir à nouveau le code, puis « Vérifier après réouverture ».
9. « Ouvrir Race Control », déverrouiller avec le même code et comparer les données de référence.

Ne rien saisir dans le profil de test : une saisie synchronisée serait reçue par les autres appareils.

## 4. Critères de réussite (tous obligatoires)

| # | Critère | Preuve |
|---|---|---|
| 1 | La page affiche « Restauration vérifiée après réouverture : toutes les valeurs du coffre correspondent à la révision … » | message lu après la réouverture, pas avant |
| 2 | La date de l'aperçu n'est pas antérieure à l'heure de la dernière copie notée à l'étape 1 | comparaison des deux heures |
| 3 | Race Control s'ouvre avec le même code et montre les trois données de référence à l'identique | comparaison avec les notes |
| 4 | L'appareil source est inchangé : toujours « À jour », aucun conflit, aucune donnée perdue | badge et panneau Sauvegarde |
| 5 | Deux copies chiffrées existent hors du navigateur (export de l'appareil source, export de la page) | fichiers rangés |

Données volontairement absentes de Drive, donc **non attendues** après restauration : position, trajet en cours,
caches, code, mémoire thermique des pneus (ligne PÉRIMÈTRE du panneau Sauvegarde).

## 5. Échec

Tout autre message (code refusé, intégrité non confirmée, versions divergentes, coffre local différent, réseau)
ou un seul critère non rempli : **la sauvegarde n'est pas validée**. Ne rien effacer, ni sur Drive ni sur
l'appareil source ; conserver les copies exportées, noter le message exact et ouvrir un suivi sans donnée personnelle.

## 6. Fiche de résultat (à garder en privé)

```
Date de l'exercice :
Version chargée (ligne « Version chargée » de la page) :
Révision restaurée et début de l'empreinte SHA-256 :
Heure de la dernière copie (appareil source) :
Critères 1 à 5 : OK / KO
Appareil et navigateur de test (sans identifiant) :
Résultat : SAUVEGARDE VALIDÉE / NON VALIDÉE
```

Une simulation WebKit ou un test de CI ne remplace pas cet exercice sur un vrai appareil.
