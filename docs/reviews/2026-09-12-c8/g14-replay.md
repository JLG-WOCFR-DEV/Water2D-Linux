# Rejeu G14 court — 12 septembre 2026

Une campagne GPU, headed, Chromium 153, preview `4186`, checkpoint UX actuel. Seuils inchangés. Autres projets Portly **non arrêtés** (ce n’est donc pas un p95 isolé).

Job `tmp_2f022eb8`.

| Scène | Historique G14 | Rejeu C8 |
| --- | --- | --- |
| `rest-3d-pbf` (1 run, warmup 60) | vert (selftest produit) | **OK** — [g14-rest-3d.json](g14-rest-3d.json) |
| `heightfield-calm-3d-pbf` | `bodyStates[0]: état non fini` | **même erreur**, seed `935630995`, 120 frames, 6,56 s — [g14-heightfield-calm.json](g14-heightfield-calm.json) |

Capture heightfield : [captures/g14-heightfield-calm.png](captures/g14-heightfield-calm.png) — bac, eau et canard **visibles** (pas un écran noir). L’échec est l’état télémétrique du corps 0 (vecteur non fini), pas l’absence de rendu.

Cause reproduite : `wy` du canard posé tard était NaN (`atan2(vx,vz)` à vitesse XZ nulle, puis `NaN * 0`). Garde ajoutée dans `kBodyInt` (`speedXZ > 1e-3`). Seuils du validateur inchangés.

Rejeu après garde : `heightfield-calm-3d-pbf` **OK** — [g14-heightfield-calm-after.json](g14-heightfield-calm-after.json), job `tmp_a030185e`.

Longruns G14 échouaient aussi sur `bodyStates 3D absents` alors que le long-run `rest` était déjà fini et fini. Les sorties `gpulongrun` / `gputraction` publient maintenant `bodyStates` (tableau éventuellement vide). Seuils inchangés.

Rejeu `--iterations 2`, Chromium 153, Apple/metal-3 :

| Scène | Job | Résultat |
| --- | --- | --- |
| `gpu-longrun-rest-3d-pbf` | `tmp_07af696f` | OK |
| `gpu-traction-3d-pbf` | `tmp_07af696f` | OK |
| `gpu-longrun-impact-3d-pbf` | `tmp_8d142443` | OK |
| `gpu-longrun-dam-break-3d-pbf` | `tmp_fad1dc56` | OK |
| `gpu-longrun-rotation-3d-pbf` | `tmp_fad1dc56` | OK |

JSON : [g14-longrun-traction-after.json](g14-longrun-traction-after.json), [g14-longrun-impact-after.json](g14-longrun-impact-after.json), [g14-longrun-dam-rot-after.json](g14-longrun-dam-rot-after.json).

Traction IPBF clampé (`--ipbf`, itérations 2) : **OK** — [g14-traction-ipbf-after.json](g14-traction-ipbf-after.json), job `tmp_63b294f2`. C’était le même trou d’enveloppe `bodyStates` que la traction PBF.

Cross Water2D ↔ Jean itérations 2, premier essai : **rouge**, job `tmp_cee949da` — [g14-cross-2-after.json](g14-cross-2-after.json) :

- Water2D : `Target page, context or browser has been closed` pendant le ready
- Jean : `population Jean 8624 != 2860` (régions GUI live, pas le barrage homologué)

Le harness pinne maintenant `spawnDensity = 100` et `spawnRegions = [{x:0,y:0.66, size:6.42×4.39}]` (65×44 = 2860), et démarre les Vite l’un après l’autre. Contrat de population inchangé.

Rejeu homologué, Chromium 153, Apple/metal-3, 2860 particules des deux côtés, `contract.passed` :

| Itérations | Job | JSON | Captures |
| --- | --- | --- | --- |
| 2 | `tmp_c2cd6333` | [g14-cross-2-retry.json](g14-cross-2-retry.json) | [cross-iterations2/](cross-iterations2/) |
| 3 | `tmp_fc5c57db` | [g14-cross-3-after.json](g14-cross-3-after.json) | [cross-iterations3/](cross-iterations3/) |

Smoke isolé Water2D ready : [cross-water-ready.mjs](cross-water-ready.mjs). Cross 4 restait vert dans le pack G14 historique. Baseline GTX 1070 et p95 isolé restent ouverts.