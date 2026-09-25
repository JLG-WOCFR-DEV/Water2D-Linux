# HEAD vs fichiers locaux (A17-6)

HEAD : `256f7d3d66def8a3ba4f4b89e7b0597da0d95c98`

Un `git clone` de ce commit **sans** le workspace modifié n’est pas la version examinée.

## Sources applicatives modifiées par rapport à HEAD

`index.html`, `vite.config.ts`, `src/actionIcons.ts`, `src/assetLoading.ts`, `src/boot.ts`, `src/gpuParams.ts`, `src/hudCopy.ts`, `src/main.ts`, `src/main3d.ts`, `src/navigation3d.ts`, `src/panel.ts`, `src/sceneDocument.ts`, `src/sceneLibraryBar.ts`, `src/shaders/3d/head.ts`, `src/shaders/3d/kernels.ts`, `src/sim3d.ts`, `src/workshopDialog.ts`.

Tests correspondants listés dans `git status` (boot, camera, editHistory, gpuParams, hudCopy, keyboardMap, navigation3d, panel, sceneAssetPackage, sceneDocument, sceneVisible3d, wgsl, workshopDialog).

## Fichiers non suivis nécessaires au build / tests UI

`src/actionStatus.ts`, `src/confineBox3.ts`, `src/inspectorRatio.ts`, `tests/actionIcons.test.ts`, `tests/actionStatus.test.ts`, `tests/confineBox3.test.ts`, `tests/inspectorRatio.test.ts`, `tests/sceneLibraryBarAbort.test.ts`, `tests/uiContrast.test.ts`.

## Protégés, non modifiés dans ce handoff

`src/sceneLibrary.ts`, `src/frameCapture.ts`, `tests/libraryIntegrity.test.ts`, `tests/frameCaptureLifetime.test.ts`.

## Hors archive `/tmp`

`node_modules`, `dist`, `.git`, `.impeccable`, `*.tar.gz`. Recréer :

```sh
rsync -a --exclude node_modules --exclude dist --exclude .git --exclude .impeccable --exclude '*.tar.gz' \
  /Volumes/Dev/Code/Water2D-Linux/ /tmp/water2d-a17-6/
```
