# RF-24 — projection variationnelle eau–bille, pression intérieure bornée

12 octobre 2026. Suite au [défaut du premier moment](rf24-hydrostatic-moment-2026-10-12.md), le [prototype f64](../../../scripts/rf24-variational-hydrostatic.mjs) compare eau et bille sur les mêmes cellules duales d'une grille MAC. Chaque face porte une aire d'eau et une aire de solide complémentaires, intégrées sur la géométrie du disque. La pression agit sur l'eau par son gradient et sur le corps par la somme du gradient pondéré par l'aire solide, dans une seule minimisation d'énergie cinétique. Cette construction suit le principe et l'opérateur `J` de [Batty, Bertails et Bridson (2007)](https://www.cs.ubc.ca/~rbridson/docs/batty-siggraph2007-variationalcoupling.pdf), §2–3 ; le harnais et ses résultats sont propres à Water2D.

Le premier essai laissait chaque pression intérieure au disque libre. Pour les corps léger et lourd, un mode quasi nul a produit des pressions énormes et des vitesses fictives sur des faces sans eau, malgré un petit résidu linéaire. Ce n'était pas une solution physique. Le candidat borné fixe donc **la correction de pression** dans les cellules entièrement solides à zéro autour du profil hydrostatique initial ; les cellules contenant de l'eau restent inconnues. Cette prolongation intérieure est une hypothèse du prototype, pas un contrat de moteur.

Le test applique une seule fois `g=9,81 m/s²` pendant `dt=1/120 s` à l'eau et au corps. Il inclut une surface libre à pression nulle en haut et des parois fixes sur les trois autres côtés. Aucune poussée d'Archimède indépendante n'est ajoutée. Pour densité égale, `p(y)=ρg(y_surface−y)` annule les vitesses de l'eau et de la bille ; pour densité moitié/double, le solveur conjoint produit une vitesse respectivement positive/négative.

| Taille de maille | Décalage vertical | Bille légère, `v_y` | Bille neutre, `v_y` | Bille lourde, `v_y` |
| ---: | ---: | ---: | ---: | ---: |
| 2 cm | 0 | `+0,028690 m/s` | `≈0` | `−0,027951 m/s` |
| 2 cm | `dx/4` | `+0,030416 m/s` | `≈0` | `−0,028746 m/s` |
| 1 cm | 0 | `+0,027133 m/s` | `≈0` | `−0,027191 m/s` |
| 1 cm | `dx/4` | `+0,037564 m/s` | `≈0` | `−0,031586 m/s` |
| 5 mm | 0 | `+0,034201 m/s` | `≈0` | `−0,030333 m/s` |
| 5 mm | `dx/4` | `+0,041221 m/s` | `≈0` | `−0,032810 m/s` |

Sur les 24 cas calculés (trois résolutions, placements sous-maille et trois densités), erreur maximale d'aire solide `1,30×10⁻¹³`, vitesse neutre `1,07×10⁻¹⁴ m/s`, vitesse d'eau au neutre `1,82×10⁻¹⁵ m/s`, résidu d'impulsion verticale avec réaction des parois `1,35×10⁻¹¹ N·s`, résidu relatif linéaire `9,99×10⁻⁹`. L'énergie cinétique après projection ne dépasse pas celle avant projection. Les assertions de ces bornes, du sens léger/lourd et des aires sont dans le harnais. Deux JSON identiques pour les cas 2/1 cm, Portly `tmp_7f8fd0cf`, code 0, SHA-256 `46bc6ad41745e40d35253a2d0a3fe5f5d7ea3b09c738bde3861cbc182c3ac7ed` ; deux JSON identiques à 5 mm, `tmp_0958486a`, code 0, SHA-256 `acc137e14eba2c72ee260be8e6f4529066e90c670b88f576db71462dd65a21c8`. Bruts dans `output/refonte-w1/`, ignorés localement.

**Limite décisive :** la vitesse de la bille légère varie de `0,027133` à `0,037564 m/s` entre deux phases à 1 cm, puis de `0,034201` à `0,041221 m/s` à 5 mm ; cette variation ne démontre pas une convergence régulière. La pression intérieure fixée peut introduire une réponse dépendante de la grille. Il manque un prolongement dynamique contrôlé, les contraintes de flux des cellules coupées, la rotation, le mouvement sur plusieurs pas, l'immersion partielle et le transfert particulaire. Aucun portage GPU/backend, aucune validation RF-24 ou décision G-SOLVER n'en découle. Le prochain prototype doit comparer les prolongements intérieurs sans créer de mode de pression libre, puis vérifier volume, réaction réciproque et phase de grille en mouvement.
