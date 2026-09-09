# C5 — flottabilité et bilan numérique

8 septembre 2026. Ticket Codex (plan Astra/xhigh). Réalisé dans cette session **grok-4.6**, effort **non exposé**. **Code livré.** Pas de G7. Aucun shader 3D / WGSL modifié.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | Astra/xhigh |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Volume de référence `N · s^d` (conservation du **compte**) distinct du volume occupé `V_ref · ρ0 / ρ_intérieur`.
- Densité intérieure : particules avec ≥ 75 % des voisins de repos. `meanDensity` historique inchangé (toutes les particules, dominé par la surface libre).
- Saturation : `MAX_CELL_CANDIDATES = 64`, `MAX_NEIGHBORS_2D = 40`, compteurs `neighborsOmitted` / cellules saturées ; `saturatesNeighborCap` invalide une comparaison numérique.
- Oracle PBF CPU : `C = ρ/ρ0 − 1`, `λ = −C / (|∇C|² + ε)`, `ε = 0,005`. Gradient Spiky **non** retouché.
- Archimède 2D : `a_b = −g · (sub / ratio)`, distinct du sillage `exp(−8 · sub · Δt)` et du heightfield (`|vy| < 3` ⇒ impulse 0).
- Scènes CPU : compte, repos, flotteur vs dense, chute d’air, roulis, 30/60/120 Hz.
- Contrat : [docs/contracts/buoyancy-c5-v1.md](../../contracts/buoyancy-c5-v1.md).

## Tests (logiciel)

66/66 ciblés : `tests/pbfConstraint.test.ts`, `fluidDiagnostics.test.ts`, `buoyancy.test.ts`, `buoyancyScenes.test.ts` (7/7), `sim.test.ts` (24/24, dont flottabilité à gravité minimale). ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_d61c07b3`, lint `tmp_0699b7fb`, typecheck `tmp_cedfd326`.

## Exécution GPU

Campagne 3D 30/60/120 Hz des flotteurs **non jouée** (Mac partagé, performance différée). TUNE.grav muté uniquement dans un test, restauré en `try/finally`.

## Limites

- Qualification GPU 3D ouverte.
- `totalVolume` historique reste le compte `N × 11²` ; le bilan d’occupation est `occupiedVolume`.
- Suite globale non rejouée. Aucun changement `VISUAL_QUALITY_*` ni seuils fps.

## Prochain ticket

**C6** — contrat de scène versionnée et édition atomique. Pas G7–G15.
