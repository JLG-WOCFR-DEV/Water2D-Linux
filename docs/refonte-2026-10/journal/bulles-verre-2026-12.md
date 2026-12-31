# Les bulles sous l'eau · 31 décembre 2026

Branche `feat/bulles-fines`, posée sur `feat/refraction-reflets` et `feat/ecume-nids`. Demande de l'utilisateur : étudier
[le verre qu'on remplit](https://x.com/jeantimex/status/2138519274717422068), de [foam](https://github.com/jeantimex/foam) (révision
`8096900`, MIT), et la séquence Houdini qui l'a inspiré. Lus et regardés, aucun code repris. Dessin seul : l'eau ne change pas.

## Ce que montre ce verre

| Son idée | Chez nous |
| --- | --- |
| Dans l'eau propre, pas de mousse : de petites bulles naissent où le jet plonge, montent et éclatent | Trois eaux déjà (robinet, mer, bain) ; l'eau du robinet garde la durée mesurée, 2,5 s |
| L'air entre où l'eau rapide rencontre une eau plus lente, devant elle | **Repris** : notre règle comparait l'eau à ce qui l'entoure, et un jet entier avance avec lui-même |
| Une bulle ne meurt qu'à la surface | **Repris** : 14 à 22 % des nôtres s'éteignaient en pleine eau |
| Chaque bulle est dessinée, même la plus fine | **Repris** : sous 0,5 mm, une bulle seule restait invisible |
| Une perle d'air renvoie la pièce, au lieu d'un trait clair | **Repris** |
| Un peu de hasard dans la trajectoire | **Repris** : les nôtres montaient en colonnes dans les angles du bac |
| Fusion sous l'eau | Écarté : il note lui-même que les bulles se rencontrent rarement |
| Le verre : fond épais, reflets multiples, couleurs séparées, filet lissé | À décider : une nouvelle scène, « Verre » (E5 à E8 de la feuille de route) |

## Ce qui change

- `plungeInto` (`08-splashes.wgsl`) : l'air entraîné suit l'écart de vitesse avec l'eau 2,5 mailles plus loin, s'il y a assez de fond.
- La vie d'une bulle ne s'use presque plus sous l'eau ; sans pesanteur, comme avant.
- `besideGlass` : le courant ne pousse plus les bulles dans la vitre. `bubbleWander` : l'agitation que la grille ne montre pas.
- `spriteFs` (`10-cloud.wgsl`) : une bulle fine est un point de lumière ; une grosse renvoie la fenêtre et la table. Le nuage laiteux
  demande une foule plus dense.

| Avant · après | |
| --- | --- |
| « Grand splash », 0,8 s | ![](bulles-verre/galet.jpg) |
| « Jets de Torricelli », 5 s | ![](bulles-verre/jets.jpg) |

## Mesures et contrôles

- Bulles éteintes en pleine eau : « Grand splash » 664 sur 2 994, « Jets de Torricelli » 1 039 sur 7 344 → **aucune**.
- Durée d'une image, GTX 1070 : « Grand splash » 11,5 → 11,7 ms, « Jets de Torricelli » 23,7 → 23,9, « La crique » 15,2 → 15,2,
  « Le canard sous le jet » 20,1 → 20,2.
- Durées de l'écume : 2,57 s au robinet, 3,96 s en mer (2,54 et 3,85 mesurées en laboratoire). Un peu plus d'écume naît sous les jets
  et après un galet, puisque toutes les bulles arrivent en haut.
- Nouveau contrôle `scripts/bubble-fate-check.mjs`. M4 et Safari non mesurés.
- Les bacs ronds ne dessinent toujours pas de bulles.
