# Fontaine à vasques et pompe de recirculation

Date : 11 novembre 2026. Claude (Fable 5.2), branche `claude/fontaine-vasques` partie de `refonte/v2` à `a49daa5`.
Décision de l'utilisateur : « Oui, lance-la » (la fontaine à vasques, bonde de recirculation comprise, D2 du
[plan du 10 novembre](../plan-2026-11-10.md)). Idée : la fontaine murale rejouée par la démo Alembic de mjurczyk
(X, 11 novembre 2026), ici simulée en direct. Apple M4 / Metal, Chromium de Playwright ; machine chargée par d'autres
projets : **aucune cadence mesurée**.

## Ce qui est livré

- **Expérience « Fontaine à vasques »** (groupe Écoulements, 34ᵉ) : bac de 30,2 × 25,9 × 22,3 cm, un bec sur la paroi
  du fond verse 0,1 L/s (le pas « Fort » du menu Forces) dans une vasque haute (7,2 × 5,8 cm), qui déborde par sa lèvre
  dans une vasque basse (10,1 × 12,2 cm), qui déborde dans le bassin (3,84 cm d'eau). Une bonde au fond du bassin
  alimente le bec. Menu Forces : débit du bec, jusqu'à trois autres buses, toutes alimentées par la bonde.
- **Pompe de recirculation** ([`pump.wgsl`](../../../src/next/liquid/apic/pump.wgsl)) : dans une scène qui déclare une
  bonde (`drains`, champ déjà présent dans le format de scène v4, sans usage jusqu'ici), les buses ne puisent plus dans
  la réserve. À chaque tick, les premières particules trouvées dans la bonde (dans l'ordre des particules, à hauteur du
  débit quantifié de chaque buse) repartent du bec. **Aucune particule n'est créée ni garée** : la population est
  constante, il n'y a plus de réserve à vider.
  - Déterminisme : le choix est un rang, construit par un balayage à ordre fixe (par paquet de 64 particules, puis une
    seule invocation sur les paquets). Ni atomique, ni réduction flottante ; chaque particule n'est écrite que par son
    paquet (invariant 4).
  - Une bonde qui manque d'eau donne moins : la pompe se désamorce, rien n'est rattrapé plus tard.
  - Les scènes sans bonde gardent la réserve et le code d'avant.
- **Huit boîtes fixes** au lieu de quatre (solveur et rendu) : les deux vasques en demandent quatre chacune (un fond, deux
  côtés, une lèvre ; la paroi du bac ferme l'arrière).

## Trois choses qu'il a fallu pour que l'eau garde son volume

Premier essai, réglages du produit et géométrie posée au centimètre : le nombre de particules restait constant mais
**l'eau perdait son volume**. À 20 s, la vasque haute contenait 2,34 L de particules pour une cavité de 0,154 L, le
bassin était vide et la pompe à sec.

1. **APIC pur** (`flipRatio` 0, décidé dans `ApicSim3d.create` pour toute scène à bonde) : avec la part FLIP du produit
   (0,7), une particule du jet garde sa vitesse en entrant dans la vasque et s'y enfonce au lieu de suivre le champ à
   divergence nulle de la grille.
2. **Correction de l'excès de densité près des boîtes** (`CORRECT_DENSITY_AT_FIXED`, constante de spécialisation, à 1
   seulement pour une scène à bonde) : la correction de densité (S4) s'arrêtait à deux mailles de toute boîte fixe
   (P18), donc presque partout dans des vasques de dix mailles. Près d'une boîte, seul l'excès est corrigé.
3. **Géométrie calée sur la grille.** Avec 1 et 2 il restait une « bosse » : la vasque basse gonflait de 0,35 à 0,68 L
   puis se vidait d'un coup, toutes les dix secondes. Le recensement par maille a montré un piège ponctuel : **une
   seule maille contenait jusqu'à 6 259 particules** (8 au repos), dans un coin au ras du fond. Ce fond tombait à
   2 mm sous un plan de grille : la maille coupée n'était ouverte qu'à 29 %, les particules y entraient et n'en
   sortaient plus. La scène est donc dessinée sur la grille du palier 65 k : maille de 7,2 mm (la profondeur du bassin
   est le paramètre qui donne exactement ce pas), chaque face de boîte à 0,2 mm au-delà d'un plan de maille, parois et
   fonds de deux mailles. Après : au plus 28 particules par maille, plus de bosse.

**Ablation sur la géométrie calée** (sonde de 36 s) : sans APIC pur, le bassin perd 0,2 L et l'eau « ailleurs » monte
de 0,21 à 0,36 L ; sans la correction près des boîtes, le bassin perd 0,15 L et des mailles montent à 280 particules ;
sans les deux, le bassin est vide à 26 s et la pompe à sec. Les deux réglages sont donc gardés.

Essai écarté : normaliser la somme du noyau par la part ouverte des mailles voisines (l'accumulation a doublé — la
réflexion des particules sur les boîtes compense déjà la troncature).

Plage et Île (boîtes fixes, sans bonde) gardent les comportements d'origine.

## Contrôle de la pompe

`apicCheck.html?scenario=pump` ([`pumpCheck.ts`](../../../src/next/dev/pumpCheck.ts)), 65 k (66 301 particules,
dx = 7,2 mm), 40 s simulées : **réussi**.

| Critère | Résultat |
| --- | --- |
| Population | 66 301 du début à la fin ; aucune particule hors du bac, non finie ou à plus de 2 mm dans une boîte |
| Pompe | jamais à sec : 42 866 particules demandées à 20 s, 42 866 déplacées |
| Déterminisme | deux exécutions (lots de 10 et de 7 quanta) : mêmes empreintes après 600 ticks |
| Rembobinage | 5 s en arrière puis rejeu : état identique au bit près (tampon de particules complet compris) |
| Régime établi, 20 s → 40 s | bassin 2,387 → 2,381 L (−0,25 %) ; vasque basse 0,487 → 0,487 L (+0,01 %) ; vasque haute 0,163 → 0,162 L (−0,34 %) |
| Remplissage des cavités à 40 s | haute 0,90 ; basse 0,91 (2 = seuil d'échec) |

Au repos initial : bassin 2,619 L, vasques 0,355 et 0,119 L ; en marche, environ 0,06 L est en vol.

Depuis le 12 novembre le contrôle porte aussi sur le tassement (aucune maille de 100 particules, aucune position
confondue à 20 et 40 s) et ses volumes ont changé : voir « Trouvé en route : des amas confondus » plus bas.

## Scènes existantes : identité

`refonte/v2` à `a49daa5` contre cette branche, mêmes machine et navigateur :

- `npm run liquid:suite` : mêmes empreintes de déterminisme (`a833ec79…` sans objet, avec objets aussi), **aucune valeur
  différente** hors temps par quantum.
- `fixed-equivalence` (solveur archivé de `refonte/v2` à côté de l'actuel, `scripts/reference-source.mjs`) : **identique
  au bit près** sur les sept tampons (`full` `a124815e…`).
- Première image (`load-bench --capture`, build de production) d'Île, Plage, Le bac au repos et Le canard : mêmes
  SHA-256 avant et après (le rendu passe de 4 à 8 boîtes dans son uniforme).

Un défaut trouvé par ces contrôles et corrigé avant la fin : la table des boîtes, passée de 336 à 656 octets, ne
tenait plus dans le tampon de substitution des scènes sans boîte (512 octets) ; leurs groupes de liaison étaient
refusés et la suite échouait. Elles ont maintenant un tampon de substitution de la bonne taille.

## Limites, dites telles quelles

- **Finesse** : sur chaque lèvre la lame fait moins d'une maille (5 à 6 mm pour 7,2) ; elle est épaisse et se défait en
  paquets, loin de la lame lisse de la démo précalculée.
- **Géométrie liée au palier** : la scène n'est juste que sur la grille de 65 k. Une boîte déplacée hors des plans de
  maille peut recréer le piège du point 3 ; le solveur n'a pas de garde contre les mailles coupées presque pleines.
  Le même piège existe contre une paroi du bac, côté maximum : voir B6 plus bas.
- **Formes** : des boîtes, donc des vasques carrées en bois (le rendu des boîtes fixes d'Île). Une vasque ronde
  demanderait des obstacles de forme libre (P18 : 2 à 4 jours de moteur).
- **Qualité légère** : refusée pour cette expérience (parois de 1,48 cm : deux mailles à 65 k, pas à 32 k).
- **Débit** : essayé aussi à 0,15 L/s (même tenue) ; 0,1 L/s retenu parce que c'est le pas « Fort » du menu.
- **B6** : Fontaine de Colladon et Fontaines croisées n'avaient pas de bonde à cette date ; fait ensuite, voir
  « B6 : Colladon et Fontaines croisées » plus bas.
- **Cadence** : non mesurée (GPU occupé). Lu sous charge : 41 s simulées en 89 s. Ce sera une scène lente de plus.
- Les compteurs de la pompe (`readPump`) sont des diagnostics hors état : un rejeu les compte deux fois.

## Vérifications

- `npm run verify` via Portly : vert (102 fichiers, **795 tests**, build sans avertissement). Nouveau
  `tests/nextFontaine.test.ts` (rangs de la pompe, réserve intacte, huit boîtes, eau hors des boîtes, palier 65 k).
- `liquid-smoke` : Fontaine à vasques, Île, Plage, Fontaines croisées, Colladon, Le bac au repos : 6 / 6 OK.
- Captures regardées à 3, 12 et 30 s simulées : bec, deux vasques qui débordent, nappe sur le bassin, pas de bosse.
- Vignette capturée à 8 s ; vue de départ presque de face (`views.ts`).
- Acceptation visuelle : à l'utilisateur.

## B6 : Colladon et Fontaines croisées

Date : 11 novembre 2026. Claude (Fable 5.2), branche `claude/fontaines-pompe-fin` partie de `refonte/v2` à `fca5d80`.
Décision de l'utilisateur : « Oui, les deux ». Apple M4 / Metal, Chromium de Playwright, palier 65 k. Machine chargée
par d'autres projets pendant tout le travail : **aucune cadence mesurée**.

### Ce qui change

- **Fontaine de Colladon** : une bonde au fond, au milieu de la moitié opposée à la buse (5 × 2 × 4 cm), alimente la
  buse. Le niveau reste à 4 cm et le jet ne s'arrête plus (avant : réserve vide après 11,5 s).
- **Fontaines croisées** : quatre bondes au fond, à mi-chemin entre le centre et les coins (3 × 1,5 × 3 cm chacune, à
  4,4 cm des parois), alimentent les quatre buses. Le niveau reste à 2 cm et les jets ne s'arrêtent plus (avant :
  réserve vide après 2,9 s). Texte de science mis à jour (FR / EN).
- **Bacs posés sur la grille de 65 k** : 23,72 × 11,86 cm pour Colladon (46 × 23 mailles de 5,159 mm), 23,73 × 23,73 cm
  pour Fontaines croisées (46 × 46 mailles de 5,162 mm), au lieu de 24 × 12 et 24 × 24 cm. Raison ci-dessous.
- **Buse de Colladon** : elle suit sa paroi et reste à 6 mm d'elle (x = −11,26 cm au lieu de −11,4). Débit, diamètre,
  hauteur et vitesse inchangés. Les buses de Fontaines croisées ne bougent pas (8,7 mm de leur paroi, 1,7 maille).
- **Pompe** (`pump.wgsl`) : les particules repartent du disque de la buse, comme l'émetteur de la réserve les pose.
  L'étalement « le long d'un tick » de la première version est retiré : il allongeait la portée du jet de Colladon
  de 8,02 à 8,45 cm.
- **Défi « Rendez-vous au milieu »** : première étoile à 6 mL au lieu de 5 (8 et 12 mL inchangés, le texte aussi).
- Les deux bancs sont récrits pour une scène sans particule nouvelle : le jet est reconnu par l'endroit où il vole, la
  masse par les compteurs de la pompe (`readPump`). `forces-equivalence` retire les bondes de sa copie de la scène.
- La bulle « Réservoir vide » d'A5 ne peut plus paraître dans ces deux expériences ; elle reste pour le robinet.

### Trois pièges de géométrie

1. **Une bonde contre une paroi** tire l'eau dans la dernière maille avant le verre. Bondes de coin de Fontaines
   croisées : 1 904 particules dans une maille à 120 s. Les bondes sont donc à l'écart de toute paroi.
2. **La dernière maille côté maximum.** La grille part de la paroi minimale du bac ; la paroi opposée ne tombe sur
   un plan de maille que par hasard. Avec les bacs de 24 cm elle tombait 0,08 à 0,15 maille avant un plan : la maille
   coupée, presque pleine de verre, piégeait les particules sous courant permanent (Colladon : 1 306 particules dans
   une maille à 180 s, contre la paroi x = +12 cm). C'est le piège du point 3 de la fontaine à vasques, côté bac.
   Chaque dimension horizontale vaut maintenant (nombre de mailles − 0,02) × dx, dx découlant du volume d'eau.
3. **Une buse à moins d'une maille de sa paroi.** L'alignement avait rapproché la paroi de la buse de Colladon : 4,6 mm
   (0,89 maille) au lieu de 6 mm (1,15). Le banc a échoué : écart à la parabole 16,3 mm (seuil 2 dx = 10,3 mm), jet
   plus court en régime établi. Cause probable, non démontrée : à moins d'une maille, la face de paroi (vitesse nulle)
   pèse dans la vitesse relue par les particules à la sortie. Remise à 6 mm (1,16 maille), le banc repasse.

Le solveur n'a de garde contre aucun des trois : ce sont des règles d'auteur de scène, valables pour le palier 65 k.

### Bancs, avant et après

`apicCheck.html`, 65 k. « Avant » : `refonte/v2` à `fca5d80` (réserve). « Après » : cette branche.

| Banc | Avant | Après |
| --- | --- | --- |
| `scenario=fountain` : portée à l'entrée dans l'eau (idéale 8,13 cm) | 8,02 cm, 23 / 23 | 8,03 cm, 24 / 24 |
| `scenario=fountain` : écart quadratique à la parabole en vol | 4,16 mm | 5,64 mm (seuil 10,3) |
| `scenario=fountain` : particules | 2 844 émises | 2 912 pompées = demandées, population constante |
| `scenario=fontaines-croisees` : masse en 2 s (attendue 0,39928 kg) | −0,0156 % | −0,0131 % (23 268 pompées = demandées) |
| `scenario=fontaines-croisees` : pic de particules près du centre | 548 | 760 ; quatre jets reconnus à mi-parcours ; cinquième buse refusée |
| `scenario=pump` (Fontaine à vasques, pompe sans étalement) | réussi | réussi : déterministe, rembobinage exact, dérive 20 → 40 s : bassin +0,02 %, vasques +1,06 % et +0,41 %, remplissage 0,90 / 0,92 |

**Défi de Fontaines croisées** (`challenge-campaign.mjs`, quatre modes, volume au-dessus de 11 cm au milieu) :

| Mode | Avant | Après | Étoiles (seuils 6 / 8 / 12 mL) |
| --- | --- | --- | --- |
| repos | 0 mL | 0 mL | 0 |
| naturel (sans geste) | 0,5 mL | 3,6 mL au tick 30, puis au plus 1,3 mL | 0 |
| geste minimal | 3,3 mL | 3,5 mL | 0 |
| geste complet | 16,1 mL | 21,7 mL | 3 |

Les quatre modes sont conformes. Le 3,6 mL sans geste est la rencontre des quatre têtes de jet au départ (un quart de
seconde) ; il laissait 28 % de marge sous la première étoile à 5 mL, d'où le seuil à 6 mL (40 %).

### Tenue sur 180 s

Sonde par maille (nombre de particules dans la maille la plus chargée, volume occupé, compteurs de la pompe), expérience
ouverte dans l'atelier, sans geste :

| Scène | 30 s | 90 s | 180 s | Pompe à 180 s |
| --- | --- | --- | --- | --- |
| Fontaines croisées | 36 ; 1,199 L | 53 ; 1,201 L | 53 ; 1,214 L | 2 102 828 pompées = demandées |
| Fontaine de Colladon | 29 ; 1,166 L | 29 ; 1,166 L | 33 ; 1,165 L | 527 462 pompées = demandées |
| Fontaine à vasques | 235 ; 3,775 L | 235 ; 3,754 L | 235 ; 3,754 L | 387 749 pompées = demandées |

Au repos, une maille pleine porte 8 particules. Aucune particule garée ni non finie dans les trois scènes.

### Trouvé en route : des amas confondus dans la fontaine à vasques (corrigé le 12 novembre)

**Constat (B6, 11 novembre).** Les 235 particules de la maille la plus chargée de la fontaine à vasques étaient **au
même point, au bit près** : un amas né dans les quatre premières secondes dans un coin avant de la vasque basse, au ras
du fond, qui voyageait ensuite comme une seule particule. Antérieur à B6 (présent sur `refonte/v2` à `fca5d80`).
Colladon et Fontaines croisées, sans boîte fixe, n'en avaient pas. L'hypothèse d'alors (la correction de densité
amène les particules au même point) était fausse.

**Cause démontrée (12 novembre, branche `claude/dreamy-leakey-55b4fc`) : la vitesse fantôme que les particules lisent
dans une boîte ne sait pas où est la paroi.**

- Pour un nœud de face situé dans une boîte, `g2p` remplace la vitesse de grille par le reflet de la vitesse prise au
  point miroir (`fixedGridSample`, [`fixedObstacles.wgsl`](../../../src/next/liquid/apic/fixedObstacles.wgsl)).
  L'échantillon saute les nœuds situés dans la boîte et renormalise. Sous une paroi alignée, le point miroir tombe entre
  le nœud lui-même (sauté) et son voisin du dehors tant que le nœud est à moins d'une demi-maille sous la paroi : la
  composante normale du fantôme vaut alors **toujours −u du voisin**, quelle que soit cette profondeur. C'est juste
  pour une paroi à mi-maille. Dans la fontaine, chaque face
  de boîte est à 0,028 maille au-delà d'un plan de grille (le calage du 11 novembre) : le fantôme devrait être presque
  nul (−0,029 u).
- La vitesse normale interpolée s'annule alors à une demi-maille de la paroi au lieu de s'annuler sur elle, et entre
  les deux elle a le signe contraire de celle de la grille. Au contact du fond (paroi + 0,002 maille), les poids du
  noyau quadratique sur les trois faces horizontales sont 0,111 / 0,749 / 0,140 : la particule lit −0,72 fois la vitesse
  verticale de la face du dessus, au lieu de +0,01. Sous une eau qui monte — un coin où deux courants de fond se
  rejoignent — elle est plaquée au fond et ne peut plus le quitter. Le contact lui donne exactement la même hauteur
  qu'à ses voisines, et dans le plan du fond le champ converge : elles se rejoignent.
- **Mesure** (solveur seul, tick par tick, sans rendu) : huit particules du premier gros amas, suivies du tick 160 au
  tick 184. Toutes sont à y = 13,029778 mailles (fond + 0,002) dès le tick 168. Leur gradient de vitesse vaut
  ∂u/∂x = −100 à −185 s⁻¹, ∂w/∂z = −145 à −230 s⁻¹, ∂v/∂y = +80 à +125 s⁻¹, pour un sous-pas de 1/120 s. Leur écart
  passe de 3·10⁻² maille (tick 170) à 2·10⁻⁶ (tick 180, un seul flottant d'écart) puis à zéro (tick 183) : environ
  ×0,4 par tick. En APIC pur, deux particules de même position lisent la même vitesse et ne se séparent plus.
- **Ablations**, 600 ticks chacune : correction de l'excès de densité près des boîtes coupée, fantôme inchangé → un
  amas de 422 particules confondues au même endroit (427 dans la maille). Fantôme corrigé, correction de densité
  gardée → aucune position confondue, 25 particules au plus par maille. La correction de densité n'y est pour rien :
  elle déplaçait seulement l'amas d'un bloc.

**Correction** (`FIXED_GHOST_AT_WALL`, constante de spécialisation, à 1 pour une scène à bonde qui a des boîtes fixes :
aujourd'hui la seule fontaine à vasques). Les nœuds de boîte sautés par l'échantillon sont la couche du fantôme
lui-même et portent la vitesse normale opposée ; avec s la part des nœuds fluides parmi les nœuds fluides et de boîte,
g = −(s·u + (1 − s)·g) donne **g = −u·s / (2 − s)**. C'est −u quand le point miroir ne voit que du fluide, et le champ
linéaire nul sur la paroi sous une paroi alignée (s = 2d à la profondeur d, soit −u·d / (1 − d)). La part tangentielle
(glissement libre) est inchangée. Seul `g2p` change, pour les nœuds situés dans une boîte.

**Avant / après** (M4 / Metal, 65 k, 66 301 particules ; au repos une maille pleine porte 8 particules) :

| Sonde | Avant | Après |
| --- | --- | --- |
| Solveur seul, 3 s | 169 dans la maille la plus chargée ; 56 particules confondues | 18 ; 0 |
| Solveur seul, 10 s | 235 ; 571 confondues en 18 amas | 22 ; 0 |
| Solveur seul, 30 s | 236 ; 687 confondues en 28 amas | 22 ; 0 |
| Solveur seul, 180 s | 235 ; 800 confondues en 55 amas | 24 ; 0 |
| Solveur seul, 36 relevés de 5 à 180 s | 237 au plus ; jusqu'à 800 confondues | 31 au plus ; 0 à chaque relevé |
| Atelier (`cell-dump`), 4, 11, 32 et 181 s | 235 à 241 au même point (B6) | 22, 21, 24, 23 dans la maille la plus chargée, toutes distinctes |

Les amas grossissaient donc encore après 30 s (687 → 800 particules), le plus gros restant à 235.

`scenario=pump` après correction : **réussi**. Deux exécutions identiques, rembobinage exact, pompe jamais à sec
(42 866 demandées à 20 s, 42 866 déplacées), 24 et 26 particules au plus par maille à 20 et 40 s, aucune position
confondue (nouveau critère du contrôle). Régime établi, 20 s → 40 s : bassin 2,446 → 2,444 L (−0,10 %) ; vasque basse
0,458 → 0,462 L (+1,0 %) ; vasque haute 0,136 → 0,138 L (+1,0 %) ; remplissage des cavités 0,77 et 0,87. Les vasques
tiennent 5 à 16 % d'eau de moins qu'avant (0,487 et 0,163 L), le bassin 2,6 % de plus ; cela va dans le sens d'une eau
qui n'est plus retenue contre les parois des boîtes (interprétation, non démontrée).

**Identité des autres scènes**, code d'avant puis d'après sur le même serveur :

- `npm run liquid:suite` : mêmes empreintes (`a833ec79…` sans objet, `d0318b53…` avec objets), aucune valeur différente
  hors temps par quantum.
- État après 600 ticks (SHA-256 des particules, de la pression et des objets), solveur seul : Île (`351d4a79…`),
  Plage (`cef72386…`), Fontaine de Colladon (`f4afb396…`) et Fontaines croisées (`56fc2905…`) **identiques** ; seule la
  fontaine à vasques change (`bb213a65…` → `1baa73f1…`).

**Ce qui n'est pas fait.**

- **Île et Plage gardent l'ancien transfert** : la correction y a été essayée et écartée, voir plus bas.
- Aucune garde ne sépare deux particules confondues. Les quatre doublons relevés au fond de Fontaines croisées (contre
  le bac, sans boîte) viennent d'ailleurs et n'ont pas été étudiés.
- La vignette de la fontaine à vasques n'a pas été recapturée. Capture à 12 s regardée (bec, deux vasques qui
  débordent, nappe sur le bassin) ; `liquid-smoke` Fontaine à vasques, Île, Plage : 3 / 3 OK. Acceptation visuelle : à
  l'utilisateur. Cadence non mesurée (charge moyenne de la machine 45).
- `npm run verify` via Portly : vert (102 fichiers, 797 tests, build).

**Essai écarté : la même correction pour Île et Plage** (12 novembre, à la demande de l'utilisateur ; interrupteur
retiré, donc correction pour toute boîte fixe ; non commité). Même serveur, code d'avant puis d'après, 65 k :

| Mesure | Avant (code commité) | Correction étendue |
| --- | --- | --- |
| Banc `plage`, écart à Synolakis, courses 45 / 52,5 / 60 mm (tolérance ±40 %) | −19,9 / −10,4 / −18,5 % | −19,7 / −7,4 / −15,8 % |
| `plage-breaking`, R/d | 0,807 | 0,894 |
| `fixed-obstacles`, pente immergée (26 cm), vitesse au repos (seuil 5 mm/s) | 1,22 mm/s | 1,29 mm/s |
| `fixed-obstacles` à 15 cm, film au rivage (limite connue de P18, hors seuil) | 71,0 mm/s | 245,3 mm/s |
| Défi « Au-delà de la ligne » (10 / 30 / 50 mL), geste complet | 88,2 mL, 3 étoiles | **46,2 mL, 2 étoiles : campagne en échec** |
| Même défi, geste minimal ; sans geste | 13,4 mL ; 0 mL | 7,2 mL ; 1,7 mL au tick 2 178 |
| Plage au repos, 60 s : maille la plus chargée ; particules confondues | 1 532 ; 1 021 (amas de 938) | 1 536 ; 1 207 (amas de 245) |
| Plage au repos, 40 s : particules confondues | 914 | 115 |
| Île au repos, 60 s : maille la plus chargée ; particules confondues | 61 ; 11 | 88 ; 37 |

`scenario=pump`, `liquid:suite` et la fontaine à vasques sont identiques dans les deux cas.

- Les bancs de plage restent dans leur tolérance, mais le défi de Plage perd sa troisième étoile, de l'eau passe la
  ligne sans geste, et le film du rivage est plus agité. Les amas d'Île et de Plage ne disparaissent pas.
- Ces amas-là sont ailleurs que ceux de la fontaine : au rivage, dans le film de moins d'une maille (Plage : vers
  x = 1,15 m sur la pente inclinée, contre la paroi latérale ; Île : sur le dessus du haut-fond, y = 4,5 cm). Sur ce
  dessus, le nœud de face est à 0,49 maille sous la paroi : l'ancien fantôme et le nouveau y sont presque égaux.
  Interprétation : une autre cause, celle du film mouillé/sec que P18 donne déjà comme limite ; non étudiée.
  Étudiée depuis : [P18, section du 12 novembre](P18.md) (cause démontrée, aucune correction engagée).
- **Constat nouveau sur le produit tel qu'il est** : Plage laissée au repos une minute porte une maille de 1 532
  particules et 1 021 particules confondues ; Île, 11. Non corrigé.
- La formule g = −u·s / (2 − s) est établie pour une paroi alignée sur la grille ; sous une paroi inclinée (pente de
  Plage, boîtes tournées d'Île) elle n'est qu'une approximation, non qualifiée.

### Limites

- **Cadence** : non mesurée pour les trois fontaines. Le GPU est resté occupé par d'autres projets (54 à 86 %
  d'utilisation relevés à 23 h, charge moyenne de la machine 61). À faire GPU libre : `liquid-pace --gpu-idle` sur
  `fontaine-vasques`, `fontaine-colladon` et `fontaines-croisees`, puis la table d'O2.
- **Géométrie liée au palier** : comme la fontaine à vasques, les deux bacs ne sont calés que sur la grille de 65 k.
  Aux autres paliers la dernière maille côté maximum est de nouveau quelconque : non sondé.
- **Qualité légère (32 k)** : non sondée sur ces deux scènes après conversion.
- Les bondes ne sont pas dessinées : l'eau disparaît au fond sans qu'on voie par où.
- Les captures à 30 s (jet de Colladon, quatre jets croisés) ont été regardées ; l'acceptation visuelle est à
  l'utilisateur.

### Vérifications

- `npm run verify` via Portly : **vert** sur la branche finale moins le dernier test ajouté (102 fichiers, 796 tests,
  build). Avec ce test (797), deux passages sous forte charge (charge moyenne 61) : eslint et tsc verts, 796 puis 795
  tests verts, les seuls échecs étant les 5 s dépassées de `nextShapeQuadrature` et de `nextSharedC` (tests lourds,
  déjà connus pour cela). Ces deux fichiers, `nextFontaine` et `nextLiquidWorkshop` relancés seuls : 27 / 27 ; build
  vert. Un passage complet vert avec les 797 tests reste à refaire machine calme.
- Tests ajoutés (`tests/nextFontaine.test.ts`) : bondes sous l'eau au repos, dans le bac, dans la limite du solveur ;
  bacs calés à 0,02 maille, bondes à plus de deux mailles des parois, buses à plus de 1,1 maille de la leur.
  `nextLiquidWorkshop.test.ts` suit la buse de Colladon.
- `liquid-smoke` : Fontaine de Colladon, Fontaines croisées, Fontaine à vasques, Tour de densité, Calme : 5 / 5 OK.
- Vignettes de Fontaine de Colladon et de Fontaines croisées recapturées.
- Acceptation visuelle : à l'utilisateur.
