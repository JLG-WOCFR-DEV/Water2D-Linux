# RF-20/23 — projection 3D f64 du rebord au plateau

12 octobre 2026. Suite au [premier projecteur nodal 3D](rf23-nodal-pressure3d-prototype-2026-10-12.md), l'[oracle MPM](../../../tests/oracles/mpmReference.ts) ajoute une boîte extérieure statique, avec contact nodal et collision balayée identiques aux helpers du pilote produit. Le [projecteur de pression](../../../tests/oracles/mpmNodalProjection3d.ts) bloque la vitesse normale sur les mêmes faces et comptabilise leur réaction dans l'impulsion externe. La boîte exige deux cellules de séparation du bac. Cela reste un **prototype f64 borné**, sans backend GPU ni surface rendue.

Le [harnais reproductible](../../../scripts/rf23-plateau-pressure-oracle.ts) lance une ou huit particules à travers le rebord vers un plateau horizontal. Bac `[0,5,0,8,0,5]`–`[1,5,1,5,1,5] m`, plateau `[0,3,0,25,0,3]`–`[2,1,0,45,2,1] m`, `K=10 kPa`, gravité `9,81 m/s²`, `J=det(F)`, durée `0,9 s`. Le ratio est le volume matériel `ΣV₀J/V₀`; les extrema portent sur **tous les pas acceptés**, les fins sur la durée complète seulement quand le cas aboutit.

| Grille et pas | Cas | Minimum–maximum sans projection | Minimum–maximum avec projection | Final avec projection |
| --- | --- | ---: | ---: | ---: |
| `dx=0,1 m`, `dt=1,5 ms` | 1 particule | 0,55124–1,54409 | **0,90824–1,00119** | 0,99634 |
| idem | 8 particules | 0,58489–1,31307 | **0,96616–1,06304** | 1,02130 |
| `dx=0,1 m`, `dt=0,75 ms` | 1 particule | 0,56461–1,50533 | **0,95205–1,00072** | 0,99651 |
| idem | 8 particules | 0,59492–1,31343 | **0,97048–1,02510** | 1,01724 |
| `dx=0,075 m`, `dt=1,5 ms` | 1 particule | 0,55430–1,54680 | **0,90500–1,00591** | 0,99847 |
| idem | 8 particules | 0,74134–1,20486¹ | **0,94165–1,00000** | 0,96155 |
| `dx=0,075 m`, `dt=0,75 ms` | 1 particule | 0,56999–1,50238 | **0,94822–1,00724** | 0,99901 |
| idem | 8 particules | 0,69577–1,19730¹ | **0,95651–1,00008** | 0,97657 |

¹ Les deux trajets à huit particules **sans projection** sur la grille fine échouent respectivement aux pas 587 et 1172 : une particule sort du support complet de la grille. Leurs extrema ne couvrent donc pas `0,9 s` et aucun ratio final n'est qualifié. Cette variation de `dx` n'établit pas une convergence spatiale ; la géométrie, le masque et le support de grille doivent être revus avant portage.

Le plateau produit une réaction verticale positive dans les cas aboutis. Le premier voisinage probable du plateau apparaît vers les pas 441–459 à `1,5 ms` et 882–930 à `0,75 ms` ; c'est un **repère heuristique**, obtenu avec `y < sommet + 1,5 dx` et une réaction verticale totale positive. Le compteur de contact particulaire agrège bac et plateau : 24 contacts dans le seul cas projeté à huit particules, `dx=0,075 m`, `dt=1,5 ms`, dont le premier au pas 263, **avant** ce voisinage. Il ne permet pas d'attribuer ces contacts au plateau. Une réaction nodale existe même quand aucun centre de particule ne touche la boîte.

Sur tous les pas acceptés, la masse relative varie de moins de `10⁻¹²` et le bilan de quantité de mouvement, avec force externe et réaction, reste sous `10⁻¹⁰ kg·m/s`. La projection ne crée pas d'énergie cinétique de grille mesurable. Cependant, le masque exclut jusqu'à **32,3 % de la masse cellulaire** dans le cas projeté à huit particules sur `dx=0,1 m`. La baisse de dérive volumique ne suffit donc pas à qualifier un fluide dense ni son rendu.

L'[instrumentation du changement de canal](../../../scripts/rf23-volume-cause-oracle.ts), sur le trajet précédent de `0,6 s`, mesure à `dt=1,5 ms` un saut relatif maximal de volume au changement de `0,0400 %` à huit particules sans projection et `0,00152 %` avec projection ; hors changement, les maxima atteignent respectivement `0,754 %` et `0,0316 %`. Le changement instantané de canal n'explique donc pas, à lui seul, la dérive dominante. Le **flux et la pression entre canaux** restent néanmoins non résolus physiquement.

Oracles Portly `tmp_74d1ce55` (canal), `tmp_91abc0de`/`tmp_2019c779` (`dx=0,1 m`) et `tmp_32da3aa0`/`tmp_5e6cf082` (`dx=0,075 m`), codes 0 ; résultats locaux ignorés sous `output/rf23-{channel-handoff,plateau-pressure}-*.json`. [Test ciblé](../../../tests/mpmNodalProjection3d.test.ts) : réaction du plateau et fermeture d'impulsion/énergie. La prochaine étape est d'isoler les réactions bac/plateau, d'étendre le domaine du témoin fin et de mesurer masque/convergence sur un jet plus dense, avant prototype GPU. RF-20/23/31, G-SOLVER, G-RENDER et G0 restent ouverts.

Validation ciblée `tmp_3856530c`, code 0 : typage et 12 tests/2 fichiers, dont garde de séparation bac–plateau. L0 `tmp_a2085459`, code 0 : lint, typage, 1 740 tests/229 fichiers, build, paramètres exacts, 2 693 liens sans nouveau cassé, diff propre et roadmap à 120 lignes.
