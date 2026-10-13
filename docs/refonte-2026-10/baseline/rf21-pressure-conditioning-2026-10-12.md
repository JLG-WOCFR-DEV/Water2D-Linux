# RF-21 — conditionnement de la projection sur les états mesurés

12 octobre 2026. **Diagnostic borné, non intégré au produit.** Le
[pas GPU complet](rf21-pressure-large-step-gpu-2026-10-12.md) a montré le
refus à 100 k particules. La [sonde de parité](rf21-pressure-parity-gpu-2026-10-12.md)
avait identifié un damier faiblement contraint sur grille uniforme, mais
ne prouvait pas son rôle dans ce refus. Le
[harnais GPU](../../../scripts/rf21-pressure-apply-gpu.mjs) exporte ici, après
P2G et préparation du RHS, **le même masque, le même RHS f32, les mêmes masses
nodales à virgule fixe converties en f32 et la géométrie des parois** que
ceux transmis au CG. Le [comparateur f64](../../../scripts/rf21-operator-topology-compare.mjs)
rejoue l'opérateur nodal avec ces entrées. Il compare aussi deux opérateurs
à masses uniformes, nodal diagonal et flux de faces à cinq points, sur ce
masque et ce RHS. Les unités et amplitudes diffèrent entre opérateurs ;
leurs nombres d'itérations sont une comparaison de conditionnement pour cette
entrée, **pas** une comparaison de pas MPM ou de fidélité physique.

Les variantes CPU utilisent une récurrence CG arrêtée à `10⁻⁵`,
avec vrai résidu recalculé en f64. La limite GPU est 1 024 itérations,
avec vrai résidu admissible `5×10⁻⁴`. Les calculs CPU vont jusqu'à 4 096
itérations pour observer la convergence. Un préconditionneur Jacobi emploie
la diagonale exacte de l'opérateur nodal mesuré ; deux cellules sans degré
de liberté au cas 8 192 ont RHS nul et restent hors préconditionnement.

| Entrée | GPU nodal f32 | Nodal f64, masse uniforme | Faces f64, masse uniforme | Nodal f64, masses/parois mesurées | Même opérateur + Jacobi |
| --- | ---: | ---: | ---: | ---: | ---: |
| 8 192, grille 132×68 | 278 ; vrai résidu `1,19×10⁻⁴`, accepté | 130 | 184 | **278**, vrai résidu `8,65×10⁻⁶` | 297 |
| 100 k, grille 324×317 | 1 024 ; vrai résidu `1,68×10⁻³`, refusé | 423 | 601 | **1 282**, vrai résidu `9,50×10⁻⁶` | 1 357 |

À 100 k, le CG f64 sur **l'opérateur réel mesuré** est encore à
`1,32×10⁻³` de résidu relatif de récurrence après 1 024 itérations ;
le GPU f32 est à `1,68×10⁻³` de vrai résidu. Le f64 dépasse donc aussi
le plafond actuel. La précision f32 ajoute une erreur, mais ne suffit pas
à expliquer le refus. Les mêmes masses/parois donnent exactement 278
itérations en f64 et sur le GPU à 8 192 ; cela appuie la fidélité du
rejeu opérateur pour cette fixture. Le damier est très peu présent dans
le RHS mesuré (corrélation normalisée 0 à 8 192 et `1,26×10⁻⁴` à 100 k).

**Décision de travail :** le seul remplacement par le stencil MAC à masse
uniforme ne réduit pas les itérations sur ces RHS ; de plus, il demanderait
un P2G/G2P à faces et des masses de faces cohérents qui ne sont pas réalisés.
Le Jacobi diagonal ne résout pas le coût : 297 contre 278 et 1 357 contre
1 282 itérations. Ne pas l'intégrer comme « correction ». Prototyper une
accélération multi-niveau ou une autre méthode qui traite les modes lents
sur les **masses mesurées**, avec vrai résidu, impulsions et publication
conditionnelle, puis comparer le coût complet au repli PBF dans G-SOLVER.
Un plafond CG simplement augmenté pourrait accepter ce cas mais empirerait
le budget GPU déjà mesuré. RF-21/G-SOLVER restent ouverts ; les masses de
faces, la surface libre, la 3D, le couplage aux corps et le second GPU ne
sont pas qualifiés par cette sonde.

[Capture GPU brute](../../../output/refonte-w1/rf21-pressure/gpu-binned-operator-input.json)
et [comparaison f64](../../../output/refonte-w1/rf21-pressure/operator-topology-compare.json)
locales, ignorées par Git. Portly `tmp_a86880b8`, `tmp_e151c9f6`,
`tmp_69765cc0`, `tmp_d2629ce1`, codes 0 sauf la première tentative
Jacobi `tmp_da016ca2` (code 1) : une cellule masquée sans degré de liberté
avait une diagonale nulle et un RHS nul ; le prototype la traite
explicitement. Aucune erreur GPU/page dans les runs achevés. Les temps CPU
du script ne servent pas de comparaison de performance avec Metal.
