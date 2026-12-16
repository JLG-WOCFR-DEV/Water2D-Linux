# R19 : des gouttes qui restent des gouttes (16 décembre 2026)

Fiche : [R19 dans la deuxième partie de la feuille de route](../roadmap-realisme-2-2026-12.md#r19--des-gouttes-qui-restent-des-gouttes).
Base `229ee989`, branche `fix/water-realism`. Mesures sur GTX 1070, Vulkan, 65 k, sans calme (`calm=0`). Non mesuré sur
le M4.

## Ce qui change

**Seuls les filets venus d'une buse forment une surface lisse.** Jusqu'ici, la couche R4 (`screenJets`) lissait en une
seule nappe toutes les particules sorties de la surface. Désormais, `selectJetParticles` (`11-jets.wgsl`) range chaque
particule détachée selon sa distance à la trajectoire d'un émetteur actif :

- à moins d'un rayon de filet plus une maille, elle rejoint la surface lisse ;
- au-delà de deux mailles, elle devient une goutte isolée ;
- entre les deux, elle est fondue dans les deux dessins, pour qu'une goutte qui quitte un filet ne saute pas d'un dessin à
  l'autre.

Les gouttes isolées vont dans une liste compacte. `dropletListVs` les dessine en capsules (le dessin D1) par un tirage
indirect : `jetDraw` passe de 48 à 80 octets.

**Toutes les trajectoires comptent.** `renderer.streams` (à côté de `renderer.jets`) liste tous les émetteurs actifs,
versements verticaux compris. Ces derniers ne sont pas éclairés, mais ils restent des filets. Les trajectoires sont
intégrées sur le processeur par `integrateJetPaths`, avec les champs de gravité, et ne sont recalculées que quand un
émetteur change.

**La réfraction suit les deux faces.** La face arrière d'un filet est le miroir de sa face avant. Un filet rond dévie
donc le rayon deux fois ; une lame aux faces parallèles le décale sans le tourner. Avant, la déviation de la face avant
était doublée : une lame déviait tout rayon hors du centre de l'écran et montrait le mur à la place de la fenêtre.

**La pompe partage ce qu'elle a** (`pump.wgsl`, `pumpShare`). Quand les bondes ne recueillent pas assez d'eau, chaque
buse reçoit sa part en proportion de sa demande, en entiers et dans le même ordre partout, donc de façon déterministe.
Avant, les buses étaient servies dans l'ordre. Seuls les Jets de Torricelli sont concernés : ils reçoivent 59 % de ce
qu'ils demandent. Les quatre autres scènes à pompe (Fontaines croisées, Fontaine de Colladon, Le canard sous le jet,
Fontaine à vasques) sont toujours servies, et ce qu'elles pompent ne change pas.

**Torricelli n'a plus que deux becs.** Le troisième ne recevait presque rien : 12 particules en l'air en moyenne, contre
155 sous chacun des deux autres. Il gouttait, et ses gouttes soudées faisaient la plaque. Avec sa part de la pompe, son
filet tombait à 2,5 cm de la paroi percée et arrêtait le jet du trou du haut vers 20 s, sur les deux passages essayés.
Avec deux becs, la scène reste stable jusqu'à 35 s : niveau 16,7 cm au lieu de 17,1, trois jets aux trous.

## Images

Images figées, sans TAA ; avant à gauche, après à droite.

![Rupture de barrage à 0,7 s](../revue/2026-12-16/r19-livre-rupture.jpg)
![Jets de Torricelli à 2 s](../revue/2026-12-16/r19-livre-torricelli.jpg)
![Fontaine à vasques à 3 s](../revue/2026-12-16/r19-livre-vasques.jpg)
![Fontaines croisées à 1,2 s](../revue/2026-12-16/r19-livre-croisees.jpg)

- **Rupture de barrage** : la gerbe était invisible devant le mur et formait une plaque brune devant la fenêtre. Elle est
  maintenant une traînée de gouttes.
- **Grand splash** : la colonne qui remonte de l'impact réapparaît.
- **Fontaine à vasques** : le rideau qui tombe des vasques se voit, et les boursouflures sur leurs bords ont disparu.
- **Torricelli** : la plaque trouée au-dessus du réservoir a disparu.
- **Canard, Colladon, Fontaines croisées** : les jets restent des tiges de verre.
- **En mouvement, au quart de la vitesse et avec le TAA** (rupture de 0,55 à 1 s, vasques) : pas de fantôme. Je n'ai vu ni
  scintillement ni éclat à l'œil sur six images. Ce n'est pas une mesure.

## Mesures

- **Coût du rendu** (`realism-bench`, ms par image, `rupture-barrage@0.7`, quatre passages en alternance) :
  - avant : 1,08, 1,84, 1,47 et 1,93 ;
  - après : 1,61, 1,16, 1,43 et 1,76.

  Pas d'écart au-delà du bruit. Sur `calme@3`, qui n'a pas de goutte, les deux versions se recouvrent aussi (2,54 à 3,21).
- **Particules en l'air sous les becs de Torricelli**, de 3 à 35 s :
  - pompe dans l'ordre : 155, 132 à 155, et 0 à 36 ;
  - trois becs avec partage : 96/96/96 jusqu'à 3 s, puis de 44 à 91 pour chaque bec, à égalité ;
  - deux becs : 155/155.
- **Pompe** : rapport entre ce qui est pompé et ce qui est demandé à 4 et 10 s. Il vaut 1 pour Fontaines croisées, la
  fontaine de Colladon, le canard et les vasques, et 0,59 pour Torricelli.
- `npm run verify` : 130 fichiers, 961 tests, build. Aucune erreur WebGPU sur les sept scènes regardées.
- `scripts/artifact-check.mjs` sur le paquet construit : les 40 expériences s'ouvrent, `"problems": []`.
- `?jets=0` (tout en D1, sans la couche R4) : rupture de barrage ouverte sans erreur.

## Point 4 : la goutte vue comme une lentille (16 décembre, suite)

Le dessin D1 d'octobre ne montrait d'une goutte que son reflet, transparent au milieu. Les gouttes isolées ont maintenant
leur propre dessin, `dropletFs` (`11-jets.wgsl`) ; `spriteFs` ne sert plus qu'aux embruns, à la mousse et aux bulles.

- **Une petite lentille.** Le rayon entre par la face avant, traverse la sphère et ressort par l'autre face, dévié deux
  fois. Il va chercher l'image du fond là où il aboutit, dans la copie de l'image déjà faite pour les jets
  (`jetBehind`), et le panorama de la pièce quand il sort de l'écran. On voit donc à travers la goutte une image
  renversée et réduite de ce qu'il y a derrière, sur un champ large : la fenêtre au-dessus du mur, par exemple. La lumière
  traverse l'eau sur toute la corde. Le bord perd la moitié de la lumière transmise, là où les rayons rasent la face
  intérieure. La pièce et le soleil se reflètent sur l'avant.
- **Sous 3 pixels de rayon, sa moyenne.** Le même calcul en sept points du disque, centre et couronne, à aires égales. Le
  reflet du soleil compte pour sa moyenne exacte, 3/122 de son pic : une bille miroir renvoie son aire apparente
  également dans toutes les directions, et un lobe en cos⁶⁰ en couvre 2π/61. Au loin, une goutte est donc un point aussi
  clair qu'elle, et plus un éclat qui pétille.
- **Jamais plus petite qu'un pixel.** Une goutte plus petite est dessinée large d'un pixel, plus pâle d'autant
  (`DROP_MIN_PIXELS`) : elle ne s'allume plus une image sur deux selon qu'elle couvre ou non un centre de pixel. Cela vaut
  aussi pour `?jets=0`.
- **Le filé d'une pose au 1/60 s.** Chaque point de la traînée n'a vu la goutte qu'une part du temps de pose, un
  diamètre sur la longueur parcourue : sa couverture est divisée par 1 + l'étirement. Une goutte rapide laisse donc une
  traînée claire et légère, plus une barre pleine.
- **Sans la couche R4** (`?jets=0`), l'image n'est pas copiée : la goutte garde son reflet d'octobre.

![Rupture de barrage à 0,7 s, la gerbe : R19 sans lentille à gauche, avec à droite](../revue/2026-12-16/r19-lentille-rupture.jpg)
![Même instant, caméra à 22 cm de la gerbe devant la fenêtre](../revue/2026-12-16/r19-lentille-gros-plan.jpg)
![Fontaine à vasques à 3 s, le rideau qui tombe des vasques](../revue/2026-12-16/r19-lentille-vasques.jpg)

- **Rupture de barrage** : la gerbe faisait des points blancs et des traits sombres ; elle est maintenant une pluie de
  traînées claires, plus dense là où l'eau est plus dense.
- **De près** : les gouttes étaient des capsules grises mates semées d'éclats. On voit maintenant la fenêtre à travers
  elles, avec un bord plus sombre, comme des gouttes de verre filées.
- **Fontaine à vasques** : le rideau se lit comme de l'eau qui tombe. Torricelli et Grand splash ne changent presque pas.

**Essais écartés.** Une portée de 10 cm pour le rayon dévié, comme celle des jets (3 cm) : la goutte ne voyait que le mur
juste derrière elle, assombri par le bord, et la gerbe devenait une traînée de traits bruns. Une moyenne prise sur le
fond juste derrière la goutte : même défaut. Une lentille sans le filé : des barres claires, trop pleines.

**Vérifications.** Aucune erreur WebGPU sur rupture de barrage (normale, gros plan, `?jets=0`), Grand splash, Fontaine
à vasques et Torricelli. Coût du rendu (`realism-bench`, ms par image, trois passages en alternance) :

| Cas | Avant | Après |
| --- | --- | --- |
| `rupture-barrage@0.7` | 1,48 ; 0,56 ; 0,52 | 1,83 ; 0,57 ; 0,63 |
| `jets-torricelli@2` | 0,65 ; 0,33 ; 0,33 | 0,68 ; 0,69 ; 0,31 |
| Gros plan de la gerbe | 0,54 ; 1,21 ; 1,31 | 0,80 ; 1,56 ; 0,60 |

Le bruit, de 0,3 à 1,8 ms, couvre tout écart. Un test vérifie maintenant que les groupes de liaison des gouttes sont
exactement ceux que leurs shaders atteignent ; l'outil qui suit les appels ignore désormais les commentaires (un mot de
commentaire comptait comme une lecture). `npm run verify` : 130 fichiers, 963 tests, build.

## Les becs de Torricelli et le haut des filets (16 décembre, suite)

**Un bec par émetteur.** Une scène peut maintenant déclarer des tubes chromés, `world.pipes` : présentation seulement,
validés par le codec (quatre au plus, vecteurs unitaires). Le moteur les dessine avant les buses du
menu Forces, qui ne les effacent plus ; les deux listes partagent les quatre emplacements du rendu. Un tube peut avoir
son propre rayon et une collerette plus petite, ou aucune. À Torricelli, chaque bec est un bras de 1 cm de rayon qui
sort de la vitre du fond, la largeur du filet (0,5 L/s à 1,8 m/s : 9,4 mm de rayon). L'eau tombe par-dessous son bout.

**Le filet commençait un pas de temps plus bas.** Les particules versées n'apparaissaient pas au bec (23,1 cm) mais vers
21,6 cm. Les becs ont d'abord été dessinés à cet endroit ; le solveur est corrigé depuis (section suivante) et ils sont
revenus autour de leur émetteur.

**Le haut des filets n'était pas dessiné.** Près de la buse, le filet est lent, donc serré : son cœur atteint la moitié
de la densité de repos. C'est trop pour une goutte (`detachedDrop` s'arrête à 0,45) et trop peu pour la surface tracée
(0,5) : il manquait, ou paraissait par tronçons. Une particule qui avance le long d'un filet de buse (plus de 0,3 m/s,
à moins de deux mailles de sa trajectoire) rejoint maintenant sa surface lisse jusqu'à 0,62 de densité
(`streamParticle`). L'eau calme au pied du filet reste au bassin.

![Jets de Torricelli à 8 s : avant à gauche, après à droite](../revue/2026-12-16/r19-becs-torricelli.jpg)
![Les deux becs vus d'en haut à gauche, à 8 s](../revue/2026-12-16/r19-becs-gros-plan.jpg)
![Fontaine de Colladon à 3 s : avant à gauche, après à droite](../revue/2026-12-16/r19-filet-colladon.jpg)

- **Torricelli** : deux bras chromés en haut du réservoir, le filet part de dessous. Dans la vue par défaut, ils sont en
  partie sous le bandeau du haut.
- **Fontaine de Colladon** : le jet était coupé en deux morceaux d'aspect différent ; c'est une seule tige de verre
  depuis la buse.
- **Fontaines croisées, Fontaine à vasques, canard, L'aquarium qui déborde** : pas de changement visible, sauf un peu plus
  de verre au point de rencontre des fontaines croisées.

**Vérifications.** Aucune erreur WebGPU sur ces six scènes. `npm run verify` : 130 fichiers, 964 tests, build.

## Le filet part de la buse (16 décembre, suite)

**Le défaut.** Le solveur versait au début du pas : il répartissait l'eau nouvelle sur un pas de vol devant la buse, puis
la déplaçait pendant tout ce pas avec le reste. On la voyait donc toujours un pas de vol trop loin : 1,5 cm à 1,8 m/s en
Standard (1/120 s), 3 cm en Haute et en Ultra (1/60 s). C'était vrai de tous les robinets et de toutes les buses.

**La correction.** `encodeBatch` (`ApicSim3d.ts`) verse maintenant à la fin du pas, une fois le reste déplacé. J'avais
d'abord écrit que cela changerait la physique de chaque versement : **c'était faux**. La suite des opérations est la
même ; seul change le moment où l'on regarde. Preuve sur le bac au repos, buse de 0,3 L/s à 1,2 m/s, GTX 1070 : quand le
versement commence un pas plus tôt, les 66 375 particules communes aux deux versions sont identiques au bit près.
L'eau la plus proche de la buse passe de 11,8 à 0,37 mm.

**Au rendu.**

- Les becs de Torricelli sont de nouveau autour de leur émetteur, à la même place dans toutes les qualités.
  `ScenePipe.emitterId` et le calcul du décalage (`drawnNozzles`) sont retirés.
- Le filé d'une particule était centré sur elle : celui d'une particule qui vient de sortir dépassait en amont de la
  buse et faisait des perles au-dessus des becs. Il est raccourci à ce que la particule a parcouru depuis la buse
  (`streamParticleOut`, `11-jets.wgsl`).

![En ligne à gauche, corrigé à droite : canard, Colladon, vasques, deux vues de Torricelli](../revue/2026-12-16/r19-versements.jpg)

**Vérifications** (GTX 1070).

- Aucune erreur WebGPU sur canard, Colladon, Fontaines croisées, vasques, débordement et Torricelli en Standard, ni sur
  canard et Torricelli en Haute, en Ultra et avec `?jets=0`. Dans ces deux derniers cas, l'image n'a pas été jugée.
- Contrôles du solveur (`apicCheck`, 65 k) réussis : `rewind`, `forces-rewind`, `calm-rewind`, `pump`, `jets`,
  `fountain`, `fontaines-croisees` et `pour`. Ce dernier échouait déjà avant : il attendait 0 dans un canal qui vaut 1
  depuis R6 (15 décembre). Sa valeur attendue est corrigée (`materialCheck.ts`).
- `forces-equivalence` n'a pas été lancé : il compare à une version archivée qu'il faut lui fournir.
- Cadence, trois passages de chaque en alternance, GPU libre (images par seconde) :

  | Cas | En ligne | Corrigé |
  | --- | --- | --- |
  | Torricelli, Standard | 60 ; 60 ; 60 | 59,1 ; 60 ; 60 |
  | Canard, Standard | 60 ; 60 ; 60 | 59,2 ; 60 ; 60 |
  | Torricelli, Haute | 17,7 ; 19,1 ; 20,6 | 19 ; 18,8 ; 18,9 |

  Une première mesure donnait 19,5 contre 60 : un autre projet occupait le GPU.
- `npm run verify` : 130 fichiers, 964 tests, build.

## Ce qui reste

- **Le jugement de l'utilisateur sur les gouttes**, en mouvement : la gerbe change d'aspect une deuxième fois.
- **La preuve chiffrée de la fiche n'est pas faite** : 80 % des gouttes doivent se voir à leur place. Elle attend le banc
  de R15.
- **Torricelli en Haute tourne à la moitié du temps réel** (19 i/s), avant comme après cette correction.
- En ligne : tout jusqu'aux becs de Torricelli (`ca61624b`). La correction des versements n'est pas publiée.
- `jets-torricelli.json` est un ancien export que rien ne lit. Il garde trois becs, à 0,6 m/s.
