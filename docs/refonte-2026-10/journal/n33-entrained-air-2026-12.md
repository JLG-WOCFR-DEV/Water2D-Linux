# N3.3 · Air entraîné : détection sur coupe 3D du rouleau (14 décembre 2026)

Diagnostic de recherche mené selon [guide-neon-v27.md](../guide-neon-v27.md#n3--savoir-si-la-silhouette-vient-du-solveur) sur la base `dbca0b10`. **Aucun couplage de pression d'air dans le solveur** (étape laissée en recherche tant qu'un cas sourcé de compression et réouverture n'est pas validé).

## Environnement et outillage

- **GPU mesuré** : NVIDIA GeForce GTX 1070 (Pascal, Vulkan, `isFallbackAdapter: false`, Chromium sans fenêtre). **Qualification Apple M4 / Metal non faite.**
- **Outillage ajouté (zéro coût hors diagnostic)** :
  - `ApicSim3d.readProjectionMasks()` ([ApicSim3d.ts](../../../src/next/liquid/apic/ApicSim3d.ts)) : lecture groupée de `cellType`, `phi` et `faceWeight` en une soumission.
  - [airPocketsDiag.ts](../../../src/next/dev/airPocketsDiag.ts) + [nextAirPocketsDiag.test.ts](../../../tests/nextAirPocketsDiag.test.ts) : classification solide / liquide / vide depuis les masques de projection, propagation du ciel extérieur par 6 voisins et faces ouvertes (`faceWeight > 0`), suivi de la poche de ciel en bac fermé par recouvrement, tri décroissant par volume, rejet des poches d'une seule cellule (`physicalProof: cellCount >= 2`), suivi temporel par recouvrement avec marquage explicite des divisions (`1 → ≥2`) et fusions (`≥2 → 1`) ambiguës.

## Comparaison 65 k vs 262 k sur le rouleau de `lobovsky-300` (bac fermé, `t = 0,70 → 1,30 s`, pas `1/30 s`)

Alignement exact en secondes simulées (écart d'arrondi **0,0000 s** aux deux résolutions : 4 quanta à 1/120 s, 2 quanta à 1/60 s).

| Profil | Particules | `dx` (mm) / vol. maille | Grille | Poche de ciel initiale | Pistes physiques (`≥2` m.) | Détections physiques vs bruit 1-cell | Splits / Merges ambigus | Pic volume physique (`t`) | Plus grande poche | Durée max suivie |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard (`default`, 1/120 s) | 64 877 | 14,88 / 3,30 mL | 115×47×17 | 38 233 m. | 21 | 29 vs **76** (72 % bruit) | 0 / 0 | **59,33 mL** (`1,000 s`) | **32,96 mL** (10 m.) | 0,100 s |
| Haute (`high`, 1/60 s) | 262 144 | 9,38 / 0,824 mL | 178×70×22 | 148 864 m. | 103 | 125 vs **478** (79 % bruit) | 1 / 3 | **47,79 mL** (`1,033 s`) | **19,78 mL** (24 m.) | **0,233 s** |

## Remise au rendu (Opus) : principales poches physiques du rouleau

Position en mètres monde, volume estimé (mL) et durée cumulée (s) au pic du rouleau (`t* ≈ 5,7–6,7`, ~10–15 cm devant le mur d'impact à `x = 1,61 m`) :

| Profil | `trackId` | Tick / `t` (s) | Position `(x, y, z)` (m) | Volume (mL) | Mailles | Durée (s) | Ambigu |
| --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| 65 k | 33 | 120 / 1,0000 | `[1,5105, 0,1384, -0,0006]` | 32,96 | 10 | 0,000 | non |
| 65 k | 43 | 124→128 / 1,033→1,067 | `[1,475→1,461, 0,121→0,119, -0,029→-0,025]` | 26,37→19,78 | 8→6 | 0,033 | non |
| 65 k | 34 | 120→128 / 1,000→1,067 | `[1,491→1,461, 0,119, +0,027→+0,024]` | 19,78→19,78 | 6→6 | 0,067 | non |
| 262 k | 280 | 58 / 0,9667 | `[1,4968, 0,1172, -0,0681]` | 10,71 | 13 | 0,000 | non |
| 262 k | 280 | 60→62 / 1,000→1,033 | `[1,4809, 0,115→0,111, -0,066→-0,060]` | 19,78 | 24 | 0,067 | non |
| 262 k | 280 | 68→70 / 1,133→1,167 | `[1,477→1,466, 0,119→0,116, -0,063→-0,062]` | 9,06→18,13 | 11→22 | 0,200 | non |

## Enseignements

1. **Cohérence physique 65 k / 262 k** : les deux résolutions capturent la même cavité d'air du rouleau au même instant (`t = 1,00–1,03 s`) et au même endroit (`x ≈ 1,46–1,51 m`, `y ≈ 0,11–0,14 m`), avec un volume physique total comparable (`59,3` vs `47,8 mL`).
2. **Indispensabilité du filtrage 1-cellule** : **72 % (65 k) à 79 % (262 k)** des composantes brutes sont des vides isolés d'une maille, à rejeter comme preuve physique. À 262 k, la cavité principale atteint 24 mailles et se suit sur 0,233 s.
3. **Suite** : ces événements `(position, volume, durée)` sont directement exploitables côté rendu (bulles / brume localisée) ; le couplage pression de poche reste hors périmètre produit.
