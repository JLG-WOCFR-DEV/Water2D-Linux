# A17-7 démarrage — première frame utilisable

18 septembre 2026. Mesure seulement. **Pas d’optimisation** de textures/chunks, pas de p95, pas de changement de défaut.

## Conditions

- Bundle A17-4/A17-6 `index-CH1oY_dB.js`, preview `http://127.0.0.1:4190`
- Chromium 153 headed, Apple / metal-3, 1280×720 DPR 1
- `localStorage` vidé ; `?mode=2d|3d|flex`
- Froid : `Network.setCacheDisabled=true`, nouveau contexte
- Chaud : cache autorisé, nouveau contexte, **même processus Chrome**
- Horloge GPU : `firstFrameMs` depuis le début de `main` / `main3d`, jusqu’à `completedFrameCount > 0`
- `wallMs` : `goto` Playwright → première frame (inclut l’overhead d’automation)
- Job Holocloth `tmp_94eb8074` **terminé** avant cette campagne

Ce n’est pas un allumage machine, ni un GPU vierge de process, ni C3 30/60.

## Résultats (ms)

| Parcours | wall | GPU firstFrame | boot→frame | Renderer |
| --- | ---: | ---: | ---: | --- |
| 2D froid | 359 | 285 | 317 | 2d |
| 2D chaud / chaud2 | 316 / 297 | 251 / 234 | 290 / 267 | 2d |
| 3D froid | 882 | 810 | 854 | hybrid |
| 3D chaud / chaud2 | 838 / 817 | 769 / 737 | 810 / 793 | hybrid |
| flex froid | 849 | 768 | 821 | hybrid |
| flex chaud / chaud2 | 866 / 869 | 785 / 794 | 840 / 851 | hybrid |

Sur loopback, les JS/assets partent en **< 30 ms** (ex. `main3d` 479 ko, albedo 1,17 Mo en 11 ms). L’écart froid/chaud HTTP est petit. Le coût dominant est **l’init GPU + première frame** (~0,23–0,28 s en 2D, ~0,74–0,81 s en 3D/flex).

Captures de la frame 1 : [2d-cold](captures/2d-cold.png), [3d-cold](captures/3d-cold.png), [flex-cold](captures/flex-cold.png) — bassin et canard visibles, pas un écran noir.

## Décision

**Ne pas** rempaqueter les textures ni découper les chunks sur cette preuve. Le transfert local n’est pas le goulot. Toute optimisation GPU attendrait une localisation plus fine (passes, compilation de shaders) et **pas** un p95 C3 tant que le report tient.

## Preuves

Preview `tmp_2727e408` (arrêté). Mesure `tmp_668ba9b8`. [ui.json](ui.json).

## Limites

Pas de 3G/Wi-Fi, pas de cache disque vide OS, pas de cold process Chrome par mode, pas de heightfield, pas de 100 k particules. Chaud flex n’est pas plus court que froid (même ordre ~0,8 s) : pas d’argument pour un « warmup » HTTP.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| mesure + décision de ne pas optimiser | n/a | Chromium headed, Apple metal-3 | non (pas p95) | non |

## Suite

A17-7 numérique et p95 restent ouverts / Codex. Sessions A17-5 OPEN.
