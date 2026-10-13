# RF-21 — prototype multi-niveau sur l'opérateur de pression capturé

12 octobre 2026. **Prototype f64 CPU borné, hors backend.** Le
[diagnostic de conditionnement](rf21-pressure-conditioning-2026-10-12.md)
avait montré que l'opérateur nodal réel, avec ses masses et parois, demande
1 282 itérations CG pour atteindre un vrai résidu relatif inférieur à
`10⁻⁵` à 100 k particules. Un Jacobi diagonal ne réduit pas ce coût.
Le [prototype](../../../scripts/rf21-multilevel-prototype.mjs) emploie
exactement le masque, le RHS f32, les masses nodales converties et les parois
de la [capture GPU](../../../output/refonte-w1/rf21-pressure/gpu-binned-operator-input.json).
La matrice f64 est assemblée comme `D M⁻¹ Dᵀ` à partir des quatre cellules
adjacentes de chaque nœud, puis agrégée par Galerkin `Pᵀ A P`.

Chaque groupe conserve séparément les deux parités `x+y` afin de ne pas
éliminer le mode damier identifié par la
[sonde précédente](rf21-pressure-parity-gpu-2026-10-12.md). Le cycle utilise
un ou plusieurs balayages de Jacobi pondéré (`ω=0,65`) avant et après la
correction grossière ; le dernier niveau, 30 ou 60 inconnues, est résolu
en f64 par Cholesky. Le cycle sert de préconditionneur à CG. Une première
agrégation 2×2 ou 4×4 est comparée ; les suivantes sont 2×2. Il s'agit
d'un choix exploratoire, sans adaptation dynamique de la physique aux FPS.

La matrice assemblée reproduit l'application nodale indépendante sur un
vecteur-sonde à erreur relative maximale `4,04×10⁻¹⁶` sur les deux tailles.
Les coefficients sont symétriques à l'arrondi observé ; pour deux sondes,
le préconditionneur donne une énergie positive et une erreur de symétrie
relative au plus `4,95×10⁻¹⁸`. Les résidus **vrais**, recalculés avec la
matrice d'origine, restent inférieurs à `10⁻⁵`. Une pression damier
manufacturée, convertie en RHS par cette même matrice, converge aussi
en 20 itérations à 8 192 et 30 à 100 k avec le cycle à deux balayages.
Ces contrôles portent sur ces entrées, pas sur toutes les scènes RF-20.

| Entrée | CG f64 sans préconditionnement | Multi-niveau 2×2 initial, 2 balayages | Multi-niveau 4×4 initial, 1 balayage | 4×4 initial, 2 balayages |
| --- | ---: | ---: | ---: | ---: |
| 8 192 particules | 278 itérations | 72 ; vrai résidu `9,95×10⁻⁶` | 108 ; `9,39×10⁻⁶` | 81 ; `9,41×10⁻⁶` |
| 100 000 particules | 1 282 itérations | 158 ; `7,83×10⁻⁶` | **202** ; `8,88×10⁻⁶` | 159 ; `8,72×10⁻⁶` |

Le nombre d'itérations seul est trompeur. En comptant chaque balayage et
le calcul du résidu aux différents niveaux selon leurs nombres de
coefficients non nuls, le cas 100 k représente **au minimum** environ
1 377 produits fins équivalents pour 2×2/1 balayage, 1 690 pour
2×2/2, **953 pour 4×4/1**, et 1 145 pour 4×4/2, contre 1 282
applications de l'opérateur sans préconditionnement. À 8 192, 4×4/1 en
compte environ 516 contre 278. Ce proxy **exclut** construction de la
hiérarchie à chaque état, lissage vectoriel, restrictions/prolongations,
réductions CG, synchronisations, mémoire et rendu. Les millisecondes du
script CPU ne prédisent pas les millisecondes Metal. Aucun budget 60 fps
n'est donc acquis.

**Décision de travail :** retenir 4×4/1 comme candidat pour un prototype
GPU limité, avec mesure séparée de la construction, du solveur et du pas
complet, répétitions, vrai résidu et refus sans publication. Refaire les
essais sur écoulements, fronts libres, parois, corps et débordement ; comparer
ensuite au repli PBF dans G-SOLVER. Il ne faut ni intégrer ce cycle CPU au
produit ni annoncer RF-21 terminé. La qualification 3D, le second GPU et G0
restent ouverts.

La [mesure Metal suivante](rf21-pressure-multilevel-gpu-2026-10-12.md)
écarte **cette implémentation CSR à 29–36 dispatchs par cycle** comme
solution de cadence : le meilleur cycle 100 k observé dure `0,525 ms`,
avant construction et itérations PCG. Les résultats f64 ci-dessus
restent des preuves de conditionnement, non un gain produit.

[Mesures brutes](../../../output/refonte-w1/rf21-pressure/multilevel-prototype.json)
locales et ignorées par Git. Portly `tmp_432e1f3f`, `tmp_aed89639`,
`tmp_6f0869a9`, codes 0 ; aucune campagne GPU nouvelle, la capture
Metal est celle du diagnostic de conditionnement.
