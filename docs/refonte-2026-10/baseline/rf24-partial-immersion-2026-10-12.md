# RF-24 — bille traversant la surface libre

12 octobre 2026. Le [prototype variationnel à pression prolongée](rf24-variational-ghost-2026-10-12.md) couvre maintenant une bille partiellement immergée ou entièrement hors de l'eau. Le [harnais f64](../../../scripts/rf24-variational-ghost.mjs) garde la masse du **disque entier** pendant que son aire occupée dans l'eau décroît. Les aires eau/solide des faces MAC sont intégrées sous la surface fixe `y=0,28 m` ; au-dessus, la pression vaut zéro. La gravité agit une seule fois sur l'eau et le corps. Aucune poussée indépendante n'est ajoutée : l'impulsion hydrostatique du corps est `Jp`, issue du même gradient de pression que la projection.

L'oracle géométrique est l'aire d'un disque de rayon `R` sous une droite horizontale : pour `h=clamp(y_surface−y_c,−R,R)`, `A=R²(asin(h/R)+π/2)+h√(R²−h²)`. Pour 60 cas (2 résolutions × 5 hauteurs × 2 décalages horizontaux × 3 densités), l'impulsion `Jp` du profil hydrostatique diffère de `ρgA dt` d'au plus `1,67×10⁻¹³ N·s`. L'aire des volumes duaux s'écarte de cet oracle de moins de `4,73×10⁻¹⁴` relativement à l'aire du disque entier.

| Centre de la bille | Fraction immergée | Légère `ρ_b/ρ_e=0,5` | Neutre `1` | Lourde `2` |
| ---: | ---: | ---: | ---: | ---: |
| `y=0,16 m` | `1` | `+0,030292 m/s` | `≈0` | `−0,028690 m/s` |
| `y=0,22 m` | `0,804499` | `+0,020415 m/s` | `−0,009296 m/s` | `−0,035940 m/s` |
| `y=0,28 m` | `0,5` | `≈0` | `−0,025893 m/s` | `−0,047555 m/s` |
| `y=0,34 m` | `0,195501` | `−0,029150 m/s` | `−0,048574 m/s` | `−0,062668 m/s` |
| `y=0,41 m` | `0` | `−0,081750 m/s` | `−0,081750 m/s` | `−0,081750 m/s` |

Ces vitesses sont à `dx=1 cm`, un seul pas de `1/120 s`, décalage horizontal nul. À demi-immersion, la bille légère est à l'équilibre ; hors de l'eau, toutes les densités tombent à `−g dt`. Les cas correspondants à `5 mm` gardent les mêmes sens et diffèrent d'au plus `4,28×10⁻⁵ m/s` sur ces cinq hauteurs. Deux décalages horizontaux à chaque résolution donnent au plus `7,90×10⁻⁵ m/s` d'écart à 1 cm et `2,48×10⁻⁵ m/s` à 5 mm.

Un second essai balaie **51 hauteurs** de `0,16` à `0,41 m` par pas de `5 mm`, pour les trois densités à `dx=1 cm` et `5 mm` : 306 cas en plus, 366 au total. La vitesse décroît avec l'émersion sauf une petite inversion locale de la bille légère entre `0,160` et `0,165 m` : `+0,0001392 m/s` à 1 cm, `+0,0000711 m/s` à 5 mm. Le maximum de saut entre deux hauteurs adjacentes est `0,007574 m/s` à 1 cm et `0,006497 m/s` à 5 mm pour cette bille ; ces chiffres incluent la zone proche de la sortie complète et ne constituent pas une borne de continuité temporelle. Sur l'ensemble des 366 cas, résidu d'impulsion verticale avec réaction des parois ≤`1,62×10⁻¹¹ N·s`, résidu relatif linéaire ≤`1,00×10⁻⁸`, énergie après projection inférieure à celle d'avant.

Portly `tmp_b21476e9` (60 cas et poussée issue de la pression), `tmp_84c7bc01`/`tmp_c233fe04` (balayages), codes 0. Le mode entièrement immergé reste octet pour octet identique et les 60 cas partiels sont répétables (`tmp_29a99276`, code 0, SHA-256 `99b3236c673b46d824b4d51e0233412b18aa6cff5656fbc06e94e0ced192116a`). Balayages reproduits avec `tmp_c9d6a015`, code 0 ; SHA-256 `b46cdb632b95e69fc71cc861b22a57ff2f3243b37dea47c180252f63c30eda54` à 1 cm et `70541e3d2829ad5bdfcaa3df0539b46d6d05c18402e58abe7e2d4137057ba202` à 5 mm. Les JSON restent locaux dans `output/refonte-w1/`.

**Limites :** la surface libre ne bouge pas, le corps reste immobile pendant le pas, aucune eau n'est transportée, et les volumes ne sont pas remappés d'une géométrie à la suivante. La petite non-monotonie près de l'immersion complète doit être examinée en trajectoire réelle. Il manque les rotations, impacts, contacts, débordement, transfert particulaire, GPU et essais multipas. Cette étude renforce le candidat de flottabilité mais ne clôt pas RF-24, G-SOLVER ou G0 et n'intègre rien au backend produit.
