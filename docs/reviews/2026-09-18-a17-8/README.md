# A17-8 — dossier Apple du snapshot courant

18 septembre 2026. **Consolidation**, pas une qualification 12/12. Pas de p95, pas de stress 20 min, pas de GTX, pas de commit.

## Machine

| Sujet | Mesure |
| --- | --- |
| OS | macOS 27.0 (26A428), arm64 |
| SoC | Apple M4, Metal 4 |
| WebGPU | Chromium 153 headed, `vendor: apple`, `architecture: metal-3` |
| Node | v26.5.1 |
| Snapshot | HEAD `256f7d3d66def8a3ba4f4b89e7b0597da0d95c98` + workspace local |
| Bundle | `index-CH1oY_dB.js` ([A17-6](../2026-09-18-a17-6/README.md)) |

[machine.json](machine.json). Metal 4 (système) et `metal-3` (WebGPU) ne sont pas la même étiquette ; les deux sont celles mesurées.

## Décision

**Apple / ce snapshot : `partial`.** Ce n’est pas `qualified`. Les familles absentes sont **non testées**, pas en échec.

La GTX 1070 12/12 (Chromium 151) reste une campagne **historique**. Elle ne qualifie pas ce hash.

## Douze portes V23/V24 sur **ce** hash

| Porte | Ce snapshot | Ancien Apple (autre JS) | GTX hist. |
| --- | --- | --- | --- |
| hardwareProbe | **pass** (A17-4…7) | pass C8 | pass |
| environmentConsistency | missing (pack) | C8 | pass |
| productSelftests | partiel : [A17-6](../2026-09-18-a17-6/README.md) 3 modes | C8 | pass |
| productPresetSmoke | partiel : [A17-7 visuel](../2026-09-18-a17-7/README.md) 3 presets hybrid | 12 presets C8 | pass |
| visualRegression SSFR | missing | C8 | pass |
| rendererSwitchContinuity | missing | C8 | pass |
| billboardVisualRegression | missing | — | pass |
| heightfieldCalmWater | partiel : UI A17-1a / A17-4 | wy NaN corrigé | visuel/p95 rouge |
| scale100k | missing | self-test C8 ; p95 20 ms rouge sous charge | pass pack |
| pbfLongrun | missing | C8 4 scènes | pass |
| continuousStress20m | missing (H1) | — | pass 20 min |
| solverIterationMatrix | missing | [R1](../2026-09-16-r1-traction/README.md) domaine 2/3/4 ; énergie 3/4 OPEN | matrice ouverte |

Détail machine-lisible : [matrix.json](matrix.json).

## Preuves **de ce hash** (Apple / Chromium 153)

| Lot | Ce que ça prouve | Ce que ça ne prouve pas |
| --- | --- | --- |
| CPU A17-6 isolé | 876/876, lint, build | GPU |
| A17-6 smoke `dist` | accueil, 2D, 3D hybrid, flex | heightfield, 100 k |
| A17-4 | copie, reload, PNG, abort CPU | abort headed retardé |
| A17-7 visuel | 3 presets, nuit, nage overview | Snell sous nappe, défaut à changer |
| A17-7 boot | 1ʳᵉ frame ~0,25 s 2D / ~0,8 s 3D localhost | p95, réseau, cold process |

Lots Apple **antérieurs** (C7, R1, O1–O3, L4b, U3, C8/G21) : autre `dist`. Utiles comme historique, pas comme 12/12 de `index-CH1oY_dB.js`.

## Non relancé volontairement

- Pack `bench:gpu-pack --family apple` (20 min + 100 k + matrice)
- p95 C3 isolé (report H1)
- GTX 1070, AMD, Intel

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| dossier + matrice | déjà 876/876 (A17-6) | déjà A17-4…7 | **partial Apple ; 12/12 non** | OPEN (A17-5) |

## Suite

GTX/AMD/Intel **non testés**. A17-7 numérique (traction énergétique) Codex. Sessions A17-5 OPEN. Lot indépendant suivant : A17-9 (une extraction), si on enchaîne sans matériel.
