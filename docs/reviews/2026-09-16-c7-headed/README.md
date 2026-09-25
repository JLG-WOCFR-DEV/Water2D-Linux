# C7 headed — occlusion, liste et pause

16 septembre 2026. Lot Grok après R2. CPU C7 déjà livré le 8 septembre. Pas C8, pas R1 traction, pas d’Actions.

## Cause

Le picking CPU prend déjà l’opaque le plus proche, ignore vitre et nappe, et expose `insp_pick` pour un objet caché. Le parcours headed manquait. En parallèle, un clic Agiter perturbait la nappe **avant** le test de picking, y compris en pause et sur un objet saisi.

## Correctif

1. `pointerMayDisturbHeightfield3D` : onde seulement si Agiter, bouton gauche, pas de Shift, pas d’objet, pas en pause.
2. Dans `main3d`, le picking s’exécute d’abord ; l’onde ne part plus que dans le vide.
3. Hooks d’atelier `__pickAudit` / `__placePickPair` pour figer deux balles alignées sur la vue.

Pas de nouveau kernel, pas de collision caméra/canard, pas de changement de `pickScene3D` hors le garde-fou d’onde.

## Acceptation

1. Clic sur le pixel de la balle arrière → la plus proche, pas celle derrière.
2. Vitre et nappe n’empêchent pas ce clic (caméra hors bac, balles sous la surface).
3. L’objet arrière reste accessible par `insp_pick`.
4. En pause, `simulationElapsedTime` et `physicsTicks` ne bougent pas pendant sélection et attente.

Hors lot : coins caméra (déjà CPU `navigation3d`), petit objet 12 px (déjà CPU), tactile, autre GPU, R1, Actions.

## Preuves

CPU Portly `tmp_d104cc8b` : **31/31** (`pick3d`, `navigation3d`, `cameraInput3d`, `renderInvalidation`). Lint + `tsc` `tmp_a2ac7d7e`. Build `tmp_44ac993d`.

Atelier Chrome, Eau calme, pause : clic sur le pixel de la balle arrière (`640, 377`) sélectionne `body-2` (avant), pas `body-3`. Liste `insp_pick` → `body-3`. Horloge figée à **1.05 s / 63 ticks**. [c7-front.png](c7-front.png), [c7-insp.png](c7-insp.png), [`c7-ui.json`](c7-ui.json). Jobs UI `tmp_718b3bd6` (première alignée xz) puis `tmp_fdbdb5be` (alignée sur le rayon). Un canard d’atelier (`body-1`) était déjà dans le bac ; il n’a pas été pris à la place de la balle avant.

Build rattaché :

```text
dist/assets/main-B1Pbyb_b.js
dist/assets/main3d-BJcDFr3W.js
dist/assets/index-Dd2DE204.js
```

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

Pas une qualification NVIDIA. Pas le protocole humain 4/5. Les coins headed ne sont pas rejoués : le balayage parois reste un oracle CPU. `pickScene3D` et `sceneLibrary.ts` / `frameCapture.ts` inchangés.

## Prochain lot

**R1 traction PBF domaine livré.** R3 (Actions) reste interdit. M9 import JSON Vite livré. Humain 4/5 ouvert.
