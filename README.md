# Water2D

Atelier d'eau 3D interactif dans le navigateur : 50 expériences jouables, un parcours guidé (*Où va le volume du rocher ?*), un aquarium sur table qui déborde en flaques et gouttes sur les vitres, des objets qui flottent ou coulent, des fontaines, une vanne, un verre qui se remplit au ralenti, une cuve lumineuse, des vagues et des fluides multiples.

Simulation 3D APIC sur grille MAC avec projection de pression MGPCG, correction de densité, rendu raymarché WebGPU et interface Preact (FR/EN).

- Plan du cycle en cours et historique : [feuille de route](ROADMAP.md) · [plan d'amélioration](docs/refonte-2026-10/plan-amelioration-2026-12.md).
- Règles de travail : [AGENTS.md](AGENTS.md) · [cadre des agents](docs/refonte-2026-10/agents/CADRE.md).
- Ancien moteur 2D/3D (PBF, encre, bassin historique) : tag `legacy-final`.

## Prérequis WebGPU et appareils essayés

Water2D requiert un navigateur récent avec **WebGPU** activé et une carte graphique matérielle (Chrome, Edge ou Safari récent ; sans WebGPU, l'atelier affiche une page d'explication).

| Appareil / moteur | État | Notes |
| --- | --- | --- |
| Apple M4 / Metal (Chromium) | Qualifié (socle O2) | Lots décembre (pompes, parois, Lobovský, parcours, débordement, vanne, lot 5) à re-qualifier |
| NVIDIA GTX 1070 / Vulkan (Chromium headless) | Essayé (lots 1–3 & 5–7, décembre 2026) | Bancs sans fenêtre via Playwright `chromium-headless-shell` + ANGLE/Vulkan |
| Mac / Safari, iPhone / Safari, Android / Chrome réels | À essayer | Emulation mobile 375–390 px couverte côté disposition et accessibilité |

## Lancer le projet et reproduire un résultat (fiche 1)

Depuis la racine du dépôt (ou un worktree dédié), via Portly à chemin portable (ou `npx vite` en local si Portly n'est pas installé) :

```bash
# Vérification complète (lint, typage, tests unitaires, build)
portly temp 'npm run verify' --path "$PWD" --timeout 30m

# Lancer le serveur de développement (http://127.0.0.1:4186/)
# Accueil : / (le galet) · accès directs : /#/atelier · /#/play · /#/parcours/volume-rocher/1
portly start Water2D/dev --path "$PWD"
```

Pour reproduire la vérification du débit des pompes (fiche 1 · Torricelli et recirculation déterministe) :

```bash
# Banc de pompe (débit demandé / prélevé / réémis en L/s, bonde sèche, déterminisme et rembobinage)
node scripts/liquid-spike.mjs --base http://127.0.0.1:4186 'scenario=pump&counts=65536' 1500 output/pump-check.json

# Suite liquide complète (repos, flottaison, Eurêka, vagues, déterminisme)
portly temp 'npm run liquid:suite' --path "$PWD" --timeout 30m
```

Sur Linux, les bancs sans fenêtre utilisent le shell Chromium de Playwright avec `--enable-unsafe-webgpu --ignore-gpu-blocklist --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --use-angle=vulkan`.

## Code

| Dossier | Rôle |
| --- | --- |
| `src/next/liquid/` | Solveur APIC (`apic/ApicSim3d.ts`, `apic/apic3d.wgsl`), pompes, runtime et API de l'atelier |
| `src/next/render/core/` | Rendu raymarché de l'eau, des verres, des objets et des effets (`water/`) |
| `src/next/ui/`, `src/next/play/` | Accueil, parcours guidé (`journeys.ts`), atelier, inspecteur, barre de temps ; textes FR/EN dans `ui/copy/` |
| `src/next/content/` | 50 expériences, scènes et matières sourcées (JSON/TS), vignettes (`thumbnails/`) |
| `src/next/contracts/`, `src/next/scene-v2/` | Types partagés et format de scène |
| `src/next/dev/` | Bancs GPU (`apicCheck`, `pumpCheck`, `lobovskyCheck`, `plageCheck`, `vesselCheck`) |

## Commandes principales

| Script | Effet |
| --- | --- |
| `npm run verify` | Lint (`oxlint`), typage (`tsc`), contrats Rattle, shaders (Naga), tests unitaires (`bun test`), build (`vite build`) |
| `npm test` | Tests unitaires avec Bun (1.5 ou plus récent, `bun upgrade`), un fichier à la fois et isolé |
| `npm run test:vitest` | Les mêmes tests avec Vitest, plus lents : à lancer sans Bun, ou pour vérifier qu'un échec ne vient pas de Bun |
| `npm run verify:shaders` | Valide avec Naga, sans GPU, tous les modules WGSL tels que l'application les assemble (demande Rust) |
| `npm run liquid:suite` | Suite liquide de référence sur GPU, sous verrou GPU |
| `npm run liquid:smoke` | Ouvre des expériences, vérifie l'absence d'erreur et capture l'image |
| `node scripts/build-artifact.mjs` | Construit le paquet statique autonome dans `output/artifact/` |
| `node scripts/artifact-check.mjs` | Ouvre et recharge les 50 expériences du paquet `output/artifact/` sur GPU |
| `npm run docs:check` | Contrôle des liens de la documentation |
