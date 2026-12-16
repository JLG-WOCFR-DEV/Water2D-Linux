# R15 : un banc qui donne deux fois le même résultat (16 décembre 2026)

Fiche : [R15 dans la deuxième partie de la feuille de route](../roadmap-realisme-2-2026-12.md#r15--un-banc-qui-donne-deux-fois-le-même-résultat).
Base `9291f650`, branche `fix/water-realism`. Mesures sur GTX 1070, Vulkan, 65 k, sans calme (`calm=0`). Non mesuré
sur le M4.

## Résultat

| Critère de la fiche | Avant | Après |
| --- | --- | --- |
| `rupture-barrage@1.5`, quatre passages `--exact` : bulles et écume à ± 1 % | 650 à 726 bulles (fiche) ; avec `--exact` sans tirage par particule, 1 365 à 1 439 (± 2,6 %), écume 2 304 à 2 398 | 1 396 bulles et 2 382 flocons d'écume, les quatre fois |
| Scintillement `table` sur `calme`, quatre passages : dispersion sous 15 % | 297, 258 et 377 en trois passages (fiche R16, R9 en ligne) | 427, trois fois sur trois ; verre 599 et eau 762, identiques aussi |

Les douze séquences de référence, deux passages chacune (`--preset=reference --repeat=2 --flicker`) : densité,
composantes, embruns, écume et bulles identiques d'un passage à l'autre, sans erreur WebGPU. Une deuxième série sur
quatre scènes (`calme`, `rupture-barrage@0.6`, `goutte-apesanteur`, `vases-communicants`), trois passages chacune
après la correction de la caméra : scintillement identique au pixel près, sauf le verre de la rupture de barrage
(31 846 à 31 863, 0,05 %).

## Ce qui variait, couche par couche

1. **Le nombre d'images.** Le hasard des embruns était tiré de `frameIndex * 7919`. Il l'est désormais du quantum
   simulé (`WaterRenderer.simTick`, écrit par `runtime.renderFrame` avec `sim.completedTicks`). Un même instant simulé
   tire les mêmes embruns, quelle que soit la cadence.
2. **Le banc lui-même.** `--exact` démarre en pause (`?paused=1`, développement seulement) et dessine chaque image
   lui-même, un quantum chacune (`runtime.benchFrame`). La boucle d'animation ne dessine plus rien. Le pas de
   l'utilisateur (`step()`) annulait l'ouverture de la scène : `benchFrame` la garde, ses actions tombent au même
   quantum qu'en direct. Les gestes des séquences passent par le runtime, chacun au début de son quantum.
3. **La case dans l'anneau.** Après ces deux corrections, les bulles variaient encore de ± 2,6 % : le rayon d'une bulle,
   sa durée de vie quand elle change de nature, son oscillation, la taille d'un flocon et sa dentelle suivaient sa case
   dans l'anneau. Or `atomicAdd` distribue les cases dans un ordre différent à chaque passage (piège noté dans la fiche).
   Chaque particule porte maintenant un tirage fixé à sa naissance, tiré de la particule d'eau qui l'a émise, dans la
   partie fractionnaire de sa nature (`vel.w = nature + tirage / 2`, `diffuseKind` et `diffuseTag` dans
   `08-splashes.wgsl`). La loi des rayons et des durées ne change pas, seule l'attribution change : 1 396 bulles contre
   1 365 à 1 439 avant. Les particules d'eau, elles, gardent le même ordre d'un passage à l'autre : la densité était déjà
   identique.
4. **La caméra.** Le cadrage du produit suit la mise en page de l'interface, qui se stabilise à son rythme : deux
   passages avaient deux caméras, à 110 pixels de masque près. En `--exact`, le premier passage d'un cas enregistre
   sa caméra dans `<out>/<cas>-camera.json`, que les suivants reprennent. Le cadrage ne bouge plus une fois que le banc a
   pris la main.
5. **Les images d'avant la prise de main.** La page en pause dessine un nombre d'images qui dépend de sa cadence. Au
   premier `benchFrame`, l'historique du TAA, sa gigue et le compteur d'images (grain du post-traitement) repartent de
   zéro (`resetTemporal`, `restartFrameCount`).

## Le banc

`scripts/realism-bench.mjs` :

- `--exact` : voir plus haut ;
- `--repeat=N` : `results.json` contient chaque passage (`rows`) et, par cas et par mode, les valeurs brutes, leur
  médiane et leur étendue rapportée à la médiane (`summary`) ;
- `--flicker[=10]` : après le gel, dix images de plus, eau vivante, caméra fixe, interface cachée. Par pixel, l'étendue
  max − min en niveaux de gris ; on compte les pixels au-delà de 10/255, par masque. Les masques viennent de la
  profondeur de scène de la première image (`sceneDepth`, lisible désormais : `COPY_SRC`) : `eau` si l'eau précède le
  premier objet opaque, sinon `verre` si le rayon traverse la boîte de verre, sinon `table`. Les pixels sans rien sont
  comptés à part (`fond`) ;
- `--preset=reference` : les douze séquences de R0 (le calme 60 s, une petite impulsion, la bille, le gros rocher, le
  front et le rouleau de la rupture de barrage, la plage, Torricelli, le canard remorqué, la vinaigrette secouée puis
  décantée à 16 s, la goutte en apesanteur, les vases communicants) ;
- `--query=…` : ajouté à l'adresse (`tier=high`, `taa=0`…).

Comparer des nombres, jamais des positions : le contenu de l'anneau reste dans un ordre différent à chaque passage.

## Coût et produit

Dans le produit, seule la graine change de source (quantum au lieu d'image) et chaque particule de l'anneau porte son
tirage. Aucune erreur WebGPU en Standard, Haute et Ultra sur `grand-splash`, en direct. 127 fichiers, 947 tests, build
correct. En ligne (version 34).

## Pour R16

Le scintillement se mesure maintenant d'un seul passage. Les chiffres de la fiche R16 (trois passages qui se
recouvrent) sont à refaire avec `--flicker`, interrupteur par interrupteur (`--modes=base:{},avant:{"fluidVelocityTaa":false}`).
