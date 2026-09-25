# A17-7 — nage / fenêtre de Snell (complément)

19 septembre 2026. Ferme le trou d’immersion d’[A17-7 visuel](../2026-09-18-a17-7/README.md). Pas de patch, pas de p95. Bundle A17-9b `index-DvKNa_cj.js`.

## Pourquoi A17-7 n’avait pas la fenêtre

[05-nage.png](../2026-09-18-a17-7/captures/05-nage.png) : **F depuis l’orbite** copie l’œil extérieur (O3). Recentrer **hors de l’eau** quitte la nage et recadre le bac — le timeout du 2ᵉ essai A17-7 était ce contrat, pas une régression.

La fenêtre se voit avec un œil **déjà sous la nappe** : `?cameraangle=underwater` (O3), pas un Recentrer depuis 800 u.

## Preuve sur ce hash

`?mode=3d&renderer=heightfield&cameraangle=underwater`, pause, Apple / metal-3, 1280×720.

| Contrôle | Mesure |
| --- | --- |
| Nage | `swim`, pitch **0,36**, `fwd.y` ≈ 0,35, œil `[0, 42, 70]` |
| Recentrer immergé | reste **swim**, même œil, yaw 0,08 → 0 |
| F | même œil / pitch, pad masqué, HUD agitation |
| Recentrer orbite | bac entier, canard, pitch −0,38 |

[01-snell.png](captures/01-snell.png) : sous-face claire, TIR plus sombre sur les bords, fond en bas, pad. [02](captures/02-recenter-immerse.png) inchangé en nage. [03](captures/03-orbit.png) même regard sans pad. [04](captures/04-recenter-orbit.png) vue d’ensemble.

UI `tmp_d6f80596`, preview `tmp_5414336e` (arrêté). [ui.json](ui.json).

## Décision

O3 tient sur le workspace actuel. Pas de téléport d’œil. Pas de changement de Recentrer.

## Limites

Heightfield, pas hybrid. Pas de plongée WASD depuis l’orbite (première traversée non rejouée). Tooltip « Reprendre » sur 01 : survol Playwright du bouton pause.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| observation (pas de patch) | n/a | Chromium headed, Apple metal-3 | non | non |

## Suite

A17-10 attend A17-5. Numérique/p95 Codex.
