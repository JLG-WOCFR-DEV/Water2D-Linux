# RF-24 — prototype borné pression–bille sur grille MPM 2D

11 octobre 2026. Le [prototype](../../../src/next/mpm/bodyPressureCoupling2d.ts)
intègre la pression fournie aux nœuds sur le contour d'un disque représentant
un cylindre de profondeur fixe. À chaque échantillon, `−p n ds profondeur Δt`
agit sur le corps et l'impulsion opposée est répartie entre les nœuds de
fluide actifs. La gravité du corps est comptée séparément comme force externe.
Il n'existe **aucun second terme de poussée analytique** dans cette mise à
jour : l'aire immergée ne sert que d'oracle indépendant dans les [tests](../../../tests/nextBodyPressureCoupling2d.test.ts)
et le [harnais](../../../scripts/rf24-pressure-body-prototype.ts).

Cadre SI : grille 129×129, `dx=0,01 m`, cylindre `r=0,16 m`, profondeur
`0,10 m`, eau `ρ=1000 kg/m³`, `g=9,81 m/s²`, pas `1/120 s`, 2 048
échantillons de contour. La pression hydrostatique est **prescrite**, avec
valeurs fantômes sous le solide ; elle ne vient pas encore du solveur MPM.
L'oracle géométrique utilise l'aire d'un segment circulaire. La comparaison
porte sur l'impulsion verticale de pression, avant l'impulsion externe de
gravité du corps.

| Centre vertical / densité relative | Immersion | Impulsion pression verticale | Vitesse verticale après le pas |
| --- | --- | ---: | ---: |
| `+0,25 m` / `0,45` | sec | `0 kg·m/s` | `−0,08175 m/s` |
| `+0,08 m` / `0,45` | partielle | `+0,12853658 kg·m/s` | `−0,04623397 m/s` |
| `0 m` / `0,45` | moitié | `+0,32873626 kg·m/s` | `+0,00908333 m/s` |
| `−0,08 m` / `0,70` | partielle | `+0,52893593 kg·m/s` | `+0,01220398 m/s` |
| `−0,25 m` / `1,00` | totale | `+0,65747251 kg·m/s` | `≈0 m/s` |
| `−0,25 m` / `2,80` | totale | `+0,65747251 kg·m/s` | `−0,05255357 m/s` |

Erreur relative maximale face à l'aire analytique : `1,84×10⁻⁷` sur ces
cas ; à l'immersion partielle `y=+0,08 m`, elle décroît de `4,35×10⁻⁵`
avec 128 échantillons à `4,62×10⁻⁸` avec 4 096. Dans un cas mobile et
décalé de la grille, un gradient horizontal de `3000 Pa/m` produit
`−0,20106193 kg·m/s` sur le corps. La première répartition, qui renormalisait
simplement les poids après exclusion des nœuds internes, fermait l'impulsion
linéaire mais laissait `8,19×10⁻⁷ kg·m²/s` de résidu de moment angulaire
autour du centre. Le stencil corrigé reproduit à la fois la somme des poids
et le point de contact. Le bilan indépendant des changements de vitesse
corps+nœuds, après retrait de la gravité externe, a désormais un résidu
linéaire maximal de `7,78×10⁻¹⁶ kg·m/s` et un résidu de moment angulaire
maximal de `3,24×10⁻¹⁸ kg·m²/s` sur huit cas, tous deux recalculés depuis
les vitesses. Le cas décalé masqué utilise
un poids minimal signé de `−0,0710` : sa stabilité énergétique en régime
dynamique n'est pas établie.

[Brut JSON local ignoré](../../../output/rf24-pressure-body-prototype.json),
SHA-256 `d0298fa46d7d0ff26131e8640b6901abef3d429901a805bffbf7d48138f7fa25`.
Tests ciblés et typage `tmp_c86a1e60`, code 0 ; huit mesures avec moment
indépendant `tmp_d0c3e9d6`, code 0, régénérées à empreinte identique
`tmp_3057c315`. L0 global `tmp_05f5a846`, code 0 :
lint, typage, 1 609 tests/205 fichiers, build, paramètres exacts, 2 249
liens sans nouveau cassé et `git diff --check`.
Aucun shader ni contrat v1 modifié, donc pas de campagne L1.

**Revue du prototype avant généralisation.** La force hydrostatique et sa
contre-impulsion linéaire et angulaire sont plausibles pour ce cylindre isolé.
La prochaine étape doit fournir la pression depuis le même état MPM que les
particules, imposer la vitesse du solide aux nœuds et couvrir impact et
déplacement immergé continu. Les poids signés du stencil doivent être revus
en présence de pression et géométrie dynamiques avant intégration.
Ce prototype n'implémente ni traînée, ni pression dynamique, ni solveur 3D,
ni intégration à la prévisualisation ou au backend produit. Flottabilité et
échanges RF-24, G0 et G-SOLVER restent ouverts ; l'aperçu conserve son
couplage approché.
