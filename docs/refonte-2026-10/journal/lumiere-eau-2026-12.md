# La lumière dans l'eau : étude et essai (24 décembre 2026)

Demande de l'utilisateur : passer à la [cuve lumineuse](../roadmap-cuve-lumineuse-2026-12.md), étudier pour de bon la
lumière à travers l'eau, voir ce qui tient en temps réel et améliorer le rendu. Branche `feat/lumiere-eau`, au-dessus de
[K1](K1.md) et [K2](K2.md). **L'utilisateur a accepté l'image sous la lampe le 24 décembre** et demandé la lampe dans
l'interface et une lueur nette : voir [la suite](#la-suite-lampe-et-lueur-nette-24-décembre). Le champ ne s'allume qu'avec
une lampe, du lait ou la lueur ; sinon le rendu suit l'ancien chemin.

## Réponse courte

- Un vrai champ de lumière dans tout le volume d'eau tient en temps réel : environ **1,3 ms par image** de plus sur la
  GTX 1070, en Standard comme en Haute.
- **La nuit, sous une lampe, il change l'image** : faisceau dans l'eau, ombre et anneau de lumière du galet, fond éclairé.
- **En plein jour il ne change presque rien**, et c'est juste : l'eau claire n'a rien pour montrer un rayon.
- La lueur de l'eau éclaire maintenant le galet et le fond de tous les côtés. Elle restait floue à cause de la maille où
  elle est calculée (17 mm), pas de l'éclairage : corrigé dans la suite.

![La nuit sous une lampe](lumiere-eau/lampe.jpg)
![La lueur](lumiere-eau/lueur.jpg)
![En plein jour](lumiere-eau/jour.jpg)

Clips : [grand-splash sous la lampe](lumiere-eau/splash-lampe.mp4), [galet sous la lampe](lumiere-eau/galet-lampe.mp4),
[lueur, K2 à gauche](lumiere-eau/lueur.mp4).

## Ce que faisait le moteur

| Sujet | Avant | Conséquence |
| --- | --- | --- |
| Couleur de l'eau | Absorption en trois couleurs, plus une teinte uniforme | Aucun rayon, aucune ombre dans l'eau |
| Caustiques | Dessinées sur le fond et les objets seulement | Rien entre la surface et le fond |
| Lueur (K2) | Une seule lampe au centre moyen de la lumière | Deux sillages éclairent comme un seul, placé entre eux |
| Lampe (`LightSpec.spot`) | Acceptée par l'interface de programmation, jamais dessinée | Pas de scène de nuit éclairée |

## La physique utile

- **L'eau pure diffuse très peu** : de l'ordre de 0,002 à 0,005 par mètre dans le visible. Sur 30 cm, un faisceau y est
  invisible. Il faut de la matière en suspension, une lampe étroite et une pièce sombre.
- **Une goutte de lait suffit.** Le lait entier diffuse 2,55, 3,21 et 3,77 par millimètre (rouge, vert, bleu ; valeurs
  réduites, Jensen et al. 2001). À 1 ml pour 10 L cela donne environ 0,3 par mètre : le faisceau apparaît et l'eau reste
  transparente. Le réglage `milk` est donc une quantité réelle, pas un curseur de brouillard.
- **La surface dirige tout** : elle réfracte le faisceau et le concentre sous les vagues. Vues de dessous, la surface et les
  vitres deviennent des miroirs au-delà de 48,6°.
- **La bioluminescence** réelle répond à un cisaillement que la grille ne voit pas (voir la roadmap) : son déclencheur reste
  un réglage visuel.

## Les méthodes possibles

| Méthode | Ce qu'elle apporte | Jugement |
| --- | --- | --- |
| Rayons lumineux ajoutés à l'écran | Presque gratuit | Écarté : faux dès qu'on tourne, aucun lien avec l'eau |
| [Photons dessinés en lignes](https://graphics.cs.aueb.gr/graphics/docs/papers/GraphiCon09_PapadopoulosPapaioannou.pdf) (2009) | Caustiques et rayons justes | Bonne idée, mais dépend de la vue et du nombre de pixels |
| **Photons déposés dans un volume** | Rayons, ombres et caustiques en profondeur, lisibles par toute l'image | **Retenu** pour le soleil et la lampe |
| [Propagation de proche en proche](https://www.cse.chalmers.se/~uffe/multi_scatter.pdf) (LPV) | Diffusion multiple | Écarté : bave, et beaucoup d'itérations |
| **Cônes dans un volume** (voir aussi [VXGIVolume](https://threejs.org/docs/pages/VXGIVolume.html) de three.js) | Lumière née dans l'eau, douce, un rebond par image | **Retenu** pour la lueur, la diffusion et le fond éclairé |
| [Rendu spectral sous-marin](https://zaguan.unizar.es/record/135350/files/texto_completo.pdf) (Monzón et al.) | Couleurs justes sur des mètres d'eau, environ 16 ms par image | Inutile sur 40 cm : trois couleurs suffisent |
| [Caustiques par lancer de rayons matériel](https://www.researchgate.net/publication/354065234_Real-Time_Ray_Traced_Caustics) | Netteté | Impossible : WebGPU n'y donne pas accès |
| [Lumière volumétrique par réseau de neurones](https://arxiv.org/abs/2611.12103) | À suivre | Trop tôt |

## Ce que fait l'essai

À chaque image, `water/15-light.wgsl` et `lightVolume.ts` remplissent une texture 3D posée sur le bac (64 × 42 × 42) :

1. 65 536 photons par source partent du soleil et de la lampe. La surface dessinée les réfracte ; les objets les arrêtent,
   l'eau, l'encre, l'huile et le miel les absorbent, les vitres les renvoient.
2. La lumière née dans l'eau (lueur, matière éclairée, fond éclairé) est rassemblée par 48 cônes par cellule, avec les
   reflets sous la surface. Elle relit l'image précédente, ce qui donne un rebond de plus à chaque image.
3. L'eau, le fond et les objets lisent tous cette même texture.

Rien n'est lu par le solveur : l'eau bouge exactement pareil.

**Pour essayer** : `?light=1&lamp=1&milk=1` (lampe, 1 ml de lait pour 10 L) ou `?glow=1&light=1&milk=0.5` (lueur), devant
`#/play/grand-splash` ou `#/play/calme`.

## Vérifié (GTX 1070, 960 × 600)

- **L'eau est la même au bit près** avec et sans le champ : grand-splash, encre, piscine de nuit, canard, houle, lueur.
- **Champ coupé** : piscine de nuit et canard identiques à la base. Sur grand-splash, 160 à 330 pixels sur 576 000
  diffèrent, à 5/255 au plus ; deux passages du même code diffèrent autant. Sur l'encre, 1 465 pixels diffèrent, dont 22
  de 5/255 ou plus et 9/255 au plus, de façon reproductible : l'écart vient de cette branche, sa cause n'est pas cherchée.
- **Atténuation du soleil dans l'eau** : 1,03 par mètre mesuré, 1,05 attendu. La couche de cellules où passe la surface lit
  environ 5 % trop bas.
- **Contre une référence lente** (256 cônes fins) : lumière moyenne juste à 1 % près dans le volume, 7 à 11 % trop faible
  au fond ; erreur locale de 9 à 16 % dans le volume, de 13 à 18 % au fond.
- **Pas de scintillement** : sur une eau au repos, l'écart entre deux images voisines est le même avec et sans (0,58 et
  0,58 au soleil, 0,49 et 0,48 sous la lampe, sur 255).
- **Contrôles** : 33 modules de shaders valides sous Naga, types, analyse, construction, 1 055 tests. Seul
  `nextContracts.prop.test.ts` n'a pas pu tourner : `fast-check` n'est pas installé sur cette machine.

### Coût, GPU sans autre charge

| Bac calme sous la lampe | Sans | Avec | Écart | Dont calcul du champ |
| --- | --- | --- | --- | --- |
| Standard | 3,52 ms | 4,87 ms | +1,35 | 0,77 |
| Haute | 5,30 ms | 6,77 ms | +1,47 | 0,85 |
| Ultra | non mesuré | 9,18 ms | | 1,06 |

Le reste de l'écart est surtout la lecture du champ dans l'image finale. Temps de rendu seul, solveur non compris.

## Limites

- Bocal rond et scènes de paillasse : non pris en charge, le champ s'y coupe.
- Les caustiques de la lampe s'arrêtent au fond du bac, pas sur la table.
- Le faisceau de la lampe s'atténue d'un seul bloc, sans changer de couleur avec la profondeur.
- Un faisceau plus fin que 2 cm serait flou : c'est environ deux cellules.
- Non mesuré : Mac M4, téléphone, cadence en direct.

## La suite : lampe et lueur nette (24 décembre)

![Lueur en Haute, lampe](lumiere-eau/lueur-et-lampe.jpg)

**La lampe** (menu Lumière, « Lampe et eau trouble ») : un abat-jour émaillé suspendu à son fil, à 7 cm au-dessus du bord,
visible, reflété dans l'eau. Elle fait la nuit en s'allumant. Réglages : place, largeur du faisceau, puissance, et lait dans
l'eau de 0 à 3 ml pour 10 L ([panneau](lumiere-eau/panneau.jpg)). Le lait est seulement dessiné et marche aussi en plein jour.
Section absente du bocal, des scènes de paillasse et des aquariums de verre, où le champ n'est pas pris en charge ou pas vérifié.
Première mise en route : 0,5 à 0,7 s, le temps de compiler. Grand-splash reste à 60 images par seconde (960 × 600, Standard).

**La lueur** (toujours derrière `?glow=1`, qui allume maintenant le champ tout seul) :

- le champ de lueur a deux cellules par maille du solveur, environ une particule chacune ;
- 500 particules par litre portent un point brillant qui les suit, et 30 % de la lumière passe par ces points. Le plancton
  brille ainsi, cellule par cellule ; leur nombre et leur éclat sont des choix visuels, pas des mesures ;
- chaque point est cherché cellule après cellule le long du rayon, donc net à toute distance, réfracté et reflété comme le
  reste.

| Lueur, galet lâché puis sillage | Avant | Maintenant |
| --- | --- | --- |
| Rendu, Standard | 6,69 ms | 6,0 à 6,4 ms (dispersion entre passages) |
| Image finale, Standard | 3,15 ms | 3,47 à 3,58 ms |
| Image finale, Haute | 3,33 ms | 4,16 à 4,30 ms |
| Calcul de la lueur, Standard / Haute | non mesuré par ce banc | 0,38 / 1,45 ms |

En Haute le calcul de la lueur est à alléger avant d'en faire une expérience.

Vérifié : eau identique au bit près (galet, tourbillon, grand-splash, encre, piscine, canard) ; 1 058 tests ; 33 modules de
shaders ; contrôles d'interface et de retour arrière verts sur leurs 25 points.

L'utilisateur a accepté la lueur le 24 décembre. Branche fusionnée dans `modernisation/2026-12` et lampe mise en ligne le
même jour.

## Les LED et néons (24 décembre)

![Piscine de nuit, avant et maintenant](lumiere-eau/piscine-led.jpg)
![Ombres d'un galet, cloison des vases](lumiere-eau/led-ombres.jpg)

Avant, une LED dessinait un halo autour d'elle et éclairait selon une loi choisie à l'œil, sans que l'eau colore sa
lumière. Maintenant :

- la lumière baisse avec le carré de la distance et prend la couleur de l'eau traversée ; un néon est une ligne de points,
  par une formule exacte ;
- objets et cloisons font une ombre colorée, dans l'eau comme sur le fond ;
- vitres et dessous de la surface renvoient cette lumière au-delà de l'angle critique, le fond éclairé aussi ;
- l'encre l'absorbe, le lait la montre.

L'intensité à 12 cm est réglée à l'œil sur l'ancienne. Les LED allument le champ toutes seules, sauf dans le bocal, les
scènes de paillasse et les aquariums de verre, qui gardent l'ancien rendu.

| Piscine de nuit, GTX 1070 | Avant | Maintenant |
| --- | --- | --- |
| Rendu, Standard, 960 × 600 | 5,25 ms | 6,36 ms |
| Images par seconde, 1280 × 800 | 58 | 51 |

**À mesurer sur le M4** : cette scène y était à 54,8 images par seconde, elle descendra sans doute.

Vérifié : eau identique au bit près ; écart entre images voisines au repos de 0,52 sur 255, comme au soleil
(0,58) et sous la lampe (0,48) ; 1 060 tests, contrôles d'interface et de retour arrière verts ; champ prêt 0,15 s après la
première image à froid.

Limites : les reflets sous la surface supposent une eau plate, donc pas de moires mouvantes venues des LED ; la lueur sur la
table garde l'ancienne loi.

L'utilisateur a accepté les LED le 24 décembre : vignette refaite, branche fusionnée, en ligne le même jour.

## Suite proposée

1. Le pinceau (K3) : [fait](pinceau-2026-12.md), à juger. Puis la cuve ronde (K4), champ compris, et le débordement (K5).
2. L'expérience « La mer qui s'allume » (K7), une fois le calcul de la lueur allégé en Haute.

## Autres sources

Smith et Baker 1981, Pope et Fry 1997 (absorption et diffusion de l'eau) ; Jensen, Marschner, Levoy et Hanrahan 2001
(lait) ; [revue du rendu sous-marin](https://www.mdpi.com/2313-433X/12/12/660) ;
[caustiques volumétriques de NVIDIA](https://developer.nvidia.com/blog/generating-ray-traced-caustic-effects-in-unreal-engine-4-part-2/).
