# A17-1a — fidélité de la densité dans l’inspecteur

18 septembre 2026. Premier sous-lot du [handoff Grok](../../archive/HANDOFF-GROK-2026-09-18.md). Contrat : [inspector-ratio-a17-1a-v1](../../contracts/inspector-ratio-a17-1a-v1.md). Pas d’Actions, pas de p95, pas de commit.

## Défaut

Canard 3D à `ratio` **0,34** (`DEFAULT_DUCK_DISPLACEMENT_RATIO_3D`). `#insp_ratio` avait `min="0.35"`. `fillInsp3` écrivait `b.ratio` dans le range : le navigateur le ramenait à 0,35, le texte restait 0,34. `applyInsp3` relisait densité **et** taille à chaque `input`, donc une édition de taille clamait le modèle à 0,35.

## Cause

Plage HTML 2D appliquée au contrôle partagé. Remplissage et édition n’étaient pas séparés. `parseFloat(x) || ancien` et un `beginCoalesce('modify:id')` avant le push fusionnaient taille et densité en une seule commande d’historique.

## Correctif

- Helper `src/inspectorRatio.ts` : plage 3D/flex min **0,34**, 2D min **0,35** ; configuration explicite à l’entrée de mode ; un champ à la fois ; finitude sans `||` ; état `ratio-preserved` si la valeur n’est pas représentable.
- HTML inchangé (`min="0.35"` défaut 2D). `buoyancy.ts` et le parseur de scène inchangés.
- Gestes d’inspecteur : coalescence **après** le premier push d’un champ ; undo/redo vident `inspModify`.

Constantes physiques 0,34 / 0,58 / 0,68 / 0,82 conservées.

## Résultat

| Cas | Logiciel | Navigateur |
| --- | --- | --- |
| Canard 3D neuf, panneau ouvert | 0,34 modèle = texte = range | **oui** (pause, heightfield) |
| Taille 30 → 35, undo, redo | ratio inchangé | **oui** |
| Densité 0,50 puis undo | rayon reste 35 ; historique 2 commandes | **oui** |
| 3D → 2D | min renvoyé à 0,35 | **oui** |
| 0,3437 importé | round-trip document + UI préservée | CPU seulement |
| Balle 3D 0,58 ; canard/balle 2D | helper | pas de tournée headed dédiée |
| Champ invalide | pas de NaN ni d’écriture | helper |

## Preuves

- Ciblé : `tmp_e36e3b41` 51/51 ; plus `tmp_677c59db`, `tmp_54f0c24b` (lint + `tsc` + Vite).
- CPU global : **`tmp_d475da51` 852/852** dans 118 fichiers, sortie 0. [validation.log](validation.log).
- Bundles : `index-DKuGZVz1.js`, `main-DIdYz4tK.js`, `main3d-SJ9x82n7.js`.
- UI : preview Portly `tmp_2422df3c` `http://127.0.0.1:4190`, capture `tmp_4899da51`. Chromium headed, **Apple / metal-3**, viewport 1280×720 DPR 1, `?mode=3d&renderer=heightfield`, localStorage vidé.

[ui.json](ui.json), [01-open-duck.png](captures/01-open-duck.png) (0,34), [02-size-35.png](captures/02-size-35.png) (taille 35, densité 0,34), [03-ratio-050.png](captures/03-ratio-050.png) (0,50 / 35). Images ouvertes après écriture.

## Codex

`persist.clampScene` borne encore `ratio` à 0,35…1,15 sur le chemin v0. Le document v1 vivant (`sceneDocument`) n’a pas été modifié. Si ce clamp v0 devait encore normaliser un canard 3D à 0,34, le cas reste Codex.

## Limites

- Une campagne Apple / heightfield. Pas NVIDIA/AMD/Intel, pas tactile réel, pas lecteur d’écran.
- Flex headed non rejoué (même helper 3D).
- Import 0,3437 et balles 2D/3D : preuves helper/document, pas headed.
- La consigne « ouvrez l’inspecteur » alors qu’il est ouvert reste **A17-1c**.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui | 852/852 | Chromium headed, Apple metal-3 | non (une famille) | non |

## Prochain sous-lot

**A17-1b** — cycle de vie des confirmations et erreurs UI (message 3D restant en 2D).
