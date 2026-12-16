# R22 : les pointillés sur les arêtes du verre (16 décembre 2026)

Fiche : [R22 dans la deuxième partie de la feuille de route](../roadmap-realisme-2-2026-12.md#r22--les-pointillés-sur-les-arêtes-du-verre).
Base `e2fcdf48`, branche `fix/water-realism`. Mesures sur GTX 1070, Vulkan, 65 k, image figée sans TAA, sans calme
(`calm=0`). Non mesuré sur le M4.

## La cause

Les vitres ont un chanfrein de 1 mm le long de leurs bords (`F.glass.y`) : près d'une arête, `throughPane`
(`06-shading.wgsl`) incline la normale jusqu'à 90°. Dans la vue par défaut, un pixel couvre environ 1,4 mm à cette
distance. Le chanfrein est donc plus étroit qu'un pixel, et seuls les pixels dont le centre tombe dessus le voient. Sur
une arête un peu oblique, cela fait un pixel sur deux ou sur trois :

- **points sombres** : la normale inclinée envoie le rayon en réflexion totale dans la vitre, et le pixel montre le
  reflet du mur ou de la table (le long des montants, à l'entrée de la caméra) ;
- **tirets clairs** : à la sortie du bac, la même réflexion totale montre la pièce (sous les traverses du fond).

**Comment c'est établi.** J'ai peint chaque branche du tracé d'une couleur unie : sortie par une arête, réflexion
totale, vitre normale, sol, dessus, et à l'entrée de la caméra, arête sans intérieur et réflexion totale. Les points et
les tirets tombent exactement sur les pixels de réflexion totale. Avec une normale plate partout, il n'y en a plus.

**Piste écartée.** L'arête est tracée sur 6 mm (`frame.widthMetres`) alors que la vitre en fait 8. Entre les deux, le
rayon traverse la vitre de face et repart d'un point hors du bac. C'est réel, mais ce n'est pas la cause : porter la
bande à 8 mm n'enlevait aucun point et en ajoutait le long des montants. Non retenu.

## La correction

Comme le ménisque (R13), le chanfrein n'est plus dessiné que s'il couvre plusieurs pixels : son inclinaison est
multipliée par `smoothstep(3, 6, chanfrein / empreinte du pixel)`. En dessous, la vitre reste plate jusqu'à l'arête,
dessinée par la bande verte comme avant. Un premier essai avec `smoothstep(0.5, 2)` laissait des points : une inclinaison
même faible, sur une bande plus fine qu'un pixel, envoyait encore les rayons rasants en réflexion totale.

Le chanfrein n'apparaît donc plus qu'en très gros plan. Il ne faisait de toute façon qu'une ligne d'un pixel.

![Avant en haut, après en bas : traverse du fond (vagues), montant avant et arête du sol (vagues), montant avant au-dessus de l'eau (calme)](../revue/2026-12-16/r22-aretes-avant-apres.jpg)

## Mesures

Banc `scripts/glass-edge-check.mjs` : le long des douze arêtes de la boîte, dedans et dehors, il compte les pixels
qui diffèrent de plus de 25/255 de leurs deux voisins dans le sens de l'arête. Caméra figée par scène, interface
masquée.

| Scène | Avant | Après |
| --- | --- | --- |
| `vagues@4` | 242 ; 161 | 15 ; 42 |
| `calme@3` | 136 ; 226 | 36 ; 36 ; 38 |
| `grand-splash@2` | 390 ; 163 | 202 ; 74 |

Le compte varie d'un passage à l'autre, même à caméra fixe : l'écume et les embruns ne sont pas les mêmes (R15).
Ce qui reste n'est pas sur les arêtes. Sur `calme`, ce sont les croisements de la ligne d'eau avec les montants et les
coins de la boîte. Sur `grand-splash`, c'est surtout l'écume le long de la ligne d'eau sur la vitre du fond. Le critère
de la fiche (aucun pixel isolé) n'est donc pas atteint à la lettre, mais il ne reste plus de pointillés le long d'un
montant ni d'une traverse.

**Coût du rendu** (`realism-bench`, ms par image, quatre passages en alternance) :

| Cas | Avant | Après |
| --- | --- | --- |
| `vagues@4` | 2,87 ; 2,57 ; 2,84 ; 2,49 | 2,80 ; 2,80 ; 2,15 ; 2,80 |
| `calme@3` | 3,06 ; 2,94 ; 2,42 ; 2,74 | 2,93 ; 3,15 ; 2,55 ; 2,79 |

Pas d'écart au-delà du bruit (±0,3 ms) : le surcoût de 0,1 ms au plus ne peut pas être prouvé plus finement ici.
Le calcul ajouté se limite à une longueur et un `smoothstep` par vitre traversée.

**Vérifications.** Aucune erreur WebGPU sur les trois scènes, ni en gros plan (30 cm). `npm run verify` : 127 fichiers,
947 tests, build.

## Ce qui reste

- Le jugement de l'utilisateur, avec le TAA, en mouvement.
- Le M4 n'a pas été regardé.
- La bande d'arête de 6 mm sur une vitre de 8 mm (piste écartée ci-dessus) reste telle quelle.
