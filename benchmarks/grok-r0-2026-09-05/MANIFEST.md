# Qualification R0 — 5 septembre 2026

Campagne neuve après la passation. Ce n’est pas une certification esthétique
ni un rejeu de l’oracle de contact.

## Workspace

| Champ | Valeur |
|---|---|
| Chemin | `/home/legoussejerome/dev/clones/Water2D` |
| Branche | `main` |
| HEAD | `37da970921e33e688b319582df1daef4b16acca6` |
| État git | HEAD **ne représente pas** l’app : nombreux suivis et non suivis conservés |
| Node | v26.7.0 / npm 11.19.0 |
| OS | Linux omarchy 7.1.9-arch1-2 x86_64 |
| GPU déclaré | NVIDIA GeForce GTX 1070 (Pascal) |

## Contrôles logiciels relancés avant R1a

| Contrôle | Résultat |
|---|---|
| `npm run typecheck` | Passe |
| `npm run lint` | Passe |
| `npm test` ciblé caméra/persist | 47/47 (avant intégration R1a) |
| `npm test` complet | **482/482 tests, 60 fichiers** (avant intégration R1a) |
| `npm run build` | Passe ; `dist/assets/main3d-qXrKhrXB.js` 417.60 kB |
| `git diff --check` | Passe |

Les 7 échecs CLI sandboxés de la passation n’ont pas été reproduits ici :
les tests ont été lancés avec sous-processus autorisés.

## Contrat d’oracle (non rejoué dans R0)

Prototype `scripts/waterContactOracle.mjs` + hook `__renderPlaneContactAudit`.
Contrat actuel : heightfield aplati, flotteur unique, caméra émergée,
visibilité explicite, couverture ≥95 % à 1,5 pixel natif. Manquent les faux
positifs, la qualification temporelle et une référence SSFR agitée.
Le seuil visuel de 95 % n’a pas été assoupli. Qualification complète : R3/R4.

## Scène de contrôle prévue pour R1a

| Champ | Valeur |
|---|---|
| URL | `/?mode=3d&pcount=4000&preset=med&cameraangle=outside` |
| Variantes | `renderer=heightfield`, `mode=flex` |
| Preset | `med` |
| Renderer par défaut | SSFR |
| Caméra initiale | `outside` (orbite extérieure) |
| Seed / état initial | spawn par défaut du solveur ; pas de seed d’audit figé |
| Viewport smoke | 1280×720 CSS, Chromium `/usr/bin/chromium` |
| Serveur | preview Vite dédié, **pas** `127.0.0.1:4179` |

Les captures de `benchmarks/product-audit-2026-09-05/` restent le constat UX
daté ; elles ne qualifient pas ce build.
