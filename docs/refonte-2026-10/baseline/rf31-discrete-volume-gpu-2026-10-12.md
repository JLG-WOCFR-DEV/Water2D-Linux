# RF-31 — normalisation discrète du volume candidat sur Metal (12 octobre 2026)

## Défaut et modification

Le [bilan CPU RF-23/31](rf23-rf31-material-volume-grid-2026-10-12.md) a isolé une erreur de phase du premier champ extérieur : sa constante rendait le noyau unitaire dans l'espace continu, mais pas après l'échantillonnage sur voxels. À `r=h`, une particule entièrement dans la grille rendait `1,56668 V₀J` au centre d'un voxel et `0,195835 V₀J` à un sommet. Le champ GPU `src/next/mpm/exteriorVolumeField3d.wgsl` calcule désormais, après le pas MPM candidat et dans le même encodeur, la somme des poids **sur le réseau complet** pour chaque particule vivante. La passe de champ divise chaque contribution par cette somme multipliée par le volume d'un voxel. Les deux passes utilisent les mêmes coordonnées locales pour éviter un écart d'arrondi f32 quand l'origine est décalée. Le réseau de référence inclut les voxels hors de la texture finie : une particule qui sort du monde n'est pas réinjectée artificiellement dans le champ restant.

L'admission borne séparément les couples voxel–particule et le travail de normalisation à quatre millions, impose `r≥h`, refuse les centres de cellules qui se confondent en f32 et les volumes de voxel sous-normaux, et compte le buffer des facteurs dans le budget résident. Le comparateur du trajet MPM lit maintenant le [dépôt conservatif CPU](../../../src/next/mpm/materialVolumeGrid3d.ts) à partir du candidat publié ; l'ancienne formule continue n'est gardée que comme témoin du défaut.

## Preuves L1

Le [harnais à cinq cas](../../../scripts/rf31-discrete-volume-gpu.mjs) a tourné sur Apple Metal via le serveur Portly existant (`tmp_f6f85d2d`, code 0). Pour `V₀J=0,008 m³`, grille `20³` :

| Position | Volume dans le monde attendu | Champ Metal intégré | Erreur relative | Ancienne formule brute |
| --- | ---: | ---: | ---: | ---: |
| Centre de voxel | 0,008 m³ | 0,008000000 m³ | <2,3×10⁻¹⁶ | 0,012533452 m³ |
| Sommet de voxels | 0,008 m³ | 0,0079999996 m³ | 4,470×10⁻⁸ | 0,001566681 m³ |
| Bord du monde | 0,004 m³ | 0,004000015 m³ | 3,695×10⁻⁶ | 0,000783341 m³ |
| Sommet, origine à 1 000 m | 0,008 m³ | 0,0079999996 m³ | 4,470×10⁻⁸ | 0,001566681 m³ |
| Sommet, `h=r=10¹¹ m` | 0,008 m³ | 0,0079999999 m³ | 8,903×10⁻⁹ | 0,001566681 m³ |

Le maximum d'écart ponctuel au dépôt CPU est `6,915×10⁻⁶` en rapport de remplissage sur les cas métriques. La revue Astra avait identifié un premier essai à origine décalée à `+0,440 %`, un produit f32 intermédiaire débordant pour `h=10⁻¹³ m` et une ancienne garde arbitraire qui refusait `h=10¹¹ m`. Coordonnées locales communes, simplification du facteur et bornes de capacité les corrigent. L'admission refuse `h=10¹³ m` et l'origine `2²³ m` avec `h=1 m`, où les centres f32 se confondent. Aucun message GPU ni erreur de page sur les cinq cas finaux ; brut local ignoré : `output/rf31-discrete-volume-gpu-2026-10-12.json`.

Le [trajet RF-23 bac→rebord→plateau](../../../scripts/rf23-exterior-box-gpu.mjs) relu contre le dépôt discret passe avec huit particules (`tmp_1ee40f48`) et une (`tmp_8682ee9a`), codes 0. Erreur relative d'intégrale `4,115×10⁻⁸` et `1,083×10⁻⁷` ; erreur max aux échantillons `5,794×10⁻⁸` et `1,108×10⁻⁷`. Les trajectoires, masses et bilans d'impulsion du harnais restent verts ; les deux passages rapportent zéro erreur GPU/page. Bruts locaux ignorés : `output/rf23-exterior-discrete-volume-{eight,one}-2026-10-12.json`.

L0 final `tmp_b7d308e7`, code 0 : 1 842 tests/246 fichiers, lint, typage, build, paramètres exacts, 2 816 liens sans nouvelle rupture, syntaxe des deux harnais, diff propre et roadmap de 120 lignes. La relecture Astra finale ne relève plus de blocage connu pour ce prototype borné.

## Portée

Le champ conserve à la précision f32 le volume courant `ΣV₀J` déposé sur le réseau ; il ne corrige pas `J` si le solveur se déforme, ni les forces, ni le passage d'eau à travers les parois. Le support du noyau n'est pas un masque eau/air et le champ n'est pas une distance signée. Il manque encore le coût GPU exclusif, la stabilité multipas, les contacts et la continuité d'une surface retenue, les trois méthodes RF-31 comparées à résolution/coût égaux, ainsi que la publication/lease d'un `SurfaceField` RF-33. RF-31, RF-23, G-SOLVER, G-RENDER et G0 restent ouverts.
