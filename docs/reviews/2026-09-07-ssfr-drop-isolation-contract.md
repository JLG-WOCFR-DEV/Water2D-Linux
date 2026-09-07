# SSFR — contrat v1, isolation des gouttes

Critères écrits avant modification du shader, 7 septembre 2026.

Un seul trajet SSFR dans ce lot : **ne pas aplatir une goutte isolée**.
Le filtre narrow-range / curvature flow en espace monde, le heightfield
R5a, les caustiques et le rayon `isolatedDropScale` déjà en place
restent hors contrat.

## Défaut

Le splat sphère/ellipsoïde écrit déjà un depth de calotte. NR puis CF
réécrivent `vec4(depth, 0, 0, 1)` et mélangent des voisins écran. Une
goutte seule devient un disque plat, même si son rayon a été réduit.

## Poids d’isolation

Même voisinage que le rayon : `isolatedLo = 4`, `isolatedHi = 16`.

`isolatedDropWeight3D(n) = 1 − smoothstep(4, 16, n)`

| Voisins | Poids | Sens |
| ---: | ---: | --- |
| 0 ou NaN | 1 | goutte seule : depth brut |
| 2 | 1 | encore isolé (sous le seuil bas) |
| 16 ou plus | 0 | nappe/jet : filtre inchangé |

Le canal **G** du champ de profondeur avant porte ce poids. NR et CF le
propagent et mixent `mix(filtré, brut, isolation)`. Un voisin isolé ne
contribue pas au lissage d’un pixel de nappe.

## Shade

Sur un pixel isolé : profondeur = échantillon central (pas le gather
bilatéral), normale = mélange vers `−rd` (calotte vue de face). L’écume
de crête ne s’applique pas à une goutte isolée.

Heightfield / hybride inchangés : une goutte aérienne reste SSFR.

## Preuve

Oracle CPU du poids et du mix de profondeur. Câblage WGSL splat / NR /
CF / shade. Capture GPU SSFR = diagnostic, pas qualification des angles
R4b.
