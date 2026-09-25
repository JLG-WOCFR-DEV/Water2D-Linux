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

Smoke isolé Water2D ready : [cross-water-ready.mjs](cross-water-ready.mjs). Cross 4 rejoué **OK** — job `tmp_e9a14fb8`, [g14-cross-4-after.json](g14-cross-4-after.json), [cross-iterations4/](cross-iterations4/).

## Budgets 2 / 3 / 4 (suite « enchaîne »)

Chromium 153, Apple/metal-3, headed. Autres projets Portly **non arrêtés**. Seuils inchangés.

| Gate | 2 | 3 | 4 |
| --- | --- | --- | --- |
| longrun 4 scènes × 10 000 pas | OK `tmp_1c31a11d` | OK `tmp_129f834d` | OK `tmp_33481c5a` |
| traction PBF 3 runs | OK `tmp_59609654` | **rouge** `tmp_d6ab57e4` | **rouge** `tmp_77ea1377` |
| traction IPBF clampé 3 runs | OK `tmp_5a5e086a` | OK `tmp_33f21f27` | OK `tmp_66d450db` |
| scale-100k 3 runs | OK `tmp_38f4ecfe` | OK `tmp_70da7256` | OK `tmp_dcd2b18e` |
| cross homologué 2860 | OK `tmp_c2cd6333` | OK `tmp_fc5c57db` | OK `tmp_e9a14fb8` |

Traction PBF 3 et 4, 3/3 runs : `particule hors du domaine fermé` / `gpuTraction: état physique invalide`. Même signal historique G14, distinct de l’enveloppe `bodyStates`. JSON : [g14-traction-pbf-iterations3.json](g14-traction-pbf-iterations3.json), [g14-traction-pbf-iterations4.json](g14-traction-pbf-iterations4.json). **Pas de patch physique.**

Matrice solver `tmp_017f9a58` : **refusée**, recommandation `keep-fixed-3`, `reference.safe=false`. [g14-solver-iteration-matrix.json](g14-solver-iteration-matrix.json).

- Traction PBF 3 : invariant refusé (hors domaine)
- Référence 3 scale 100 k : p95 **30,5 ms** > budget 20 ms (charge concurrente, **pas** une qualif isolée)
- Candidat 2 : densité trop dégradée vs 3 ; 100 k p95 29,21 ms
- Candidat 4 : gain de densité insuffisant ; traction hors enveloppe ; 100 k p95 32,81 ms

Matrice GPU compat / baseline GTX 1070 **non rejouées** : Apple ≠ Pascal. p95 C3 30/60 isolé **non rejoué**.

## Pack produit (suite « ok, enchaîne »)

Chromium 153, Apple/metal-3, headed.

| Gate | Job | Résultat |
| --- | --- | --- |
| product-selftest (`impact-2d-gpu`, `rest-3d-pbf`, `coupled-3d-flex`) | `tmp_5eecfa6a` | **OK** — [g14-product-selftest.json](g14-product-selftest.json) |
| preset-smoke 12/12 | `tmp_ce558cfc` | **OK** — [g14-product-preset-smoke.json](g14-product-preset-smoke.json) |
| renderer-switch SSFR → billboards | `tmp_5897d90f` | **OK** — [g14-renderer-switch.json](g14-renderer-switch.json), [captures/g14-renderer-switch.png](captures/g14-renderer-switch.png) |
| heightfield-gate (preuve calm after) | `tmp_4c39e151` | **rouge** — [g14-heightfield-gate.json](g14-heightfield-gate.json) |

Heightfield-gate : physique calm **OK** ; refus pour visuel GTX absent et p95 combiné **13,44 ms** > 4 ms (charge concurrente, pas une qualif isolée).

## Retour Codex — traction PBF 3 et 4

Invariant `curve.domainConserved === false`. `final.outsideDomain` peut rester 0 : des particules sortent **en cours** de traction.

| Budget | Premier hors-domaine | Max observé | `final.outsideDomain` |
| --- | --- | --- | --- |
| 2 | aucun | 0 | 0 |
| 3 | pas 120, 1 particule, strain 0,317 | pas 172, 4 | 0 |
| 4 | pas 24, 3 particules, strain 0,158 | pas 24, 3 | 0 |

IPBF clampé 2/3/4 reste statique (strain 0,2, KE 0) et vert. Reproducteur inchangé :

```sh
npm run bench -- --scene gpu-traction-3d-pbf --runs 3 --warmup 0 --iterations 3 --headed
```

Dump : [g14-traction-pbf-domain-dump.json](g14-traction-pbf-domain-dump.json). Ne pas assouplir l’oracle ni élargir le domaine.

## Correctif R1 (16 septembre 2026)

Le plafond se ferme hors robinet/verseau. Rejeu Apple : [R1](../2026-09-16-r1-traction/README.md). Les JSON de cette page restent la preuve du rouge historique.