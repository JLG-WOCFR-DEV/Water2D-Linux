# C7 — picking et caméra v1

8 septembre 2026. Qualifié **CPU**. Pas de collision caméra/objet. Liste d’inspecteur = accès aux objets occultés.

## Picking

Le rayon prend l’objet **opaque le plus proche** (`t` minimal) parmi corps, rochers, lampes et robinet.

| Surface | Occlut le picking ? |
| --- | --- |
| Corps / rocher | Oui |
| Robinet (mesh) | Oui |
| Vitres du bac | **Non** |
| Nappe / eau | **Non** |
| Lampes | Oui (sphère 14 u) |

Canard : mesh GLB dans l’espace local (quaternion inversé), **repli sphère** si mesh absent ou rayon manqué. Après rotation, le même quaternion sert au rendu, au drag (centre) et au picking.

Tolérance écran : rayon monde `max(r, 12 px projetés)` pour un objet trop petit. Les objets entièrement cachés restent accessibles par `insp_pick`.

## Caméra

Les cinq parois pleines + dessus ouvert : `moveCameraInTank3D` (balayage, glissement, frame longue, caméra restaurée dans une paroi). Recentrer cadre le bac. Orbite ↔ Nager **sans saut** d’œil/regard.

**Pas de collision avec les flotteurs** en Nager : un canard ne devient pas un mur. Aucun besoin observé d’en ajouter.

Commandes pour G7 : `recenter`, `exit-immersion`, `focus` (`src/cameraCommands3d.ts`). Branchées sur Z / T / F. Focus vise l’objet depuis l’œil courant, sort de Nager, ne téléporte pas l’œil.

## Hors périmètre GPU

Qualification picking headed **Apple / Chromium, heightfield** : [16 septembre 2026](../reviews/2026-09-16-c7-headed/README.md). Pas NVIDIA. Les oracles CPU couvrent avant/arrière, canard tourné, petit objet, coins, focus depuis l’immersion. Les coins headed ne sont pas rejoués.
