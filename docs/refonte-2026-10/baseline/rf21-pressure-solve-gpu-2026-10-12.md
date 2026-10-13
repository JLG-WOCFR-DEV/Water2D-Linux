# RF-21 — résolution de pression 2D sur la vraie grille MPM GPU

12 octobre 2026. **Chaîne de recherche Apple Metal, hors backend produit.**
Les [particules P2G](../../../src/next/mpm/p2g.wgsl) alimentent le
[masque et le RHS](../../../src/next/mpm/nodalPressurePrepare2d.wgsl) GPU.
Un [opérateur matriciel implicite](../../../src/next/mpm/nodalPressureOperator2d.wgsl)
applique `A = D M⁻¹ Dᵀ` avec la masse réelle des nœuds et la même contrainte
normale aux parois fixes que l'[oracle f64](../../../tests/oracles/mpmNodalProjection.ts).
Le [gradient conjugué](../../../src/next/mpm/nodalPressureCg2d.wgsl) réduit
ses produits scalaires sur GPU, sans lecture CPU dans la résolution ; une
dernière application de `A` vérifie le **vrai résidu**. L'opérateur
[applique la pression](../../../src/next/mpm/nodalPressureApply2d.wgsl)
sur une grille candidate ; G2P lit cette candidate, puis la grille est
publiée seulement si solveur, application et G2P sont acceptés. Les
particules suivantes restent dans un tampon candidat. La pression n'est
plus envoyée par l'oracle CPU.

Le [harnais](../../../scripts/rf21-pressure-apply-gpu.mjs) fixe avant mesure
`dx=1/32 m`, `dt=1 ms`, grille 37×37, eau homogène 512 ou 256 particules,
tolérance de récurrence `10⁻⁵`, vrai résidu `5×10⁻⁴`, maximum 256 itérations.
Les entrées sont repos, impulsion horizontale, déformation légère, bord
libre ondulé et demi-volume. Le CPU f64 sert uniquement de comparaison.

| Cas | Cellules fluides | Itérations GPU | Vrai résidu relatif GPU | Erreur max pression vs f64 | Erreur max vitesse nodale vs f64 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Repos | 512 | 15 | `1,28×10⁻⁶` | `4,84×10⁻¹⁰` | `5,00×10⁻⁹ m/s` |
| Impulsion 0,35 m/s | 512 | 80 | `1,31×10⁻⁵` | `3,41×10⁻⁷` | `7,27×10⁻⁶ m/s` |
| Déformation 0,12 maille | 512 | 93 | `1,22×10⁻⁵` | `4,46×10⁻⁷` | `4,48×10⁻⁶ m/s` |
| Bord libre ondulé | 512 | 114 | `1,23×10⁻⁵` | `3,67×10⁻⁷` | `3,95×10⁻⁶ m/s` |
| Demi-volume | 256 | 65 | `1,23×10⁻⁵` | `9,69×10⁻⁸` | `1,93×10⁻⁶ m/s` |

Zéro cellule de masque diffère de l'oracle sur les cinq cas ; le bord ondulé
montre huit cellules où ce masque physique candidat diffère du **seuil de
masse**, sans divergent GPU/CPU. Le résidu maximal du bilan nodal avec
réaction de paroi est `3,47×10⁻⁶ kg·m/s`. Après publication GPU, l'écart
G2P maximal face à l'interpolation de la grille f64 est
`2,93×10⁻⁶ m/s` en vitesse et `1,68×10⁻⁴ s⁻¹` en affine. L'impulsion révèle
une affine `16,63 s⁻¹`, supérieure à l'ancienne borne de harnais `1 s⁻¹` ;
la borne d'admission, avec son plan d'entiers fixes recalculé, vaut désormais
`32 s⁻¹`. Elle ne constitue pas un seuil physique validé pour le produit.

Sur le demi-volume, **une seule soumission GPU** enchaîne P2G → préparation
→ résolution → application → G2P sur candidate → publication, sans lecture entre passes ;
la grille et les particules finales sont identiques bit à bit au parcours
inspecté. Les deux processus indépendants donnent le même SHA-256
`3bf7c2e1a4ce0f2758d53c3f6bfcf4e379f39b7d68cfce42b7ab8d1743b87585`.
Une pression sans support (`status=64`), un solveur limité à une itération
(`1024`) et 4 097 particules dans la préparation (`256`) ne modifient pas
la grille publiée. Une borne affine G2P abaissée à zéro (`status=8`) laisse
également la grille d'entrée intacte. Le tampon de particules suivant n'est
jamais commité dans ces refus. Zéro erreur GPU/page/console.
[Brut local](../../../output/refonte-w1/rf21-pressure/gpu-cg-g2p.json)
et [répétition](../../../output/refonte-w1/rf21-pressure/gpu-cg-g2p-repeat.json)
ignorés par Git. Portly `tmp_237d3d4a`/`tmp_b3581b0a`, codes 0.
L1 catalogue `tmp_22a95f20`, code 0 : 36 shaders compilés et 2 972
fichiers historiques protégés inchangés. L0 final `tmp_76b86104`, code 0 :
lint, typage, build et 1 619 tests/207 fichiers ; paramètres
`tmp_a889f7e9` exacts, liens `tmp_a3673b5d` : 2 348 vérifiés, zéro
nouveau cassé ; `git diff --check` propre.

**Limites :** le champ balaie `O(cellules × particules)` et refuse plus de
4 096 particules ; le CG encode jusqu'à 256 itérations, même après
convergence. Les mises à jour s'arrêtent mais l'opérateur et les réductions
continuent. Aucun coût par passe,
FPS ou budget 100 k n'est acquis. Un pas sur cinq formes initiales ne prouve
ni repos prolongé GPU, ni vague réfléchie, ni débordement, ni couplage aux
corps, ni 3D. Le potentiel n'est pas un SDF certifié. Accélérer le champ,
mesurer et réduire le coût du solveur, qualifier les scènes RF-20 et
enchaîner plusieurs pas avant toute intégration RF-23 ou décision G-SOLVER.
