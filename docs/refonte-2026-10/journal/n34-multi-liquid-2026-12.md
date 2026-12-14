# N3.4 · Plusieurs liquides — audit, volumes et épaisseur d'interface (14 décembre 2026)

## Contexte et protocole

- **Cible** : `docs/refonte-2026-10/guide-neon-v27.md` § N3.4 — *Tour de densité* au repos (`tour-densite.json`), *Vinaigrette* agitée puis au repos (`vinaigrette.json`), *Miel versé* (`miel.json`).
- **Base** : commit `60cd704e` (après N3.3). Aucune modification de la physique produit.
- **Environnement de mesure** : Linux headless Vulkan (Playwright `chromium-headless-shell`), **NVIDIA GTX 1070** (`vendor: nvidia`, `architecture: pascal`, `isFallbackAdapter: false`), palier `TIERS.default` (~65 k particules). **Qualification Apple M4 / Metal encore à faire.**
- **Outillage ajouté** :
  - `src/next/dev/multiLiquidDiag.ts` (`censusMaterialVolumes`, `measureInterfaceThickness` comparant sur les mêmes 5 colonnes `(ix, iz)` le profil particulaire biné à `0,5 dx`, le champ matériel de grille `fractions` à `1,0 dx`, et la hauteur `oilColumns` exacte de `src/next/render/core/water/05-field.wgsl:66-79`).
  - `tests/nextMultiLiquidDiag.test.ts` (3 tests unitaires couvrant recensement, interface huile montante et interface eau salée descendante).

## 1. Audit de `MaterialSystem.ts` : viscosité, poids de pression et restauration géométrique

### Chaîne dans `ApicSim3d.ts` (lignes 2608–2632)

1. `cells` classe les mailles fluide/air/solide et calcule `faceWeight` purement géométrique (0 sur face fermée, 1 sur face ouverte intérieure).
2. `materials.viscosity` (implicite Jacobi / diffusion visqueuse dans `materials.wgsl`) applique `mu` par maille avant le re-classemment `cells`.
3. `copyBufferToBuffer(faceWeight → geometryWeights)` sauvegarde les poids géométriques avant `materials.weightPressure()`.
4. `materials.weightPressure()` multiplie `faceWeight` par `ρ₀ / ρ_face` (`1,085` pour l'huile, `0,974` pour l'eau salée, `0,667` pour le miel), puis MGPCG + `project` projettent les vitesses avec la densité variable.
5. `copyBufferToBuffer(geometryWeights → faceWeight)` restaure les poids géométriques **immédiatement après `project`**, avant la correction de densité S4 (`densityShift`) et le pas suivant.

### Vérification GPU post-projection (`sim.readProjectionMasks()`)

| Scène | Instant | `maxFaceWeight > 1` (fuite huile `ρ₀/ρ = 1,085`) | Faces fractionnaires `0 < w < 1` (fuite miel/sel) |
| --- | --- | ---: | ---: |
| `tour-densite` | `t = 15,0 s` | `0` | `0` |
| `vinaigrette` | `t = 16,0 s` | `0` | `0` |
| `miel` | `t = 10,0 s` | `0` | `0` |

**Conclusion** : la restauration des poids géométriques après projection est exacte (zéro fuite de `ρ₀/ρ` vers S4 ou le pas suivant).

## 2. Recensement des volumes par matériau

| Scène | Instant | Matériau | Semé (L) | Injecté (L) | Actif (L) | Débordé (L) | Retiré (L) | Écart (part.) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `tour-densite` (`dx = 16,74 mm`) | `0,5 / 5 / 15 s` | `eau` | `21,3621` | `0` | `21,3621` | `0` | `0` | `0` |
| | | `eau-salee` | `7,3459` | `0` | `7,3459` | `0` | `0` | `0` |
| | | `huile-tournesol` | `9,6574` | `0` | `9,6574` | `0` | `0` | `0` |
| `vinaigrette` (`dx = 16,74 mm`) | `0,5 / 2 / 16 s` | `eau` | `28,7490` | `0` | `28,7490` | `0` | `0` | `0` |
| | | `huile-tournesol` | `9,6439` | `0` | `9,6439` | `0` | `0` | `0` |
| `miel` (`dx = 15,21 mm`) | `10,0 s` (versé `6,0 s` à `0,10 L/s`) | `eau` | `29,2109` | `0` | `29,2109` | `0` | `0` | `0` |
| | | `miel` | `0` | `0,5999` (`1 365` part.) | `0,5999` | `0` | `0` | `0` |

- Conservation exacte à la particule près (`0` écart) sur les trois scènes et les quatre matériaux.
- Sur `miel`, le robinet intégré `honey-tap` (`0,10 L/s` pendant `6,0 s`, attendu `0,6000 L`) injecte `0,5999 L` (**−0,02 %**, à 1 particule près).

## 3. Épaisseur de transition 10–90 % : particules vs grille matérielle vs rendu huile

Note géométrique : une marche parfaitement nette échantillonnée au pas `h` avec interpolation linéaire entre centres a une largeur 10–90 % minimale théorique de `0,8 × h`, soit **`0,40 dx`** sur les tranches particulaires (`h = 0,5 dx`) et **`0,80 dx`** sur la grille matérielle (`h = 1,0 dx`).

### `tour-densite` au repos (5 colonnes : centre + 4 quarts, `dx = 16,74 mm`)

| Interface | Instant | Particules 10–90 % (mm / `dx`) | Grille `fractions` 10–90 % (mm / `dx`) | Écart milieu grille − part. (mm) | Écart rendu huile − part. (mm) |
| --- | --- | ---: | ---: | ---: | ---: |
| `huile-tournesol` (montante, ~`0,12 m`) | `t = 0,5 s` | `9,26 mm` (`0,55 dx`) | `17,00 mm` (`1,02 dx`) | `-0,15` | `-0,15` |
| | `t = 5,0 s` | `10,32 mm` (`0,62 dx`) | `16,51 mm` (`0,99 dx`) | `-0,35` | `-0,35` |
| | `t = 15,0 s` | `9,89 mm` (`0,59 dx`) | `17,71 mm` (`1,06 dx`) | `+0,16` | `+0,16` |
| `eau-salee` (descendante, ~`0,03 m`) | `t = 0,5 s` | `11,69 mm` (`0,70 dx`) | `20,29 mm` (`1,21 dx`) | `+0,24` | — |
| | `t = 5,0 s` | `12,94 mm` (`0,77 dx`) | `21,20 mm` (`1,27 dx`) | `+0,42` | — |
| | `t = 15,0 s` | `12,89 mm` (`0,77 dx`) | `20,05 mm` (`1,20 dx`) | `+0,93` | — |

- **Zéro dérive diffusive du transport lagrangien au repos** : sur `15,0 s` (`1 800` quanta / `3 600` sous-pas), l'interface huile/eau sur les particules reste stationnaire entre `0,55 dx` et `0,62 dx` (`9,3`–`10,3 mm`), avec plusieurs colonnes calées exactement au plancher de discrétisation (`6,69 mm = 0,40 dx`). L'interface eau salée/eau (qui porte pourtant un scalaire continu `matter.w`) se stabilise à `0,77 dx` (`12,9 mm`).
- **Origine de la largeur apparente** : la grille matérielle `fractions` (`scatterMaterials` par maille entière dans `materials.wgsl`) double quasiment l'épaisseur mesurée (`1,0`–`1,27 dx`, soit `16,5`–`21,2 mm`), à quoi le rendu ajoute l'échantillonnage trilinéaire `clampSampler` dans `06-shading.wgsl`. Le transport particulaire n'étant pas diffusif, l'expérience d'advection à vitesse uniforme n'est pas requise.

### `vinaigrette` agitée puis au repos (impulsions `t = 0,5 s` et `1,0 s`, 5 colonnes, `dx = 16,74 mm`)

| Phase | Instant | Particules 10–90 % (mm / `dx`) | Grille `fractions` 10–90 % (mm / `dx`) | Écart milieu grille − part. (mm) | Écart rendu huile `05-field` − part. (mm) |
| --- | --- | ---: | ---: | ---: | ---: |
| Repos initial | `t = 0,5 s` | `10,60 mm` (`0,63 dx`) | `19,33 mm` (`1,15 dx`) | `-0,47` | `-0,47` |
| Agitée | `t = 2,0 s` | `16,09 mm` (`0,96 dx`) | `23,93 mm` (`1,43 dx`) | `+0,66` | `+0,66` |
| Décantée | `t = 16,0 s` | `11,09 mm` (`0,66 dx`) | `19,05 mm` (`1,14 dx`) | `-2,35` | **`+10,63`** |

- Après agitation (`t = 2,0 s`), l'interface s'élargit à `0,96 dx` (`16,1 mm`) puis **se resserre spontanément** par flottabilité à `0,66 dx` (`11,1 mm`) à `t = 16,0 s`.
- **Anomalie rendu détectée (handoff Opus)** : à `t = 16,0 s`, sur 2 des 5 colonnes de contrôle (`center` et `(0,127, -0,091)`), la hauteur `oilColumns` de `src/next/render/core/water/05-field.wgsl:66-79` saute à **`0,1506 m`** au lieu de **`0,1183 m`** (**+32,3 mm**, écart moyen `+10,63 mm`).
  - Cause vérifiée sur tout le bac : **50 colonnes sur 805 (6,2 %)** présentent une maille creuse/pauvre `oil = 0` à l'intérieur de la nappe d'huile (ex. colonne centrale : `y=10: 0,88`, `y=11: 0,00`, `y=12: 1,00`). Comme `buildOilColumns` parcourt `y = 0..ny-1` sans ignorer les mailles vides (`mass == 0`) et **écrase `height` à chaque franchissement `oil > 0,5 && previous <= 0,5`**, un trou d'une maille sous la surface libre fait sauter la surface optique huile/eau de `+2 dx` et perturbe `oilNormal` / `oilCrossing`.

### `miel` versé (`honey-tap` `0,10 L/s` × `6,0 s` = `0,60 L`, puis `4,0 s` de repos, `dx = 15,21 mm`)

- À `t = 6,0 s` (fin de versement) : colonne visqueuse centrée sous le robinet (`fractions.g` au centre : `1,00` à `0,76` et `2,28 cm`, `0,82` à `3,8 cm`, `0,60` à `5,3–6,8 cm`, `0,33` à `8,4 cm`, `0` au-dessus) ; quantiles particulaires `y_p05 = 0,0 mm`, `y_p50 = 1,0 mm`, `y_p95 = 30,5 mm`, rayon `r_p50 = 11,3 cm`.
- À `t = 10,0 s` (repos) : tout le miel (`1 365` particules) est décanté au fond (`y_p05 = 0,0 mm`, `y_p50 = 0,2 mm`, `y_p95 = 10,6 mm`, `r_p50 = 13,9 cm`, `r_p95 = 19,9 cm`). Sur les particules (`0,5 dx`), la transition au fond est au plancher de discrétisation (`6,08 mm = 0,40 dx`, milieu `7,6 mm`). Sur la grille `1 dx`, la couche de `0,60 L` étalée au fond étant inférieure à une maille (`15,2 mm`), la colonne centrale affiche `fractions.g = 0,729` en `y = 3` (`7,6 mm`) et `0,000` dès `y = 4` (`22,8 mm`) : aucun mélange résiduel dans l'eau au-dessus.

## 4. Handoff rendu (Opus) et décision

- **Physique APIC / `MaterialSystem`** : aucune retouche solveur nécessaire. Conservation exacte par matériau (`0` particule perdue), restauration `faceWeight ← geometryWeights` exacte (`0` fuite), transport particulaire sans diffusion numérique sur `15 s` (`0,55–0,77 dx`), resserrement de la vinaigrette après agitation (`0,96 → 0,66 dx`), décantation propre du miel.
- **Piste rendu transmise à Opus** :
  1. `src/next/render/core/water/05-field.wgsl:66-79` (`buildOilColumns`) : filtrer les mailles vides (sans masse fluide) ou conserver la base de la nappe principale plutôt que le dernier franchissement `oil > 0,5`, afin d'éliminer les sauts `+32 mm` observés sur `6,2 %` des colonnes après agitation de la vinaigrette.
  2. La largeur optique ~`1,0–1,2 dx` de l'interface vient du stockage sur la grille matérielle `1 dx` (`scatterMaterials`) + filtrage trilinéaire (`06-shading.wgsl`), non d'une diffusion des particules.
