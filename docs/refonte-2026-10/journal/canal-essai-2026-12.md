# Le canal d'essai (`canal-essai`, 49ᵉ expérience), 30 décembre 2026

Branche `feat/canal-essai`, acceptée, fusionnée et en ligne le 30 décembre. Lot 8 du 27 décembre : « une vague frappe un cylindre couché ». Le sujet vient du « Impact flume »
de [three-waterworks](https://github.com/voyager-so/three-waterworks) ; rien de son code n'est repris.

## Le jeu

Un canal étroit de 1,20 m, un barreau orange couché en travers, juste au-dessus de l'eau. À l'ouverture, le batteur pousse une fois et la
vague se jette sur le barreau. Une étiquette au-dessus du canal donne la poussée de l'eau sur le barreau : la valeur du moment, le pic de la
vague, la courbe des quatre dernières secondes. Menu Forces : trois courses. Le batteur revient tout seul contre la paroi.
Les graduations de la vitre donnent la hauteur de la gerbe.

- `content/scenes/flumeScene.ts` : 14 cm d'eau, barreau de 10 cm de diamètre dont le bas est à 1 cm de l'eau.
- Le barreau est une roche (`world.rock`), un bloc arrondi autant qu'il est épais : ni forme nouvelle dans le solveur, ni dans l'image.
- `rock.painted` : couleur unie et anneau blanc au lieu de la pierre (`shadeBar`, `16-rock.wgsl`), compilé dans cette scène seulement.
- `rock.gauge` : la poussée est mesurée (`apic/RockPush.ts`, `rockPush.wgsl`).

## La jauge

Chaque maille d'eau voisine appuie sur la part fermée de ses faces. Entre ses deux faces d'un même axe, la poussée vaut
p × (ouverture basse − ouverture haute) × dx², avec les ouvertures dont se sert le solveur : c'est la force que le calcul exerce, pas une
estimation à côté. La moyenne des sous-pas d'un quantum va dans un anneau de 512 valeurs, lu dix fois par seconde. La jauge n'agit sur
rien, et le retour arrière la vide puis la remplit à nouveau.

Vérification : barreau à demi noyé dans l'eau calme, poussée vers le haut comparée à Archimède, au niveau d'eau que donne la pression
du solveur.

| Qualité | Mesuré | Attendu |
|---|---|---|
| Standard | 5,09 N | 5,00 N |
| Haute | 4,69 N | 4,72 N |

## Les trois vagues

| Course (en 0,5 s) | Pic, Standard | Pic, Haute | Eau au-dessus du barreau, Standard | Gerbe, Standard |
|---|---|---|---|---|
| 16 cm | 2,2 N | 2,4 N | 18 mL | 25 cm |
| 23 cm | 5,8 N | 6,6 N | 432 mL | 34 cm |
| 30 cm | 10,3 N | 9,2 N | 689 mL | 31 cm |

La gerbe est comptée depuis le fond du canal, à la vingtième particule la plus haute. La vague forte passe plus d'eau mais ne monte pas plus haut que la moyenne :
elle se couche sur le barreau. Aucune goutte perdue, aucune dans le barreau, la même vague rejouée au bit près.

Ordre de grandeur : Sarpkaya (1978) donne au premier contact ½ ρ C D L U² avec C = 3,2, soit 10 N ici pour une eau à 0,73 m/s. La vitesse
de l'eau au contact n'a pas été mesurée ; la formule vaut pour un choc instantané, que des mailles de plus d'un centimètre et une moyenne
sur 1/60 s adoucissent.

## Ce qui a changé ailleurs

- Course du batteur : 30 cm au plus au lieu de 6, plaque à 1,6 m/s au plus (`LIQUID_LIMITS.waveMaker`).
- `holdSeconds` dans un coup de batteur : la plaque revient d'elle-même. Sans lui, rien ne change.
- Une ouverture peut être un coup de batteur (`kind: 'piston'`, `play/openings.ts`), et la première image le prévoit. Le solveur aussi
  (`strokeSoon`, `pipelineVariants.ts`) : ses programmes à batteur, six de plus, sont prêts avant le coup au lieu d'arriver parfois en retard.
- L'eau n'est plus dessinée derrière la plaque du batteur, où une lame fripée d'un centimètre dépassait (`wet`, `05-field.wgsl`) ; vaut pour
  toutes les scènes à batteur.

## Essais écartés

| Essai | Résultat |
|---|---|
| Batteur régulier, à la résonance ou espacé | 2 à 4 N, gerbe sous 21 cm |
| Colonne d'eau lâchée | 6,5 N et 44 cm de gerbe, mais une seule fois : rien à rejouer sans recommencer |
| 11 cm d'eau | La vague forte se brise en chemin ; sa crête s'écrase dans quelques mailles (175 particules dans une, 8 au repos) |

## Reste

- En Haute, la crête qui se brise écrase quelques mailles, puis chaque choc de la vague contre un bout du canal en écrase d'autres : un ou deux
  dixièmes de seconde à chaque fois, jamais au même endroit plus longtemps, jusqu'à 161 particules dans une maille (8 au repos). En
  Standard, 52 au plus.
- Pas mesuré sur le M4 ni dans Safari.

Contrôle : `node scripts/flume-check.mjs --base=…` (`--only=archimedes,waves,rewind`, `--tier=high`).

## La plage au bout (30 décembre, branche `feat/canal-plage-ile`)

Une vague renvoyée par le mur du fond allait et venait des dizaines de secondes, et le coup suivant partait d'une eau agitée. Le canal
finit maintenant sur une pente de sable, comme un vrai canal d'essai : 1,70 m au lieu de 1,20, le pied à 15 cm derrière le barreau,
17 degrés (`FLUME_SLOPE`). C'est un second bloc de la même roche ; la jauge ne lit que le premier (`gaugedCells`), l'image les distingue
par la place dans le canal (`PAINTED_TO`, `shadeSlope`). La vague y déferle, l'écume et le sable mouillé y restent.

Le retour du batteur envoyait lui-même une vague : il prend 5 s au lieu de 3, dans ce canal seulement (`returnSeconds` d'un coup).

Houle restante de 7 à 12 s après le coup, écart quadratique moyen de la surface entre le batteur et le barreau, Standard, sans la mise au
calme automatique (l'agitation d'une eau presque plate se lit déjà à 3 ou 4 mm) :

| Fond | Vague forte | Petite vague |
|---|---|---|
| Mur | 17 mm | 15 mm |
| Pente de 22°, canal de 1,50 m | 15 mm | 10 mm |
| Pente de 17°, canal de 1,70 m | 14 mm | 6 mm |
| La même, retour en 5 s (gardé) | 9 mm | 6 mm |
| Pente de 12°, canal de 1,80 m, retour en 5 s | 9 mm | 5 mm |

Le barreau reçoit la même vague : 2,1, 5,8 et 10,1 N (2,2, 5,8 et 10,3 avec le mur). À nombre de particules égal, les mailles passent de
12,3 à 13,3 mm. Le coup suivant attend 7 s, le temps que le batteur rentre.

Coût (GTX 1070, 30 décembre, `compare-builds`) : image du canal 11,9 ms avant et après, « L'île » 17,1 puis 17,0 ms. Première visite,
mesurée une seule fois : 13,1 puis 14,1 s pour le canal, 9,9 puis 10,7 s pour « L'île ». Non mesuré sur le M4.

## Fausses ombres sur le côté de la pente (30 décembre, branche `fix/pente-canal`)

Vu par l'utilisateur : des bandes sombres sur le flanc brun de la pente. Ce n'étaient pas des ombres. Ce flanc est plaqué contre la
vitre ; demander à cet endroit précis « y a-t-il de l'eau ? » donnait oui ou non par tranches de hauteur, et le oui le dessinait en
sable mouillé, donc plus foncé. Rien ne se glisse entre un solide et sa vitre : ce côté est désormais toujours sec (`cut`, `pressed` dans
`shadeObstacle`, `cut` dans `shadeRock`). Le même défaut touchait la plage, la crique, le bout du barreau et les cloisons des vases,
du siphon et du moulin. Au pied de la vitre, `paneNormal` évite de prendre la normale du fond (petits tirets clairs).
