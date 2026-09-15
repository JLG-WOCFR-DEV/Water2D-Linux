# Q1 — acceptation intégrée

15 septembre 2026. Rejeu local après L4, L5 et U1. **Aucun code produit modifié.** Dist identique à U1. **Acceptation humaine 4/5 : OPEN.** C8, G14, autres GPU et le contrat bibliothèque/capture restent ouverts.

## Périmètre

Rejouer un ensemble représentatif 2D / PBF / flex : Eau/Particules, quatre vues de debug, Splash, poussée, piston, contacts 2D, lampes midi/nuit, pause. Distinguer logiciel, GPU Apple, visuel observé, humain et matériel manquant. Ne pas clore les rouges historiques C8/G14. Ne pas qualifier bibliothèque/capture sans rejouer leur contrat d’annulation.

Serveur `Water2D/dev :4186`. Viewport 1280×720. Adaptateur `apple` / `metal-3`. Une campagne GPU à la fois.

## Preuves CPU et GPU

CPU Portly `tmp_6dfb8d82` : build, lint, **813/813 tests / 114 fichiers**.

GPU Apple, bancs existants rejoués :

| Banc | Job / fichier | Constat |
| --- | --- | --- |
| Splash I1 | [splash-gpu.json](splash-gpu.json) | 2D et 3D, `maxError` 0, bits vivants conservés |
| Piston I1 | [piston-gpu.json](piston-gpu.json) | 900 / 6000 / 6000 actifs, paroi restaurée, `sameBuffer` |
| Poussée contenue | [stir-contained.json](stir-contained.json) | 9 cas, `outflow` 0 |
| W1 contenu r=18 | [contained-progressive-r18.json](contained-progressive-r18.json) + Portly `tmp_033a84b3` | 900 conservés ; couronne sèche nulle sur balle seule, retrait 2 s, balles écartées, poche libérée |
| L5 nuit | [l5-night.json](l5-night.json) | `skyScale` midi=1, nuit≈0,052 ; extinction 0 |

Le statut page W0 **ROUGE — deux balles retirées** (12 particules / 1025 px dans la couronne) est le **gate historique de la paire jointive**. Il n’est pas un nouvel échec Q1. Le gate W1 n’exige zéro couronne que pour balle sèche, retrait 2 s, balles écartées et poche libérée.

## Parcours applicatifs

UI Chromium, Apple GPU. [ui.json](ui.json).

| Contrôle | Observation |
| --- | --- |
| 2D Eau → Particules → Eau | 3200 particules, 3 objets, pas de respawn ; [2d-particles](2d-particles.png) |
| 2D Splash | Spray visible, feedback « Splash » ; [2d-splash-particles](2d-splash-particles.png) |
| 2D pause | Splash et piston désactivés ; Reprendre ; résumé « en pause » |
| 3D quatre vues | Surface, Normales, Profondeur, Épaisseur ; [3d-normals](3d-normals.png) |
| 3D Particules → Eau | 6000 conservés, renderer `billboard` puis `hybrid` ; [3d-particles](3d-particles.png) |
| 3D Splash | Ondes autour du canard, feedback « Splash » ; [3d-splash](3d-splash.png) |
| 3D pause + Nuit | Splash/piston coupés ; soleil 12°, clé 0,20 ; [3d-night-pause](3d-night-pause.png) |
| Flex Splash + pause | 6000 conservés ; [flex-ready](flex-ready.png), [flex-splash](flex-splash.png) ; résumé « Eau + objets, 1 objet, en pause » |
| Clavier | Chaîne Reprendre → Recentrer → Eau → Particules → Vue de l’eau ; noms accessibles ; Splash sauté une fois désactivé |

Billboards : copie L2 « Le rendu Particules ne prend pas en charge l’éclairage par lampes » visible, lampes conservées.

## Tableau de verdicts

| Cas | Logiciel | GPU Apple | Visuel | Humain | Matériel manquant |
| --- | --- | --- | --- | --- | --- |
| Suite CPU | **vert** 813/813 | — | — | — | — |
| Splash impulsions | **vert** | **vert** maxError 0 | spray / ondes | OPEN | autres GPU |
| Piston conservation | **vert** | **vert** 2D/PBF/flex | — | — | autres GPU |
| Poussée contenue | **vert** | **vert** outflow 0 | — | — | tactile réel |
| Contacts 2D W1 | **vert** borné | **vert** contenu r=18 | — | — | — |
| Paire jointive W0 | **rouge historique** | page ROUGE | poche soutenue | — | — |
| Lampes + Nuit L5 | **vert** | **vert** skyScale | nuit sombre, lampe lisible | OPEN | parité caustiques |
| Eau/Particules / debug | **vert** | **vert** Apple | lattice / Normales | OPEN | — |
| Pause (L1) | **vert** | rendu sans tick | Nuit en pause | OPEN | — |
| Responsive 360 | **vert** U1 | — | barre 119 px | OPEN | tactile matériel ≠ viewport |
| Bibliothèque / capture | **non rejoué** | — | — | — | contrat d’annulation Codex |
| p95 C8 isolé | **ouvert** | non joué | — | — | machine isolée |
| Traction PBF 3–4 (G14) | **rouge historique** | hors domaine | — | — | Codex |
| NVIDIA / AMD / Intel | — | **non joué** | — | — | ces GPU |
| Test 4/5 en 60 s | — | — | — | **OPEN** | utilisateurs |

## Build rattaché

Identique à U1 ; Q1 n’a pas recompilé le produit.

```text
dist/assets/main-C30tVWWp.js
dist/assets/main3d-D0pDdEqM.js
dist/assets/index-CH3Ei801.js
dist/assets/sceneLibraryBar-HO6MQpMf.js
```

Empreintes : [source-sha256.txt](source-sha256.txt). Jobs CPU `tmp_6dfb8d82`, W1 `tmp_033a84b3`.

## Limites

Pas de nouveau patch. Pas de commit. Pas de campagne p95, pas d’autre famille GPU, pas de tactile matériel, pas de test humain 4/5. Bibliothèque et capture inchangées : le bilan du 13 septembre (annulations tardives) reste à traiter dans leur contrat, pas dans Q1. Le résumé HUD peut dire « aucun objet » tant que la pause n’a pas rafraîchi le compte du canard par défaut ; ce n’est pas un rouge introduit par L4–U1. CI distante toujours éteinte. Aucun déterminisme bit à bit entre runs GPU.

## Suite

Portes ouvertes : **C8** (p95 isolé, GTX, nvidia/amd/intel), **G14** traction PBF 3–4, **bibliothèque/capture**, **4/5 humain**. Voir [C8](../2026-09-12-c8/README.md).
