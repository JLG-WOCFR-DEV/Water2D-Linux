# U3 — pad de nage vs inspecteur

16 septembre 2026. Reliquat L4b : le pad WASD recouvrait l’inspecteur ouvert. Contrat : [swim-pad-insp-u3-v1](../../contracts/swim-pad-insp-u3-v1.md). Pas C8, pas d’Actions.

## Cause

`#hud` se décale déjà via `#insp:not([hidden]):not(.closed) ~ #hud`. `#swimPad` restait `left: 12px` (z-index 8), donc sous l’inspecteur (z-index 7, mais plus haut dans le flux visuel / overlapping the color row). Compact : feuille bas z-index 12 par-dessus le pad.

## Correctif

Même décalage que le HUD (`12px + --ui-insp-w + 12px`). En chrome compact, `body.sheet-insp` / `body.sheet-panel` masquent le pad : une feuille à la fois, WASD clavier inchangé.

## Acceptation

1. 1280×720, nage, inspecteur ouvert : pad visible à **280 px**, pas de chevauchement (inspecteur right 268).
2. 360×800, feuille Objets ouverte : pad `display: none`.
3. Inspecteur replié : pad à gauche (12 px).

Hors lot : tactile matériel, autre GPU, 4/5 humain.

## Preuves

CPU Portly `tmp_60e63976` : lint `panel.test`, **25/25** ciblés, **835/835** (117 fichiers), `tsc` + Vite. HTML `73,73 kB` ; bundles JS inchangés (`main-kyPHDnEb.js`, `main3d-CSiI-IZw.js`).

UI Chromium headed, Apple / metal-3, `Water2D/dev` :4186, `?mode=3d&renderer=heightfield&cameraangle=underwater`. Job `tmp_8f097bd6`.

| Viewport | Pad | Inspecteur |
| --- | --- | --- |
| 1280, replié | left 12 | 44×58, `sheet-insp` false |
| 1280, Lampe | left **280**, grid | 256 px, right 268 |
| 360, feuille | `display: none` | feuille bas 344×477 |

[u3-ui.json](u3-ui.json), [u3-desktop.png](u3-desktop.png), [u3-compact.png](u3-compact.png).

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

Apple / heightfield. Le HUD compact peut encore frôler le bouton Réglages. Pas un test tactile réel.

## Prochain lot

R3 (Actions) reste interdit. Humain 4/5, p95 isolé et autres GPU restent Codex / décision utilisateur. Extractions `main3d` hors de ces correctifs.
