# RF-21 — coût Metal d'un cycle multi-niveau borné

12 octobre 2026. **Sonde Apple Metal hors backend et hors pas MPM.**
Le [prototype f64](rf21-pressure-multilevel-2026-10-12.md) avait réduit
les itérations à 108 pour 8 192 particules et 202 pour 100 k avec une
première agrégation 4×4, puis 2×2, un balayage de Jacobi pondéré avant
et après chaque correction, et les deux parités conservées. Pour vérifier
le coût que ce résultat masquait, le [générateur CPU](../../../scripts/rf21-multilevel-prototype.mjs)
exporte les matrices Galerkin, les transferts, le RHS et la solution d'un
cycle. Le [harnais Metal](../../../scripts/rf21-multilevel-gpu.mjs) applique
**un seul cycle** avec les [cinq noyaux de sonde](../../../src/next/mpm/multilevelSpmvProbe.wgsl).
La hiérarchie est reconstruite et chargée depuis le CPU à chaque essai ;
aucun de ces noyaux n'est branché au solveur produit.

Le résultat GPU correspond au cycle f64 converti en f32 avec une erreur
relative `1,21×10⁻⁷` à 8 192 et `1,12×10⁻⁷` à 100 k. Les quatre essais
de chaque taille rendent les mêmes bits ; aucune erreur GPU ou page.
Un cycle réduit la norme du RHS à 0,655 et 0,849 respectivement. Il ne
résout donc pas, à lui seul, la pression.

| Capture | Niveaux / passes GPU par cycle | Temps GPU de quatre essais, ms | Préparation hôte par essai, ms | Itérations f64 du PCG associé |
| --- | ---: | --- | --- | ---: |
| 8 192 | 5 / 29 | 0,243 ; 5,345 ; 0,864 ; 0,272 | 1,2–3,1 | 108 |
| 100 000 | 6 / 36 | 0,543 ; 0,525 ; 2,738 ; 1,231 | 14,5–15,9 | 202 |

Les horodatages GPU couvrent les passes du cycle dans une soumission.
La dispersion reflète cette machine partagée ; elle interdit d'en déduire
une cadence qualifiée. La préparation hôte comprend décodage du JSON,
création des buffers/groupes et chargement des matrices ; ce n'est pas
une mesure de construction GPU en produit. Même en prenant le **meilleur**
cycle observé à 100 k (`0,525 ms`), 202 cycles coûteraient environ
`106 ms` avant les produits et réductions PCG, la construction et
le reste du pas. C'est une projection indicative à partir du nombre
d'itérations f64, **pas** une exécution complète du PCG en f32. À 8 192,
la même projection dépasse `26 ms` pour les cycles seuls.

**Décision de travail :** ne pas intégrer ce V-cycle CSR à nombreux
dispatchs comme solution de performance RF-21. Il reste une preuve de
conditionnement et de faisabilité numérique ; une autre formulation ou
un solveur GPU réellement plus compact doit battre le coût complet
mesuré avant de poursuivre MPM vers G-SOLVER. Lancer la comparaison
physique et de coût du repli PBF prévue par RF-25/RF-S1, sans déclarer
encore G-SOLVER tranché. Préserver la publication conditionnelle du
prototype MPM ; RF-21, G0, les scènes RF-20 complètes, les corps et la
3D restent ouverts.

[Hiérarchie brute](../../../output/refonte-w1/rf21-pressure/multilevel-hierarchy.json)
et [mesures GPU](../../../output/refonte-w1/rf21-pressure/multilevel-gpu.json)
locales, ignorées par Git. Portly `tmp_1d71c969` (export), `tmp_51eb0bee`
et `tmp_0f91c30a` (Metal), codes 0 ; L1 `tmp_7c93db5e`, code 0 :
54 shaders, 2 972 fichiers historiques protégés. L1 initial
`tmp_e99ca31e` a détecté un identifiant WGSL réservé, corrigé avant
les mesures.
