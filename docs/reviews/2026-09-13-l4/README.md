# L4 — placement, symbole et extinction des lampes

13 septembre 2026. Correctif livré localement. Prochain lot : L5 (nuit cohérente).

## Cause et correction

Le placement 3D visait un plan à `boxMax.y + 80` (380 sur le bac par défaut), avec repli `pourPoint` qui clampe XZ hors du rayon. Une sphère émissive de rayon monde 8, `glow = couleur × (1.2 + intensité × 0.9)`, restait blanche à intensité 0 et explosait près de l'œil.

L4 extrait `placeLightFromRay` : intersection du rayon avec un volume autour du bac et un plan proche de l'eau. Un miss annonce « Viser le bassin » et ne crée rien. Le point reste sur le rayon. Une prévisualisation DOM ambre, `pointer-events: none`, s'affiche seulement au survol du canvas. L'inspecteur expose la hauteur. Le marqueur d'édition est le gizmo cyan, distinct de l'émission L3.

Le shader SSFR/Hybride ne dessine plus de sphère-ampoule. Les captures GPU du canvas n'incluent donc pas le symbole d'éditeur.

## Preuves

CPU Portly `tmp_3d09a1df` : build, lint, 63 tests ciblés verts (placement, picking, packing, HUD, WGSL).

GPU Apple / metal-3, banc [index.html](index.html), `after.json`, `ok=true`, aucune erreur GPU.

| Contrôle | Preuve |
| --- | --- |
| Shader sans glow 1.2 ni sphère r=8 | `shader.hasCeilingGlow=false` |
| Intensité 0 = aucune lampe | `extinction.changed=0`, `white=0` ; [none.png](none.png) = [zero.png](zero.png) |
| Intensité 3 éclaire encore | 226 065 pixels ; [three.png](three.png) |
| Hauteur préférée ≠ ancien plafond | 80 101 pixels vs y=380 ; [ceiling.png](ceiling.png) |
| Preview DOM, clic dans le bac | [ui-preview.png](ui-preview.png), [ui-placed.png](ui-placed.png) ; hauteur 138 pas 380 |
| Miss hors bac | HUD « Viser le bassin » ; [ui-miss.png](ui-miss.png) |
| Hauteur 250 en pause, intensité 0 | [ui-height.png](ui-height.png) ; historique undo=2 |
| Gizmo cyan, pas de disque blanc | [ui-placed.png](ui-placed.png), [ui-height.png](ui-height.png) |

Build rattaché :

```text
dist/assets/main-CgMzSqbp.js
dist/assets/main3d-Ds4k7u6h.js
dist/assets/index-BuYLkHOY.js
dist/assets/sceneLibraryBar-D16AmPuX.js
```

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

Le marqueur d'éditeur est DOM : une capture PNG du seul framebuffer GPU ne le montre pas. Picking inchangé (`PICK_LIGHT_RADIUS=14`, minimum 12 px). Pas de parité caustiques/faisceaux. Le parcours UI nage + lampe est livré en [L4b](../2026-09-16-l4b-swim-lamp/README.md) ; le pad vs inspecteur en [U3](../2026-09-16-u3-swim-pad/README.md). Pas de tactile matériel, pas d'autre famille GPU, pas de test humain. L5 (nuit trop claire) a depuis été livré. Q1 et C8 inchangés.

## Prochain lot

**L5** — rendre l'ambiance Nuit réellement sombre, sans noyer une lampe à 1, en préservant midi et les lampes locales.
