# Vague 3 du réalisme : R11, R12, R13 (15 décembre 2026)

Feuille de route : [roadmap-realisme-2026-12.md](../roadmap-realisme-2026-12.md). Le solveur n'est pas touché. R12 et R13
sont des interrupteurs de banc, coupés par défaut. Ils changent l'image une fois activés, et c'est à l'utilisateur de
juger s'ils passent au produit.

## Banc

`scripts/realism-bench.mjs` (nouveau) ouvre une expérience, applique des interrupteurs du rendu (`Object.assign(renderer,
…)`) et fige la simulation exactement à l'instant demandé : pause en avance, puis un quantum à la fois. Un premier essai
qui mettait en pause « au vol » tombait un quantum trop tard, et les écarts semblaient changer de camp d'un mode à
l'autre. Le banc mesure ensuite sur le champ de densité dessiné :

- les voxels mouillés et la bande d'interface ;
- les trous emmurés (*pinholes*) ;
- les composantes connexes, dont la part de la plus grande et le nombre de gouttelettes de 3 voxels au plus ;
- le whitewater par sorte, et les bulles immobiles ;
- le coût du rendu, profilé.

Option `--shots` : capture du canevas. Le banc tourne sous le verrou GPU.

```
node scripts/realism-bench.mjs --base=http://127.0.0.1:4394 \
  --cases=rupture-barrage@1.5,calme@3 --modes='base:{},glass:{"wetGlass":true}' --shots
```

Mesures sur GTX 1070, Vulkan, 65 k particules, sans calme (`calm=0`).

## R11-A : lames fines au rendu, résultat négatif, retiré

Essai : repérer les lames dans l'éclaboussure anisotrope de R8, puis élargir l'ellipsoïde dans le plan de la lame.

- **Premier critère, abandonné.** Le critère de la feuille de route, valeurs propres `λ_min ≪ λ_mid`, ne se déclenchait
  jamais : à travers les B-splines, une couche de particules paraît épaisse d'environ trois mailles. Il a été remplacé
  par « de l'air des deux côtés de l'axe mince ».
- **Résultat.** Sur `rupture-barrage`, R8 seul puis R8 + lames :

  | Instant | Trous | Composantes |
  | --- | --- | --- |
  | 0,7 s | 10 / 10 | 4 / 3 |
  | 0,9 s | 6 / 6 | 3 / 3 |
  | 1,1 s | 10 / 10 | — |

  Sur `plage@3` et `calme@3`, rien ne change. Sur `jets-torricelli@1.5`, une composante de plus (1 → 2).
- **Captures à 0,7 s.** La lame montante est déchirée dans les deux modes, et le mode lame ajoute une gouttelette isolée.

La déchirure vient du manque de particules dans la lame, pas de la reconstruction de surface : aucun étirement de
noyau ne recoud une lame qui n'a qu'une particule de loin en loin. Le code a été retiré. Il faudrait le niveau B
(particules virtuelles entre voisines coplanaires) ou une qualité plus haute. Le niveau B n'est pas commencé.

## R12 : poches d'air enfermées → bulles (`renderer.airPockets`)

Dans `emitDiffuse` (`08-splashes.wgsl`), une particule d'eau en mouvement teste les six voxels voisins, si elle va à plus
de 0,35 m/s et pour une particule sur quatre par image. Un voxel voisin est une poche quand trois conditions sont
réunies :

- il est sec ;
- l'eau le referme à moins de 4 voxels sur au moins 5 des 6 côtés (le tube sous un rouleau est ouvert à ses bouts) ;
- un de ses voisins est sec lui aussi (le voxel sec isolé est du bruit : 72 à 79 % des poches d'une maille dans N3.3).

La poche émet alors 1 à 3 bulles dispersées dans son volume, portées par l'écoulement. Elles remontent et nourrissent
l'écume par le chemin déjà en place.

- **Le test strict ne trouve presque rien.** Avec une poche fermée sur les 6 côtés et un débit saturé, il n'ajoute que
  220 bulles à `rupture-barrage@0.9`. Dans le champ dessiné, le flou referme les poches : à 65 k il n'y a presque jamais
  de vide enclos de deux voxels ou plus. Les poches de N3.3 se lisent sur la grille du solveur, que le rendu ne voit pas.
- **Le test assoupli (5 côtés sur 6) les trouve.** À débit saturé, il ajoute environ 2 700 bulles pendant la retombée
  du rouleau.
- **Réglé à 6 bouffées par seconde :**

  | Cas | Bulles (base → poches) | Écume (base → poches) | Rendu (ms/image) |
  | --- | --- | --- | --- |
  | `rupture-barrage@0.9` | 2 968 → 3 067 | 705 → 726 | 1,55 → 1,56 |
  | `rupture-barrage@1.5` | 699 → 880 (+26 %) | 1 074 → 1 258 (+17 %) | — |
  | `grand-splash@1` | 105 → 167 | 2 → 47 | — |
  | `calme@3`, `plage@3` | 0 → 0 | 0 → 0 | — |

  Aucune erreur WebGPU. À 1,5 s, les bulles et l'écume en plus se concentrent sur le front du ressaut, là où le rouleau
  retombe. L'eau calme ne reçoit aucune bulle parasite, ce que le critère de sortie exige.
- **Reste à faire pour R12.** La pleine version (poche déformée, fragmentation polydisperse, nuage de microbulles) demande
  de lire la grille du solveur, pas le champ dessiné. Ce n'est pas fait.

## R13 : vitres mouillées (`renderer.wetGlass`)

Le ménisque dynamique n'est pas fait. Seul le film sur les vitres l'est.

- **Carte de film.** Chaque vitre latérale porte une carte de 96 × 64 texels, à la suite des cartes de mouillage des
  objets dans le même tampon. Cela n'ajoute ni liaison ni pipeline, et la limite de 9 tampons de stockage par étage n'est
  pas en jeu.
- **Mise à jour, en temps simulé** (`updateWetness`, rien en pause). Un texel vaut 1 là où l'eau touche la vitre à un
  demi-voxel de la face intérieure, puis décroît avec une constante de 18 s. On en déduit le temps écoulé depuis que
  l'eau est partie. La carte est effacée au retour arrière et à la remise à zéro (`clearTemporal`).
- **Dessin, sur la vitre de face quand il n'y a pas d'eau derrière.** Des perles procédurales sur une grille de 4,5 mm,
  plus rares et plus petites à mesure que la vitre sèche. Chacune est une calotte d'eau :
  - elle réfracte le rayon (verre → eau plane → surface courbe → air) ;
  - le reflet de la pièce s'y ajoute ;
  - son bord s'assombrit un peu (réflexion totale).

  Un couloir sur trois porte une goutte qui part quand l'eau quitte son point de départ, puis descend à 1 à 3 cm/s en
  laissant une traînée. Elle disparaît en rejoignant l'eau.
- **Coupé sur le bocal et en vue diorama.** La graduation est inchangée : elle est dessinée avant, et les perles ne
  s'appliquent qu'au rayon transmis.

Mesures :

- **`rupture-barrage`** : champ, bulles et trous identiques au voxel près. Le rendu passe de 1,22 à 1,35 ms/image à
  1,5 s et de 0,88 à 0,77 à 3 s, dans le bruit.
- **`calme@3`** : identique, 3,12 contre 3,15 ms.
- **Captures à 3 s et 6 s.** Les perles couvrent les vitres jusqu'où la vague est montée (haut de la vitre droite,
  mi-hauteur à gauche) et s'éclaircissent avec le temps. Un premier réglage cerclait trop les perles et donnait des
  points noirs comme du poivre ; le bord est ramené à 35 %, sur le dernier quart du rayon.

Restent pour R13 : le ménisque dynamique, et le jugement de l'utilisateur sur l'image, en mouvement surtout (la descente
des gouttes, le TAA).

## 16 décembre : les deux options passent au produit

À la demande de l'utilisateur, `airPockets` et `wetGlass` sont actives par défaut ; `false` redonne l'image d'avant.
Artefact « Water APIC 3D » republié après `scripts/artifact-check.mjs`.

## 16 décembre : ménisque dynamique (`renderer.meniscus`, coupé par défaut)

P3a de [guide-opus-v27](../guide-opus-v27.md), dans `meniscusNormal` (`07-ripples.wgsl`), sur le chemin de l'eau seule
(`06-shading.wgsl`).

- **Ce qui est fait.** Seule la normale est inclinée : ni la surface ni le niveau lu contre la vitre ne bougent. Le
  profil est h(d) = a·exp(−d/w), avec w = 3 mm et une extinction entre 2w et 3w. Les quatre vitres latérales sont
  sommées, et la norme est bornée dans les coins. L'effet s'éteint quand w tient sur moins de deux pixels.
- **Où il s'applique.** Sur les surfaces du dessus, à moins d'une maille et demie du niveau du solveur (carte des rides
  requise). Seulement dans un bac rectangulaire, sous une gravité verticale et uniforme. Il est coupé sur le bocal, en
  diorama, dans les vues de pression et de vitesse, et sur le chemin huile.
- **Pente dynamique.** La pente a/w est multipliée par `1 − v_y / 0,1 m/s`, borné entre 0,25 et 1,6 : l'eau qui monte
  aplatit le ménisque (angle d'avancée), l'eau qui descend le creuse.
- **Valeur réglée.** `renderer.meniscus` donne a/w ; 0 le coupe. Pour de l'eau sur du verre propre, la longueur
  capillaire est d'environ 2,7 mm et l'angle de contact de 20 à 30° : le ménisque monte d'environ 2,7 mm sur
  autant, donc a/w ≈ 1. Les 0,15 de P3a sont plus timides que la physique.
- **Mesures** (`calme@3`, `vagues@4`, GTX 1070). Aucune erreur, coût inchangé.
  - **Vue par défaut** : la bande de 3 mm tient sur environ deux pixels. 23 pixels changent à 0,15 et 45 à 0,35, sur
    576 000.
  - **Gros plan sur la vitre du fond** (nouvelle option `--camera` du banc) : à 1, un fin liseré clair suit le contact
    eau-verre, sans double contour ni anneau, attaché à la vitre. À 3, le liseré devient sombre et clair, trop marqué.
  - Captures dans `output/realism-bench/r13m-close/zoom.png`.

Le choix de la valeur revient à l'utilisateur : coupé, 0,35 ou 1. Il faut ensuite vérifier sous l'eau, caméra en mouvement
et avec le TAA, puis étendre aux objets (distance signée à la forme réelle).

Décision de l'utilisateur (16 décembre) : ménisque à 1 par défaut, publié dans l'artefact.

### Contrôles demandés (16 décembre) : sous l'eau, caméra en mouvement, TAA

On compare le bac au repos à 2,9 s, ménisque à 0 puis à 1, sur cinq vues. On compte les pixels qui diffèrent.

| Vue | Pixels différents |
| --- | --- |
| Gros plan, TAA | 249 |
| Gros plan, sans TAA | 313 |
| Gros plan, juste après une orbite de 40 images | 280 |
| Autre angle (lacet 1,1) | 2 086 |
| Sous l'eau, regard vers la vitre du fond | 2 851 → 0 après correction |

- **Mouvement et TAA** : la différence ne grandit pas quand la caméra tourne. Il n'y a pas de traînée, et aucun anneau
  ne suit la caméra.
- **Défaut trouvé, côté eau.** Une pente de 1 incline la normale de 45° contre la vitre, et vue de l'eau elle posait
  deux problèmes :
  - sous l'eau, une ligne de contact bruitée, scintillante ;
  - à travers une vitre latérale sous la ligne d'eau, la réflexion totale basculait sur tout un coin, à bord net.

  Le ménisque ne s'applique plus qu'aux rayons venus de l'air (`06-shading.wgsl`) : la vue immergée est identique au
  pixel près, comme l'exige le critère de sortie de R13.
- **Défaut non retenu, côté air.** Vu d'en haut le long d'une vitre, le ménisque reflète le mur de la pièce sur sa
  bande de 9 mm, qui s'élargit vers la caméra. En incidence rasante, une petite pente suffit à changer ce que l'eau
  reflète, comme sur un vrai ménisque vu le long du verre. Je le garde.

## 16 décembre : corrections après contre-vérification

Une relecture avant d'écrire la [suite de la feuille de route](../roadmap-realisme-2-2026-12.md) contredit plusieurs points
de ce journal. Les passages d'origine restent plus haut, pour mémoire.

- **Gouttes qui coulent : faux.** Aucune ne descend sur les captures à 2, 4, 6 et 9 s. Dans `glassBeads`, le point de départ se
  calcule depuis le pixel dessiné (`startV = uv.y + …`) : la goutte n'a pas de position. À refaire avec un état (R17).
- **Séchage : plus long que dit.** 18 s est la constante de temps. La moitié des perles restent vers 25 s, les
  dernières partent vers 70 s, d'un coup.
- **Poches d'air : mauvais endroit.** Sur `rupture-barrage`, 260 des 304 voxels retenus communiquent avec l'air libre. La
  hausse de 23 % des bulles et de 19 % de l'écume à 1,5 s tient sur quatre passages, mais elle ne marque pas des poches
  enfermées. À refaire sur la grille du solveur (R18).
- **Lames déchirées (R11-A) : à rejuger.** Une partie des plaques vues à 0,7 s vient de la couche `screenJets`, qui
  soude les gouttes éparses (R19). La mesure des trous et des composantes, faite sur la densité, n'est pas touchée.
- **Bande brune du ménisque : confirmée.** Une pente de 0,04 dévie le rayon de 7 mm sur 18 cm d'eau.
