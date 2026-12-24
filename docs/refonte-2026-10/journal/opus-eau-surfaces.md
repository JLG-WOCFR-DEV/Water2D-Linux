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

## Lot 2 · Où l'eau arrive vraiment (20 décembre)

GTX 1070, pilote large, Standard. Non mesuré sur le M4. Rien ne change à l'image, aucune eau n'est déplacée.

```sh
node scripts/spill-check.mjs --base=<url> --case=all     # une minute par cas environ
```

### Comment

| Fichier | Rôle |
| --- | --- |
| `spill/impacts.ts` | Géométrie du bac, du plateau et de ses rebords. Première surface rencontrée par un trajet : la référence, sur CPU |
| `apic/spillObserver.wgsl` | Le même calcul sur GPU |
| `apic/spillObserver.ts` | Les tampons et la passe qui retrouve le trajet |
| `spill/mode.ts` | Le pilote large est en `observe`. `?spill=off` le coupe |

- **Le trajet avant contact.** Une passe à part rejoue `g2pParticle`, jusqu'à un repère placé avant les contacts, sur une
  copie des particules. Elle est construite à partir du texte du solveur : les deux ne peuvent pas diverger. Les noyaux du
  solveur ne sont pas modifiés, et les deux variantes (`g2p`, `g2pSorted`) sont couvertes sans liaison de plus.
- **Une seule destination** par particule et par sous-pas : table, vitre, rebord, sortie du plateau ou limite du domaine.
  Deux surfaces touchées en même temps : la table d'abord, puis les boîtes dans l'ordre de la scène.
- **Arriver ou reposer.** Une particule déjà au contact repose, elle n'arrive pas. La première arrivée de chacune est
  gardée avec son sous-pas, son point et sa vitesse.
- **Sortie du plateau** : franchir vers l'extérieur, au-dessus du rebord, un plan placé une demi-maille avant la paroi du
  domaine.
- **Après un retour arrière**, les totaux repartent de zéro. Une goutte déjà posée est alors recomptée comme une
  arrivée : à régler au lot 5, quand cet état entrera dans les points de reprise.
- Rien n'est chargé dans la version publiée.

### Preuves

- **Mêmes bits** avec et sans observation, à chaque relevé des six cas (impact, deux coins, bord, descente lente, retour
  arrière).
- **GPU et CPU d'accord** sur les contacts de ces relevés, environ 62 000. 29 cas limites sont comptés à part : le
  dernier chiffre d'un flottant y décide si le trajet touche tout juste la surface.
- Aucune fuite à travers le verre, aucun contact refusé.
- Aucune bande de plancher perdue : la grille de la flaque couvre le plancher libre à 0,6 % près. Le masque par centre de
  cellule suffit donc, un masque plus prudent perdrait 3,6 mm tout autour du verre.

### Ce que l'eau fait vraiment

| Geste (relevé) | Eau dehors | Posée sur le plateau | Passée par-dessus le rebord du plateau |
| --- | --- | --- | --- |
| Impact, +3 s | 154 mL | 124 mL | 28 mL |
| Impact, +8 s | 158 mL | 130 mL | 28 mL |
| Coin droit / gauche, +3 s | 173 / 166 mL | 155 / 152 mL | 15 / 12 mL |
| À cheval sur la vitre, +3 s | 74 mL | 73 mL | 0 |

Chaque goutte est classée d'après sa première destination. Elle peut ensuite bouger : celles qui passent le rebord
retombent sur le plateau, puisque le domaine s'arrête là.

**À savoir pour le lot 3.**

- **18 % de l'eau de l'impact central quitte le plateau.** Aujourd'hui les parois invisibles du domaine l'arrêtent en
  plein vol et elle retombe le long du rebord. Il lui faut une destination, le bois au-delà.
- Environ 2 % de l'eau dehors n'a ni touché la table ni quitté le plateau (60 particules à +3 s) : elle vole encore, ou
  elle repose sur de l'eau déjà là. Le transfert devra comparer la goutte au niveau de la flaque, pas au plancher nu.
- 4 % des colonnes mouillées font plus d'une maille d'épaisseur, 16 mm au plus : le modèle mince y serait faux.
- L'ancien repère (« près d'une limite ») compte 76 000 voisinages à +3 s pour 731 sorties réelles.

## Défaut 2 · Corrigé (20 décembre)

Descendre le galet à 4 cm/s reproduit la goutte : seule, à 1,2 mm du verre, elle tombe, freine et repart à 2,2 m/s.

**Cause.** Elle est près d'une arête verticale du verre. Une partie des points de grille dans le verre n'y a pas de valeur
et `g2p` les saute. La vitesse moyenne restait juste, mais le terme affine était calculé comme si tous les points étaient
là : une simple chute y devenait un gradient. Ce gradient nourrit la vitesse, qui le nourrit à son tour.

**Correction** (`apic3d.wgsl`) : quand des points manquent, la moyenne est retirée avant de calculer le gradient. Plus aucune
relance dans les trois essais (descentes à 2 et 4 cm/s, impact).

Après les deux corrections :

| Pilote | Dehors |
| --- | --- |
| Impact +1 / +3 / +8 s | 146 / 154 / 158 mL |
| Coin droit / gauche, +3 s | 173 / 166 mL |
| Descente lente | 20 mL |
| Impulsion / à cheval | 6,5 / 74 mL |
| Repos 60 s | 0 |

Trois passages identiques au bit près. Empreintes : initial `434a3639`, 4 s `c439cb02`, 9 s `98782be1`. Bocal, Grand splash
et Colladon gardent leurs bits. Vases, plage, île, jets et débordement sont équivalents. La fontaine à vasques a un peu plus
de particules serrées (212 contre 163 après le défaut 1, 279 à l'origine).

## Suite

**Prochain essai rouge, lot 3** : l'eau quitte le solveur une seule fois, arrive dans la flaque, et le total ne bouge pas
d'une unité. Premier cas : une goutte qui tombe sur le plancher libre, puis une autre qui passe par-dessus le rebord du
plateau et doit atterrir sur le bois. Témoin sans transfert : `c439cb02` à 4 s, `98782be1` à 9 s.


---

## Harnais WGSL GPU (`units.wgsl`) et diagnostic A0 descente lente (21 décembre 2026)

### 1. Contrats exécutables WGSL sur GPU réel (`scripts/wgsl-contract-check.mjs`)

Portage littéral `u32`/`i32` de `src/next/liquid/spill/units.ts` dans `src/next/liquid/spill/units.wgsl` (`mulDiv`, `distribute4`, `splitMomentum4`), vérifié de manière autonome sur **NVIDIA GTX 1070 / Vulkan** (`isFallbackAdapter: false` ; **Apple M4 / Metal encore à qualifier**) :

- `mulDiv` : `4 624` vecteurs (bornes V1 `0, 1, 1023, 1024, 1025, 65 535, 65 536, 2^20−1, 2^20, 2^31, 2^32−1` + `4 096` tirages aléatoires) → **`0` écart** contre `BigInt`. Mutation WGSL volontaire (retrait de la retenue `+ (mid >> 16u)`) → **`1 305` fautes détectées** sur le GPU.
- `distribute4` et `splitMomentum4` : `4 101` cas chacun → **`0` écart** (somme exacte, poids/volumes nuls à zéro, conservation signée).
- Concurrence `atomicAdd` : `2 048` threads concurrents vers `16` cellules partagées sur **`5` permutations aléatoires** de l'ordre des threads → **`2 097 152 / 2 097 152` unités exactes**, **`0` écart** entre permutations.

### 2. Diagnostic A0 · Descente lente du galet (`aquarium-table`, `dx = 7,2 mm`, rebord `108,2 mm`)

Mesures sur GTX 1070 / Vulkan (`calm=0`, `spill=off`, galet descendu de `160 mm` à `40 mm` puis maintenu immobile) :

| Scénario | Écart particules actives (`activeDelta`) | Premier franchissement (`t`, `y_galet`, `y_part`, `v`) | Niveau centre `t = 4 → 8 s` (mm) | Anneau vitre `t = 6 → 8 s` (mm) | Sorti à `8 s` (mL) |
| --- | :---: | --- | ---: | ---: | ---: |
| `rest` (galet immobile à `160 mm`) | `0` | aucun | `97,50 → 97,41` | — (`max 97,7`) | `0,00` |
| `slow_2cms_offset` (`[50, y, 20] mm`) | `0` | `t = 4,875 s`, `y_g = 64,2 mm`, `y_p = 108,7 mm`, `v = [0,05, -0,06, 0,05]` | `101,13 → 103+` | `110,18` (`max 111,6`) | `~21` |
| `slow_4cms_offset` (`[50, y, 20] mm`) | `0` | avant `t = 3 s` | `100,27 → 103,85` | `110,35 → 110,46` | `25,52` |
| `slow_2cms_center` (`[0, y, 0] mm`) | `0` | `t = 5,625 s`, `y_g = 49,2 mm`, `y_p = 108,0 mm`, `v = [-0,08, -0,13, -0,05]` | `100,49 → 103,48` | `110,98 → 110,33` | `9,80` (`29,39` à `10 s`) |

**Conclusion A0 (conforme à la règle de décision §11 de la roadmap)** :
- **Aucune erreur générale de conservation** : `activeDelta = 0` sur 100 % des ticks et des quatre scénarios.
- **Cause locale identifiée** : dès que l'immersion du galet (`180 mL` → `+5,0 mm` physiques, niveau passant de `97,4 mm` à `100,5–103,5 mm`) fait entrer la surface dans la dernière maille sous le rebord (`< 1 dx = 7,2 mm` sous `108,2 mm`), la surélévation locale de l'anneau périphérique contre le verre atteint `110,3–111,6 mm` (`+7 à +10 mm` au-dessus du centre) et entretient un suintement lent (`5–13 cm/s`) même galet immobile — exactement le même seuil de `< 1 dx` observé au lot 0 sur les marges de `5 mm` et `2,3 mm`.
- **Suite** : limite documentée ; la conservation de masse étant exacte, on peut engager **05–06 (`F2a/F2b` + `A1`)**, le premier transfert conservatif GPU vers le plateau.


---

## A1 (Lot 3) · Transfert conservatif GPU vers le plateau et reprise sans perte (21 décembre 2026)

### Implémentation (opt-in `?spill=transfer` en dev sur `aquarium-table`, mode normal inchangé)

- `src/next/liquid/spill/mode.ts` : `?spill=transfer` active le mode `'transfer'` uniquement sur `aquarium-table` en développement (`observe` par défaut, `off` partout ailleurs).
- `src/next/liquid/apic/spillTransfer.wgsl` + `SpillTransfer` (`src/next/liquid/apic/spillObserver.ts`) + `src/next/liquid/apic/ApicSim3d.ts` :
  - Préconditions A1 vérifiées avant allocation (eau douce, gravité verticale, sans pompe/robinet/bonde).
  - Réservation atomique de capacité (`atomicCompareExchangeWeak` ≤ `SPILL_CELL_MAX_UNITS`) **avant** tout retrait de particule ; dépôt de quantité de mouvement tangentielle bornée (`±4 m/s`) ; retraite unique (`pos = (0, 10000, 0, -1)`, `codes[i] = 0`, `overflow[4]--`).
  - Reprise sans perte : les 3 tampons de `SpillTransfer` (`volume`, `momentum`, `counters`, ~`134 Ko` par jalon) sont inclus dans `ApicSim3d.rewindSources()`.

### Vérification GPU (`scripts/spill-transfer-check.mjs`, GTX 1070 / Vulkan — Apple M4 / Metal à qualifier)

| Instant | Particules actives | Plateau (part. / mL / cellules) | Sorties rebord (part. / mL) | Cellules bloquées | Refus (cap. / bloq.) | Résidu (unités) | Empreinte `volume` |
| --- | ---: | ---: | ---: | :---: | :---: | :---: | :---: |
| `t = 0,0 s` | `65 740` | `0` / `0,00` / `0` | `0` / `0,00` | `0` | `0 / 0` | **`0`** | `1a7cf3c5` |
| `t = 1,5 s` | `65 162` | `381` / `17,78` / `309` | `197` / `9,19` | `0` | `0 / 0` | **`0`** | `2b76efc5` |
| `t = 2,0 s` | `63 054` | `2 020` / `94,25` / `997` | `666` / `31,07` | `0` | `0 / 0` | **`0`** | `cd20cbc5` |
| `t = 3,0 s` | `62 573` | `2 501` / `116,69` / `1 152` | `666` / `31,07` | `0` | `0 / 0` | **`0`** | `f6775fc5` |
| `t = 4,0 s` | `62 466` | `2 608` / `121,68` / `1 181` | `666` / `31,07` | `0` | `0 / 0` | **`0`** | `adfb13c5` |
| `rewound@2` | `63 054` | `2 020` / `94,25` / `997` | `666` / `31,07` | `0` | `0 / 0` | **`0`** | **`cd20cbc5`** (bit-exact) |
| `replayed@4` | `62 466` | `2 608` / `121,68` / `1 181` | `666` / `31,07` | `0` | `0 / 0` | **`0`** | **`adfb13c5`** (bit-exact) |

- Zéro erreur console/WebGPU, compteurs indépendants et sommes par cellules strictement égaux (`tableUnitsCounterMatch: true`, `exitedCounterMatch: true`), résidu **`0` unité** à tous les instants et après rembobinage/rejeu.


---

## A2 (Étape 07) · Bande extérieure, vols balistiques GPU et atterrissages sur le bois (21 décembre 2026)

### Implémentation (opt-in `?spill=transfer` en dev sur `aquarium-table`, mode normal inchangé)

- `src/next/liquid/spill/flight.ts` + `tests/nextSpillFlight.test.ts` : oracle analytique CPU (`landingTimeSeconds`, `stepBallisticFlight`) vérifiant la séparation entre goutte interceptée par le rebord (`rim`) et goutte franchissant le rebord (`exit` → `flight` → `table` sur le bois), erreur `< 1e-5 m` (`<< 0,5` cellule), refus sur cellule bloquée et sortie réelle `exited` au-delà du bord ouvert.
- `src/next/liquid/apic/spillTransfer.wgsl` + `SpillTransfer` (`src/next/liquid/apic/spillObserver.ts`) + `ApicSim3d.ts` :
  - Grille de table étendue de **`25 cm`** au-delà du rebord (`marginMetres: 0.25`, `edge: 'open'`, `256 × 236` cellules à `3,6 mm`).
  - Pool GPU de vols balistiques (`8 192` emplacements, `256 Ko`, groupe de liaison 1 pour rester ≤ 8 storage buffers en groupe 0) : les particules franchissant `HIT_EXIT` avancent sur le temps restant exact `dt * (1 - frac)`, puis `stepFlights` les intègre sous gravité constante avec intersection analytique exacte sur `y = 0` (et glissement d'une cellule `3,6 mm` si une goutte rase la face verticale du rebord).
  - Tampon `flights` inclus dans `ApicSim3d.rewindSources()` pour un retour arrière bit-exact à résidu nul.

### Vérification GPU (`scripts/spill-transfer-check.mjs`, GTX 1070 / Vulkan — Apple M4 / Metal à qualifier)

| Instant | Actives | En vol (`flight`) | Table totale (part. / mL / cell.) | Dont sur le bois (part. / mL) | Sorties bord ouvert | Refus / Bloq. | Résidu (u.) | Empreinte `volume` |
| --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: |
| `t = 1,5 s` | `65 162` | **`193`** | `385` / `17,96` / `313` | `4` / `0,19` | `0` | `0 / 0` | **`0`** | `faede9c5` |
| `t = 2,0 s` | `63 054` | `0` | `2 685` / `125,27` / `1 500` | **`665` / `31,03`** | `1` (`0,05 mL`) | `0 / 0` | **`0`** | `244731c5` |
| `t = 4,0 s` | `62 466` | `0` | `3 273` / `152,71` / `1 684` | **`665` / `31,03`** | `1` (`0,05 mL`) | `0 / 0` | **`0`** | `e02c99c5` |
| `rewound@2` | `63 054` | `0` | `2 685` / `125,27` / `1 500` | `665` / `31,03` | `1` | `0 / 0` | **`0`** | **`244731c5`** (bit-exact) |
| `replayed@4` | `62 466` | `0` | `3 273` / `152,71` / `1 684` | `665` / `31,03` | `1` | `0 / 0` | **`0`** | **`e02c99c5`** (bit-exact) |

---

<a id="a3a"></a>

## A3a · La flaque s'étale puis s'arrête (22 décembre 2026)

Jusqu'ici l'eau tombée restait dans la cellule où elle avait atterri. Elle coule maintenant, dans le plateau et sur le
bois. Toujours en développement seulement (`?spill=transfer` sur `aquarium-table`), et **pas encore dessinée** : c'est G1a.

### La loi

`src/next/liquid/spill/spread.ts` : une nappe d'une cellule d'épaisseur, en entiers de 32 bits. À chaque sous-pas,

1. la différence de niveau pousse l'eau, la viscosité la freine d'autant plus que la nappe est mince ;
2. chaque face propose un seul volume, le même vu des deux côtés, puis `transport` (lot 1) le déplace sans rien perdre ;
3. le bord tient tant que l'eau n'y dépasse pas 2,2 mm, vitesse comprise. Un creux du contour se remplit avant une pointe.

Il n'y a ni recul du bord ni mémoire du bois mouillé (A3b). La hauteur de bord et le freinage de 1,5 par seconde sont
choisis à l'œil dans la plage de l'eau sur du vernis, pas mesurés.

Sur le GPU : `apic/spillSpread.wgsl`, quatre passes et une recopie, encodées par `apic/spillSpread.ts` après les vols.
Rien n'y survit d'un sous-pas à l'autre, donc aucun nouvel état dans les points de reprise. Le compteur 12 donne l'eau qui
coule par-dessus le bord du bureau.

### Vérifications (GTX 1070, Vulkan)

`node scripts/spill-spread-check.mjs`, 25 s, sans serveur à lancer : il exécute la classe du produit et la loi TypeScript
dans la même page.

- Mêmes cellules, mêmes vitesses et mêmes compteurs à chaque sous-pas, sur trois cas (jets entre des boîtes avec bord
  ouvert, cellules pleines, arrivée oblique dans un bac fermé). Un shader volontairement faussé est repéré dans les trois.
- 10 000 sous-pas sur la grille du bureau, deux fois chacun, bits identiques :

| Versé | Aire finale | Épaisseur la plus forte | Centre déplacé | Unités perdues | Bouge encore sur la dernière seconde |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 mL | 6,4 cm² | 1,58 mm | 0,001 cellule | 0 | 0 unité |
| 5 mL | 41,6 cm² | 1,22 mm | 0 | 0 | 0 unité |
| 10 mL | 85,1 cm² | 1,19 mm | 0 | 0 | 0 unité |

`spill-transfer-check` dans l'atelier : résidu nul à chaque instant, 152,71 mL sortis à 4 s comme avant, reprise à 2 s et
rejeu jusqu'à 4 s identiques au bit près, vitesses comprises (le contrôle ne les comparait pas). Après le lâcher du galet,
la flaque du bureau est une nappe étirée dans le sens de la chute, entourée de gouttes.

Coût : 0,45 ms par quantum de 1/120 s. La scène entière en demande 9,7 (8,6 sans aucun suivi de l'eau renversée) pour 8,3
disponibles : elle tournait déjà sous le temps réel sur cette carte. À traiter avant d'en faire l'accueil.

### Erreurs trouvées en route

- La limite de vitesse, prise axe par axe, envoyait l'eau plus vite en diagonale : flaque en trèfle. Elle porte sur la
  norme.
- Un volume lancé vers la droite dérivait vers la gauche. Le test lance maintenant l'eau dans trois directions et leurs opposées.
- Le lissage arrondi vers le bas laissait une cellule sur deux plus haute pour toujours : un damier de 12 unités sur 400,
  invisible dans les bilans, visible dès qu'un reflet passera dessus. Arrondi vers le haut, il reste sous 2 unités.

### Limites

- L'eau arrêtée garde une vitesse enregistrée de 3 à 6 mm/s, équilibrée par une pente infime. Aucun volume ne bouge :
  G1a ne doit pas dessiner de mouvement à partir de cette vitesse.
- Une goutte de 47 µL occupe jusqu'à cinq cellules : son contour demandera un lissage au dessin.
- Rien n'est mesuré sur le M4, ni en qualité Haute.

<a id="g1a"></a>

## G1a · La flaque se voit (22 décembre 2026)

Rang 2 de la [feuille de route](../roadmap-atelier-2026-12.md). Toujours réservé au développement
(`?spill=transfer` sur `aquarium-table`).

### Ce qui est dessiné

`water/14-desk-water.wgsl` lit, là où le rayon touche le bois, les cellules mêmes que le solveur compte. Rien n'est copié ni
gardé d'une image à l'autre.

- **Contour** : là où la moitié de l'eau des cellules voisines est présente, lissé sur deux cellules. Une ligne droite
  reste sur le bord des cellules, une cellule seule donne une goutte ronde. Le bord monte à 40° environ sur 4 mm.
- **Bois mouillé** : plus sombre, la lumière étant renvoyée vers lui par la surface de l'eau. Le chêne numérisé est traité
  comme un bois à pores ouverts (choix à l'œil, `DESK_SOAK`). Il est vu déplacé, à travers l'eau.
- **Reflet** : la fenêtre, la lampe, le soleil, et le rebord du plateau, qui cache la fenêtre à son pied. Les objets
  posés dans l'aquarium n'y sont pas.
- **Gouttes en vol** : ajoutées à la liste des gouttes seules, donc dessinées comme avant d'avoir franchi le rebord.

### Le temps de compilation, divisé par deux pour toutes les scènes

La première version faisait passer la compilation du rendu de 20 à 94 s, dans toutes les scènes. Un shader recopie une
fonction à chaque appel, et « ce qu'on voit hors du bac » était appelé à treize endroits dans un programme et seize dans l’autre. Les rayons notent maintenant leur
sortie et le dehors n'est calculé qu'une fois, à la fin. Un test garde cet appel unique.

| GTX 1070, sans cache du pilote | Avant | Première version | Maintenant |
| --- | ---: | ---: | ---: |
| Les deux plus longs programmes, lancés ensemble | 20 et 17 s | 94 et 72 s | **10 et 9 s** |
| Scène « Calme » prête | 24 à 28 s | — | **14 s** |

Le pilote garde ensuite le résultat : le gain porte sur la première ouverture. Rien n'est mesuré sur le M4 ni sous Safari.

### Vérifications (GTX 1070, Vulkan)

- `node scripts/desk-water-check.mjs`, vu de dessus à 2,5 et 5 s : les 2 109 et 2 115 cellules mouillées changent l'image,
  les 40 400 cellules sèches non (trois pixels au plus, d'un niveau sur 255, attribués au halo des reflets) ; 194 gouttes en
  vol, 194 dans la liste. Après 3 s de retour arrière et rejeu, le bureau est identique au bit près. Dessinée trois cellules à
  côté (`--mutant`), la flaque fait échouer le contrôle.
- Sept scènes comparées à la version d'avant sur 614 400 pixels : 1 à 25 pixels diffèrent, d'un ou deux niveaux. « Le canard
  sous le jet » en a une centaine, mais ses images diffèrent aussi d'un lancement à l'autre sans rien changer. Trois scènes
  en vue sans vitres : 0 à 2 pixels.
- Coût d'une image de 1 600 × 900, sans simulation : « Calme » 5,5 ms, « Bocal rond » 4,4 ms, comme avant ; le bureau avec sa
  flaque 8,1 ms, contre 8,0.

### Erreurs trouvées en route

- Noter la sortie du rayon dans une grosse structure coûtait 0,7 ms par image ; trois vecteurs ne coûtent rien.
- Le bocal perdait 0,7 ms : l'ombre d'un bac rectangulaire y était calculée puis jetée. Elle ne l'est plus.
- Deux captures d'une même image diffèrent par le lissage dans le temps : le contrôle remet ce lissage à zéro.

### Limites

- Le contour avance par cellules de 3,6 mm : de très près, il reste un peu dentelé.
- Pas de bois encore humide derrière une flaque qui se retire (A3b).
- L'aspect est à juger par l'utilisateur ; rien n'est mesuré sur le M4.

<a id="s1"></a>

## S1 · Le bord ne suinte plus (22 décembre)

Un galet descendu à 2 cm/s dans l'aquarium du bureau laisse l'eau 3 mm sous le bord. Elle en sortait quand même, goutte à
goutte : 28 mL en dix secondes. Il n'en sort plus.

### Les deux causes

1. **Le bord portait l'eau.** Le solveur donne aux nœuds situés dans le verre une vitesse image de l'eau voisine. Près de
   l'arête, cette image était prise par rapport au *dessus* de la vitre : l'eau collée au verre lisait donc une vitesse
   verticale inverse de la sienne. Elle restait suspendue, grimpait, puis passait. L'image se prend maintenant par rapport au
   *côté*, comme plus bas sur la vitre (`fixedGhostAt`, vitres seulement).
2. **L'eau au repos bouillonnait.** En qualité Standard, la correction de densité entretient des remous de 3 cm/s le long du
   verre, parce que les particules gardent 70 % de leur propre vitesse. Entre des vitres, l'eau lente (moins de 7,5 cm/s) n'en
   garde plus que 10 % ; l'eau vive, à partir de 30 cm/s, garde tout.

La première correction seule ramène la fuite à 0,1 mL à 12 s, mais 6 mL à 30 s. Il faut les deux.

### Mesures (GTX 1070, qualité Standard)

| Eau sortie | Avant | Maintenant |
| --- | ---: | ---: |
| Galet à 2 cm/s, à 14 s (`spill-check --case=suinte`) | 32,3 mL | **0 mL** |
| Galet à 2 cm/s, tenu immobile, à 30 s | — | 0 mL |
| Galet à 4 cm/s, à 24 s | — | 0 mL |
| Galet lâché de haut, moyenne de cinq endroits, à 4 s | 134,8 mL | 130,8 mL (−3 %) |
| « L'aquarium qui déborde », robinet ouvert, à 8 s | 1 089 mL | 988 mL |

Sous le robinet, l'eau s'élève un peu plus au-dessus du bord avant de passer : 3,42 L restent dedans à 16 s, contre 3,36.

- Les autres expériences ne changent pas : état identique au bit près après 180 pas sur « Calme », les vases communicants, la
  fontaine à vasques, le canard, l'île et le bocal.
- Le temps par pas de « L'aquarium qui déborde » n'a pas bougé (12,2 ms avant et après, carte graphique partagée).
- `spill-check` a un cas `suinte` : moins de 1 mL dehors en 14 s. L'ancien code y échoue.

### Essais écartés

- **Retenir l'eau lente au bord**, à la hauteur d'un ménisque : 16 mL à 10 s, et une dalle d'eau tenue au-dessus du vide.
- **Priver de valeur les nœuds de l'arête** : jets à 4 m/s le long du verre.
- **Moins de vitesse propre partout** (20 %) : 0 mL, mais un galet lâché projette 21 % d'eau en moins.
- **Moins de vitesse propre près du bord seulement** : 14 mL à 30 s.
- **Compter les particules près de la surface**, comme pour l'eau calmée : le bac se fige à 1 mm/s et la surface devient lisse,
  mais une colonne se tasse contre le verre et part d'un coup, jusqu'à 4 m/s. Piste à reprendre avec S2.

### Erreurs trouvées en route

- `smoothstep` entre deux bornes nulles est une erreur de compilation, même dans une branche jamais prise : toutes les scènes
  *sans* vitre refusaient de démarrer, et `npm run verify` ne le voyait pas. Trouvé en comparant les autres scènes.
- `desk-water-check` prenait une goutte en vol devant le bois sec pour une flaque mal dessinée. Il écarte ces points et ne
  tolère que le halo des reflets (deux niveaux sur 255) ; dessinée à côté, la flaque le fait toujours échouer.

### Limites

- Corrigés le lendemain, [section suivante](#s1b) : les quelques gouttes d'un galet tenu plus de 30 s, la surface bosselée
  avant le calme, la poche noire sous le galet.
- L'arête des autres boîtes fixes (vases, fontaines, île) garde l'ancienne image. Rien n'est mesuré sur le M4 ni en qualité
  Haute.

<a id="s1b"></a>

## S1 bis · Surface lisse et poche noire (23 décembre)

Les deux défauts que S1 laissait voir dans l'aquarium. Ils ont disparu en qualité Standard.

### La poche noire sous le galet

Près d'une paroi fixe, le volume de densité dessiné passe par un calcul à part. Il ignorait les objets : le volume du galet,
vide de particules, y comptait pour de l'air. Entre le galet et la vitre, 45 voxels se dessinaient à sec. Les deux calculs
partagent maintenant la même règle (`waterAroundBody`, `01-density.wgsl`) : sous l'eau, l'intérieur d'un objet n'est pas de
l'air. Il en reste 0.

### La surface bosselée

1. **Des couches invisibles.** L'eau lente des vitres n'a plus le bruit qui défaisait les couches trop pleines ou trop vides,
   et le calcul de densité ne les voit pas (il moyenne deux mailles). Elle compte désormais ses particules maille par maille,
   comme l'eau calmée.
2. **Le jet que cela réveillait.** Dans un coin plein à ras bord, la part affine (le gradient de vitesse porté par chaque
   particule) s'amplifiait seule, de 15 à 100 % par pas, jusqu'à un jet de 4 m/s dans une eau immobile. Sous l'arête, elle ne
   dépasse plus deux fois la vitesse de sa particule par maille (`besideBrim`, `BRIM_AFFINE`).

### Mesures (GTX 1070, qualité Standard, sans la mise au calme)

| | S1 | Maintenant |
| --- | ---: | ---: |
| Bosses de la surface dessinée, galet tenu (écart type) | 1,1 mm | 0,6 mm |
| Bosses, galet lâché près de la vitre | 1,3 mm | 0,5 mm |
| Niveau dessiné, 104,8 mm attendus | 106,4 mm | 104,7 mm |
| Voxels à sec sous l'eau, à 25 s | 45 | 0 |
| Eau sortie, galet tenu 42 s | environ 5 mL dès 36 s | 0 mL |
| Galet lâché de haut, moyenne de cinq endroits, à 4 s (134,8 avant S1) | 130,8 mL | 132,4 mL |
| « L'aquarium qui déborde », à 8 s (1 089 avant S1) | 988 mL | 1 060 mL |

- `scripts/still-tank-check.mjs` garde ces points en deux minutes : rien au-dessus de 0,2 m/s, bosses sous 0,8 mm, aucun voxel
  à sec. Le code de S1 y échoue.
- Neuf autres expériences gardent leur état au bit près après 180 pas. Leurs images ne varient pas plus que d'un passage à
  l'autre. Le pas de « L'aquarium qui déborde » reste à 12,3 ms.
- `desk-water-check` coupe maintenant le halo des reflets au lieu de le tolérer : aucun point sec ne change de plus d'un
  niveau sur 255.

### Essais écartés

- Retirer toute la part affine à l'eau lente près de l'arête : aucun jet, mais 104 mL au lieu de 135 quand le galet tombe.
- La borner aussi au-dessus de l'arête : 119 mL.
- Compter les particules contre la vitre en tenant compte de la surface : aucun gain.

### Limites

- **Qualité Haute** : l'aquarium s'agite encore. La pointe passe de 3,8 à 1,8 m/s et les bosses de 3,4 à 2,1 mm. Le défaut est
  antérieur à S1 (519 images sur 540 au-dessus de 0,2 m/s, pointe à 4 m/s). Corrigé par [S3](#s3) ; la cause écrite ici à
  l'origine, une grille qui ne tombe pas sur les vitres, était fausse.
- Sous le galet posé, une particule isolée atteint parfois 0,2 m/s.
- Rien n'est mesuré sur le M4.

<a id="s3"></a>

## S3 · L'eau tranquille le reste, en Haute aussi (23 décembre)

Galet tenu immobile dans l'aquarium, l'eau continuait de se balancer en qualité Haute et sa surface restait ridée.

### Causes et corrections

1. **La correction de densité entretenait le balancement.** Elle déplace les particules sans changer leur vitesse. À la
   surface, elle poussait à chaque pas sur des écarts qui suivent le ballottement du bac (environ 1,8 Hz) et lui rendait de
   l'énergie. Entre des vitres, la surface n'est plus corrigée que de 5 % de son écart par pas (`LIVE_SURFACE_GAIN`), et la
   marge tolérée contre une paroi fixe change progressivement (`liveMargin`).
2. **Les petites ondes ne s'éteignaient pas.** Sous 15 mm/s, l'eau reçoit une viscosité de 3 × 10⁻⁴ m²/s, qui disparaît à
   45 mm/s (`SLOW_VISCOSITY`). Une eau qui bouge vraiment ne la sent pas.
3. **La couche de rides fines tissait un motif sur l'eau immobile.** Là où la surface est raide, elle ramenait la ride vers
   zéro ; la différence entre voisins grandissait seule, sur trois points. Elle la ramène maintenant vers la moyenne des
   voisins (`07-ripples.wgsl`). Ce point concerne le dessin seul. Le motif ne sort qu'une fois l'eau calmée en Haute :
   0,25 mm d'un point à l'autre sans cette correction, 0 avec ; 0 aussi sur l'eau agitée de S1 bis.

Les points 1 et 2 ne valent que dans les scènes à vitres (`glassColliderIds`).

### Mesures (GTX 1070, sans la mise au calme)

| Galet tenu, à 12 s | S1 bis | Maintenant |
| --- | ---: | ---: |
| Haute, balancement (vitesse moyenne) | 26 mm/s | 0 mm/s |
| Haute, bosses de la surface | 1,9 mm | 0,2 mm |
| Haute, niveau (104,8 mm attendus) | 103,8 mm | 105,3 mm |
| Haute, particules sorties du bac | 989 | 0 |
| Ultra, balancement | 6 mm/s | 1 mm/s |
| Ultra, bosses | 0,9 mm | 0,1 mm |
| Standard, galet à moitié sorti, balancement | 24 mm/s, croissant | 0 mm/s |

| Eau sortie | S1 bis | Maintenant |
| --- | ---: | ---: |
| Galet lâché de haut, Standard, moyenne de cinq endroits, à 4 s | 132,5 mL | 130,6 mL |
| Même lâcher, Haute, un endroit | 200 mL | 195 mL |
| « L'aquarium qui déborde », à 8 s | 1 060 mL | 993 mL |

- Pas de calcul : 12,5 ms avant et après sur « L'aquarium qui déborde » ; 34,3 puis 33,3 ms sur l'aquarium en Haute.
- Dix autres expériences, dont le grand splash en Haute, gardent l'état du solveur au bit près après 120 pas.
- `still-tank-check.mjs` a deux cas de plus, `half` et `high`, avec le balancement et le motif tissé. Le code de S1 bis échoue
  aux deux.
- `spill-check.mjs` : une trajectoire presque parallèle à la vitre la traverse sur quelques pas de flottant. Le point de
  contact du GPU y est accepté s'il tient dans un pas de flottant du calcul exact ; ces cas restent comptés à part (`edge`).

### Essais écartés

- **Aligner la grille sur les vitres** (maille de 4,8 mm, bords sur les plans de la grille) : l'agitation restait. Avec les
  corrections ci-dessus, la grille d'origine est calme elle aussi.
- Viscosité jusqu'à 300 mm/s : l'eau sortie au lâcher tombait de 132 à 113 mL.

### Limites

- « L'aquarium qui déborde » laisse sortir 6 % d'eau de moins à 8 s qu'à S1 bis (988 mL à S1).
- Après un lâcher, le balancement s'éteint en une dizaine de secondes au premier endroit essayé, mais se maintient vers
  17 mm/s au quatrième (11 à 24 avant).
- Rien n'est mesuré sur le M4.

<a id="v1"></a>

## V1 · Un verre qu'on voit, une flaque qui brille, une eau qui se pose (23 décembre)

L'utilisateur a jugé les films de S3 : on ne voit pas le verre, la flaque se remarque peu, la surface remue encore après
7 s. Puis, en cours de travail : bords verts, défauts de vitre, éclairage néon la nuit, néons fins « comme des pailles »,
verre trop épais, gouttes séchées trop grosses.

### Le verre

- **Il réfracte.** Les rayons le traversaient en ligne droite, d'où l'aspect de gelée. Ils sont maintenant déviés à
  l'entrée et à la sortie, et réfléchis à l'intérieur (`throughGlassObstacle`, `04-bodies.wgsl`). Les tranches deviennent
  bleu-vert, les arêtes polies accrochent la lumière, les coins doublent ce qu'il y a derrière.
- **Il fait 5 mm au lieu de 15.** Le solveur a besoin de deux mailles entre l'eau du dedans et celle du dehors : ses parois
  gardent 14,8 mm. Seul le dessin change (`liquid/shownGlass.ts`) : l'espace dessiné autour du bac est resserré contre la
  vitre, sans saut ni inversion, et rejoint celui du solveur au plateau. L'eau dehors touche donc la vitre fine.
- **Il a servi.** Des gouttes d'eau calcaire séchées sous le bord, de moins d'un millimètre, et un voile très léger.

### La flaque et la lumière

- La flaque reflète la fenêtre à sa luminosité de jour, et son bord garde l'épaisseur d'une goutte posée.
- Les aquariums s'ouvrent sous un **soleil bas venant de la fenêtre** (nouveau réglage « Soleil par la fenêtre »). L'eau
  n'est pas teintée : en si faible épaisseur, elle n'a pas de couleur.
- **Défaut trouvé au passage** : tous les soleils chauds étaient rouge sang. La formule de couleur (`blackbodyLinear`) attend
  des centaines de kelvins et en recevait des milliers. « Matin » et « Soir » changent donc dans toutes les expériences.
- **Nuit** : trois néons bleus de 5 mm de diamètre, en bas et dans les coins de la vitre arrière. Le verre conduit leur
  lumière jusqu'à ses arêtes. Un néon ajouté à la main dans un aquarium a la même finesse.

### La surface qui remuait

En Haute, la correction de densité déplace l'eau sans la ralentir : ce qu'elle soulève retombe et rend de l'énergie au
ballottement. Elle en rendait autant qu'il en perdait. Sans elle, le balancement tombait de 39 à 7,5 mm/s ; avec elle, il
restait à 45. La Standard, qui corrige deux fois plus souvent et deux fois moins fort, se calmait au centre.
Aucune branche de la correction ne peut être coupée seule : chaque essai aggravait le mouvement ou le niveau.

L'eau lente entre des vitres perd donc 0,8 par seconde de sa vitesse, sous 75 mm/s ; rien au-dessus de 240 mm/s
(`SLOSH_DAMPING`). C'est une compensation de l'énergie rendue, pas une correction de sa source.

| Vitesse moyenne de l'eau (GTX 1070, sans la mise au calme) | Avant, à 8 s | Après, à 8 s | Eau sortie avant | Après |
| --- | ---: | ---: | ---: | ---: |
| Haute, galet au centre | 45 mm/s | 7 mm/s | 98 mL | 78 mL |
| Haute, à mi-chemin | 34 mm/s | 6 mm/s | 199 mL | 181 mL |
| Haute, vers le coin | 29 mm/s | 6 mm/s | 128 mL | 100 mL |
| Standard, vers le coin | 43 mm/s | 3 mm/s | 102 mL | 84 mL |

### Contrôles

- `still-tank-check.mjs` a un cas de plus, `drop` : 5 mm/s à 8 s, 15 au plus.
- `spill-check.mjs` (cinq cas) et `desk-water-check.mjs` passent. Ce dernier cherche l'eau là où elle est dessinée : 100 % des
  cellules mouillées sont vues, et la version volontairement fausse échoue.
- Neuf autres expériences gardent l'état du solveur au bit près après 120 pas. Leur image est identique, à un niveau de
  couleur près sur dix valeurs au plus.
- Coût : 1,3 ms de plus par image en 1280 × 720 sur les aquariums. Le temps de chargement ne change pas.

### Limites

- Il sort 9 à 22 % d'eau de moins au lâcher, parce que le ballottement qui suit déborde moins longtemps.
- L'aquarium au galet, la flaque sur la table et les gouttes qui tombent n'existent qu'en développement. En ligne,
  « L'aquarium qui déborde » reçoit le verre, la lumière et l'eau qui se pose.
- L'épaisseur de 5 mm est un choix visuel. Rien n'est mesuré sur le M4.
