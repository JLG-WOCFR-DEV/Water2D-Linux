# RF-21 — application GPU transactionnelle d'une pression nodale 2D

12 octobre 2026. **Brique GPU bornée, pas encore un solveur produit.** Le
[shader](../../../src/next/mpm/nodalPressureApply2d.wgsl) prend une pression
par cellule résolue en f64 par l'[oracle nodal](../../../tests/oracles/mpmNodalProjection.ts)
sur la grille du vrai [P2G MPM](../../../src/next/mpm/p2g.wgsl). Il applique
la transposée du même opérateur de divergence aux nœuds actifs, divise par
leur masse quantifiée, impose la vitesse normale nulle aux parois fixes
et enregistre la réaction par nœud. Il écrit une **grille candidate séparée** ;
la grille publiée de `updateGrid` reste intacte, y compris après refus.

Le [harnais Apple Metal](../../../scripts/rf21-pressure-apply-gpu.mjs) utilise
512 particules, 500 kg et 0,5 m³ nominaux, `dx=1/32 m`, `dt=1 ms`,
`g=−9,81 m/s²`, bassin 1×1 m ouvert en haut, module de sondage 50 kPa.
Il exécute `clear/countOccupancy/p2g/updateGrid` sur GPU, relit **cette**
grille pour l'oracle f64 avec masque du champ particulaire commun RF-31,
puis renvoie seulement les coefficients de pression en f32 à la passe
GPU. Ce transfert CPU→GPU est une instrumentation de spike, pas une voie
d'exécution admissible pour le backend final. Les coefficients sont en
unités d'impulsion de l'opérateur nodal, **pas** en pascals.

| Entrée horizontale | Cellules fluides | Itérations CPU / résidu relatif | Erreur max de vitesse GPU–f64 | Réaction GPU x/y (kg·m/s) | Résidu d'impulsion GPU max (kg·m/s) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 m/s | 512 | 15 / `7,56×10⁻¹⁶` | `5,00×10⁻⁹ m/s` | `0 / +4,445157` | `2,27×10⁻⁷` |
| 0,35 m/s | 512 | 115 / `9,23×10⁻¹¹` | `2,53×10⁻⁷ m/s` | `−93,698303 / +4,445157` | `4,32×10⁻⁶` |

Les réactions x/y de l'oracle diffèrent de celles du GPU d'au plus
`4,27×10⁻⁷ kg·m/s`. Chaque cas répète bit à bit la grille candidate et
les réactions dans un processus ; les métriques des deux processus
indépendants sont identiques. Une pression non nulle placée sur une
cellule sans support MPM donne `status=64`, et la grille publiée est
octet pour octet identique à son état avant la passe. Zéro erreur GPU,
page ou console dans les runs acceptés et dans le refus attendu.

[Brut local](../../../output/refonte-w1/rf21-pressure/gpu-apply-transactional.json)
et [répétition](../../../output/refonte-w1/rf21-pressure/gpu-apply-transactional-repeat.json)
ignorés par Git. Portly `tmp_779110d3`/`tmp_4b71e0bd`, codes 0.
L1 shader `tmp_d6eebff0`, code 0 : 27 compilations, zéro erreur et
2 972 fichiers historiques protégés inchangés. L0 `tmp_8bef519d`,
code 0 : lint, typage, build, 1 619 tests/207 fichiers, paramètres,
2 327 liens sans nouveau cassé et `git diff --check`.

**Raccordement restant :** construire le champ particulaire et résoudre
la pression sur GPU à chaque pas, avec convergence, coût, budget et
refus bornés ; ne publier la candidate qu'après acceptation, puis
enchaîner G2P et le couplage eau–corps sans lecture CPU synchrone.
Étendre aux frontières mobiles, au monde extérieur, au débordement et
au 3D avant G-SOLVER. Cette preuve d'un opérateur 2D sur Apple Metal
ne qualifie ni RF-20/21/23/24/31 ni G0/G-SOLVER.
