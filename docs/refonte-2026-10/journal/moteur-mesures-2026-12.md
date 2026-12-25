# Moteur : ce que chaque piste peut rapporter (25 décembre 2026)

GTX 1070, Standard (65 k), 1280 × 800. Le solveur prend 7 à 11 ms par quantum de 1/120 s, donc 14 à 22 ms par image ; le rendu
6 à 9 ms. Rien n'est changé dans le produit. Une autre application se servait parfois de la carte : une première mesure de l'Île
(g2p à 5,1 ms) était fausse, refaite deux fois elle donne 0,8 ms.

## Les trois pistes proposées

| Piste | Gain au mieux | Conclusion |
| --- | --- | --- |
| Pyramide min/max pour le lancer de rayons | 0,65 ms par image, 3 % | non : doubler le pas gagne 0,31 ms, le quadrupler 0,5 |
| Tuiles pour le multigrille | non mesuré ici | non : le même procédé sur `redistance` (N5) rendait la passe 43 % plus courte et l'ensemble 2 à 11 % plus lent |
| Calcul en 16 bits (`shader-f16`) | inconnu | la GTX 1070 ne sait pas le faire (`shaderFloat16 = false`) ; à mesurer sur le M4 |

Aussi essayé : les raccourcis de rayons de la cuve lumineuse (`brief`) dans toutes les scènes, 0 à 0,4 ms. Pas retenu.

## La piste trouvée : un pas de temps deux fois plus long en Standard

Standard fait quatre sous-pas par image (2 × 1/120 s, deux sous-pas chacun), Haute deux seulement (1 × 1/60 s), avec des mailles
plus fines. À 1/60 s, Standard calcule deux fois moins.

| Expérience | Vitesse et finesse d'image, 1/120 s | À 1/60 s |
| --- | --- | --- |
| Vagues | 86 % du temps réel, finesse 0,85 | 100 %, finesse 1 |
| Rupture de barrage | 96 %, finesse 0,75 | 100 %, finesse 1 |
| Grand splash | 99 %, finesse 0,90 | 100 %, finesse 1 |
| Le bac au repos, Canard | 100 %, finesse 1 | pareil |
| La vanne (parois fixes, sous-pas courts imposés) | 70 % | 58 % : à laisser à 1/120 s |

L'eau, avec la part FLIP adaptée au pas (0,49 et 0,25 au lieu de 0,7 et 0,5) :

| Contrôle | 1/120 s | 1/60 s |
| --- | ---: | ---: |
| Hauteur gardée par la vague d'un ballottement (théorie sur 3 s : 97 %) | 91 % | 97 à 98 % |
| Écart de période | 2,7 % | 2,7 à 3,0 % |
| Rupture de barrage, écart maximal (mesuré avec l'ancienne part FLIP) | 10,7 % | 11,0 % |
| Énergie 40 s après un brassage, trois brassages | 0,1 à 2,2 mJ | 0 à 2,3 mJ |
| Niveau 24 s après un brassage | 172 mm | 169 mm |
| Bille de densité 300, part immergée | non refait | 2,9 % d'écart |

Sans adapter la part FLIP, la vague grossit toute seule (106 %).

Reste avant de l'adopter : le niveau 3 mm plus bas, les objets, le retour arrière, les jets, une revue à l'œil des
éclaboussures, et le M4. Les scènes de `needsFixedBoxSubsteps` garderaient 1/120 s.
