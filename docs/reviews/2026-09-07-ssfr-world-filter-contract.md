# SSFR — contrat v1, filtre NR/CF en espace monde

Critères écrits avant modification du shader, 7 septembre 2026.

Un seul trajet : **le rayon du filtre suit la profondeur du pixel**, pas
la distance caméra → cible. Isolation des gouttes, heightfield R5a,
caustiques et gaussienne d’épaisseur restent hors contrat.

## Défaut

`_writeNrDir` calcule un pas unique depuis la distance au pivot orbital,
puis l’écrit dans `D.off`. Gros plan et fond du bac reçoivent le même
peigne. C’est la même classe d’erreur que R4b (maille vs pixel) : une
échelle globale à la place de l’échelle du sample.

## Noyau

`focal = (hauteurChamp / 2) / tan(fov/2)`

`ssfrWorldKernelPx(depth, ptR, height, tanF) = clamp(ptR · focal / depth, 2, 16)`

| Cas | Relation |
| --- | --- |
| Même `ptR`, profondeur ×2 | noyau ÷2 (hors saturations 2 et 16) |
| Plus près | noyau plus grand, plafonné à 16 px |
| Plus loin | noyau plus petit, plancher 2 px |

NR : le tap `k` (sur `±N`) s’écarte de `k / N · rayonPx` texels. CF :
voisins à `clamp(0,28 · projeté, 2,2, 4)` texels — le plafond 4 évite
les stries déjà documentées. La porte narrow-range sur `|Δdepth|` et le
mix d’isolation ne changent pas.

Le pas global `gaussStep` reste pour la gaussienne d’épaisseur, qui
partage le buffer.

## Preuve

Oracle CPU du noyau. Câblage WGSL `D.focal` / depth du pixel. Capture
GPU SSFR = diagnostic.
