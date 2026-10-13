# RF-21 — préparation GPU du masque et du second membre nodal 2D

12 octobre 2026. **Prototype de correction borné, hors backend produit.**
Après le vrai `clear/countOccupancy/p2g/updateGrid` GPU, le
[shader de préparation](../../../src/next/mpm/nodalPressurePrepare2d.wgsl)
lit les mêmes particules et vitesses nodales que l'application de pression.
Pour chaque cellule, il calcule le potentiel particulaire candidat RF-31,
son signe fluide/air, la masse bilinéaire et `rhs = −div(v)` après blocage
normal des parois fixes. La cible de décompression est nulle dans cet essai
(`relaxationFraction=0`). Le masque et le second membre restent sur GPU ;
leur lecture CPU dans le [harnais](../../../scripts/rf21-pressure-apply-gpu.mjs)
sert uniquement à comparer l'[oracle f64](../../../tests/oracles/mpmNodalProjection.ts).
La résolution de pression demeure **CPU f64** et les coefficients sont ensuite
transmis à l'[opérateur GPU](rf21-pressure-apply-gpu-2026-10-12.md).

Le cas de contrôle emploie 512 particules homogènes, 500 kg, `dx=1/32 m`,
`dt=1 ms`, un bac 1×1 m ouvert en haut et une grille de 37×37 nœuds.
Les trois entrées couvrent repos, vitesse horizontale uniforme et déformation
déterministe des positions de 0,12 maille. Les tolérances de comparaison
du harnais sont 0 cellule de masque, `1×10⁻⁴ s⁻¹` pour le second membre,
`1×10⁻⁵ kg` pour la masse et `1×10⁻⁶ m` pour le potentiel.

| Cas | Désaccords masque | Écart max RHS | Écart max masse | Écart max potentiel |
| --- | ---: | ---: | ---: | ---: |
| Repos, grille régulière | 0 | 0 | 0 | `1,79×10⁻⁹ m` |
| Élan 0,35 m/s | 0 | `9,54×10⁻⁷ s⁻¹` | 0 | `1,79×10⁻⁹ m` |
| Élan 0,20 m/s, déformation 0,12 maille | 0 | `2,39×10⁻⁷ s⁻¹` | `2,21×10⁻⁶ kg` | `2,67×10⁻⁸ m` |

Chaque préparation et chaque application de pression se répètent bit à bit
dans un processus. Les deux processus indépendants rendent le même SHA-256
`5ea0cf410573ae222bd93cc10efbe604bf53864a7b1567f121d93b8afc74a687`.
Le refus du calcul sur 4 097 particules donne `status=256` sans lire au-delà
du tampon ni modifier la grille publiée ; une pression sans support donne
`status=64` et préserve également cette grille. Zéro erreur GPU/page/console.
[Brut local](../../../output/refonte-w1/rf21-pressure/gpu-prepare-field.json)
et [répétition](../../../output/refonte-w1/rf21-pressure/gpu-prepare-field-repeat.json)
ignorés par Git. Apple Metal-3 via Portly `tmp_6dda1412` et `tmp_c6c6cd1f`,
codes 0 ; contrôle du catalogue `tmp_9aa282f8`, code 0 : 30 shaders,
6 cas, 2 972 fichiers historiques protégés inchangés. L0 `tmp_6519273d`,
code 0 : lint, typage, build et 1 619 tests/207 fichiers ; paramètres
`tmp_c0bc63cb`, liens `tmp_95b25433` : 2 336 vérifiés, zéro nouveau cassé.

Le balayage actuel parcourt **toutes les particules pour chaque cellule** :
`O(cellules × particules)`, plafonné à 4 096 particules. Il vérifie les
équations et l'alimentation sur la vraie grille GPU, sans qualifier le coût
ni les 100 k particules visées. Il faut un champ GPU accéléré et un solveur
de pression GPU avec convergence et publication conditionnelle avant G2P,
puis les scènes RF-20, corps, débordement, 3D et second GPU. Le potentiel
RF-31 n'est pas un SDF certifié. RF-21, RF-31 et G-SOLVER restent ouverts.
