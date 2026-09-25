# M9 — Import JSON Vite

16 septembre 2026. Lot Grok après C7 headed. Pas C8, pas R1 traction, pas d’Actions.

## Cause

Vite 8 avertit que `vite.config.ts` importe `sceneAssets.json` sans attribut, incompatible avec le futur `configLoader: 'native'`. Le bilan du 13 septembre demande de **corriger l’import**, pas de masquer l’avertissement (`VITE_CONFIG_NATIVE_IGNORE_WARNING`).

## Correctif

Ajouter `with { type: 'json' }` aux imports du catalogue : `vite.config.ts`, `src/assetLoading.ts`, `src/sceneDocument.ts`, `tests/sceneAssetPackage.test.ts`.

Pas de lecture `fs` de substitution, pas de variable d’environnement, pas d’extraction de modules.

## Acceptation

CPU, sans campagne GPU.

1. `npm run build` sans la ligne `JSON import` / `import attributes`.
2. Tests `sceneAssetPackage` verts.
3. Aucun `VITE_CONFIG_NATIVE_IGNORE_WARNING` dans le dépôt.

Hors lot : extractions larges, R1, Actions, p95, autre GPU.

## Preuves

CPU Portly `tmp_7fd5d881` : lint ciblé, **13/13** (`sceneAssetPackage`, `sceneDocument`), `tsc` + Vite build **sans** l’avertissement `JSON import "./src/sceneAssets.json" without import attributes`. Bundles inchangés (`main-B1Pbyb_b.js`, `main3d-BJcDFr3W.js`) : l’attribut est effacé à la compilation.

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

Le chargeur natif Vite n’est pas forcé : l’import est seulement compatible. Pas une qualification GPU. Les extractions de modules hors de ce correctif restent ouvertes.

## Prochain lot

**R1 traction PBF domaine livré.** R3 (Actions) reste interdit. Humain 4/5 ouvert.
