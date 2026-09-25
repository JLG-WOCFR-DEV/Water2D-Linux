# A17-9 — une extraction : verrou de readback

18 septembre 2026. Une responsabilité, preuves de comportement conservé. Pas de refactor de `main3d.ts`, pas de changement numérique, pas de `frameCapture.ts`.

## Frontière

`grabPixels` 2D et 3D répétaient la même attente (AbortSignal, 4000 ms « GPU occupé », verrou `gpuFramePending`, `finally`). C’est la coordination capture/scène d’A17-4/R2, pas l’encode PNG.

## Extraction

`src/gpuFrameGrab.ts` : `waitWhileGpuFramePending` + `withGpuFrameLock`. Les hôtes passent encore `renderCurrent` / `frameOnce` et `readGpuTextureRgba`. Timeout et message **inchangés**.

Les autres frontières déjà sorties (A17-1b `actionStatus`, A17-1a `inspectorRatio` / `startInspectorModify`, R2 `libraryOp`) ne sont pas retravaillées ici.

## Preuves

- Ciblé `tmp_d3a89ad8` : 24/24 (`gpuFrameGrab`, `libraryOp`, `sceneLibrary`, `sceneLibraryBarAbort`).
- CPU `tmp_35a0b8ed` : lint, build, **881/881** dans 123 fichiers. [validation.log](validation.log).

Abort pendant l’attente : pas de `capture`, verrou non pris. Échec « aucune image » : `onError` + verrou libéré.

## Limites

Pas de headed (le PNG A17-4 reste la preuve nominale de l’ancien hash). `frameCapture.ts` intact. Pas de 2ᵉ extraction (inspecteur coalesce encore dupliqué 2D/3D).

Nouveau bundle : `index-Drj7ujL3.js` (le dossier A17-8 décrivait `index-CH1oY_dB.js`).

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui (une extraction) | 881/881 | non rejoué | non | non |

## Suite

**A17-9b livrée** ([inspecteur coalesce](../2026-09-18-a17-9b/README.md)). A17-10 attend A17-5.
