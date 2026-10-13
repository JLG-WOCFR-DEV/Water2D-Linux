# RF-24 — disque coupé : volume exact, pression encore déséquilibrée

12 octobre 2026. Cette étape prolonge la [comparaison raster/flux de faces](rf24-face-flux-hydrostatic-2026-10-12.md) sans modifier le backend. Le [module géométrique f64](../../../scripts/rf24-cut-cell-geometry.mjs) calcule l'aire eau/disque par intégration bornée et l'ouverture analytique de chaque face. Le [contrôle géométrique](../../../scripts/rf24-cut-cell-geometry-study.mjs) et le [pas hydrostatique conjoint](../../../scripts/rf24-cut-cell-hydrostatic.mjs) utilisent le même disque de rayon `0,12 m`, une extrusion de `1 m`, `ρ=1 000 kg/m³`, `g=9,81 m/s²`, `dt=1/120 s`, le même bac ouvert en haut et quatre positions sous-maille.

Sur `dx=4/2/1 cm`, les 12 géométries donnent une erreur relative d'aire du disque d'au plus `3,65×10⁻¹³` et **zéro écart d'ouverture entre cellules voisines**. Le premier essai a échoué à une tangence : deux calculs indépendants d'une même coordonnée donnaient `2,63×10⁻⁹ m` d'écart d'ouverture. Les faces partagent désormais les mêmes coordonnées de grille ; ce refus et sa correction restent dans la preuve.

Pour une cellule coupée, `N_y=L_bas−L_haut` est l'intégrale de la normale sur l'interface courbe. Le théorème du flux donne son premier moment `M_y=A_eau−(y_haut L_haut−y_bas L_bas)`. La traction d'une pression hydrostatique **linéaire** vaut alors `ρg(h N_y−M_y)` par unité d'épaisseur. Sommé sur le disque, ce calcul redonne `ρgπr²` à `<4,7×10⁻¹³` relatif. À l'inverse, utiliser la pression au centre de chaque cellule donne, selon la position verticale, une erreur de force de `−7,13 % à +0,74 %` à 4 cm, `−2,53 % à +0,26 %` à 2 cm et `−0,898 % à +0,093 %` à 1 cm. Utiliser seulement le centroïde de l'eau ne corrige pas cette erreur : elle reste positive et atteint `+1,61 % à +2,15 %` à 1 cm.

Le pas conjoint applique la gravité **une fois** à l'eau et à la bille de masse `ρπr²`, puis projette pression et contact. « Substitution » lie directement le flux de la frontière à la vitesse du corps ; « contact » ajoute une vitesse de face et une demi-masse fluide au bord. La seconde option est une hypothèse de masse duale, pas un choix validé.

| `dx` | Neutre, substitution `v_y` | Neutre, contact `v_y` | Léger/contact `v_y` | Lourd/contact `v_y` |
| ---: | ---: | ---: | ---: | ---: |
| 4 cm | `−0,002654 m/s` | `−0,008205 m/s` | `+0,011540 m/s` | `−0,030078 m/s` |
| 2 cm | `−0,000958 m/s` | `−0,003952 m/s` | `+0,018323 m/s` | `−0,027916 m/s` |
| 1 cm | `−0,000342 m/s` | `−0,001889 m/s` | `+0,021721 m/s` | `−0,026914 m/s` |

À 1 cm, un déplacement vertical de `dx/4` fait passer le neutre/substitution à `+0,00003555 m/s` et le neutre/contact à `−0,001527 m/s` ; le déplacement horizontal seul change très peu ces valeurs. Les contraintes de divergence/glissement et les impulsions corps+eau après retrait des parois se ferment dans les bornes du harnais ; l'énergie de projection n'augmente pas. **Une aire exacte et une impulsion fermée ne prouvent donc pas l'équilibre de flottabilité.** La demi-masse d'interface qui réussissait sur le raster aggrave ce cas courbe.

Portly `tmp_e049a374` (géométrie) et `tmp_04a593ca` (projection), codes 0 : pour chaque harnais, deux JSON octet pour octet identiques. SHA-256 : `9528ec55668a5c2dfd7bf5c20c140a636a193e9103797e93b8bd9c0bb2cfedbd` et `4bf112626799cdf21cd3b7723bca578a34612b2420ace811a7ce883c7448b848` pour les bruts locaux ignorés `output/refonte-w1/rf24-cut-cell-geometry-a.json` et `output/refonte-w1/rf24-cut-cell-hydrostatic-a.json`.

**Décision : refus de qualification RF-24.** Une discrétisation de pression qui représente au moins le premier moment hydrostatique de l'interface, avec masse/flux du fluide cohérents, doit être prototypée et revue. Elle devra tenir le repos et le déplacement continu à masse physique du cercle, puis le volume partiellement immergé ; ne pas ajouter une poussée analytique indépendante pour masquer le défaut. Ce résultat est f64 2D sur un seul pas, sans advection, rotation, particules, GPU, backend ni preuve de coût. RF-23/24, G-SOLVER et G0 restent ouverts.
