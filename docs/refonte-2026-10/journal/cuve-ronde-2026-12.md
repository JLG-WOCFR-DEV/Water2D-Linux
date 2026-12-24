# K4 · La cuve ronde (24 décembre 2026)

![De jour, sous la lampe avec du lait, avec deux LED, avec la lueur](cuve-ronde/lum.jpg)

Une cuve de verre ouverte, 18 cm de diamètre intérieur, 10 cm de haut, 8 cm d'eau (2,04 L). Pilote de développement :
`#/play/cuve-ronde` dans le serveur de développement. Ni catalogue, ni paquet publié avant K7.

![Au repos, pousser, tourbillon, attirer](cuve-ronde/gest.jpg)

## Un choix différent de la fiche

La fiche prévoyait un anneau de verre épais de deux mailles au milieu d'une grille plus large, mouillé des deux côtés. Ici la
grille est l'intérieur de la cuve : la paroi est un cylindre vertical sans fin, le fond et le bord sont ceux du bac.

- Le verre est dessiné à sa vraie épaisseur (3 mm), sans dépendre de la maille (6,3 mm en Standard).
- La grille reste petite.
- L'eau qui passe le bord n'a encore nulle part où aller. Elle retombe dans la cuve, comme dans les autres bacs fermés. K5 la
  donnera à la table par le transfert déjà écrit pour l'aquarium (A1, A2).

## Physique

- `world.tankShape: 'cylinder'`, toujours ouvert. Dans `fixedObstacles`, une forme distincte de la boule du bocal
  (`vessel`) : `FIXED_CAVITY` n'est pas élargi.
- **Amortissement de 0,5 par seconde** contre une paroi courbe. Sans lui, un balancement de 60 mm/s passait à 150 en 40 s :
  la correction de densité déplace l'eau sans la freiner. C'est le réglage du bocal, qui a désormais un seul nom
  (`ROUND_DAMPING_PER_SECOND`).
- **L'angle entre la paroi et le fond.** En Haute, 90 particules restaient dans une maille trois secondes après un
  jaillissement. Le petit pas qui sépare les particules tassées en poussait la moitié dans le verre, où elles restaient. Il
  les éloigne maintenant du verre et du fond, et compte la place que le verre laisse dans la maille. Reste 23 au plus.

## Image

- Le shader est compilé pour la forme du bac. Avec un test à l'exécution, les scènes à boîte compilaient 2,5 s de plus.
- Suite des milieux air, verre, eau pour un rayon qui traverse le cylindre ; fond épais clair, qui laisse voir le bois et
  prend la lumière ; anneau clair à la lèvre ; caustique de la lampe sur la table, à travers le fond.
- Champ de lumière, lait, LED et lueur suivent la paroi ronde. Embruns, mousse, bulles et verre mouillé sont coupés : ils
  ne connaissent que le bac à vitres planes.
- L'interface ne propose pas ce que la cuve ne sait pas faire : buses, machine à vagues, verser, graduations, boîte réglable,
  aquarium ouvert. L'anneau du pinceau reste dans le cercle.

## Vérifié (GTX 1070)

Page `apicCheck?scenario=vessel` : repos, trois gestes tenus près du verre, quatre inclinaisons, retour arrière, neuf
secondes de calme.

| Critère de la fiche | Standard, 65 k | Haute, 262 k |
| --- | ---: | ---: |
| Particules perdues, 60 s de repos puis gestes | 0 | 0 |
| Niveau après le repos (80 mm attendus) | 80,4 mm | 80,0 mm |
| Maille la plus pleine, geste fini (32 au plus) | 19 | 23 |
| Maille la plus pleine, geste tenu | 59 | 71 à 126 |
| Retour arrière | au bit près | au bit près |

- Bocal, fontaine à vasques, vases communicants et aquarium sur la table : mêmes énergies au bit près qu'avant.
- Images de quatre scènes (bac au repos, bocal, piscine de nuit, aquarium sur la table) : un ou deux pixels d'arrondi.
- Cadence au repos, 1280 × 800 : 60 images par seconde en Standard, 49 avec la lueur, 17 en Haute (le bocal en a 15).
  Pendant un geste appuyé, le compteur est descendu à 29 en Standard, captures d'écran comprises.
- 1 074 tests, 48 modules de shaders, contrôles d'interface (18), de retour arrière (9) et du pinceau (13) verts. Un fichier de
  test ne se charge pas ici faute du module `fast-check`, comme avant.

## Limites

- **L'eau est coupée à plat au niveau du bord** quand un geste la soulève de plus de 2 cm : la grille s'arrête là, et
  au-dessus il n'y a que des gouttes en vol. K5 devra monter la grille au-dessus du bord, en même temps que le débordement.
- « Tenu » dépasse 32 : l'eau s'entasse au doigt, ou au bord quand la cuve est penchée. Tout se défait une fois lâché.
- La lueur est très vive de près, et trop lente en Haute pour K7.
- En Haute, l'eau laissée seule prend lentement de la vitesse : 0,2 mm/s à 20 s, 2,5 à 60 s (Standard : 0,3). Le banc coupe
  la mise au calme ; dans le produit elle arrête l'eau après 12 s sans action.
- Le tourbillon et la butte laissent des vagues qui se concentrent au centre pendant deux ou trois secondes : une paroi ronde
  les y renvoie.
- Non mesuré sur le M4 ni sur un téléphone.
