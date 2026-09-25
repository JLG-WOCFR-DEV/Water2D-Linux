# A17-2a — libellé visible « Ajouter une copie »

18 septembre 2026. Pas d’Actions, pas de p95, pas de commit.

## Défaut

`setActionIcon` remplace le contenu par SVG + `span.sr-only`. Le HTML « Ajouter une copie » disparaissait au démarrage. `#libraryActions .icon-action` imposait 44 px.

## Correctif

Exception explicite `data-action-label="visible"` : le helper pose `span.action-label` et `.icon-action-labeled`. Les autres boutons restent 44 px. Compact 390 px : le bouton save prend la ligne, texte non tronqué.

## Preuves

CPU `tmp_08cc95ca` : **861/861** (120 fichiers). UI `tmp_adc9a59d`, preview `tmp_6a3356cc`, Apple / metal-3.

| Viewport | Save | Ouvrir |
| --- | --- | --- |
| 1280×720 | « Ajouter une copie », 178×44, pas sr-only | 44 px |
| 390×844 | idem, 218×44, overflow false | 44 px |

[1280.png](captures/1280.png), [390.png](captures/390.png), [ui.json](ui.json).

## Limites

Tab/Entrée/Espace/Echap et lecteur d’écran réel : A17-2b / humain. 320 px non capturé (390 l’est).

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui | 861/861 | Chromium headed 1280 et 390 | non | non |

## Prochain sous-lot

**A17-2b** — autres actions et accessibilité, limites déclarées.
