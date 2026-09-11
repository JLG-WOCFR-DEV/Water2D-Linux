# G13 — bibliothèque locale et capture PNG

11 septembre 2026. Ticket Grok, lot H2. **Code livré.** Pas de G14.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | medium |
| Effort réellement appliqué | **non exposé** |

## Code livré

- Bibliothèque locale `src/sceneLibrary.ts` : index `water2d.library.v1`, docs et vignettes PNG séparés. 12 scènes, 1,8 Mio. Quota refusé, pas d’éviction silencieuse.
- Dialogue `#libraryDialog` : nommer, enregistrer, ouvrir (même chemin qu’un import), dupliquer, renommer, supprimer + rétablir.
- Capture 1280×720 via `copyTextureToBuffer` sur la texture présentée (`COPY_SRC` + `frameColorTex`). Encodage PNG sur un canvas **2D**, jamais `canvas.toDataURL` du canvas WebGPU.
- Vignette 320×180 au moment de l’enregistrement : un rendu sans tick physique (`renderCurrent` / `frameOnce(..., advanceSimulation=false)`).
- Liste filtrée par expérience (2D / 3D / Flex). Pas de replay, pas de vidéo.

## Tests (logiciel)

Ciblés : `sceneLibrary`, `frameCapture`, `cameraInput3d`, `fluidRenderer3d`, `hudCopy`, `panel` (32). `tsc --noEmit` et eslint des fichiers touchés. Jobs `tmp_2fe4d2d7`, `tmp_b1c4db7e`, `tmp_7043bdaa`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5298`, job `tmp_5e7f55ea`, **10/10**. Ticks inchangés pendant la vignette (21 → 21, pause). PNG 1280×720, 424 Ko, magic `89 50 4E 47`. Scène retrouvée après `?mode=3d`. Suppression réversible. 2D masque les scènes 3D.

## Acceptation visuelle

Captures [g13-home.png](captures/g13-home.png), [g13-library.png](captures/g13-library.png) (entrée Atelier G13 + vignette), [g13-scene.png](captures/g13-scene.png) (bac seul, canard et robinet), [g13-reload.png](captures/g13-reload.png), [g13-2d.png](captures/g13-2d.png) (liste 2D vide).

## Limites

- VoiceOver : non joué.
- Performance 30/60 toujours différée.
- Pas de replay / vidéo (X3).
- Si le GPU refuse `COPY_SRC` sur le swapchain, la capture affiche un message au lieu d’un PNG noir.

## Prochain ticket

**G14** — campagnes GPU et compatibilité.
