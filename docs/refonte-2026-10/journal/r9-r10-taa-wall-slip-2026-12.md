# R9 · R10 — Reprojection TAA par vitesse fluide et glissement tangentiel partiel aux parois (15 décembre 2026)

## Contexte et protocole

- **Feuille de route** : [roadmap-realisme-2026-12.md](../roadmap-realisme-2026-12.md) — Vague 2a (`R9` et `R10`).
- **Base** : commit `f8e0d9f4` sur `modernisation/2026-12`.
- **Environnement de mesure** : Linux headless Vulkan (Playwright `chromium-headless-shell`), **NVIDIA GTX 1070** (`vendor: nvidia`, `architecture: pascal`, `isFallbackAdapter: false`), palier `TIERS.default` (~65 k particules). **Qualification Apple M4 / Metal encore à faire.**

---

## R9 · Reprojection TAA par vitesse du fluide (`taa.wgsl` + `WaterRenderer.ts`)

### Changements

- `src/next/render/core/taa.wgsl` :
  - Ajout du binding `@binding(5) var volume: texture_3d<f32>` (vitesse fluide `m/s` déjà calculée dans `volume.gba` par `01-density.wgsl`) et des champs uniformes `volumeOrigin` (`min.xyz, dtSim`) et `volumeExtent` (`size.xyz, enabled`).
  - Pour tout pixel eau (`sceneDepth.y < sceneDepth.x && sceneDepth.y < 1e5`) lorsque la simulation avance (`dtSim > 0`), rétro-advection `prevWorld = world - vel * min(dtSim, 0.05)` avant projection dans `prevViewProj`.
  - Modulation douce du poids d'historique sur l'eau en mouvement : `0,85` au calme (`|v| < 0,05 m/s`) jusqu'à `0,10` sur les jets / éclaboussures (`|v| ≥ 1,4 m/s`). En pause (`dtSim == 0`), le poids reste à `0,85` pour la convergence complète et la compatibilité totale avec le gel de soumissions N5 (`PAUSE_TAA_STABLE_FRAMES`).
  - Encodage à coût nul de la profondeur signée (`±min(depth, 50)`) dans `history.a` (négatif = eau, positif = décor opaque) : rejet immédiat de l'historique sur changement de milieu ou saut de profondeur `> max(3,5 cm, 7 % depth)`.
- `src/next/render/core/WaterRenderer.ts` :
  - Uniforme TAA étendu de `176` à `208` octets, liaison de `volume.texture`, bascule `fluidVelocityTaa = true` (activée par défaut, désactivable pour comparaison A/B).

### Mesures GPU (GTX 1070 / Vulkan, `rupture-barrage` en mouvement à `t = 0,45 s`)

| Mode TAA | Erreurs WebGPU / console | Temps moyen trame + pas (`640×360`, 20 trames) | Écart vs témoin |
| --- | :---: | ---: | ---: |
| Témoin (caméra seule, `fluidVelocityTaa = false`) | `0` | `18,89 ms` | — |
| **R9 (`fluidVelocityTaa = true`)** | **`0`** | **`18,52 ms`** | **`−0,37 ms`** (dans le bruit, cible `≤ +0,3 ms`) |

- App live (`/?scene=rupture-barrage&calm=0`, `960×540`) : zéro erreur WebGPU/WGSL.

---

## R10 · Glissement tangentiel partiel aux parois (`wallSlipFactor`, option banc)

### Changements

- `src/next/liquid/apic/layout.ts` : ajout de `wallSlipFactor?: number` dans `ApicTier` (`0` par défaut = témoin bit-identique).
- `src/next/liquid/apic/ApicSim3d.ts` : transporte `clamp(wallSlipFactor, 0, 1)` dans le créneau libre `P.calm.w` (dans `writeParams` et dans `calmUpload`), zéro pipeline supplémentaire.
- `src/next/liquid/apic/apic3d.wgsl` (`g2pParticle`) : lorsque `!USE_WAVE_MAKER && wallSlip > 0.0`, mélange les nœuds fantômes tangentiels derrière les parois du bac avec la face fluide intérieure la plus proche (`mix(f[a], fc[a], wallSlip)`), tout en gardant **l'imperméabilité normale stricte** (`ghostLo[a] = 0`, `ghostHi[a] = dims[a]`) et sans toucher aux obstacles ni aux corps rigides.

### Balayage GPU (GTX 1070 / Vulkan, `0,00 / 0,10 / 0,20 / 0,35 / 0,50`)

| `wallSlipFactor` | `rupture-barrage` front `t = 0,20 s` (m) | `rupture-barrage` pic mur opposé (Pa) | `calme` RMS `t = 1 s` (m/s) | `calme` RMS `t = 15 s` (m/s) | Ratio décroissance `15 s / 1 s` |
| ---: | ---: | ---: | ---: | ---: | ---: |
| `0,00` (témoin) | `0,1016` | `2 075` | `0,0945` | `0,0336` | `0,356` |
| `0,10` | `0,1030` | `2 038` | `0,0950` | `0,0335` | `0,353` |
| `0,20` | `0,1038` | `2 005` | `0,0955` | `0,0342` | `0,359` |
| **`0,35`** | **`0,1048`** | `1 953` | `0,0963` | **`0,0329`** | **`0,342`** |
| `0,50` | `0,1049` | `1 892` | `0,0971` | `0,0413` | `0,425` (plus de ballottement) |

- Progression du front monotone (`+1,4` à `+3,2 mm` entre `0,10` et `0,35`, bien dans la marge Martin & Moyce `±15 %`).
- Décroissance de l'énergie cinétique propre jusqu'à `0,35` (`ratio = 0,342`), mais remontée du ballottement résiduel à `0,50` (`0,425`).
- `wallSlipFactor` reste à `0` par défaut jusqu'à qualification complète sur Apple M4 / Metal (incluant `lobovsky`, `feuilles-the` et les 24 défis).
