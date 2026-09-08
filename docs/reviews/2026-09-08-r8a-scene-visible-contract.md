# R8a — contrat v1, scène visible (dalles et occupant)

Critères écrits avant modification, 8 septembre 2026.

Un seul trajet : **période monde du carrelage PBR 3D, plus un canard au
froid**. Ambiance, son, fill/IBL, grille studio heightfield (`/ 46`),
carrelage procédural 2D (`TILE_WORLD`) et R7b restent hors contrat.

## Défaut

Tiles036 est un scan 1K de **10×10 dalles**, étalé sur 320 u : une dalle
fait 32 u, le canard (r = 30) n’en couvre qu’environ deux, le bac (440 u)
n’en montre qu’une quinzaine. `TILE_WORLD = 96` n’alimente pas ce GPU.
Sans `?duck` / `?ball` / `?rock` et sans scène persistée, le bac ouvre vide.

## Terme

| Symbole | Valeur | Rôle |
| --- | ---: | --- |
| `SCENE_TILE_COUNT_3D` | 10 | dalles dans le 1K Tiles036 |
| `SCENE_TILE_WORLD_3D` | 16 | une dalle céramique |
| `SCENE_TILE_MAP_WORLD_3D` | 160 | période du scan 1K |

Le canard (diamètre 60) couvre **plus de 3 dalles**. Le bac à l’échelle 1
en couvre **plus de 20**. SSFR et heightfield partagent `sceneTileMaps`
(`p.xz / 160`). Les parois utilisent la même période. 2D inchangé.

Occupant : si l’URL n’impose pas de scène et qu’aucune scène n’est
persistée, poser **un** canard en `(0, 0,58·H, 0)`. Une scène sauvée vide
reste vide. `?duck` / `?ball` / `?rock` inchangés.

## Preuve

Oracle CPU (UV, comptage de dalles, seed). Câblage WGSL. Capture GPU
outside = diagnostic, pas clôture R8b.
