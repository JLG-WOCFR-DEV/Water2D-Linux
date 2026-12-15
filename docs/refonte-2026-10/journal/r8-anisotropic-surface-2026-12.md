# R8 — Reconstruction de surface anisotrope (Yu & Turk 2013, 15 décembre 2026)

## Contexte et protocole

- **Feuille de route** : [roadmap-realisme-2026-12.md](../roadmap-realisme-2026-12.md) — Vague 2b (`R8`).
- **Base** : commit `6adb8028` sur `modernisation/2026-12`.
- **Environnement de mesure** : Linux headless Vulkan (Playwright `chromium-headless-shell`), **NVIDIA GTX 1070** (`vendor: nvidia`, `architecture: pascal`, `isFallbackAdapter: false`), palier `TIERS.default` (~65 k particules), rendu `640×360` (15 trames par mode après préchauffe). **Qualification Apple M4 / Metal encore à faire.**

---

## Conception (rendu pur, zéro modification de la physique APIC)

- **Accélération grille Yu & Turk (2013)** dans `src/next/render/core/water/01-density.wgsl` (`anisoSplat`, binding `@binding(65) anisoAcc` = `1 × i32` par voxel) :
  - Chaque particule lit le pochoir `3×3×3` déjà accumulé dans `densityAcc` (27 lectures entières en cache, zéro tri ou table de hachage supplémentaire, découplé d'`ApicSim3d`).
  - **Chemin rapide cœur du fluide** : si les 27 voisins sont remplis (`m >= 0,72 × restCell`) ou si la particule est isolée (`massSum < 2 × SPLAT_SCALE`), la particule garde le splat B-spline quadratique isotrope exact.
  - **Surface, lames et jets** : barycentre pondéré `μ`, lissage laplacien prudent (`λ = 0,35`), matrice de covariance `3×3`, décomposition spectrale de Jacobi cyclique déterministe en 4 balayages (`jacobiEigen3x3`), anisotropie bornée à `anisotropicMaxRatio = 2,5` et normalisation exacte de volume (`σ₁·σ₂·σ₃ = 1`) + normalisation discrète `Σ w = SPLAT_SCALE` par particule.
  - **Double chemin de splat** : mono-passe `3×3×3` en registres pour les surfaces plates et lames fines (`σ ≤ 1,43`), `5×5×5` uniquement pour les jets très allongés.
  - **Flou séparable** : lorsque `F.calmLevel.z > 0.5`, `blurX / blurY / blurZ` appliquent `BINOMIAL3 = [0, 4, 8, 4, 0]` (somme `16`, même normalisation `4096` que `BINOMIAL5`) sur la densité anisotrope tout en gardant `BINOMIAL5` sur la quantité de mouvement (`volume.gba`).
- **Interrupteur de banc** dans `src/next/render/core/WaterRenderer.ts` :
  - `anisotropicSurface = false` par défaut (témoin isotrope bit-identique), `anisotropicMaxRatio = 2.5`.

---

## Mesures GPU (GTX 1070 / Vulkan, 65 k Standard)

| Scène | Mode | Voxels mouillés (`ρ ≥ 0,5`) | Bande d'interface (`0,15 ≤ ρ ≤ 0,85`) | Réduction bande | Hauteur moy. / écart (mm) | Écart-type surface (mm) | NaN | Temps rendu (ms) | Delta (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: |
| `calme` (`t = 1,0 s`) | isotrope | `8 050` | `2 415` | — | `180,95` | `0,430` | `0` | `5,92` | — |
| | **anisotrope `2,5:1`** | **`8 050`** | **`866`** | **`−64,1 %`** | `180,11` (`−0,84`) | `0,518` | `0` | **`5,83`** | **`−0,09`** |
| `rupture-barrage` (`t = 0,45 s`) | isotrope | `8 787` | `4 553` | — | `48,45` | `46,62` | `0` | `6,65` | — |
| | **anisotrope `2,5:1`** | `8 719` | **`3 462`** | **`−24,0 %`** | `48,12` (`−0,33`) | `47,03` | `0` | **`6,21`** | **`−0,44`** |
| `jets-torricelli` (`t = 1,5 s`) | isotrope | `8 359` | `4 773` | — | `80,93` | `79,80` | `0` | `3,36` | — |
| | **anisotrope `2,5:1`** | **`8 481`** (`+122`) | **`4 062`** | **`−14,9 %`** | `78,44` (`−2,49`) | `79,25` | `0` | `5,67` | `+2,31` |

### Observations et suite

- **Conservation de volume au repos** : `8 050` voxels mouillés identiques au voxel près sur `calme`, avec une bande de transition amincie de **`−64,1 %`**.
- **Lames et crêtes** : bande réduite de **`−24,0 %`** sur `rupture-barrage`, et rendu global **plus rapide de `−0,44 ms`** (marche de rayon plus courte sur une interface plus raide).
- **Jets** : `+122` voxels mouillés le long des 3 filets de `jets-torricelli` et bande radiale réduite de **`−14,9 %`** ; le surcoût `+2,31 ms` sur cette scène très riche en particules de surface (`5×5×5`) reste à optimiser ou qualifier sur Apple M4 / Metal avant promotion en défaut produit.
