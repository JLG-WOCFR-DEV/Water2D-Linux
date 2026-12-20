# Eau sur les surfaces : journal des lots (décembre 2026)

Plan : [du lâcher du galet à la dernière goutte](../roadmap-opus-eau-surfaces-2026-12.md). Une entrée par lot.

## Lot 0 · Le témoin (20 décembre)

Auteur : Claude (Opus). Base `25b44896`, plus la série `witness` ajoutée au banc. Pilote large `#/play/aquarium-table`,
hors accueil. GTX 1070, Vulkan, Playwright sans fenêtre, Standard (65 740 particules, maille de 7,2 mm, quantum de
1/120 s), sans calme. Portly n'est pas installé sur cette machine : serveur Vite temporaire, arrêté après les mesures.
Non mesuré sur le M4.

```sh
node scripts/realism-bench.mjs --base=<url> --preset=witness --only=W-impact --exact --repeat=3 --out=output/opus/impact
node scripts/realism-bench.mjs --base=<url> --preset=witness --exact --out=output/opus/temoin
```

### Ce que la série ajoute au banc

- **Un seul passage, plusieurs lectures** (`samples`) : l'impact est lu à +1, +3 et +8 s du même lâcher.
- **Les dates** (`events`) : lâcher, premier contact (la chute s'écarte de la chute libre de plus de 2 % du gain d'un
  pas), première sortie, première eau sur le plateau.
- **Le premier pas divergent** (`divergence`). À chaque pas, une empreinte porte sur tout l'état : positions, vitesses,
  termes affines, objets. `null` : les passages ont les mêmes bits du début à la fin.
- **La marge réelle** (`levelMm`), à deux mailles ou plus des vitres. `volume` : hauteur d'eau équivalente au nombre de
  particules de la colonne. `top` : sa plus haute particule. Ce sont des médianes.
- Un filtre qui ne choisit aucun cas est une erreur.

### Résultats

État initial : `434a3639`. Lâcher au pas 120 (1 s).

| Cas | Dehors | Remarque |
| --- | --- | --- |
| Repos 60 s | 0 | Galet resté à 20 cm, aucune fuite |
| Impact +1 / +3 / +8 s | 158 / 170 / 191 mL | Trois passages identiques au bit près à chaque pas |
| Coin droit / coin gauche, +3 s | 186,3 / 186,7 mL | 0,2 % d'écart |
| Impulsion centrale faible (0,4 m/s), puis forte (1,2 m/s) | 0, puis 10 mL | La forte monte à 14,3 cm et retombe dans le bac. Les vagues qui suivent passent le bord. La série garde la forte |
| Galet à cheval sur la vitre droite, +3 s | 97 mL | Il touche l'arête à 13,3 cm et glisse vers l'intérieur |
| Descente lente (2 cm/s) puis lâcher | 33 mL | Voir « Défaut » |

Aucune particule ne traverse le verre (`throughWall` = 0 partout).

**Dates de l'impact** : contact au pas 135 (centre à 12,1 cm, 1,14 m/s), première sortie au pas 154, première eau sur
le plateau au pas 169. Soit 0,125 s, 0,28 s et 0,41 s après le lâcher.

**Coins, par face.** Eau dehors selon la face au-delà de laquelle elle se trouve, en particules :

| | Côté du galet | Côté opposé | Arrière z− | Avant z+ |
| --- | --- | --- | --- | --- |
| Coin droit | 1 389 (x+) | 445 (x−) | 981 | 1 177 |
| Coin gauche | 1 341 (x−) | 446 (x+) | 964 | 1 251 |

L'écart le plus grand par rapport à la moyenne des deux est de 6 %, sur la face avant. Les totaux s'équilibrent. Les
deux graines d'eau ne sont pas en miroir, donc aucune égalité au bit n'est attendue.

### Les marges plus fines sont écartées

Un robinet ajoute l'eau manquante (137,5 ou 221 mL) sans changer la maille, puis l'eau repose jusqu'à 10 s.

| Marge visée | Dehors avant tout geste | Descente lente | Impact +3 s |
| --- | --- | --- | --- |
| 5 mm | 45 mL | 137 mL | 299 mL |
| 2,3 mm | 31 mL | 205 mL | 306 mL |

Les deux fuient seules, donc elles sont rejetées selon la règle du plan. **Le témoin garde sa marge de 9,2 mm mesurée**
(9,4 nominale).

### Défaut 1 : l'eau passe le bord avant de l'atteindre

Le galet déplace 180 mL et il y a environ 285 mL de marge : descendu à 2 cm/s, il ne devrait rien faire sortir. Il en
sort 33 mL. Le niveau attendu ci-dessous compte l'eau restée dedans et le volume du galet.

| Après l'impact | +1 s | +3 s | +8 s | +15 s | +23 s | +30 s |
| --- | --- | --- | --- | --- | --- | --- |
| Dehors | 158 mL | 170 mL | 191 mL | 207 mL | 220 mL | 231 mL |
| Niveau attendu | 99,8 mm | 99,4 | 98,7 | 98,2 | 97,8 | 97,4 |
| Niveau lu (`top`) | 100,1 mm | 101,1 | 103,9 | 103,8 | 103,8 | 103,7 |

L'eau se tient environ 6 mm trop haut une fois remuée et continue de suinter : 40 mL de plus entre +8 et +30 s.

**Cause la plus probable : la correction de densité du solveur** (S4, `applyShift`), qui écarte les particules trop
serrées. Même descente (4 cm/s, 5,5 s), un réglage changé à 2 s, un passage chacun :

| Réglage | Particules sorties |
| --- | --- |
| Produit | 588 (27 mL) |
| Sans confinement de vorticité | 607 |
| APIC pur (FLIP à 0) | 870 |
| **Sans correction de densité** | **14 (0,7 mL)** |

Elle ne peut pas être simplement coupée : elle empêche l'eau de se tasser. À corriger dans le moteur avant de juger la
flaque, sinon celle-ci grandira toute seule au repos. Piste : ne pas laisser le déplacement faire franchir le plan du
bord à une particule, ou comparer la densité à la part ouverte des noyaux au ras de la vitre.

### Défaut 2 : une goutte relancée vers le haut

Dans la descente lente, une particule atteint le plafond (28,8 cm) pendant 7 pas. Suivie pas à pas, elle coule le long
de la face extérieure du verre (3 mm devant), tombe jusqu'à 1 m/s, freine à partir de 5,8 cm de haut, puis repart à
3,2 m/s : environ 80 m/s² vers le haut pendant une dizaine de pas. C'est rare : 0 ou 1 relance sur environ 600
particules sorties, selon les passages. Ni la vorticité ni FLIP ne l'expliquent. Cause non trouvée. Le lot 2 devra
l'isoler, puisqu'il suit justement ces contacts.

**Une seule particule suffit à toucher le plafond** dans les deux coins et les deux descentes lentes. `limits.top` n'est
donc pas une preuve que le domaine est trop bas.

## Lot 1 · Le compte en unités entières (20 décembre)

Calcul pur sur CPU, dans [`src/next/liquid/spill/`](../../../src/next/liquid/spill/units.ts). Rien n'est branché : ni
le moteur, ni le rendu, ni la version publiée ne changent.

| Fichier | Contenu |
| --- | --- |
| `units.ts` | 1 024 unités par particule, bornes, produit sur 64 bits fait d'opérations 32 bits, partage aux plus grands restes, découpe du mouvement |
| `ledger.ts` | Le bilan : chaque unité a une seule place, le résidu doit être nul |
| `surface.ts` | La table du pilote et ses cellules interdites, l'arrivée d'une goutte, un pas de transport, la sauvegarde |
| `types.ts` | Les enregistrements communs aux lots suivants |
| `mode.ts` | `off`, `observe`, `transfer` par scène. Tout est `off` |

### Choix

- **Aucun flottant dans le stock.** Toutes les opérations de volume tiennent dans des entiers 32 bits, pour un portage
  direct en WGSL. `mulDiv` est vérifié contre `bigint` aux bornes et sur 20 000 tirages.
- **Bornes.** Une cellule contient au plus 2²⁰ unités (47,8 mL). Le mouvement est stocké en unités × 1/256 m/s, limité à
  ±4 m/s par axe : il reste sous 2³⁰. Une cellule pleine refuse, et ce qui n'entre pas reste chez le donneur.
- **La limite de vitesse tient sans correction.** Une part de mouvement vaut au plus ⌈|p| f / V⌉. Un garde-fou écrit
  d'abord s'est révélé inutile, il est retiré.
- **Une arrivée est entière ou refusée.** Elle se partage entre les quatre cellules voisines, moins les interdites et
  celles qui n'ont pas la place pour toute l'arrivée. Un refus n'écrit rien, et l'eau reste en attente.
- **Le bac entier est interdit**, ouverture comprise, ainsi que le pied des rebords.

### Essais

| Cas | Résultat |
| --- | --- |
| U0 à sec, 10 000 pas | Rien n'apparaît |
| U1 10 mL au centre, puis à un coin, 10 000 pas | 219 479 unités, sans dérive. Volume intégré par aire à moins d'une unité |
| U2 au bord du bac, puis dessous | 334 / 333 / 333 sur les trois cellules libres, puis refus complet |
| U3 deux arrivées opposées, ordre inversé | Même état, mouvement nul |
| U4 7 unités, quatre demandes de 8 | 2, 2, 2, 1 |
| U5 mur fermé, puis une ouverture | 0 sortie, puis sortie comptée une fois |
| U6 deux nappes, passage d'une cellule, 10 000 pas | Aucune perte à la fusion ni à l'assèchement |
| U7 cellule pleine, arrivée maximale, arrivée déjà posée | Accepté en entier ou refusé sans écriture |
| U8 arrêt après 0, 1, 150 ou 151 pas | Même tableau final, même bilan |
| 50 masques et flux au hasard, 200 pas | Résidu nul |

**Premier cas en échec si le total varie.** `run` (`tests/spillHarness.ts`) vérifie chaque pas et s'arrête au premier
défaut, avec la graine, le pas, la cellule, ses voisines et le résidu.

**Contre-épreuve.** Onze défauts introduits exprès (reste oublié, mur traversé, sortie comptée deux fois, arrivée
rejouée…) : les tests les attrapent tous. Le premier passage en avait laissé filer un, la perte de mouvement pendant le
transport. Un essai a été ajouté.

La règle d'étalement des essais (un huitième de la différence de niveau) n'est pas la physique de la flaque : elle sert
à faire bouger l'eau. Le vrai transport est le lot 4.

### Mémoire

Une cellule prend 16 octets.

| Table | Cellules | Un état | Travail (2 états + flux) | Historique (22 points) |
| --- | --- | --- | --- | --- |
| Pilote, mailles de 3,6 mm | 116 × 96 | 174 Kio | 522 Kio | 3,7 Mio |
| Exemple du plan | 128 × 96 | 192 Kio | 576 Kio | 4,1 Mio |
| Exemple fin | 256 × 192 | 768 Kio | 2,3 Mio | 16,5 Mio |

Le retour arrière du pilote prend aujourd'hui 8,5 Mio par point, 22 points, soit 188 Mio sur les 256 autorisés. Les
trois tables y entrent. Un point de reprise gardé au lâcher (lot 5) coûterait 8,5 Mio de plus : il entre aussi.

## Défaut 1 · Corrigé dans le moteur (20 décembre)

GTX 1070, mêmes conditions que le lot 0. Non mesuré sur le M4. Les chiffres du lot 0 ci-dessus sont ceux d'avant.

**Cause.** Le calcul de la surface libre prenait le verre pour de l'air. Les mailles collées aux vitres se croyaient donc
à la surface à toutes les profondeurs. La correction de densité n'en retirait que l'excès, jamais le manque. Après un
choc, les deux mailles le long du verre ne tenaient que 75 % de leur eau, et le reste montait jusqu'au bord.

**Trois changements** (`apic3d.wgsl`), pour les scènes à boîtes fixes seulement :

1. `levelSet` marque l'intérieur des boîtes comme solide.
2. À plus de deux mailles sous la surface, l'eau contre une boîte est corrigée dans les deux sens. Sa densité est
   comptée sur 27 mailles, rapportée à leur volume ouvert (`densityBesideFixed`).
3. Au-delà de deux fois la densité de repos, chaque particule fait un petit pas qui lui est propre (`crowdDirection`).
   Sans cela, des particules pressées sur une arête finissent au même point, et la grille les déplace ensuite toutes
   ensemble : 190 en un point de la fontaine à vasques avec les deux premiers changements seuls (près de 9 mL). Avant
   eux, une maille de cette scène en tenait déjà 120.

Le bocal rond garde sa règle : avec la nouvelle, son eau au repos ne se calmait plus.

| Pilote | Avant | Après |
| --- | --- | --- |
| Dehors à +1 / +3 / +8 s | 158 / 170 / 191 mL | 145 / 153 / 159 mL |
| Dehors à +29 s | 229 mL, coule encore | 162 mL |
| Densité des deux mailles contre la vitre, à +29 s | 0,73 / 0,78 | 0,99 / 1,00 |
| Coin droit / gauche, +3 s | 186 / 187 mL | 173 / 171 mL |
| Descente lente | 33 mL | 21 mL |
| Impulsion forte | 10 mL | 5,5 mL |
| À cheval sur la vitre | 97 mL | 77 mL |
| Repos 60 s | 0 | 0 |

Trois passages de l'impact restent identiques au bit près. Aucune particule ne traverse le verre. Nouvelles empreintes :
initial `434a3639`, 4 s `a7104be5`, 9 s `66fd3dac`.

**Autres scènes**, sans mode calme sauf mention. « Serrées » : total des particules dans les mailles qui en tiennent plus
de 30 (cinq mailles au plus par relevé), en moyenne sur les relevés.

| Scène | Avant | Après |
| --- | --- | --- |
| Vases, hauteur moyenne de l'eau à 25 s (54 mm attendus) | 57,2 mm | 54,4 mm |
| Vases, avec le mode calme, 32 s | 55,8 mm | 54,2 mm |
| Vases en Haute, dernier relevé | 54,9 mm | 53,8 mm |
| Aquarium qui déborde, serrées | 41 | 4 |
| Jets de Torricelli, serrées | 38 | 2 |
| Fontaine à vasques, serrées (plus grosse maille, médiane) | 279 (121) | 164 (99) |
| Plage, île à 25 s | | Agitation comparable, niveau à 1 mm près |
| Bocal, Colladon, Fontaines croisées | | Mêmes bits |

Le temps par pas reste comparable, en Standard comme en Haute.

**Ce qui reste.**

- La descente lente perd encore 21 mL alors que le bac a la place. Non expliqué.
- Dans la fontaine, deux angles au fond de la vasque basse retiennent encore 50 à 110 particules : l'eau y pousse plus
  fort que l'écartement.
- Un amas de 125 particules a été vu une fois dans les Jets, avec le mode calme, à 32 s. Non suivi au-delà.
- La couche au ras du fond reste à 0,82–0,90 de sa densité après un choc.

## Suite

Le défaut 1 ne bloque plus le lot 3. Le lot 2 (observer sans rien retirer) vient ensuite, et devra isoler le défaut 2.

**Prochain essai rouge, lot 2** : classer un segment qui passe au-dessus du rebord du plateau (`trayExit`) sans le
confondre avec la proximité d'une limite (`nearSide`), avec une seule destination par (pas, sous-pas, particule) et les
bits du témoin inchangés (`a7104be5` à 4 s, `66fd3dac` à 9 s).
