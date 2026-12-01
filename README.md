# Water2D

Atelier d'eau dans le navigateur : un bac en verre, de l'eau que l'on agite, des objets qui flottent ou coulent.
Simulation 3D APIC sur grille MAC avec projection de pression, rendu de surface et interface Preact, en WebGPU.

- État et plan : [bilan du 31 octobre 2026](docs/refonte-2026-10/bilan-2026-10-31.md) (roadmap O1–O6), [feuille de route](ROADMAP.md) (historique des phases).
- Règles de travail : [AGENTS.md](AGENTS.md) et le [cadre des agents](docs/refonte-2026-10/agents/CADRE.md).
- Ancien moteur 2D/3D (PBF, encre, bassin historique) : tag `legacy-final`.

## Code

| Dossier                                     | Rôle                                                                                      |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/next/liquid/`                          | Solveur APIC (`apic/ApicSim3d.ts`, `apic/apic3d.wgsl`), runtime et API de l'atelier       |
| `src/next/render/core/`                     | Rendu de l'eau, du bac et du décor (`water.wgsl`) ; prototype de surface monde (`world/`) |
| `src/next/ui/`, `src/next/play/`            | Accueil, atelier, inspecteur, barre de temps ; textes FR/EN dans `ui/copy/`               |
| `src/next/content/`                         | Expériences, scènes et matières sourcées (JSON)                                           |
| `src/next/contracts/`, `src/next/scene-v2/` | Types partagés et format de scène                                                         |
| `src/next/dev/apicCheck.*`                  | Banc de la suite liquide de référence                                                     |

## Commandes

Tout passe par Portly (voir [AGENTS.md](AGENTS.md)) ; le serveur de développement est `Water2D/dev` (port 4186).

```bash
portly temp 'npm run verify' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
```

| Script                 | Effet                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------- |
| `npm run verify`       | Lint, typage, tests, build                                                              |
| `npm run liquid:suite` | Suite liquide de référence sur GPU (repos, flottaison, déterminisme), sous verrou GPU   |
| `npm run liquid:smoke` | Ouvre trois expériences, vérifie l'absence d'erreur et capture l'image, sous verrou GPU |
| `npm run docs:check`   | Liens de la documentation                                                               |
