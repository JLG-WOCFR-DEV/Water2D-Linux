# RF-21 — passage à l'échelle d'un pas MPM 2D complet

12 octobre 2026. **Diagnostic Apple Metal, hors backend produit.** La
[chaîne GPU](../../../scripts/rf21-pressure-apply-gpu.mjs) utilise le
[champ indexé](rf21-pressure-bins-gpu-2026-10-12.md) et exécute dans une
soumission P2G → champ/RHS → CG → pression → G2P → publication conditionnelle.
La [réduction CG](../../../src/next/mpm/nodalPressureCg2d.wgsl) cumule désormais
les sommes partielles par pas de 256 lanes, jusqu'à 4 096 groupes admis.
Six comptes de 1 à 4 096, dont **256, 257 et 402**, donnent exactement la
somme CPU entière prévue. Les cinq cas 512 particules existants restent
valides, et l'échec du solveur ou des bornes ne publie aucune grille.

Les deux fixtures SI sont des nappes régulières dans un bac à parois fixes,
`dt=1 ms`, gravité `9,81 m/s²`, vitesse horizontale initiale `0,35 m/s`.
L'admission de cette sonde est `|v|≤2 m/s`, `|affine|≤512 s⁻¹`, choisis
après l'observation des maxima du premier essai (1,24 m/s et 278 s⁻¹) ;
ce ne sont pas des seuils produit. Les critères du CG restent récurrence
`10⁻⁵`, vrai résidu `5×10⁻⁴`. Le premier essai à 256 itérations a refusé
les deux tailles ; 8 192 particules dépassaient aussi l'ancienne borne
affine de `32 s⁻¹`, 100 k dépassaient affine et vitesse `1 m/s`.

| Mesure avec plafond 1 024 itérations | 8 192 particules | 100 000 particules |
| --- | ---: | ---: |
| Grille nodale / groupes CG | 133×69 / 36 | 325×318 / 402 |
| Masse candidate | 500 kg | 976,5625 kg |
| Itérations exécutées avant convergence/refus | 278 | 1 024 |
| Vrai résidu relatif | `1,19×10⁻⁴` | `1,68×10⁻³` |
| Statut GPU / échec solveur | 0 / 0 | 0 / 1024 |
| Publication | **Acceptée** | **Refusée**, grille inchangée |
| GPU P2G + champ et transferts préparatoires | 0,186 ms | 1,687 ms |
| GPU CG, résidu vrai compris | 29,418 ms | 96,493 ms |
| GPU après CG, application + G2P + publication | 0,058 ms | 0,161 ms |
| **GPU total du pas** | **29,663 ms** | **98,342 ms** |

Les temps proviennent de bornes `timestamp-query` autour des passes dans
une seule soumission, sans lecture CPU intermédiaire. Ils caractérisent ce
build, ces entrées et cet Apple Metal sur une machine non isolée ; une autre
exécution a donné exactement les mêmes statuts, résidus, nombres d'itérations
et agrégats des particules candidates, sans qualification de dispersion des temps.
La chaîne encode 1 024 itérations même lorsque le cas 8 192 converge à 278 ;
les passes ultérieures restent lancées. Le vrai coût CG est donc majoritaire
et dépasse déjà la cible de `16,67 ms` par frame du RF-21, avant rendu.
Le cas 100 k ne constitue **pas** un pas réussi : sa grille n'a pas été
publiée malgré une candidate de masse conservée.

La [préparation seule à 100 k](rf21-pressure-bins-gpu-2026-10-12.md) reste
correcte sur ses sondes ; elle ne suffisait pas à valider la chaîne. La
réduction étendue supprime le plafond de 65 536 cellules, mais la convergence
et les dispatchs fixes du CG sont désormais les limites mesurées.
[Premier essai à 256](../../../output/refonte-w1/rf21-pressure/gpu-binned-full-large.json),
[essai à 1 024](../../../output/refonte-w1/rf21-pressure/gpu-binned-full-large-1024.json)
et [répétition chronométrée](../../../output/refonte-w1/rf21-pressure/gpu-binned-full-large-timed.json)
restent locaux, ignorés par Git. Portly `tmp_fc315378`, `tmp_ef3c3e6f`,
`tmp_8df67b5c`, codes 0 ; compilation L1 `tmp_59843208`, code 0 : 39 shaders.
L0 `tmp_82b14ef7`, code 0 : lint, typage, build et 1 619 tests/207 fichiers ;
paramètres `tmp_ad9cf0d2` exacts, liens `tmp_3901f829` : 2 377 vérifiés,
zéro nouveau cassé ; `git diff --check` propre, roadmap 120 lignes.

**Décision de travail :** ne pas augmenter simplement le plafond CG pour
présenter 100 k comme acquis. Étudier un préconditionnement/multigrille ou
une autre stratégie de projection, puis comparer au repli PBF selon G-SOLVER.
Établir le bilan d'impulsion, la dissipation, la surface, les fronts mobiles,
les corps et la 3D avant toute acceptation RF-21. G0 et G-SOLVER restent
ouverts ; aucun seuil de performance n'est qualifié par ce seul run.
