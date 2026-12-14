# N3.2 · Capillarité : diagnostic courbure, Laplace, ellipsoïde et lissage des normales (14 décembre 2026)

Diagnostic mené selon [guide-neon-v27.md](../guide-neon-v27.md#n3--savoir-si-la-silhouette-vient-du-solveur) sur la base `bbb413e6`.

## Environnement et outillage

- **GPU mesuré** : NVIDIA GeForce GTX 1070 (Pascal, Vulkan, `isFallbackAdapter: false`, Chromium sans fenêtre). **Qualification Apple M4 / Metal non faite.**
- **Outillage ajouté (produit inchangé par défaut)** :
  - `SurfaceTension.readCurvature()` / `ApicSim3d.readCurvature()` ([CapillaryForce.ts](../../../src/next/liquid/apic/CapillaryForce.ts), [ApicSim3d.ts](../../../src/next/liquid/apic/ApicSim3d.ts)).
  - Interrupteur de banc `ApicTier.surfaceTensionNormalSmoothing` (défaut `false`) : passe `smoothNormal` ([surfaceTension.wgsl](../../../src/next/liquid/apic/surfaceTension.wgsl)) lissant les normales uniquement sur la bande d'interface (`|phi| ≤ 2,5` mailles) puis renormalisant avant `curve`.
  - [capillaryDiag.ts](../../../src/next/dev/capillaryDiag.ts) + [nextCapillaryDiag.test.ts](../../../tests/nextCapillaryDiag.test.ts) : comparaison courbure GPU vs `2/R` et oracle discret `levelSetCurvature`, courants parasites, dérive du centre, saut de pression Young-Laplace et demi-axes principaux d'ellipsoïde.

## 1. Sphère immobile sans gravité (`R = 37,22 mm`, `2/R = 53,73 m⁻¹`, `σ = 0,07274 N/m`, `ρ = 998,2 kg/m³`)

Pas de temps borné par `capillarySubsteps` (`2` sous-pas à 4 k et 16 k, `3` sous-pas à 65 k où `Δt_cap = 7,59 ms`).

| Particules (`R/dx`, `dx`) | Lissage normales | Courbure GPU à 2 s (`moy ± σ`, m⁻¹) | RMSE vs `2/R` (t=0 → 2 s) | `u_max` / `u_rms` à 2 s (m/s) | Dérive vol. (2 s) | Dérive centre (2 s) | `ΔP` mesuré vs `2σ/R` (Pa) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 096 (`4,96`, `7,50 mm`) | non (témoin) | 51,36 ± 10,18 | 22,17 % → 19,46 % | 0,0038 / 0,0008 | −2,19 % | 0,499 mm | 2,33 / 3,92 (−40,6 %) |
| 4 096 (`4,96`, `7,50 mm`) | **oui** | 51,57 ± 7,89 | **16,28 % → 15,25 %** | 0,0033 / 0,0008 | −2,16 % | 0,495 mm | 2,33 / 3,92 (−40,5 %) |
| 15 936 (`7,88`, `4,73 mm`) | non (témoin) | 53,22 ± 10,44 | 22,26 % → 19,31 % | 0,0046 / 0,0019 | −3,59 % | 0,136 mm | 2,22 / 3,96 (−43,9 %) |
| 15 936 (`7,88`, `4,73 mm`) | **oui** | 53,42 ± 6,85 | **15,45 % → 12,72 %** | 0,0047 / 0,0019 | −3,56 % | 0,135 mm | 2,22 / 3,96 (−43,8 %) |
| 66 165 (`12,51`, `2,98 mm`) | non (témoin) | 53,00 ± 17,46 | 37,99 % → 32,56 % | 0,0101 / 0,0033 | −3,01 % | 0,062 mm | 2,12 / 3,90 (−45,8 %) |
| 66 165 (`12,51`, `2,98 mm`) | **oui** | 53,18 ± 10,04 | **25,22 % → 18,74 %** | 0,0100 / 0,0032 | −3,01 % | **0,001 mm** | 2,12 / 3,90 (−45,7 %) |

*Zéro valeur non finie sur l'ensemble des 6 essais ; `axisRatio = 1,0000` à 16 k et 65 k.*

## 2. Perturbation ellipsoïdale (`16 k`, `a_x = 1,20 R`, `a_y = a_z = R / √1,20`, 4 s)

- Période théorique de Rayleigh (`l = 2`) : **`T_2 = 1,869 s`**.
- Évolution des demi-axes `(a_x, a_y = a_z)` (mm) :
  - `t = 0,00 s` : `44,29 / 33,65` (prolate, ratio `1,316`)
  - `t = 0,75 s` : `37,20 / 36,66` (passage sphérique, `u_rms = 0,0085 m/s`)
  - `t = 1,50 s` : `30,97 / 40,10` (oblate max, ratio `1,295`)
  - `t = 2,75 s` : `43,64 / 33,67` (retour prolate, ratio `1,296`) → **période mesurée `T ≈ 2,75–2,80 s`** (`~1,48 × T_2`), quasi identique avec lissage (`43,76 / 33,62` à `2,75 s`).

## 3. Goutte produit (`goutte-apesanteur`, 65 k), filet de buse (`fontaine-colladon`) et rides du bac

| Scène (65 k) | Sans CSF | CSF témoin | CSF + lissage normales |
| --- | --- | --- | --- |
| `goutte-apesanteur` à 3 s (`ratio` / `u_rms` / `u_max`) | — | `1,0015` / `0,0192` / `0,0648 m/s` | `1,0013` / `0,0195` / **`0,0569 m/s`** |
| `goutte-apesanteur` à 6 s (`ratio` / `u_rms` / `u_max`) | — | `1,0068` / `0,0120` / `0,0381 m/s` | **`1,0031`** / **`0,0089`** (−26 %) / **`0,0293 m/s`** (−23 %) |
| `fontaine-colladon` (2 s, `dx = 5,16 mm`, buse `2 mm`) | 304 part., `σ_z = 2,27 mm`, `v_x = 0,633 m/s` | 305 part., `2,27 mm`, `0,633 m/s` | 302 part., `2,32 mm`, `0,634 m/s` |
| Rides du bac (`product-base`, 1 s, `dx = 17,4 mm`) | `u_rms = 0,0027 m/s`, `E_c = 1,635e-4 J` | `0,0028 m/s`, `1,668e-4 J` | `0,0028 m/s`, `1,667e-4 J` |

## Deux résultats structurants du diagnostic

1. **Le bruit apparaît bien à l'étape de courbure (et croît à maille fine)** : `RMSE(κ)` passe de 19,5 % à 32,6 % quand `dx` passe de 7,5 à 3,0 mm car `div(n)` amplifie en `1/dx` le bruit particulaire de `phi`. Le lissage 6 voisins limité à `|phi| ≤ 2,5` réduit ce RMSE de **−22 % à −42 %**, la dérive du centre à 65 k de `0,062` à `0,001 mm` et l'agitation résiduelle de `goutte-apesanteur` à 6 s de **−26 %**.
2. **Demi-saut de `colour(phi)` sur les faces mouillées** : dans [surfaceTension.wgsl:28](../../../src/next/liquid/apic/surfaceTension.wgsl:28), `colour(c) = clamp(0.5 - phi / 3.0, 0, 1)` varie sur `phi ∈ [-1,5 ; +1,5]`, mais `force` ignore les faces d'air (`(bits & (1 << a)) == 0`). Seule la demi-bande humide (`phi ≤ 0`, soit `ΔC ≈ 0,5`) reçoit la force CSF, ce qui explique à la fois **`ΔP ≈ 0,55 × (2σ/R)`** sur les trois résolutions et la période ellipsoïdale **`T ≈ √2 × T_Rayleigh`** (`2,75 s` vs `1,87 s`).
3. **Filet de buse et rides** : sur Colladon (`dx = 5,16 mm` vs buse `2 mm < dx`) et les rides du bac (`dx = 17,4 mm`, nombre de Bond `Bo ≈ 41`), la capillarité sur grille a un effet négligeable — les détails sous-maille relèvent bien du rendu (P3).

L'interrupteur `surfaceTensionNormalSmoothing` reste en option de banc (`false` par défaut) afin de préserver la bit-exactitude de `goutte-apesanteur` en attendant arbitrage sur une éventuelle correction conjointe du saut `ΔC` et du lissage des normales.
