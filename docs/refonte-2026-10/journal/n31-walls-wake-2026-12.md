# N3.1 · Parois et sillages : diagnostic par étapes (14 décembre 2026)

Diagnostic mené avant toute modification du solveur selon [guide-neon-v27.md](../guide-neon-v27.md#n3--savoir-si-la-silhouette-vient-du-solveur) sur la base `d3dc84f2`.

## Environnement et outillage

- **GPU mesuré** : NVIDIA GeForce GTX 1070 (Pascal, Vulkan, `isFallbackAdapter: false`, Chromium sans fenêtre). **Qualification Apple M4 / Metal non faite.**
- **Outillage ajouté (zéro coût hors diagnostic)** :
  - `ApicSim3d.captureNextQuantumStages()` ([ApicSim3d.ts](../../../src/next/liquid/apic/ApicSim3d.ts)) : copies GPU à la demande sur le dernier sous-pas d'un seul quantum (`faceVel` / `faceVelOld` / `faceWeight` après `project`, `particles` avant `g2p`, après `g2p` et après `applyShift`, plus `bodies`, `poses` et `bodyForceLast`).
  - [wallWakeDiag.ts](../../../src/next/dev/wallWakeDiag.ts) (+ [nextWallWakeDiag.test.ts](../../../tests/nextWallWakeDiag.test.ts)) : décomposition normale / tangentielle relative au solide (incluant `v_body + ω × (R n)`), interpolation B-spline quadratique exacte de `apic3d.wgsl` distinguant `projectOpen` (faces ouvertes `faceWeight > 0`) et `projectAll` (toutes faces valides, pochoir réel de `g2p`), suivi des mêmes particules témoins par index canonique dans les bandes `0–1`, `1–2`, `2–4` mailles.

## Repères synchronisés pour Opus (ticks, poses, profils, mètres)

| Cas | Scène / profil | Particules | `dx` (mm) | Quantum / sous-pas | Tick | `t` simulé (s) | Écart d'arrondi (s) | Solide / pose (mètres, m/s, rad/s) |
| --- | --- | ---: | ---: | --- | ---: | ---: | ---: | --- |
| `dam-standard-65k` | `rupture-barrage` (`default`) | 65 255 | 7,058 | 1/120 s × 2 | 30 | 0,25000 | 0 | Plancher `y = 0,00000 m`, zone `x > 0,06 m` |
| `lobovsky-131k` | `lobovsky-300` (131 k, `default`) | 131 312 | 11,812 | 1/120 s × 2 | 38 | 0,31667 | −0,00333 | Plancher `y = 0,00000 m`, zone `x > 0,60 m` |
| `sphere-standard-65k` | `product-base` (`default`) | 66 034 | 17,406 | 1/120 s × 2 | 96 | 0,80000 | 0 | Sphère `R = 0,045 m`, centre `[-0,02063, 0,09000, 0]`, `v = [0,3869, 0, 0]`, `ω = [0, 0, 0]` |
| `sphere-high-262k` | `product-base` (`high`) | 263 564 | 10,965 | 1/60 s × 2 | 48 | 0,80000 | 0 | Sphère `R = 0,045 m`, centre `[-0,01824, 0,09000, 0]`, `v = [0,3765, 0, 0]`, `ω = [0, 0, 0]` |

## Vitesse tangentielle moyenne relative au solide (m/s) par bande et étape

| Cas | Bande (mailles) | `n` témoins | `preG2p` | `projectOpen` (faces ouvertes) | `projectAll` (pochoir `g2p`) | `afterG2p` | `afterShift` | Chute pochoir solide (`Open → All`) | `Δ(g2p → shift)` | Pénétrations |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `dam-standard-65k` | **0–1** | 2 636 | 1,7826 | **2,3428** | **1,7054** | 1,7621 | 1,7621 | **−27,21 %** | 0,0000 | 0 / 0 |
| `dam-standard-65k` | 1–2 | 1 689 | 2,3197 | 2,3556 | 2,3352 | 2,3322 | 2,3322 | −0,87 % | 0,0000 | 0 / 0 |
| `dam-standard-65k` | 2–4 | 2 632 | 2,1904 | 2,2192 | 2,2039 | 2,1999 | 2,1999 | −0,69 % | 0,0000 | 0 / 0 |
| `lobovsky-131k` | **0–1** | 6 207 | 1,5968 | **2,0503** | **1,5462** | 1,5866 | 1,5866 | **−24,58 %** | 0,0000 | 0 / 0 |
| `lobovsky-131k` | 1–2 | 4 908 | 2,0338 | 2,0690 | 2,0420 | 2,0445 | 2,0445 | −1,31 % | 0,0000 | 0 / 0 |
| `lobovsky-131k` | 2–4 | 8 402 | 1,8326 | 1,8702 | 1,8487 | 1,8452 | 1,8452 | −1,15 % | 0,0000 | 0 / 0 |
| `sphere-standard-65k` | **0–1** | 868 | 0,2155 | **0,2520** | **0,2051** | 0,2120 | 0,2120 | **−18,60 %** | +0,00002 | 0 / 0 |
| `sphere-standard-65k` | 1–2 | 1 691 | 0,3307 | 0,3295 | 0,3272 | 0,3307 | 0,3307 | −0,69 % | +0,00003 | 0 / 0 |
| `sphere-standard-65k` | 2–4 | 5 739 | 0,3480 | 0,3505 | 0,3492 | 0,3489 | 0,3489 | −0,35 % | 0,00000 | 0 / 0 |
| `sphere-high-262k` | **0–1** | 1 835 | 0,2036 | **0,2476** | **0,1970** | 0,1995 | 0,1995 | **−20,44 %** | +0,00002 | 0 / 0 |
| `sphere-high-262k` | 1–2 | 3 219 | 0,3149 | 0,3213 | 0,3188 | 0,3198 | 0,3199 | −0,80 % | +0,00007 | 0 / 0 |
| `sphere-high-262k` | 2–4 | 10 252 | 0,3486 | 0,3540 | 0,3539 | 0,3536 | 0,3536 | −0,03 % | +0,00004 | 0 / 0 |

### Détails sur la sphère tenue en translation (efforts, sillage, approche vs éloignement en `0–1`)

- **Standard 65 k** (`t = 0,80 s`, tick 96) :
  - Force fluide : `F = [-0,0002, +3,9249, -0,5397] N` (poussée d'Archimède théorique `3,74 N`).
  - Sillage (`1..5 R` derrière la sphère, `vx > 25 %` de la vitesse cible) : 875 particules, demi-angle p90 = **36,39°**.
  - Partition `0–1` maille : approchantes (`vn < 0`, `n = 414`) `0,2222 → 0,2209 m/s` ; s'éloignant (`vn ≥ 0`, `n = 454`) `0,2094 → 0,2035 m/s`.
- **Haute 262 k** (`t = 0,80 s`, tick 48) :
  - Force fluide : `F = [-0,8149, +4,0174, +0,2377] N`.
  - Sillage : 2 559 particules, demi-angle p90 = **35,82°**.
  - Partition `0–1` maille : approchantes (`n = 951`) `0,1888 → 0,1849 m/s` ; s'éloignant (`n = 884`) `0,2195 → 0,2145 m/s`.

## Diagnostic et décision

1. **Aucune perte tangentielle ne provient du contact particulaire ni d'`applyShift`** : dans `apic3d.wgsl` (`g2pParticle`), le contact corps n'ôte que la vitesse normale entrante (`if (inward < 0.0) v -= inward * n`) et `applyShift` ne modifie pas `p.vel` (`Δvt = 0`). Après `g2p`, la vitesse tangentielle est même légèrement **supérieure** à `projectAll` grâce à la part FLIP, et les particules qui s'éloignent perdent légèrement plus que celles qui approchent.
2. **Toute la perte (−18,6 % à −27,2 % sur 0–1 maille, < 1,3 % au-delà) vient du pochoir B-spline de `g2p` qui échantillonne les faces fermées valides (`weight == 0`) portant la vitesse solide (`0` aux parois du bac, `v_body` sur les corps)**.
3. **Décision** : conformément au guide N3.1, comme la perte n'apparaît pas au contact particulaire (et que le free-slip global aux parois est déjà clos dans [lobovsky.md](lobovsky.md) pour régression sur Martin & Moyce, les feuilles de thé et le repos), **aucune modification du contact particulaire n'est appliquée** ; le solveur produit reste inchangé au bit près.
