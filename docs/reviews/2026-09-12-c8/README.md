# C8 — revue finale et décision de livraison

12 septembre 2026. Passe UX G16–G21 + G15 après D0–D2. Modèle **grok-4.6** (exécution demandée par « enchaîne » après la remise Grok). **Pas un merge, pas un push, pas un déploiement.**

Base Git `cabb1ad6a078c2e20a0c44ad0506b7e6ce1977c4` + workspace local (checkpoint du 12 septembre, puis lots Grok).

## Décision

**Version locale acceptée pour l’atelier UX, périmètre GPU nommé : Chromium 153 headed, adaptateur `apple` / `metal-3`, 1280×720 DPR 1 sauf captures responsive.**

Ce n’est **pas** une qualification NVIDIA, AMD ou Intel. Ce n’est **pas** une clôture des oracles, du p95 isolé, ni du pack visuel GTX 1070. Les rouges G14 restent rouges.

## Contrats physiques et fichiers sensibles

| Fichier | Constat |
| --- | --- |
| `sim*.ts`, `wgsl*`, shaders, `autoQuality3d.ts`, `visualQuality.ts`, oracles | **Aucun diff** vs HEAD dans cette passe Grok |
| `src/sceneLibrary.ts`, `src/frameCapture.ts` | Diffs **Codex D1/D2** (enveloppe v2, buffer `finally`). Grok n’y a pas ajouté de sauvegarde implicite ni changé le readback |
| `src/renderer.ts` | Seul changement : typage `GPUColorTargetState[]` (TypeScript 6, bilan D0) |
| `src/main.ts`, `src/main3d.ts` | Uniquement `isSceneShortcutSuppressed` (G17, branchement clavier autorisé) |
| `src/boot.ts` | Aperçu d’accueil + raccourcis 2/3/4 ignorés en modale |

Historique d’édition, import C6 v1, plafonds 12 / 1 800 000 octets : inchangés côté backend.

## Tickets clos dans leur périmètre enregistré

| Ticket | Preuve | Limite conservée |
| --- | --- | --- |
| D0 | lockfile Vite 8 / Vitest 5 / TS 6 | warning `configLoader` alors non masqué ; **M9** a depuis déclaré l’attribut JSON ([16 sept.](../2026-09-16-vite-json/README.md)) |
| D1 / D2 | contrat + tests d’intégrité / durée de vie | pas de verrou inter-onglets |
| G16 | 45/45, barre ≤168 px mobile | bureau 163 px (2 rangées secondaires) |
| G17 | 15/15, `<dialog showModal>` | pas de lecteur d’écran réel |
| G18 | 7/7, Volume 41→40, `aria-describedby` | `fill('abc')` Playwright impossible sur `type=number` |
| G19 | 6/6, compteur global, libellés capture | pas de mise à jour implicite de scène |
| G20 | 5/5 + JPEG 26 ko | bouton Réessayer corrigé après le premier smoke, confirmé absent sur [home G21](../2026-09-12-g21/captures/home.png) |
| G21 | **787/787** CPU ; **15/15** headed | trous quota / undo objet / reload fermés par le complément C8 ci-dessous |
| G15 | `npm ci` isolé `/tmp/water2d-g15-final`, Node 22.23.2 | CI GitHub non déclenchée |

## Tickets et gates qui restent ouverts

Responsable : **Codex**, sauf décision utilisateur pour la perf isolée.

| Sujet | État | Pourquoi ce n’est pas vert |
| --- | --- | --- |
| p95 C3 isolé 30/60 | reporté | H1 ; les FAIL G14 étaient sous charge concurrente |
| Pack visuel / baseline GTX 1070 | rouge historique | Apple ≠ Pascal |
| heightfield-calm `bodyStates[0]` | **corrigé** (`wy` NaN via `atan2(0,0)`) | rejeu OK, validateur inchangé |
| longrun 3D (4 scènes) budgets 2/3/4 | **OK** | enveloppe `bodyStates` |
| traction PBF itérations 2 | **OK** (3/3) | — |
| traction PBF itérations 3 et 4 | **OK Apple 16 sept.** | puits robinet fermé ; [R1](../2026-09-16-r1-traction/README.md) |
| traction IPBF clampé 2/3/4 | **OK** (3/3) | — |
| cross 2, 3 et 4 (Jean homologué, 2860) | **OK** | spawn Jean figé 65×44 ; Vite séquentiels |
| scale-100k selftest 2/3/4 | **OK** | la matrice p95 20 ms reste rouge sous charge |
| matrice solver 2/3/4 | **rouge** | référence 3 : p95 100 k sous charge ; traction domaine désormais OK |
| product-selftest + 12 presets + renderer-switch | **OK** | rejeu C8 Apple / Chromium 153 |
| heightfield-gate | **rouge** | visuel GTX absent ; p95 13,44 ms > 4 ms sous charge |
| nvidia / amd / intel | non joué | une qualif Apple ne s’étend pas |
| CI distante | **éteinte** | Actions `enabled: false` ; dernier run 9 sept. timeout 5 s + smoke logiciel |
| Test 4/5 utilisateurs en 60 s | protocole seulement | G21 ne le déclare pas réalisé |
| C7 picking occlusion coins | hors lot UX C8 | headed Apple [16 sept.](../2026-09-16-c7-headed/README.md) |

## Trois modes et captures de référence

G21 a ouvert 2D, Bassin 3D et Eau + objets séparément, agité, ajouté un canard, recentré, pausé/repris, sans `pageerror`. Captures 320×568, 390×844, 568×320, 1280×720 après ≥8 frames, viewport fixé dès le contexte. Eau visible, HUD dégagé (G16). Accueil : bac réel, pas six cartes égales.

Import/export et erreurs de stockage : conservés par D1 ; G21 n’a pas rejoué l’injection de quota (preuve handoff du 12 septembre toujours valable).

## Ressources et p95

Aucune campagne p95 longue dans ce lot. Aucune baisse de population, de qualité ou de seuil pour obtenir du vert. Device loss non qualifié au-delà du smoke de démarrage.

## Écarts de contrat documentaire

`ui-settings-v1.md` première minute citait encore Robinet au premier niveau. G16 le place dans le secondaire / tiroir Scène sous 1100 px. C8 aligne la phrase (ci-dessous dans le contrat). Les IDs `o_tapOn` restent uniques.

## Complément de preuves (après « enchaîne »)

Job `tmp_87753963`, Chromium 153, `apple` / `metal-3`, **7/7** : [followup-proofs.json](followup-proofs.json).

- Sélectionner actif après pose d’un canard
- Annuler / Rétablir d’objet (`insp_pick` 3 → 4 → 3 → 4)
- Quota injecté : Renommer et Supprimer refusés, valeur `localStorage` inchangée
- Rechargement : la copie « C8 followup » survit

Captures : `captures/undo-redo.png`, `captures/library-quota.png`.

**p95 isolé non rejoué.** Autres serveurs Portly encore actifs (Blob Suite, SNES, Pattern_creator, Branding, Flame Lab, etc.) ; ils n’ont pas été arrêtés. Un p95 sous cette charge ne serait pas une qualification isolée.

**Rouges G14 rejoués** — détail [g14-replay.md](g14-replay.md). Seuils non assouplis. Selftest, 12 presets, renderer-switch, heightfield calm, longrun 2/3/4, traction IPBF 2/3/4, traction PBF 2, cross 2/3/4, scale selftest 2/3/4 **OK** sur Apple / Chromium 153.

**Encore ouverts :** heightfield-gate visuel/p95, matrice solver (p95 100 k), p95 isolé 30/60 et 100 k ≤20 ms, baseline GTX 1070, matrice compat nvidia/amd/intel, CI distante (Actions éteintes), protocole 4/5. Traction PBF 3–4 domaine : [16 septembre](../2026-09-16-r1-traction/README.md). C7 picking headed : [16 septembre](../2026-09-16-c7-headed/README.md).

## Suite

Plus de gate G14 jouable ici sans arrêter d’autres projets, abaisser un seuil, ou prétendre qu’Apple = GTX 1070. CI : [ci-remote.md](ci-remote.md). Traction PBF 3–4 historique : [g14-traction-pbf-domain-dump.json](g14-traction-pbf-domain-dump.json) ; correctif [R1](../2026-09-16-r1-traction/README.md). Pour relancer GitHub Actions, il faut les réactiver sur le dépôt.