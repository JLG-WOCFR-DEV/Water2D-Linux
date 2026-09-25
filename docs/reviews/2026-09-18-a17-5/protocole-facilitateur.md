# Protocole facilitateur — Water2D A17-5

Une personne à la fois. Chronomètre visible seulement pour vous. Dire la consigne **une fois**, puis se taire.

## Setup (avant l’arrivée)

1. `portly status --json`. Réutiliser un preview Water2D sain de `dist`, sinon :

```sh
portly temp 'npm run preview -- --host 127.0.0.1 --port 4190 --strictPort' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
```

2. Chrome (pas Safari pour cette session), WebGPU actif. Fenêtre 1280×720 si possible, ou l’écran réel du participant (le noter).
3. Ouvrir `http://127.0.0.1:4190/` **sans** `?mode=` : l’accueil doit apparaître.
4. Vider `localStorage` des clés `water2d.*` (ou fenêtre privée). Bibliothèque vide.
5. Noter : date, navigateur, GPU si connu (`__gpuAdapter.info` après un démarrage de test, pas pendant la session), hash du `index-*.js` servi.

Ne pas lancer `npm run dev` pour cette preuve : c’est le bundle de production.

## Interdit

- Pointer un bouton, nommer un contrôle, ou « tu cliques là ».
- Reprendre une étape à la place du participant.
- Expliquer que la bibliothèque ne garde pas l’eau **avant** la question prévue.
- Compter une réussite si une étape a été sautée ou faite à votre place.
- Filmer le visage. L’anonymat : prénom d’emprunt ou numéro S1…S5.

Vous pouvez : relire **la même** consigne si on vous le demande ; arrêter si malaise ; noter une demande d’aide même si vous refusez d’aider.

## Consigne A — première minute (< 60 s)

Dire, sans démontrer :

> « En moins d’une minute, ouvrez une expérience, agitez l’eau, ajoutez un objet, annulez cette action, enregistrez une copie, puis retrouvez-la. »

Démarrer le chrono au premier mouvement vers l’écran. Arrêter quand la scène enregistrée est **rouverte** (bassin visible, pas seulement la liste).

Réussite : les six actions, dans cet ordre fonctionnel, sans aide, ≤ 60 s. Un détour (ouvrir Réglages puis revenir) n’échoue pas s’il reste dans le temps. Échec : aide, abandon, oubli d’une étape, ou > 60 s.

## Consigne B — quatre tâches U1 (sans limite 60 s, sans aide)

Les poser **une par une**. Entre deux, on peut recentrer l’atelier (accueil ou même mode) sans conseiller.

1. **Bonne expérience**  
   « Choisissez l’expérience qui permet de visiter un bac en 3D, au-dessus et sous l’eau. »

   Réussite : **Bassin 3D** (accueil `Ouvrir le bassin` ou barre `Bassin 3D`). Eau 2D ou Eau + objets = échec de cette tâche.

2. **Ajouter / sélectionner / modifier**  
   « Ajoutez un objet, sélectionnez-le, puis changez sa taille. »

   Réussite : un objet posé, inspecteur ou poignée utilisée, taille réellement changée. Ajouter sans sélectionner = échec.

3. **Éclairer en pause**  
   « Mettez le bac en pause, puis ajoutez ou allumez une lumière. »

   Réussite : pause visible **et** une lumière posée ou allumée. Lumière sans pause = échec.

4. **Enregistrer puis retrouver**  
   « Donnez un nom à une copie, enregistrez-la, puis rouvrez-la. »

   Réussite : « Ajouter une copie », entrée dans la liste, ouverture. Export fichier ≠ bibliothèque.

Après B4, poser la question sur ce que conserve une copie. Ne pas corriger.

## Après la session

Remplir [fiche-session.md](fiche-session.md). Reporter une ligne dans [resultats.md](resultats.md). Ne pas calculer un « 4/5 » avant d’avoir cinq fiches. Un score inférieur au seuil produit un petit lot correctif, pas une refonte.
