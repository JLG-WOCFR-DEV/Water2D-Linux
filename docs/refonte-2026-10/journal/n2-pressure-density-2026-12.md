# N2 · Correction de densité dans la projection de pression (14 décembre 2026)

Campagne de banc selon [guide-neon-v27.md](../guide-neon-v27.md) sur la base `30beb0bf`. **Banc uniquement** : le chemin produit (`densityMode: 'baseline'`, S4) est inchangé au bit près.

## Environnement et métadonnées

- **GPU mesuré** : NVIDIA GeForce GTX 1070 (Pascal, Vulkan, `isFallbackAdapter: false`, Chromium sans fenêtre). **Qualification Apple M4 / Metal non faite.**
- **Profil Standard (`profile=default`)** : `65 536` particules cibles (`66 034` effectives sur `product-base`), `dx = 17,406 mm`, `quantumSeconds = 1/120 s`, `substeps = 2`, `FLIP 0,7 / 0,5`, MGPCG (4 itérations, tolérance `1e-3`), `vorticity = 1`, `calm = false`.
- **Profil Haute (`profile=high`)** : `262 144` particules cibles (`264 600` effectives), `quantumSeconds = 1/60 s`, `substeps = 2`, `FLIP 0,2 / 0,15`, MGPCG, `vorticity = 1`, `calm = false`.

## N2a · Sélecteur de profil et correction de `compaction`

- [benchTier.ts](../../../src/next/dev/benchTier.ts) + [apicCheck.ts](../../../src/next/dev/apicCheck.ts) : `?profile=low|default|high|ultra` initialise le banc sur les mêmes `TIERS` que le runtime et expose `profile`, `overrides` et `tier` dans le JSON ; les anciens appels sans `?profile=` restent sur `DEFAULT_TIER`.
- `compaction` convertit désormais 2 s / 1 s / 6 s avec le `quantumSeconds` effectif (`240 / 120 / 720` à `1/120 s`, `120 / 60 / 360` à `1/60 s`) et divise le coût agité par le nombre réel de quanta (`20 / quantumSeconds`).
- **Bit-exactitude du témoin** : `throughput` Standard = `1a3170004758`, Haute = `b351258efaee`, identiques avant et après ajout des passes N2.

## N2b · Variante pression seule (`densityMode=pressure`)

Ajout de `addDensityDivergence` ([apic3d.wgsl](../../../src/next/liquid/apic/apic3d.wgsl), binding 37, `rhs[i] += PRESSURE_DENSITY_RATE * densityTarget[i] / P.sim.x`) exécuté après le dernier `cells` et avant le premier MGPCG. En mode `pressure`, la seconde résolution `.density`, `densityShift` et `applyShift` sont coupées. Les combinaisons hors périmètre (`sor`, `narrowBand`, taux négatif, multi-liquide, corps rigides, cadence < 1) sont refusées explicitement à la création.

### Compaction (`product-base`, 20 s de poussées puis 6 s de repos)

| Variante | Profil | Perte 0,9 m/s | Perte 0,4 m/s | `ms/q` (0,9) | Densité finale moy. / p95 | Non-finis |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **Témoin (`baseline`)** | Standard | **0,76 %** | **−0,38 %** | 4,49 | 0,972 / 1,500 | 0 |
| Ablation (`pressure=0`, S4 off) | Standard | 35,30 % | — | 3,76 | 1,166 / 2,125 | 0 |
| `pressure=3 s⁻¹` | Standard | 4,85 % | 3,97 % | 3,79 | 0,990 / 1,500 | 0 |
| `pressure=5 s⁻¹` | Standard | 4,46 % | 0,77 % | 3,84 | 0,990 / 1,625 | 0 |
| **Témoin (`baseline`)** | Haute | **1,48 %** | **3,58 %** | 10,46 | 0,984 / 1,500 | 0 |
| `pressure=3 s⁻¹` | Haute | 4,15 % | — | 9,22 | 0,980 / 1,500 | 0 |
| `pressure=5 s⁻¹` | Haute | 3,51 % | — | 9,15 | 0,979 / 1,500 | 0 |

N2b reproduit exactement la campagne du 10 décembre (`4,85 %` à 3 s⁻¹, `4,46 %` à 5 s⁻¹, `35,30 %` à 0 s⁻¹), avec **−18,6 %** sur le débit Standard et **−12,4 %** en Haute, et calme le bac brassé d'un facteur **~100×** (voir ci-dessous), mais échoue au critère de tassement (≤ 1 %).

## N2c · Variante hybride (`densityMode=residual`)

Ajout de `densityResidualRhs` (`ePred = e * max(0, 1 - rate * dt)`, seuil résiduel après `DENSITY_TOLERANCE = 0,05`, cadence déterministe `this.ticks % cadence === 0`).

### Balayage `compaction` (Standard, 65 k, 1/120 s × 2)

| Variante (`residual`) | Perte 0,9 m/s | Perte 0,4 m/s | `ms/q` (0,9) | Non-finis |
| --- | ---: | ---: | ---: | ---: |
| `rate=3, thr=0,02, cad=1` | 1,16 % | — | 4,53 | 0 |
| `rate=3, thr=0,05, cad=1` | 3,60 % | — | 4,55 | 0 |
| `rate=5, thr=0,02, cad=1` | 2,00 % | — | 4,52 | 0 |
| `rate=5, thr=0,05, cad=1` | 4,23 % | — | 4,55 | 0 |
| `rate=5, thr=0,02, cad=2` | 1,36 % | — | 4,20 | 0 |
| `rate=5, thr=0,02, cad=4` | 1,92 % | 0,57 % | 4,02 | 0 |
| `rate=3, thr=0,02, cad=2` | 1,89 % | — | 4,18 | 0 |
| `rate=3, thr=0,02, cad=4` | 3,77 % | −0,50 % | 4,03 | 0 |
| `rate=3, thr=0, cad=2` | **0,34 %** | — | 4,16 | 0 |
| `rate=3, thr=0, cad=3` | **0,98 %** | **−0,10 %** | 4,07 | 0 |
| `rate=3, thr=0, cad=4` | 1,07 % | −0,71 % | 4,04 | 0 |
| `rate=5, thr=0, cad=2` | **0,77 %** | — | 4,17 | 0 |
| `rate=5, thr=0, cad=4` | 1,79 % | −0,80 % | 4,01 | 0 |

En Haute (`rate=5, thr=0, cad=4`) : perte `1,83 %` à 0,9 m/s (témoin `1,48 %`, +0,35 pt) et `3,56 %` à 0,4 m/s (témoin `3,58 %`).

### Retour au repos (`decay`, Standard, 60 s, `stirSeed=0…3`, médiane 40–60 s en J)

| Variante | seed 0 | seed 1 | seed 2 | seed 3 | Médiane des 4 | Pire cas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Témoin (`baseline`)** | 1,41e-2 | 7,74e-4 | 7,56e-2 | 3,01e-2 | 2,21e-2 J | 7,56e-2 J |
| **`pressure=3 s⁻¹`** | **1,39e-4** | **7,33e-4** | **1,74e-4** | **1,03e-4** | **1,57e-4 J** | **7,33e-4 J** |
| **`residual=3, thr=0,02, cad=4`** | **3,40e-4** | **1,29e-4** | 2,19e-2 | **2,11e-5** | **2,35e-4 J** | **2,19e-2 J** |
| `residual=3, thr=0, cad=3` | 3,67e-2 | 3,76e-2 | 3,40e-2 | 2,50e-2 | 3,54e-2 J | 3,76e-2 J |
| `residual=3, thr=0, cad=4` | 5,06e-2 | 4,01e-2 | 2,74e-2 | 5,05e-2 | 4,53e-2 J | 5,06e-2 J |

### Écoulements (`rupture-barrage`, `lobovsky` 131 k, `plage`)

| Variante | `rupture-barrage` (écart max) | `lobovsky` t* / bulk / pics 1–4 / palier→ret. | `plage` (R/D, err %, pic s, retrait s) |
| --- | --- | --- | --- |
| **Témoin (`baseline`)** | pass, 12,71 % | pass, 2,55 / 2,83 / 1,46–1,15–0,93–0,50 / 0,64→0,78 | pass, 0,325 (−3,8 %), 2,15 s, 0,31 s |
| `pressure=3` | pass, 12,69 % | pass, 2,60 / 2,89 / 1,27–1,07–0,81–0,38 / 0,64→0,70 | pass, 0,330 (+0,5 %), 1,83 s, 0,59 s |
| `residual=3, thr=0,02, cad=4` | pass, 12,69 % | pass, 2,60 / 2,88 / 1,27–1,10–0,88–0,47 / 0,63→0,72 | pass, 0,288 (−13,6 %), 2,14 s, 0,29 s |
| `residual=3, thr=0, cad=3` | pass, 12,71 % | pass, 2,55 / 2,85 / 1,47–1,13–0,92–0,49 / 0,64→0,72 | pass, 0,329 (−1,0 %), 2,10 s, 0,34 s |

### Débit alterné (`throughput`, 3 paires alternées, GPU libre, sans profilage, ms/s simulée)

| Profil | Témoin (3 paires) | `pressure=3` | `residual(3, 0,02, 4)` | `residual(3, 0, 3)` |
| --- | --- | --- | --- | --- |
| **Standard** (`1a3170004758`) | 473,2 / 471,4 / 471,8 (**471,8**) | 384,6 / 384,2 / 383,8 (**384,2**, **−18,6 %**) | 416,6 / 416,0 / 413,6 (**416,0**, **−11,8 %**) | 422,4 / 422,4 / 422,0 (**422,4**, **−10,5 %**) |
| **Haute** (`b351258efaee`) | 574,5 / 574,8 / 575,6 (**574,8**) | 503,3 / 502,6 / 503,6 (**503,3**, **−12,4 %**) | — | 527,3 / 526,3 / 525,6 (**526,3**, **−8,4 %**) |

### Invariance de lot, rembobinage et diagnostic petit bac (16 k, `dx = 27,6 mm`)

- **Cadence 4 sur 40 ticks** : lot `[1×40]` = lot irrégulier `[7, 5, 11, 3, 9, 5]` = rembobinage de `17/120 s` traversant la frontière de cadence puis rejeu `[3, 5, 2, 7]` → **SHA-256 identique au bit près** (`6c0c5f1c73b69ebe...`).
- **Pression statique au repos (`y = 9,67 cm`)** : `867,33 Pa` (témoin), `867,38 Pa` (`pressure=3` et `residual 3/0,02/4`), `867,27 Pa` (`residual 3/0/3`) — écart < 0,06 Pa, aucune pression artificielle au repos.

## Décision

**Maintien au banc (produit inchangé sur `baseline`).** Aucune variante ne franchit simultanément tous les critères des séries simples :
- `pressure=3` gagne **−18,6 % / −12,4 %** en débit et calme le bac **~100×**, mais tasse de **4,85 %** (> 1 %).
- `residual(3, 0,02, 4)` gagne **−11,8 %** et calme la médiane **~94×**, mais tasse de **3,77 %** à 0,9 m/s.
- `residual(3, 0, 3)` passe `compaction` (**0,98 % / −0,10 %**), `rupture-barrage`, `lobovsky`, `plage` et le gain **−10,5 %** en Standard, mais reste à **−8,4 %** en Haute et dégrade la médiane `decay` (`3,54e-2 J` vs `2,21e-2 J`, S4 à seuil 0 continuant de pomper FLIP 0,7/0,5).

Les interrupteurs de banc (`?profile=`, `?densityMode=`, `?pressureDensityRate=`, `?residualThreshold=`, `?residualCadence=`) restent disponibles dans `apicCheck` sans coût ni modification pour le produit.
