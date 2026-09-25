# L4b — lampes en nage v1

16 septembre 2026. Reliquat L4 : la nage avait les oracles de rayon, pas le parcours UI. O3 a priorisé le HUD nage sur l’agitation ; l’outil Lumière restait recouvert. Pas C8, pas d’Actions.

## Règle

`contextHud3D` : un outil autre qu’Agiter (Lumière, Canard, …) garde sa ligne, y compris en nage. Agiter + nage → `HUD_SWIM`. Main / vidange inchangés.

Clic gauche en nage, outil Lumière, sans Main : pose ou « Viser le bassin », pas un orbit. `placeLightFromRay` inchangé.

## Preuves

Logiciel : `tests/hudCopy.test.ts`. UI Apple : [revue du 16 septembre](../reviews/2026-09-16-l4b-swim-lamp/README.md).
