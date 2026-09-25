# A17-6 préparation — snapshot local reproductible

18 septembre 2026. **Preuve locale**, pas une publication. Pas d’Actions, pas de commit, pas de push, pas de p95.

## Identité

HEAD `256f7d3d66def8a3ba4f4b89e7b0597da0d95c98` **plus** les fichiers locaux A17-1a…A17-4. Liste : [source-vs-head.md](source-vs-head.md).

Dossier isolé : `/tmp/water2d-a17-6` (rsync sans `node_modules` / `dist` / `.git`). Ce n’est pas une archive versionnée.

## Installation vierge

Job Portly `tmp_2841a062`, cwd `/tmp/water2d-a17-6` :

- Node **v26.5.1** (moteur `^22.13.0 || ^24.0.0 || >=26.0.0`)
- `npm ci` dans ce dossier ; `node_modules` **distinct** du workspace de développement
- `npm run lint && npm run build && npm test -- --maxWorkers=1` : **876/876** dans 122 fichiers, sortie 0

[validation.log](validation.log). Bundles isolés identiques à A17-4 :

```text
dist/assets/index-CH1oY_dB.js
dist/assets/main-DjKEqmN6.js
dist/assets/main3d-DpJ0tMxL.js
dist/assets/sceneLibraryBar-cJsK7SLZ.js
```

## Smoke `dist`

Preview Portly `tmp_b9b8aa1f` depuis `/tmp/water2d-a17-6`, `http://127.0.0.1:4190`. Capture `tmp_fd924325`. Apple / metal-3, Chromium 153.

| Étape | Résultat |
| --- | --- |
| Accueil | « Jouez avec l'eau » ([01](captures/01-home.png)) |
| Bassin 3D | `3d-pbf`, 1re frame ([02](captures/02-3d.png)) |
| 2D | `2d`, Calme, robinet fermé ([03](captures/03-2d.png)) |
| Eau + objets | `3d-flex` ([04](captures/04-flex.png)) |

[ui.json](ui.json). Erreurs d’assets contrôlées : non injectées ici (bouton Réessayer déjà produit).

## Notice README

Le début du README nomme ce snapshot, Portly, les plafonds bibliothèque et le fait que GTX/Pascal/p95 sont **historiques**.

## Limites

- `/tmp/water2d-a17-6` disparaît au redémarrage ; recréer par rsync + `npm ci`.
- Clone git du seul HEAD ≠ cette version.
- Actions GitHub non relancées (éteintes).
- Smoke 3 modes sur Apple seulement ; renderer 3D par défaut `hybrid` (pas heightfield).
- Sessions humaines A17-5 toujours **OPEN**.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| snapshot + notice | 876/876 isolé | 3 modes, Apple metal-3 | non (pas p95, pas GTX) | OPEN (A17-5) |

## Suite

File Grok autonome du handoff **terminée** (A17-1a → A17-6 préparation). Restent le recrutement A17-5 et, hors file, A17-7+ / Codex.
