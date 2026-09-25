# L4b — lampes en nage

16 septembre 2026. Reliquat L4 : les oracles de rayon existaient, pas le HUD ni le clic outil. Contrat : [lamp-swim-l4b-v1](../../contracts/lamp-swim-l4b-v1.md). Pas C8, pas d’Actions.

## Cause

O3 priorisait `HUD_SWIM` dès que `ren.flyEye` était posé, via `ren.flyEye ? sceneHud() : toolHudMessage`. L’outil Lumière (et Canard, Balle, …) restait recouvert par « Nager : WASD… ». `placeLightFromRay` gérait déjà un œil dans le volume.

## Correctif

`contextHud3D` : un outil autre qu’Agiter garde sa ligne, y compris en nage. Agiter + nage → `HUD_SWIM`. `helpHud()` dans `main3d` l’applique après vidange / Main / Rochers. Placement et picking inchangés.

## Acceptation

1. Nage, outil Agiter : HUD commence par **Nager**.
2. Nage, outil Lumière : HUD lumière, **sans** Nager.
3. Clic gauche dans le bac : Lampe sélectionnée, `insp_pick` `light:0`, caméra encore **swim**.

Hors lot : miss « Viser le bassin » depuis l’intérieur du volume (le rayon traverse le bac), tactile, autre GPU, 4/5 humain. Le pad WASD recouvrait l’inspecteur ; **U3** le décale.

## Preuves

CPU Portly `tmp_868e927c` : lint ciblé, **22/22** (`hudCopy`, `cameraInput3d`, `lightPlacement3d`, `keyboardMap`), puis **835/835** (117 fichiers), `tsc` + Vite. Bundles `main-kyPHDnEb.js`, `main3d-CSiI-IZw.js`. Premier CPU `tmp_2ceb102c` : assertion HUD historique + timeout `sim.test` sous charge ; relance séquentielle verte, timeouts inchangés.

UI Chromium headed, Apple / metal-3, `Water2D/dev` :4186, `localStorage` vidé, `?mode=3d&renderer=heightfield&cameraangle=underwater`. Job `tmp_c66f0750` (échec préalable `tmp_38141308` : bouton Lumière dans `#addMenu` caché).

| État | `#hud` | Autre |
| --- | --- | --- |
| Nage, Agiter | `Nager : WASD. Sous la nappe…` | `cameraMode=swim` |
| Nage, Lumière | `Cliquez dans le bassin pour placer une lumière.` | pas de « Nager » |
| Après clic | `Lampe sélectionné…` | `light:0`, résumé 2 objets, swim |

[l4b-ui.json](l4b-ui.json), [l4b-tool.png](l4b-tool.png), [l4b-placed.png](l4b-placed.png).

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

Apple / heightfield. Pas un miss hors bac. Pas une parité caustiques. Le pad de nage n’est pas décalé avec l’inspecteur.

## Prochain lot

**U3** décalage du pad : [16 septembre](../2026-09-16-u3-swim-pad/README.md). R3 (Actions) reste interdit. Humain 4/5, p95 isolé et autres GPU restent Codex / décision utilisateur.
