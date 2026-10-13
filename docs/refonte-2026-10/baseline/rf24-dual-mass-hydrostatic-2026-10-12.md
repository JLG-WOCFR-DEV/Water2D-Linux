# RF-24 — masse duale des faces du disque coupé

12 octobre 2026. Le [diagnostic des cellules coupées](rf24-cut-cell-hydrostatic-2026-10-12.md) a obtenu l'aire du vrai cercle, mais le corps neutre dérivait encore. La géométrie ne suffit pas à définir l'inertie du fluide : le [harnais géométrique](../../../scripts/rf24-cut-cell-geometry-study.mjs) compare les masses `ρ × ouverture de face × dx` aux **aires d'eau réelles des cellules duales** des faces horizontales portant la vitesse verticale. Le [solveur f64](../../../scripts/rf24-cut-cell-hydrostatic.mjs) garde exactement les mêmes contraintes, forces et frontières pour comparer les deux masses. Toute vitesse est en SI et la gravité n'est appliquée qu'une fois.

À `dx=1 cm`, disque centré, la somme des aires duales dynamiques verticales de l'eau vaut `0,462761066 m²`. La formule par ouverture attribue `0,463167401 m²`, soit `0,406 kg` de trop pour `ρ=1 000 kg/m³`. Le volume dual réel des faces **actives** donne `0,462735584 m²` ; les `0,000025482 m²` restants appartiennent à des faces entièrement fermées par le disque et n'ont pas de degré de liberté fluide. La demi-masse fictive des faces de contact ajoute à elle seule `0,001884393 m²` d'inertie verticale projetée ; le contact avec masses duales monte à `0,464619977 m²`. Ces chiffres décrivent l'inertie discrète, pas une nouvelle masse d'eau physique.

| `dx` | Neutre, masse par ouverture + substitution | Neutre, masse duale + substitution | Neutre, masse duale + contact |
| ---: | ---: | ---: | ---: |
| 4 cm | `−0,002654 m/s` | `−0,000170 m/s` | `−0,006060 m/s` |
| 2 cm | `−0,000958 m/s` | `+0,00006855 m/s` | `−0,003001 m/s` |
| 1 cm | `−0,000342 m/s` | `−0,000000519 m/s` | `−0,001562 m/s` |

Avec masse duale et substitution, la bille légère monte (`+0,024933 m/s`) et la lourde descend (`−0,026041 m/s`) à `1 cm`. La presque-nullité du neutre centré **ne qualifie pas le modèle** : sur quatre positions sous-maille, `|v_y|` atteint `0,0002671 m/s` à 2 cm et `0,0001635 m/s` à 1 cm. À `5 mm`, deux positions verticales donnent `+0,00001942` et `+0,00007073 m/s` ; le cas vertical décalé diminue d'environ `2,31×` de 1 cm à 5 mm, tandis que le cas centré change de signe. Le défaut de premier moment de pression mesuré précédemment demeure. Le harnais vérifie divergence, bilan d'impulsion avec réaction des parois, énergie de projection et sens léger/lourd, mais n'exécute qu'un sous-pas sans transport.

Portly `tmp_e891ccdf` (bilan de masse) et `tmp_ac20ccee` (projection), codes 0 : deux JSON octet pour octet identiques pour chaque étude. SHA-256 `0b432d1df1a744b29a7aa7ea5ff0cba736d52b760ebae1be9c03289c071f1422` pour `output/refonte-w1/rf24-cut-cell-mass-a.json` et `950439dc20ab806014e75513f1f1b5a78902723c160f39028b61dcc1b68db555` pour `output/refonte-w1/rf24-cut-cell-dual-a.json` (bruts locaux ignorés).

**Décision de prototype :** garder le volume dual des faces comme candidat à revérifier, supprimer l'hypothèse de demi-masse d'interface du cas courbe. Il manque encore une représentation conservative du premier moment de pression, du fluide associé aux faces entièrement fermées, du mouvement sur plusieurs pas et de l'immersion partielle. Aucune poussée analytique indépendante n'est ajoutée. Pas de portage GPU/backend, de validation RF-24 ou de décision G-SOLVER/G0.
