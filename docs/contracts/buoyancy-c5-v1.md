# C5 — flottabilité et bilan numérique v1

8 septembre 2026. Seuils gelés **après** baseline CPU des scènes `tests/buoyancyScenes.test.ts`. Aucun shader PBF / 3D modifié. Le guide d’ondes n’entre pas dans l’impulsion PBF.

## Masse, volume de référence, volume occupé

| Grandeur | Définition | Rôle |
| --- | --- | --- |
| Masse particulaire | 1 | Unitaire, 2D et 3D |
| Volume de référence | `N · s^d` (`s=11` 2D, `s=16` 3D) | Conservation du **compte**. C’est `totalVolume` historique |
| Volume occupé | `V_ref · ρ0 / ρ_intérieur` | Compression / occupation, indépendant du compte |
| Densité moyenne | Toutes les particules | Dominée par la surface libre |
| Densité intérieure | Particules avec ≥ 75 % des voisins de repos | Pilotage et bilan C5 |

`totalVolume = N × 16³` (3D) ou `N × 11²` (2D) ne prouve pas l’incompressibilité.

## Archimède, sillage, guide

Accélération d’Archimède (2D, y vers le bas) :

`a_b = −g · (sub / ratio)`

Net avec la gravité `+g` : `g · (1 − sub / ratio)`. Équilibre quand `sub = ratio`.

Distincts, **non additionnés** à Archimède :

- traînée verticale `exp(−8 · sub · Δt)` et couplage de courant (sillage) ;
- `bodyHeightfieldImpulse3D` : bosse de nappe au premier contact, zone morte `|vy| < 3`.

Pas de double compte PBF + guide : le heightfield ne pousse pas le corps.

## Saturation de voisinage

Plafond GPU `MAX_CELL_CANDIDATES = 64`. 2D CPU : `MAX_NEIGHBORS_2D = 40`. Un compteur `neighborsOmitted` / cellules `> 64` invalide une comparaison numérique (`saturatesNeighborCap`).

## Oracle PBF

Avant toute modification du gradient : `C_i = ρ_i/ρ0 − 1`, `λ_i = −C_i / (|∇C|² + ε)` avec `ε = 0,005` (`src/pbfConstraint.ts`). Le gradient Spiky actuel n’est pas retouché.

## Scènes CPU (tolérances gelées)

Bac fermé, robinet off, seed explicite.

| Scène | Critère |
| --- | --- |
| Compte | `N` constant, valeurs finies |
| Repos 140 ticks après 50 de sédimentation | `KE_fin < 1,35 · KE_milieu + 2·10⁶` |
| Flotteur `ratio=0,45` vs dense `2,8` | flotteur au-dessus du sol ; dense plus bas d’au moins 18 px |
| Chute d’air | +40 px en 24 ticks à g nominale ; g=280 : moins de 140 px en 18 ticks |
| Roulis `angV=14` | `|angV| < 8` après 90 ticks |
| 30/60/120 Hz, 1,2 s après lâcher | même `N` ; `|Δy| ≤ 80` (30 Hz) et `≤ 56` (120 Hz) vs 60 Hz ; `ΔKE ≤ max(2·10⁶, 45 %)` |

Qualification GPU 3D 30/60/120 Hz du flotteur : **ouverte** (Mac chargé, perf différée).
