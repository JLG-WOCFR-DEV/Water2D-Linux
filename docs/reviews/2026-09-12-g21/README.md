# G21 — preuve du parcours UX

12 septembre 2026. Modèle **grok-4.6**, effort **low** (exécution du protocole). Même état source/build que G16–G20 après correction du bouton Réessayer.

## CPU (avant GPU)

| Vérification | Job | Résultat |
| --- | --- | --- |
| lint + build + `vitest run --maxWorkers=1` | `tmp_0413340e` | **787/787**, 107 fichiers, 40,89 s ; lint/build verts |

Logs : `lint.log`, `build.log`, `tests-full.log`. Aucun délai ni assertion modifiés. Le warning Vite `configLoader` reste visible.

## Navigateur headed

Job `tmp_9fa749f3`, Chromium **153.0.8010.12**, preview `http://127.0.0.1:4186`, **15/15**.

Trois modes séparés : démarrage, glisser, Ajouter/canard, Recentrer, Pause/Reprendre. Aide modale, Volume 41→40, bibliothèque copie/suppression/rétablissement, PNG 1280×720. Captures 320×568, 390×844, 568×320, 1280×720 après ≥8 frames (viewport fixé dès le contexte).

Détail : [browser.json](browser.json).

## Empreintes

Voir `hashes` dans browser.json (`index.html`, `panel.ts`, `sceneLibraryBar.ts`, `workshopDialog.ts`, `numericField.ts`, `boot.ts`, `dist/index.html`, JPEG d’accueil).

## Limites

- Smoke UI ≠ qualification numérique, multi-GPU ou p95.
- Quota bibliothèque non réinjecté ici (preuve D1 / handoff conservée).
- Protocole « 4 personnes sur 5 en 60 s » non exécuté.
- Node du runner navigateur : valeur rapportée dans browser.json (le lot CPU a utilisé Node 22.23.2 via PATH).

## Prochain ticket

**G15 — installation vierge, CI, documentation**, puis retour Codex **C8**.
