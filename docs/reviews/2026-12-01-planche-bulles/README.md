# Bulles, planche et couronne — 1er décembre 2026

Ce lot corrige les défauts relevés sur le lâcher de la planche à 25° filmé à vitesse réelle. Le plan et le détail des mesures sont dans [PLAN-CORRECTIONS-2026-12-01.md](../../../PLAN-CORRECTIONS-2026-12-01.md). Toutes les mesures ont été prises sur la GTX 1070, Chromium sans fenêtre avec Vulkan, 6 000 particules.

## Bulles flottantes posées sur l'eau

![Robinet ouvert puis fermé, rendu SSFR : avant à gauche, après à droite](bulles-flottantes-avant-apres.png)

Une bulle devenait flottante quand il lui restait moins de 8 voisins d'eau, puis était maintenue là où il en restait environ 5. Elle flottait ainsi à environ 9 unités au-dessus de l'eau située juste en dessous. Le noyau `kWwStep3` estime maintenant la surface locale à partir des voisins, et la bulle s'y arrête puis y reste. Les bulles flottantes forment un radeau d'écume posé sur l'eau au lieu d'un nuage de points au-dessus.

| Robinet ouvert puis fermé | Avant | Après |
|---|---:|---:|
| Bulles flottantes − eau juste en dessous, médiane | +9,4 | −0,6 |
| Même mesure, 90ᵉ centile absolu | 13,5 | 3,8 |
| Bulles immergées dépassant l'eau de plus de 4 unités | 4,4 % | 0,19 % |
| Durée de flottaison médiane | 0,63 s | 0,65 s |

Les critères du plan visaient le niveau médian de tout le bac. Sous le robinet, l'eau est elle-même 4 à 6 unités au-dessus de ce niveau : ces critères étaient donc inatteignables sans enfoncer les bulles dans l'eau. Ils sont reportés tels quels dans le plan, comme manqués.

## Bulles sous le bord qui plonge

![Vue sous le bord à vitesse réelle : hier à gauche, maintenant à droite, à +50, +150 et +250 ms](bulles-sous-le-bord-avant-apres.jpg)

Tant que le bord incliné s'enfonce, il libère des bulles sous son point le plus bas, plus profond à mesure qu'il descend. Une plongée à 25° donne 17 à 43 bulles au lieu de 5 à 9. Entre 10 et 35 sont encore sous l'eau 150 ms après le contact, contre 0 à 4. [Film avant/après à vitesse réelle](/home/legoussejerome/Videos/Water2D/planche-bulles-avant-apres-vitesse-reelle.mp4).

## Gouttes et couronne

![Planche et ballon, avant et après, à +50 et +150 ms](couronne-gouttes-avant-apres.jpg)

- **Gouttes :** dessinées de 0,5 à 2,2 unités au lieu de 0,65 à 4,5, étirées le long de leur vitesse, et comme des perles d'eau plutôt que des bulles de savon. La simulation garde son rayon de freinage.
- **Couronne :** bord lissé et estompé, morceaux déchirés courts et arrondis. Les pointes sont un peu plus basses qu'avant.

Ce changement est purement visuel : **à toi de juger s'il convient.**

## Smoke de la planche

`npm run bench:board-drop` rejoue le lâcher de référence à +25° et −25°, trois graines chacun, puis le robinet. Il refuse un adaptateur logiciel. Il vérifie :
- **Couronne :** une boucle fermée de 32 points au contact, dont au moins 24 partent de côté.
- **Bulles sous le bord :** de 12 à 60 par plongée, au moins 5 encore sous l'eau à 150 ms, durée médiane d'au moins 0,12 s, et une moyenne de 15 à 45 par sens de roulis.
- **Planche après 2 s :** 0 à 9 unités au-dessus du niveau, au plus 10° d'inclinaison, au plus 40 unités/s.
- **Robinet :** bulles flottantes à ±2 unités de l'eau en médiane, 90ᵉ centile absolu d'au plus 5, au plus 1 % de bulles immergées qui dépassent.

**Les seuils ont été choisis en connaissant les mesures.** Ces mesures sont rappelées en tête des assertions du script.

| Mesure | Avant les corrections (`0381e672`) | Maintenant |
|---|---:|---:|
| Couronne de côté | 28 à 30 sur 32 | 28 à 30 sur 32 |
| Bulles sous le bord par plongée | 5 à 9 — **échoue** | 18 à 44 |
| Encore sous l'eau à 150 ms | 5 à 7 | 11 à 36 |
| Planche au repos : hauteur, inclinaison, dérive | 3,5 à 4,8 ; 1,6 à 3,6° ; 12 à 16 | identique |
| Bulles flottantes − eau en dessous, médiane | +9,6 — **échoue** | −0,5 à −0,6 |
| Bulles immergées qui dépassent | 5,0 % — **échoue** | 0,07 à 0,13 % |

Sur l'ancienne compilation, la durée sous l'eau des bulles du bord paraît plus longue (0,22 à 0,25 s). Ce n'est pas une meilleure tenue : avec l'ancien classement, une bulle restait typée « immergée » jusqu'à une douzaine d'unités au-dessus de l'eau. Cette durée n'est comparable qu'avec la règle actuelle.

La planche dérive encore à 12 à 16 unités/s deux secondes après le lâcher, qui lui donnait une vitesse de 138 vers l'avant.

## Limites

- **Bulles sous le bord :** le total varie de 16 à 46 selon l'état du bain et la position dans le bac. Il est dans la fourchette 20 à 40 du plan pour 14 lâchers sur 24.
- **Entrée à plat et planche posée :** elles produisent encore 1 à 4 bulles sur une graine sur trois. Ce burst du premier contact existait déjà : le bain bouge encore, et la pente de l'eau suffit à incliner le bord de plus de 5°.
- **Bulles sous la coque :** une bulle qui remonte sous la planche traverse la coque, faute de collision entre bulles et objets.
- **Gravités inversée, inclinée, nulle et boule d'eau :** vérifiées sans valeur non finie ni erreur, mais pas mesurées en hauteur.

## Vérifications

`npm run typecheck`, `npm run lint`, `npm test` et `npm run build` réussis. Autotest GPU 3/3, navigation sur quatre scènes, smoke de la nappe (14,25 et 0,75) et smoke de la planche réussis.
