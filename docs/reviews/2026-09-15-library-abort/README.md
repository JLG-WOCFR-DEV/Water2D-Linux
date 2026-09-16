# R2 — Abort bibliothèque / capture

15 septembre 2026. Contrat d’un lot. O3 livré. Pas C8, pas R1 traction, pas de réactivation Actions.

## Cause

Dans `sceneLibraryBar`, le `AbortSignal` du mode ne sert qu’à retirer les écouteurs. Après `await grabPixels()`, la barre ne vérifie pas l’abandon : une copie peut encore s’écrire, une capture se télécharger, `paint()` repeindre avec l’ancien mode, et `finally` réactiver les boutons partagés pendant l’opération du nouveau mode. Document et titre sont lus **après** l’attente.

## Correctif

Grok : `sceneLibraryBar.ts` et `grabPixels` dans `main.ts` / `main3d.ts`. Pas `sceneLibrary.ts` ni `frameCapture.ts`.

1. Figer document, titre et texte HUD au clic.
2. Après chaque attente, et avant écriture / téléchargement / DOM : si le mode est abandonné, aucun effet.
3. Un échec de miniature d’une opération **encore active** reste toléré (copie sans vignette).
4. `grabPixels` jette `AbortError` si le signal est aborté pendant l’attente GPU.

## Acceptation

CPU, sans campagne GPU.

1. `grabPixels` se résout après abort → pas d’écriture, pas de téléchargement, pas de `paint` / `syncActions`.
2. `grabPixels` se rejette après abort → idem.
3. Titre et document figés : une édition pendant l’attente n’entre pas dans la copie.
4. Miniature en échec, opération vivante → copie quand même, thumb `null`.

Hors lot : verrou inter-onglets, quota injecté, R1, R3 Actions, p95, autre GPU, commit.

## Preuves

CPU Portly `tmp_0fc6c295` : **24/24** (`libraryOp`, `sceneLibrary`, `libraryIntegrity`, `frameCaptureLifetime`). Lint + build `tmp_a8bf9f3a`.

Atelier Chrome, Eau calme : **Ajouter une copie** écrit 1/12, statut « Scène ajoutée à la bibliothèque. » [r2-saved.png](r2-saved.png). [`r2-ui.json`](r2-ui.json). Job UI `tmp_0f7457c5` : la capture 2D a timeout 90 s après le changement de mode ; ce n’est pas une preuve d’abort.

Build rattaché :

```text
dist/assets/main-CYv3zvLV.js
dist/assets/main3d-DaF_9Guo.js
dist/assets/index-C44Ui9ME.js
dist/assets/sceneLibraryBar-D9l-K5NS.js
```

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

`sceneLibrary.ts` / `frameCapture.ts` inchangés. Pas de verrou inter-onglets. Miniature parfois noire si le readback est trop tôt ; l’échec de vignette reste toléré. Pas de R1, pas d’Actions, pas d’autre GPU, pas de commit.

## Prochain lot

**R1 traction PBF 3/4** reste Codex. R3 (Actions) reste interdit tant que le dépôt les a éteintes. C7 headed livré. C8 / G14 / humain 4/5 ouverts.

