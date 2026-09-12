# G14 — campagnes GPU et compatibilité

11 septembre 2026. Ticket Grok, lot H2. **Campagnes jouées.** Pas de G15.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | low (exécution) / medium (runner) |
| Effort réellement appliqué | **non exposé** |

## Candidat

`cabb1ad6a078c2e20a0c44ad0506b7e6ce1977c4`. Preview prod `http://127.0.0.1:4178`, bundle `dist/assets/main3d-DuY-6J_V.js`. Chromium 151.0.7922.34 headed, Node 22.23.2, seed `0x20260904`, viewport parcours/p95 1280×720 DPR 1.

Machine : Mac mini M4 (Mac16,10), 10 cœurs GPU, 24 Gio, Metal-3, macOS 26.6.2. Fiche : [environment.json](environment.json). Matrice : [matrix.md](matrix.md).

Jean homologué : `/tmp/jeantimex-fluid` @ `9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f`.

## Parcours UI C1

11/11, job `tmp_97028146`, [parcours/report.json](parcours/report.json). Accueil → Bassin 3D → Agiter → Ajouter/Balle (`body-2`) → « Balle sélectionné » → Pause → Nager → Recentrer → Reprendre. Chrome Agiter/Ajouter/Robinet/Pause/Recentrer visibles. Compact 360×800 Recentrer visible.

## Pack V24 — famille apple

Le pack officiel s’arrête à `visual-baseline` : gate `baseline hors Chromium système visible / GTX 1070 Pascal`. Manifeste [qualification/apple/qualification-manifest.json](qualification/apple/qualification-manifest.json) (`failed`). Suite manuelle [continuation-manifest.json](qualification/apple/continuation-manifest.json) : **6 passed / 20 failed**, sans changer les seuils.

**Verts :** product-selftest ; product-preset-smoke (12 presets) ; renderer-switch ; scale-100k budgets 2, 3 et 4 ; cross-iterations**4** ; **continuous-stress-20m**.

**Stress 20 min :** PASS. 1 200 101 ms, 33 001 frames, ~27,5 fps, **deviceLosses: 0**. 11 999 particules / 12 000. Hybrid. Viewport bench 960×540. [gpu-stress-20m.json](qualification/apple/gpu-stress-20m.json).

**Rejeu cross 2 et 3** (Jean avait vite) : toujours rouge côté Water2D — canvas vide / capture noire / aucune frame / compte particules invalide. Jean OK. [cross-replay.json](qualification/apple/cross-replay.json).

## p95 C3

Script `scripts/quality-qualification.mjs` contre le preview prod. Seuils **inchangés** : Fluidité/30 ≤ 33,3 ms ; Équilibré/60 ≤ 16,7 ms. 3×60 s, 120 ticks, 10 s chauffe, renderer hybrid.

Le runner ouvre `#panel` s’il est fermé (Simple) avant de régler `#o_preset`. Pas de changement de physique ni de seuil.

Résumé : [p95/SUMMARY.json](p95/SUMMARY.json).

| Profil | Runs (p95 ms) | Budget | Santé |
| --- | --- | --- | --- |
| Fluidité / 30 (`tmp_9a5c54fe`) | 31,70 · **33,90** · 29,80 | **FAIL** (1/3 au-dessus de 33,3) | 3/3 |
| Équilibré / 60 (`tmp_eaac2098`) | 32,40 · 32,40 · 32,50 | **FAIL** (3/3 au-dessus de 16,7 ; ~29 fps) | 3/3 |

Charge concurrente (Blob Suite, SNES, Diffraction, Flame Lab, Mockup, Branding, Jelly Text). **Pas une qualification isolée.** Aucun FAIL reclassé.

## Transmettre à Codex (rouges, sans patch)

- Visuels : gate GTX 1070 / `/usr/bin/chromium` — pas de baseline Apple écrite.
- `heightfield-calm` : `bodyStates[0]: état non fini`.
- longruns 2/3/4 : `bodyStates 3D absents` ; parfois `NaN ou infini`.
- traction PBF : `bodyStates 3D absents` ; parfois `particule hors du domaine fermé`.
- traction IPBF clampé : `bodyStates 3D absents`.
- cross 2 et 3 (rejeu) : canvas Water2D vide / capture noire.
- `solver-iteration-matrix` / `gpu-compatibility-matrix` : dépendances manquantes après les rouges amont.

Ne pas « corriger » bodyStates, NaN, hors domaine, ni abaisser les seuils p95.

## Limites

- nvidia / amd / intel : **non vérifié**.
- Qualification 30/60 isolée toujours reportée (H1).
- Pack V24 impossible 12/12 QUALIFIED sur Apple : baseline verrouillée GTX 1070.
- VoiceOver : non joué.

## Prochain ticket

**G15** — installation vierge, CI existante et documentation. Ne pas commencer tant que l’utilisateur ne le demande pas.
