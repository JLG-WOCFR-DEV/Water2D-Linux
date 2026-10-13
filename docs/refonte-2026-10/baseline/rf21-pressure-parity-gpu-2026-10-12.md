# RF-21 — structure de l'opérateur de pression nodal

12 octobre 2026. **Diagnostic GPU Apple Metal, hors backend produit.**
Le [pas complet à grande taille](rf21-pressure-large-step-gpu-2026-10-12.md)
avait isolé le CG comme coût dominant et montré un refus à 100 k particules.
Avant de choisir un préconditionneur, la
[sonde](../../../scripts/rf21-pressure-apply-gpu.mjs) applique directement
l'[opérateur GPU](../../../src/next/mpm/nodalPressureOperator2d.wgsl) à des
pressions synthétiques sur des grilles entièrement fluides, de masse nodale
uniforme `1 kg`, sans verrouillage des parois et avec `dx=1/32 m`. Le shader,
la discrétisation et les lectures GPU sont ceux du solveur RF-21 ; ce test
ne mesure ni un pas physique complet ni la convergence CG.

Une impulsion de pression intérieure donne exactement le stencil attendu :
`A[p]` vaut `+2048` sur la cellule source, `−512` sur chacune des quatre
voisines **diagonales**, et zéro sur les voisines axiales et ailleurs.
Les couplages diagonaux conservent la parité `x+y` ; les cellules paires et
impaires forment donc deux sous-ensembles indépendants dans cet opérateur
uniforme. Une pression constante et une pression en damier `(-1)^(x+y)`
produisent toutes deux une réponse nulle à l'intérieur. La réponse restante
vient des cellules de bord, dont les voisines extérieures sont prises à zéro.
L'alternance par colonnes `(-1)^x` produit au contraire `4096 p` à l'intérieur.

| Côté de grille | Erreur du stencil et de l'intérieur damier/colonnes | Quotient `pᵀAp / pᵀp`, constant | Damier | Colonnes |
| ---: | ---: | ---: | ---: | ---: |
| 36 | 0 | 112,198 | 112,198 | 3 983,802 |
| 128 | 0 | 31,875 | 31,875 | 4 064,125 |
| 320 | 0 | 12,780 | 12,780 | 4 083,220 |

Le quotient du damier décroît avec la part relative du bord, tandis que celui
des colonnes reste proche de 4096. Ce mode haute fréquence agit comme un
second mode de pression faiblement contraint. Le découplage est **prouvé pour
la grille synthétique uniforme**, mais la part de ce mode dans les 1 024
itérations du cas 100 k réel n'est pas mesurée. Son comportement avec masses
irrégulières, frontières et surface libre reste à sonder. Un multigrille
construit directement sur ce stencil risquerait de mal traiter ce mode ;
ceci est une hypothèse de conception, pas un verdict de performance.

La [comparaison sur les entrées GPU réelles](rf21-pressure-conditioning-2026-10-12.md)
montre ensuite que le damier est très peu excité dans ces deux RHS et qu'un
opérateur à cinq points uniforme demande davantage d'itérations. Le mode
reste un défaut structurel à surveiller pour d'autres états, mais il n'est
pas établi comme cause principale du refus à 100 k. Une solution de flux
de faces demanderait aussi P2G, correction et G2P cohérents. Garder la
publication conditionnelle et le repli PBF sous G-SOLVER ; ne pas augmenter
le plafond CG pour masquer le refus. RF-21, G0 et G-SOLVER restent ouverts.

[Mesures brutes](../../../output/refonte-w1/rf21-pressure/gpu-operator-structure.json)
locales, ignorées par Git. Portly `tmp_c6801642` puis `tmp_f2a9ea62`, codes 0 ;
trois tailles, aucune erreur GPU/page. Les nombres de cette note proviennent
de la seconde sonde ; elle ne qualifie ni FPS ni autre GPU.
