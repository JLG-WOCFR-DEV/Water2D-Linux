# A17-4 — capture avant la première frame de boucle

19 septembre 2026. Complète la case OPEN d’[A17-4](../2026-09-18-a17-4/README.md). Pas d’injection de délai, pas de `frameCapture.ts`. Bundle A17-9b `index-DvKNa_cj.js`.

## Fenêtre réelle

`installSceneLibraryBar` est appelé **avant** `loop()`. `#libraryCapture` n’a pas d’écouteur tant que l’hôte n’existe pas (`beforeBar.library: false`, phase `loading`). Dès `__sceneLibrary` : phase `running`, **`completedFrameCount === 0`**.

Un `click()` via `evaluate` (dialogue fermé ou non) lance `grabPixels` → `withGpuFrameLock` → `frameOnce` : une frame est **forcée**, ce n’est pas un PNG noir de complaisance.

## Résultat

Apple / metal-3, Chromium 153, `?mode=3d` hybrid.

| Instant | Frames boucle | Observation |
| --- | ---: | --- |
| Avant la barre | 0 | chargement |
| Barre prête, clic | 0 | « Capture en cours… », `busy` |
| Fin | 0 | « Image PNG enregistrée. 1280×720. » PNG magie OK, 1 071 810 octets, `withUi: false` |

[01-early-capture.png](captures/01-early-capture.png) : bac, canard et toast de succès. [ui.json](ui.json).

Premier essai `tmp_686ce48d` s’est arrêté trop tôt sur le toast « en cours ». Second `tmp_538fb834` attend la fin : **settled**.

## Décision

Pas de succès trompeur. La capture trop tôt **attend une frame forcée**, puis publie un PNG valide. Le bouton n’est pas utilisable avant l’hôte (pas d’écouteur). Abort headed retardé reste OPEN.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| observation (pas de patch) | n/a (A17-9 `gpuFrameGrab` déjà 883/883) | Chromium headed, Apple metal-3 | non | non |
