# G15 — installation vierge, CI, documentation

12 septembre 2026. Modèle **grok-4.6**, effort **medium**. Checkpoint : workspace G16–G21, pas le seul HEAD.

## Installation isolée

Dossier `/tmp/water2d-g15-final` (rsync sans `node_modules`, `dist`, `.git`). Job Portly `tmp_4b9d0b90` :

- Node **v22.23.2**
- `npm ci` : 142 paquets, **0 vulnérabilité**
- `npm run lint` et `npm run build` verts
- Bundle : `LICENSE.txt`, `ASSET-NOTICES.md`, `assets/manifest.json`, `assets/boot/bassin-preview.jpg` (26,33 ko)

Le `node_modules` du workspace de développement n’a pas été réutilisé.

## Workflows

`.github/workflows/ci.yml` (Node 22, `npm ci`, test, typecheck, lint, build, smoke WebGPU) et `gpu-qualification.yml` sont présents. **Aucun push ni déclenchement distant pendant G15.** Inspection C8 après les push de septembre : Actions **éteintes** au dépôt ; dernier run `34395300343` (9 septembre) encore rouge. Détail : [ci-remote.md](../2026-09-12-c8/ci-remote.md).

Le warning Vite sur `configLoader: 'native'` et l’import JSON de `vite.config.ts` reste affiché, non masqué.

Le `base` Vite est inchangé (chemins relatifs). Les routes `?mode=2d|3d|pbf|flex` restent valides. Réessayer après échec de chargement est déjà dans le produit.

## Documentation

- `README.md` : `npm ci`, Node 22, pointeur G16–G21 / G15, C8 ouvert
- `ROADMAP.md` : G16–G15 exécutés, prochain ticket C8
- `docs/contracts/ui-settings-v1.md` : textes d’accueil G20

## Limites

- Clone git du seul HEAD ≠ cette remise (modifications locales).
- Qualification GPU distante / p95 / multi-GPU non relancée.
- Le dossier `/tmp/water2d-g15-final` n’est pas une archive versionnée.

## Remise Codex C8

Diffs et preuves G16–G21 + G15 dans `docs/reviews/2026-09-12-g16` … `g21` et le présent dossier. Ne pas déclarer une acceptation numérique à partir du smoke UI.
