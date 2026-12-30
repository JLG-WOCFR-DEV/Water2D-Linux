# Première visite plus courte, images plus rapides · 30 décembre 2026

Branche `perf/ouverture-froide`, depuis `cb85e9d2`.

## La cause

Le pilote de la carte garde les programmes déjà préparés : l'ouverture en 3 à 4 s mesurée jusqu'ici est celle d'une personne qui
**revient**. À la première visite tout est à préparer, et un seul programme retenait la première image : `compositeFs`, l'image
finale, 29 s de processeur. Le reste est prêt en moins de 9 s. Il contenait tout ce que l'application sait montrer (objets, boîtes,
lampes, jets, liquides, vues de débogage, scènes de table), et son double pour l'huile était préparé même sans huile.

| Contenu du programme | Processeur |
| --- | --- |
| Rien de facultatif | 3,0 s |
| + jets | 6,2 s |
| + lampes | 7,5 s |
| + boîtes fixes | 10,3 s |
| + objets | 11,7 s |
| + objets et boîtes | 14,3 s |
| Tout | 28,6 s |

## Ce qui change

- L'image finale se compile pour ce que la scène emploie : sept usages, un bit chacun (`render/core/finalPicture.ts`, constantes
  `USES_…` de `03-geometry.wgsl`). Une constante fausse retire le code avant le pilote ; un test pendant l'exécution ne gagnerait rien.
- `liquid/openingPicture.ts` prévoit ces usages avant que le solveur existe. Prévoir trop peu coûte une attente, jamais une image fausse.
- Derrière les premières images viennent le programme avec objets, premier geste probable, puis le programme complet.
- Une image qui demande plus que ce qui est prêt attend son programme, et l'eau avec elle (`pictureWaits`, `runtime.ts`). Au-delà d'une
  demi-seconde un message le dit. Rien n'est jamais dessiné à moitié.
- L'huile a son second programme seulement dans les scènes qui en ont.

**Règle** : un nouvel élément de l'image finale entre sous l'un des usages, ou en reçoit un (`USES`, `uses()` de `WaterRenderer`,
`openingUses`). Avec `?paused=1`, en développement, tout est prêt avant « prêt » : les bancs ne voient jamais d'attente.

## Mesures, première visite

GTX 1070, cache du pilote coupé, paquets de développement `cb85e9d2` et branche, une ouverture chacun
(`scripts/compare-builds.mjs --mode open`).

| Scène | Avant | Après |
| --- | --- | --- |
| Le bac au repos | 24,7 s | 6,8 s |
| Vinaigrette | 22,7 s | 6,8 s |
| Fontaine de Colladon | 23,2 s | 7,8 s |
| La crique | 25,4 s | 10,7 s |
| Grand splash | 23,8 s | 10,7 s |
| Piscine LED de nuit | 22,8 s | 13,4 s |
| Le moulin à eau | 23,5 s | 14,8 s |

Quand le pilote a déjà les programmes, l'ouverture reste à 3,6 à 4,1 s (quatre scènes, seules) et tout est prêt 5 s plus tard.

## Cadence des 47 expériences

Durée d'une image et de son soixantième de seconde d'eau, en ms, Standard, pleine définition, GTX 1070 au repos : version du 26 décembre
(`dfa28d75`) et branche, tour à tour dans le même navigateur (`--mode pace --warm`). Le programme réduit sert aussi à chaque image :
il fait plus que compenser les lots de dessin du 29 décembre. Aucune scène n'a ralenti ; gain médian 17 %.

| Expérience | 26 décembre | Branche | Écart |
| --- | --- | --- | --- |
| Le bac au repos | 11,2 | 7,9 | −29 % |
| Lâcher une balle | 12,7 | 10,0 | −21 % |
| Bois et pierre | 13,8 | 11,0 | −20 % |
| Faire des vagues | 11,2 | 8,0 | −28 % |
| Grand splash | 14,1 | 11,3 | −20 % |
| Le canard | 13,2 | 10,7 | −19 % |
| Planète d'eau | 23,4 | 18,7 | −20 % |
| Gravité lunaire | 26,7 | 24,2 | −9 % |
| Gravité inversée | 12,5 | 10,0 | −19 % |
| Ondes de Faraday | 25,9 | 24,2 | −7 % |
| Soleil et caustiques | 19,9 | 17,5 | −12 % |
| Fenêtre de Snell | 21,1 | 19,4 | −8 % |
| Piscine | 12,1 | 9,7 | −20 % |
| Encre dans l'eau | 11,9 | 8,5 | −29 % |
| Tour de densité | 16,3 | 13,4 | −18 % |
| Vinaigrette | 15,5 | 12,9 | −17 % |
| Miel lent | 24,0 | 21,2 | −12 % |
| Écume et bulles | 11,3 | 8,2 | −27 % |
| Sel au-dessus | 16,0 | 12,6 | −22 % |
| L'eurêka d'Archimède | 12,2 | 9,8 | −19 % |
| Le seau de Newton | 17,8 | 14,0 | −21 % |
| Fontaine de Colladon | 20,4 | 16,9 | −17 % |
| Goutte en apesanteur | 25,0 | 20,7 | −17 % |
| Résonance | 10,9 | 8,8 | −19 % |
| Fontaines croisées | 26,8 | 22,2 | −17 % |
| Satellite | 24,8 | 20,9 | −16 % |
| Vague solitaire | 9,2 | 7,1 | −22 % |
| Rupture de barrage | 15,1 | 11,4 | −25 % |
| Courant de densité | 14,8 | 13,4 | −9 % |
| Feuilles de thé | 16,8 | 13,5 | −20 % |
| Marées | 23,8 | 19,2 | −19 % |
| Plage | 16,2 | 16,1 | 0 % |
| Île | 18,7 | 16,6 | −11 % |
| Fontaine à vasques | 28,1 | 26,1 | −7 % |
| Bocal rond | 18,8 | 15,7 | −16 % |
| Piscine LED de nuit | 17,4 | 13,5 | −22 % |
| La mer qui s’allume | 23,8 | 19,3 | −19 % |
| Le galet et l’aquarium | 32,6 | 32,7 | 0 % |
| L’aquarium qui déborde | 34,7 | 32,6 | −6 % |
| Le canard sous le jet | 22,4 | 19,6 | −12 % |
| Vases communicants | 20,6 | 18,8 | −9 % |
| Jets de Torricelli | 28,4 | 25,6 | −10 % |
| La vanne | 28,0 | 28,4 | +1 % |
| Le moulin à eau | 33,5 | 33,8 | +1 % |
| L’écluse | 28,4 | 28,7 | +1 % |
| La crique | – | 15,3 | nouvelle |
| Le souffleur | – | 17,1 | nouvelle |

« Piscine », donnée à −54 % par une première mesure perturbée, est celle d'un second passage ; « Plage » et « Fontaine à vasques » y ont été
retrouvées à 1 % près.

**À savoir** : à la toute première visite, un canard posé dès la première image retient l'eau 10 s (prête à 7,9 s, canard à 18 s ; avant,
rien ne se voyait avant 24 s), une lampe ou du lait 6 s. Passé la préparation, plus aucune attente.

## Contrôles

- `scripts/opening-check.mjs` : usages prévus et usages réels de chaque scène, images qui ont attendu. 47 sur 47, aucune attente. Plusieurs
  pages à la fois, les « plus longs écarts » entre deux images ne valent rien (10 s lus, 0,14 s la scène seule).
- `scripts/final-picture-check.mjs` : la même eau dessinée par le programme réduit puis par le complet, dans les 47 expériences, avec une vue
  du solveur, la vue sans vitres, du lait et un canard. Mêmes images ; dans les gouttes en vol, deux images d'un même programme diffèrent
  autant.
- `formal/check-shaders.ts` : le shader sans aucun usage, puis avec chacun seul.

Non essayé : M4, Safari.
