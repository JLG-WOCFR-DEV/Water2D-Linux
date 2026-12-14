# N5 · Réduire les calculs qui ne changent rien (14 décembre 2026)

## Protocole et environnement

- **Cible** : `docs/refonte-2026-10/guide-neon-v27.md` § N5 — mesures par passe et audit `NarrowBand.ts`, premier essai borné de compaction par tuiles avec arguments indirects, et élimination des soumissions GPU redondantes en pause.
- **Environnement de mesure** : Linux headless Vulkan (Playwright `chromium-headless-shell`), **NVIDIA GTX 1070** (`vendor: nvidia`, `architecture: pascal`, `isFallbackAdapter: false`, `timestamp-query: true`). **Qualification Apple M4 / Metal encore à faire.**

## 1. Mesurer avant de compacter & audit `NarrowBand.ts`

### Débit brut sans profilage (`throughput`, ms/quantum) et taux d'occupation

| Scène / Profil | Particules | Grille | Mailles liquides | Débit (ms/q) | Note |
| --- | ---: | --- | ---: | ---: | --- |
| `calme-65k` (dense) | 66 034 | 41×29×29 | 8 602 (`24,9 %`) | `3,445` | Référence Standard |
| `calme-65k` (`?band=1`) | 66 034 | 41×29×29 | 7 820 (`22,7 %`) | `3,532` | **+2,5 %** plus lent (surcoût scan/reseed) |
| `calme-262k` (dense) | 263 564 | 61×43×43 | 33 660 (`29,8 %`) | `8,431` | Référence Haute |
| `calme-262k` (`?band=1`) | 263 564 | 61×43×43 | 32 615 (`28,9 %`) | `7,273` | **−13,7 %** (mais physique différente : NB-APIC semi-lagrangien en cœur) |
| `grand-splash-65k` | 66 034 | 41×29×29 | 8 121 (`23,6 %`) | `4,580` | — |
| `grand-splash-262k` | 263 564 | 61×43×43 | 32 415 (`28,7 %`) | `10,577` | — |
| `rupture-barrage-65k` | 65 255 | 92×58×21 | 8 451 (`7,5 %`) | `6,651` | Grille très creuse |
| `rupture-barrage-262k` | 262 440 | 141×87×29 | 31 096 (`8,7 %`) | `20,617` | 91,3 % de mailles air/solide |
| `vases-communicants-65k` | 65 728 | 47×37×23 | 8 359 (`20,9 %`) | `5,393` | — |

### Répartition GPU par famille de passes (`timestamp-query`)

| Scène | P2G/G2P | Projection (MGPCG) | Correction S4 | LevelSet + Redistance | Faces / Cells | Autre |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `calme-65k` (`5,36 ms` prof.) | `1,44 ms` (`26,9 %`) | `2,65 ms` (`49,3 %`) | `0,93 ms` (`17,4 %`) | `0,17 ms` (`3,3 %`) | `0,07 ms` (`1,3 %`) | `0,10 ms` (`1,9 %`) |
| `calme-262k` (`10,27 ms` prof.) | `4,93 ms` (`48,0 %`) | `3,39 ms` (`33,0 %`) | `1,20 ms` (`11,7 %`) | `0,37 ms` (`3,6 %`) | `0,16 ms` (`1,6 %`) | `0,22 ms` (`2,2 %`) |
| `grand-splash-262k` (`12,94 ms`) | `5,33 ms` (`41,2 %`) | `5,15 ms` (`39,8 %`) | `1,47 ms` (`11,4 %`) | `0,37 ms` (`2,9 %`) | `0,17 ms` (`1,3 %`) | `0,45 ms` (`3,5 %`) |
| `rupture-barrage-262k` (`20,34 ms`) | `7,39 ms` (`36,3 %`) | `8,70 ms` (`42,7 %`) | `2,26 ms` (`11,1 %`) | `1,01 ms` (`5,0 %`, dont `redistance` `0,73 ms`) | `0,44 ms` (`2,2 %`) | `0,55 ms` (`2,7 %`) |

- **Audit `NarrowBand.ts`** : `NarrowBand` retire les particules profondes pour les remplacer par une advection semi-lagrangienne sur grille (changent le hash `482f124a → b1bb8737` et `liquidCells` `33 660 → 32 615`, uniquement eau pure fermée). Cela ne répond pas au besoin d'une compaction exacte de passes locales sur grille creuse.

## 2. Premier essai borné : compaction par tuiles `4×4×4` sur `redistance`

- **Passe choisie** : `redistanceInit` + `4 × redistance` (`8` dispatches/quantum, `0,73 ms` sur `dam-262k`, 5ᵉ passe la plus coûteuse du solveur, stencil local 6-voisins sans réduction globale).
- **Implémentation** (`src/next/liquid/apic/TileCompaction.ts` + `tileCompaction.wgsl`, interrupteur de banc `tileCompactRedistance?: boolean` sur `ApicTier`, défaut `false`) :
  - Masque `rawMask` des tuiles `4×4×4` occupées (`phi < PHI_FAR || cellType == 3`).
  - Dilatation par le halo exact `L1 <= 5` (`3×3×3` + `6` voisins axiaux `±2`, soit 33 tuiles).
  - Différentiel `evictMask = prevMask && !activeMask`, somme préfixe entière 2 niveaux (ordre strictement croissant d'index), génération des arguments `dispatchWorkgroupsIndirect` (`activeIndirect`, `evictIndirect`).
  - Effacement indirect des tuiles qui se vident (`phi = phiB = +PHI_FAR`), puis `redistanceInitTiled` + `4 × redistanceTiled` indirects. Réinitialisation de `prevMask` sur `restoreFromPoint` / `restore`.

### Résultats A/B (GTX 1070 / Vulkan)

| Scène (cas de test) | Hash `particles` & `phi` | Tuiles actives (évincées) | `redistance` prof. dense → compact | `throughput` dense → compact | Écart débit |
| --- | :---: | ---: | ---: | ---: | ---: |
| Remplissage (`miel-65k`) | **bit-exact** | `574 / 972` (`59,1 %`, `0` év.) | `0,185 → 0,275 ms` | `7,847 → 8,212 ms` | `+4,65 %` |
| Vidange (`dam-65k`) | **bit-exact** | `1 008 / 2 070` (`48,7 %`, `7` év.) | `0,323 → 0,341 ms` | `6,579 → 6,984 ms` | `+6,16 %` |
| Vidange (`dam-262k`) | **bit-exact** | `1 836 / 6 336` (`29,0 %`, `16` év.) | **`1,128 → 0,642 ms` (`−43,1 %`)** | `19,116 → 19,429 ms` | `+1,64 %` |
| Filet isolé (`colladon-65k`) | **bit-exact** | `594 / 1 040` (`57,1 %`, `0` év.) | `0,199 → 0,276 ms` | `5,477 → 5,868 ms` | `+7,14 %` |
| Obstacle mobile (`splash-65k`) | **bit-exact** | `510 / 704` (`72,4 %`, `0` év.) | `0,151 → 0,265 ms` | `4,502 → 5,007 ms` | `+11,22 %` |
| Obstacle mobile (`splash-262k`) | **bit-exact** | `1 314 / 1 936` (`67,9 %`, `2` év.) | `0,325 → 0,384 ms` | `10,641 → 11,106 ms` | `+4,37 %` |

- **Verdict honnête** : la compaction est **100 % bit-exacte** sur les quatre familles de cas (y compris avec tuiles évincées et obstacle mobile) et réduit de **−43,1 %** la passe `redistance` profilée sur `dam-262k`. Cependant, sur le verdict `throughput` sans profilage, le halo `L1 <= 5` gonfle la fraction active à `29–72 %` des tuiles et le surcoût de séparation de compute pass + scan + barrière indirecte dépasse le gain (`+1,6 %` à `+11,2 %`). **L'interrupteur `tileCompactRedistance` reste donc en banc uniquement (`false` par défaut).**

## 3. Pause : suppression des soumissions GPU redondantes

- **Implémentation (`src/next/liquid/runtime.ts`)** :
  - Garde pure testée unitairement (`shouldSkipPausedRender`, `tests/nextPauseGate.test.ts`) : en pause (`quanta === 0`), après convergence TAA/TAAU (`16` images identiques avec TAA actif, `1` sans TAA) et une fois les lectures en cours (sonde de pression pour `(tick, revision, epoch)`, surface, corps) terminées, la boucle `rAF` saute `renderFrame(0)` et les sondages périodiques `pollBodies`/`pollPops`.
  - Invalidation immédiate (`invalidatePausedFrame()`) sur **tous** les changements : caméra (`pointer`, `zoom`, `setUnderwater`, `setViewAngles`, `setFreeArea`), redimensionnement (`resize`, `setRenderScale`), lumière (`setLight`), vue/graphismes/apparence (`setView`, `setGraphics`, `setNozzles`, `setTap`, `setBox`, thème accent, `visibilitychange`), sélection (`setSelection`), export (`captureImage`), pas manuel (`step`), voyage temporel (`rewind`, `undoGesture`, `redoGesture`), sonde (`setPressureProbe`), et toute mutation solveur en pause.
  - L'horloge de calme continue normalement hors pause.

### Mesures avant / après sur `LiquidRuntime` réel (GTX 1070 / Vulkan, 640×360)

| Mesure | Avant N5 | Après N5 |
| --- | ---: | ---: |
| Soumissions GPU en lecture au repos (`calme-65k`) | `67,0 / s` | `67,5 / s` (`+96` ticks / `0,8 s`) |
| Soumissions GPU en pause (stabilisée, TAA actif) | **`67,0 / s`** | **`0,0 / s` (`−100 %`)** |
| Soumissions GPU en pause avec sonde de pression posée (après lecture du tick) | — | **`0` sur `0,8 s`** (`sampleTick === tick` vérifié) |
| Déclencheurs d'invalidation (`camera-zoom`, `resize`, `light`, `view`, `selection`, `export-png` `412 ko`, `manual-step +1 tick`, `probe-place`, premier geste pointeur) | — | **8/8 + 1er geste déclenchés immédiatement** |
| Reprise après pause (`setTime({ paused: false })`) | — | `+36` ticks en `0,3 s`, reprise fluide |
