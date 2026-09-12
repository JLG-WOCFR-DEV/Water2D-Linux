# Matrice G14 — familles GPU

Candidat `cabb1ad`. Bundle p95 `main3d-DuY-6J_V.js`. Aucune case remplie par inférence.

| Famille | Machine | Pack V24 | Stress 20 min | p95 C3 | Parcours UI | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| apple | Mac mini M4 (Mac16,10), Metal-3, Chromium 151 | joué : selftest/presets OK ; baseline visuelle refusée (gate GTX 1070) ; suite 6/20 puis rejeu cross 2/3 | PASS (1 200 s, 0 device lost) | joué, **FAIL** sous charge (seuils inchangés) | 11/11 | joué ici |
| nvidia | — | — | — | — | — | **non vérifié** |
| amd | — | — | — | — | — | **non vérifié** |
| intel | — | — | — | — | — | **non vérifié** |

Les p95 restent soumis au report H1 : charge concurrente d’autres projets, pas une qualification isolée du budget. Aucun seuil abaissé, aucun FAIL reclassé en réussite.
