# R16 : le TAA garde l'historique des arêtes immobiles (16 décembre 2026)

Fiche : [R16 dans la deuxième partie de la feuille de route](../roadmap-realisme-2-2026-12.md#r16--taa--ne-plus-jeter-lhistorique-des-arêtes-immobiles).
Base `7798737b`, branche `fix/water-realism`. Mesures au banc de R15 (`realism-bench.mjs --flicker`, chaque passage
identique au précédent), GTX 1070, Vulkan, 65 k, sans calme. Non mesuré sur le M4.

## Résultat

Pixels qui varient de plus de 10/255 sur dix images, caméra fixe, `calme@6` :

| | Verre | Table | Eau |
| --- | --- | --- | --- |
| Avant R9 (`fluidVelocityTaa = false`) | 268 | 427 | 414 |
| R9, en ligne | 599 | 427 | 762 |
| **R16** (`taaEdgeHistory`, désormais par défaut) | **268** | **427** | **414** |
| Profondeur la plus proche du 3×3 (essai) | 617 | 445 | 762 |
| Seuil de vitesse à 0,15 m/s (essai) | 599 | 427 | 762 |

Gros plan ×4 sur un montant et la ligne d'eau (`calme@6`, caméra à 27 cm) : verre 685 → 203, eau 852 → 348.

La table ne bouge sous aucun réglage : son scintillement ne vient pas du rejet de l'historique (les reflets et caustiques
de l'eau vivante la font varier). La fiche l'attribuait à tort à R9 : les trois passages d'alors se recouvraient.

## La correction

`taa.wgsl` rejetait l'historique dès que le pixel changeait de milieu ou de profondeur. La gigue déplace chaque contour
d'une fraction de pixel : sur une arête, le pixel tombe d'un côté puis de l'autre, et l'historique partait à chaque image.
L'historique n'est plus jugé périmé que si aucun pixel du voisinage 3×3 ne correspond à son milieu et à sa profondeur
(le correctif écrit dans la fiche). Interrupteur `WaterRenderer.taaEdgeHistory`, vrai par défaut ; `false` rend le
comportement de R9.

**Essais écartés**, une variable à la fois : reprojeter avec la profondeur la plus proche du 3×3 (un peu pire sur le
verre et la table) ; relever le seuil de vitesse de l'eau calme de 0,05 à 0,15 m/s (sans effet sur `calme`). Retirés du
code.

## Non-régression

- **Traînées** : nouvelle mesure `--ghost` du banc, l'image figée avec son historique contre la même image sans TAA,
  caméra en orbite (`--orbit=0.6`, 0,6 rad/s sur la dernière demi-seconde). `grand-splash@0.6` : écart moyen sur l'eau
  4,06 contre 4,08 en ligne et 4,11 avant R9 ; `jets-torricelli@2` : 6,15 contre 6,12 et 5,81. Sur le verre, l'écart
  revient à celui d'avant R9 (1,40 contre 1,31 ; l'historique gardé lisse davantage les arêtes que l'image sans TAA).
  À l'œil, aucune traînée derrière les gouttes ni le jet.
- **Coût** : `grand-splash@2.5`, trois paires de passages : 3,41 à 3,42 ms par image dans les deux cas.
- **Gel en pause** : `tests/nextPauseGate.test.ts` passe. 127 fichiers, 947 tests.
- Aucune erreur WebGPU en Standard, Haute et Ultra sur `grand-splash`.

## Le banc

`--ghost` et `--orbit` s'ajoutent à `scripts/realism-bench.mjs`. `--flicker` et `--ghost` donnent aussi l'écart moyen
par masque (`mean`).
