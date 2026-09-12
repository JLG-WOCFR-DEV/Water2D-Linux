# Rejeu G14 court — 12 septembre 2026

Une campagne GPU, headed, Chromium 153, preview `4186`, checkpoint UX actuel. Seuils inchangés. Autres projets Portly **non arrêtés** (ce n’est donc pas un p95 isolé).

Job `tmp_2f022eb8`.

| Scène | Historique G14 | Rejeu C8 |
| --- | --- | --- |
| `rest-3d-pbf` (1 run, warmup 60) | vert (selftest produit) | **OK** — [g14-rest-3d.json](g14-rest-3d.json) |
| `heightfield-calm-3d-pbf` | `bodyStates[0]: état non fini` | **même erreur**, seed `935630995`, 120 frames, 6,56 s — [g14-heightfield-calm.json](g14-heightfield-calm.json) |

Capture heightfield : [captures/g14-heightfield-calm.png](captures/g14-heightfield-calm.png) — bac, eau et canard **visibles** (pas un écran noir). L’échec est l’état télémétrique du corps 0 (vecteur non fini), pas l’absence de rendu.

Aucune modification de `sim*`, shaders, oracles ou `validateGpuSelftestResult`. Reste chez Codex.