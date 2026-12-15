# R6 · R7 — Interface huile-eau (`buildOilColumns`) et tension superficielle équilibrée (*balanced force*, 15 décembre 2026)

## Contexte et protocole

- **Feuille de route** : [roadmap-realisme-2026-12.md](../roadmap-realisme-2026-12.md) — Vague 1 (`R6` et `R7`).
- **Base** : commit `4de66f3e` sur `modernisation/2026-12`.
- **Environnement de mesure** : Linux headless Vulkan (Playwright `chromium-headless-shell`), **NVIDIA GTX 1070** (`vendor: nvidia`, `architecture: pascal`, `isFallbackAdapter: false`), palier `TIERS.default` (~65 k particules). **Qualification Apple M4 / Metal encore à faire.**

---

## R6 · Correction de l'interface optique huile-eau (`buildOilColumns`)

### Cause et changement

Lors de l'audit [N3.4](n34-multi-liquid-2026-12.md), une maille vide (`mass == 0`) à l'intérieur de la nappe d'huile dans `vinaigrette` agitée puis décantée (`t = 16 s`) mettait `oil = 0`, réinitialisait `previous` dans `buildOilColumns` (`05-field.wgsl`), et déclenchait un second franchissement qui écrasait la hauteur optique de `+32 à +35 mm`.

- `src/next/liquid/apic/materials.wgsl` (`resolveMaterials`) : le canal alpha inutilisé de la texture 3D `material` porte désormais l'occupation de maille (`1.0` si `mass > 0.0`, `0.0` si vide).
- `src/next/render/core/water/05-field.wgsl` (`buildOilColumns`) : ignore les mailles vides (`m.a < 0.5`) et interpole linéairement entre le centre de la dernière maille occupée `prevY` et `f32(y) + 0.5` (identique au bit près lorsqu'il n'y a pas de trou).
- `src/next/dev/multiLiquidDiag.ts` et `tests/nextMultiLiquidDiag.test.ts` : diagnostic mis à jour en miroir + test de régression unitaire avec trou d'une maille (`a = 0`) dans la nappe d'huile.

### Mesures GPU (GTX 1070 / Vulkan, toutes colonnes du bac)

| Scène | Instant | Colonnes valides | Sauts > 2 mm avant R6 (naïf) | Écart max avant R6 (mm) | Sauts > 2 mm après R6 | Écart moyen / max après R6 (mm) | Conservation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `vinaigrette` (repos) | `t = 0,5 s` | `864 / 864` | `0` | `0,000` | `0` | `0,000 / 0,000` | exacte (`0` part.) |
| `vinaigrette` (agitée) | `t = 2,0 s` | `601 / 864` | `34` | `91,257` | `32` (plis réels) | `+3,258 / 91,257` | exacte (`0` part.) |
| `vinaigrette` (décantée) | `t = 16,0 s` | `863 / 864` | **`107`** (`102` multi-crois.) | **`34,777`** (`+3,724` moy.) | **`0`** (`0` multi-crois.) | **`0,000 / 0,000`** | exacte (`0` part.) |
| `tour-densite` | `t = 5,0 s` | `864 / 864` | `0` | `0,000` | `0` | `0,000 / 0,000` | exacte (`0` part.) |

- **Verdict R6** : **100 % des sauts parasites sur nappe décantée éliminés** (`107 → 0`, écart max `34,78 mm → 0,000 mm`), coût nul (canal alpha déjà présent dans la texture `rgba16float`).

---

## R7 · Tension superficielle équilibrée (*ghost-fluid balanced-force CSF*, option banc)

### Cause et changement

Dans `surfaceTension.wgsl`, `colour(c) = clamp(0.5 - phi / 3.0, 0.0, 1.0)` plaçait la moitié du saut `[0, 1]` dans les faces air-air (`phi > 0`), ignorées par le masque de faces actives et absentes de la projection `project`. Résultat en baseline : pression de Laplace à **52–62 %** de `2σ/R` et période de Rayleigh trop longue de **+48 %**.

- Ajout de l'interrupteur de banc `surfaceTensionBalanced?: boolean` (`false` par défaut, aucun changement produit tant que non qualifié sur M4) dans `src/next/liquid/apic/layout.ts`, `src/next/liquid/apic/CapillaryForce.ts`, `src/next/liquid/apic/ApicSim3d.ts`.
- Ajout de `forceBalanced` dans `src/next/liquid/apic/surfaceTension.wgsl` : applique le saut de Laplace `σ κ_iface` uniquement sur les faces liquide-air (`(phiLo < 0) != (phiHi < 0)`), avec courbure interpolée au zéro de `phi` et le facteur exact `1 / ghostTheta(phiFluid, phiAir)` utilisé par `pressureSweep` et `project` dans `apic3d.wgsl`. À courbure constante, la force de surface et le gradient de pression fantôme se compensent identiquement.

### Mesures GPU (GTX 1070 / Vulkan)

#### 1. Oscillation ellipsoïdale (`goutte-apesanteur` prolate `7,6 × 5,2 × 5,2 cm`, `R_eq = 38,36 mm`, `T_Rayleigh = 1,955 s`, `6,0 s`)

| Mode | `T` mesurée (s) | Écart `T` vs Rayleigh | `ΔP / (2σ/R)` (`3–6 s`) | `ΔP` à `6 s` / théorique (Pa) | Dérive CoM (mm) | Vitesse RMS `3 s` / `6 s` (m/s) | Coût (ms/q) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `baseline` | `2,90` | `+48,3 %` | `52,0 %` | `1,95 / 3,93` | `0,462` | `0,0152 / 0,0098` | `23,66` |
| `smooth` (N3.2) | `2,90` | `+48,3 %` | `52,0 %` | `1,99 / 3,93` | `0,318` | `0,0147 / 0,0103` | `24,19` |
| **`balanced`** | **`2,10`** | **`+7,4 %`** | **`96,5 %`** | **`3,75 / 3,95`** | **`0,087`** | `0,0109 / 0,0175` | **`21,82`** |
| **`balanced+smooth`** | **`2,10`** | **`+7,4 %`** | **`96,3 %`** | **`3,87 / 3,95`** | `0,356` | `0,0108 / 0,0180` | **`21,63`** |

- Conservation du nombre de particules : exacte (`0` écart) dans les 4 modes.
- Débit : **−8 % de temps par quantum** en `balanced` (`21,6–21,8 ms` vs `23,7 ms`), la pression MGPCG convergeant plus vite quand le second membre est équilibré.

#### 2. Loi de Young-Laplace sur 3 rayons (`t = 2,5 s`, `2σ/R`)

| Rayon `R_eq` (mm) | `2σ/R` théorique (Pa) | `baseline` (Pa / ratio) | `balanced+smooth` (Pa / ratio) | Écart `balanced+smooth` |
| ---: | ---: | ---: | ---: | ---: |
| `29,9` | `4,86` | `3,05` (`62,5 %`) | **`5,14` (`105,8 %`)** | **`+5,8 %`** |
| `37,5` | `3,88` | `2,22` (`57,3 %`) | **`4,06` (`104,6 %`)** | **`+4,6 %`** |
| `60,5` | `2,41` | `1,50` (`62,4 %`) | **`2,51` (`104,3 %`)** | **`+4,3 %`** |

#### 3. Non-régression `fontaine-colladon` (`t = 2,0 s`)

| Mode | Particules | Toutes finies | Vitesse max (mailles/s) | Coût (ms/q) |
| --- | ---: | :---: | ---: | ---: |
| `baseline` | `65 623` | oui | `274,64` | `10,62` |
| `balanced+smooth` | `65 623` | oui | `274,64` | `10,41` |

### Verdict R7 et suite

- Tous les critères cibles sur GTX 1070 / Vulkan sont atteints : erreur de Laplace `< 6 %` sur `R = 30–60 mm` (cible `< 10 %`), erreur de période de Rayleigh `+7,4 %` (cible `< 10 %`, contre `+48,3 %` en baseline), dérive CoM réduite (`0,087 mm`), coût en baisse de `8 %`, `fontaine-colladon` intacte.
- L'interrupteur `surfaceTensionBalanced` reste à `false` par défaut jusqu'à qualification sur Apple M4 / Metal.
