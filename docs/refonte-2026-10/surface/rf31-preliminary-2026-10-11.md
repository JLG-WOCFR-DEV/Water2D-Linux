# RF-31 — première comparaison de champs sur les particules RF-30

11 octobre 2026. [Code f64](../../../src/next/dev/rf31Fields.ts),
[harnais](../../../scripts/rf31-field-probe.mjs) et
[cinq tests analytiques](../../../tests/nextRf31Fields.test.ts).
[Brut v2 local ignoré](../../../output/refonte-w1/rf31-fields/probe-v2.json),
SHA-256 `501bcfe5e5c14dca329e689bd5fe04a2505643b4c4208a20b192e478ba08c07b` ;
Portly `tmp_c82df778`, code 0. Le v1 reste local : son compte hors bac
regroupait rebord, côtés et fond ; v2 les distingue.

Les six [snapshots RF-30](../snapshots/README.md) sont contrôlés par empreinte
avant décodage. Sur une **même grille pour chaque scène**, le harnais évalue :

1. une union de sphères de rayon `cbrt(3/(4π)) × espacement`, témoin géométrique
   dont la sphère isolée a le volume nominal d'une particule ;
2. le splat de densité `Σ max(0, 1−d²/R²)³`, avec isovaleur calibrée sur le
   franchissement de cette sphère isolée ;
3. le potentiel de [Zhu–Bridson](https://www.cs.ubc.ca/~rbridson/docs/zhu-siggraph05-sandfluid.pdf),
   `|x−Σwᵢxᵢ/Σwᵢ|−r`, dans la bande `R=2×espacement`.

Les évaluations utilisent `f64`, un hachage spatial et les **mêmes centres de
voxels** ; pas 8 unités héritées au palier 12 k, 16 au palier 100 k. Les
champs ne lisent ni le guide de vagues ni une hauteur fabriquée. L'union de
sphères est un **témoin de forme déclaré**, pas une surface vraie de l'eau.
Le rayon de dessin SSFR de RF-30 n'entre dans aucun volume.

Le tableau donne le nombre de voxels négatifs converti en fraction du volume
nominal `N×espacement³`. Les trois chiffres de chaque cellule suivent l'ordre
**sphères / splat / Zhu–Bridson**. Les catégories hors bac sont en voxels.

| Scène | Volume reconstruit / nominal | Au-dessus du rebord | Hors côtés ou fond, hors rebord |
| --- | ---: | ---: | ---: |
| Repos 12 k | 0,769 / 1,048 / 0,860 | 0 / 0 / 0 | 988 / 10 246 / 1 043 |
| Versement 12 k | 0,790 / 1,179 / 0,929 | 81 / 305 / 36 | 1 858 / 16 525 / 2 093 |
| Impact 12 k | 0,813 / 1,155 / 0,935 | 0 / 0 / 0 | 1 934 / 16 068 / 2 227 |
| Repos 100 k | 0,715 / 1,078 / 0,986 | 0 / 0 / 0 | 5 / 3 880 / 0 |
| Versement 100 k | 0,725 / 0,881 / 0,818 | 10 / 59 / 3 | 4 371 / 7 787 / 5 258 |
| Jet 100 k | 0,730 / 0,895 / 0,824 | 0 / 0 / 0 | 4 422 / 7 855 / 5 176 |

Le splat brut recouvre nettement plus de voxels que le témoin au repos et
étend la surface au-delà des parois fermées, même sans particule au-dessus du
rebord. Zhu–Bridson réduit cet écart dans ces scènes, mais son volume change
aussi avec leur configuration. Les dénombrements au-dessus du rebord montrent
l'émission en versement ; ils ne démontrent **ni débordement physique ni
conservation d'eau**. Une cellule négative n'est qu'un échantillon ; les
volumes dépendent du pas et les paliers 12 k/100 k n'ont pas la même
résolution. Les comptes « hors côtés ou fond » soustraient seulement les
cellules au-dessus du rebord ; les trois catégories géométriques détaillées
restent dans le JSON.

Ce lot ne clôt pas RF-31 : il manque le flou et la redistanciation du splat,
l'anisotropie par covariance de [Yu–Turk](https://faculty.cc.gatech.edu/~turk/my_papers/sph_surfaces.pdf),
la masse de grille MPM après RF-21/22, un maillage de référence marching cubes
`f64`, la continuité sur une séquence, les contacts et gouttes, puis le champ
GPU `r16float`, sa carte de bandes et ses mips min/max. Les temps CPU du brut
ne sont pas des ms GPU. G0 n'a pas fixé le budget du champ ; aucune méthode
n'est retenue et G-RENDER reste ouvert.

Revue Astra : voisinage des 27 bins, calibration isolée, catégories hors bac,
empreintes et tableau vérifiés. Le test de frontière de bin a été renforcé
par une valeur analytique de chaque champ pour un voxel et une particule
placés de part et d'autre de cette frontière ; ciblé `tmp_0dca7bc3`, code 0.

Reproduction après `portly status`, avec une nouvelle sortie :

```sh
portly temp 'npx vite-node scripts/rf31-field-probe.mjs --snapshots output/snapshots/rf30-2026-10-11-r2 --output output/refonte-w1/rf31-fields/probe-next.json' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```
