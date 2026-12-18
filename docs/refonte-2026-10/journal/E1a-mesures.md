# E1a : mesurer l'aquarium qui déborde avant de le modifier (17 décembre 2026)

Fiche : [E1a dans la feuille de route des environnements](../roadmap-environnements-2026-12.md#e1a--mesurer-avant-de-modifier),
part de Claude. Base `d31c93c4`, branche `fix/water-realism`. Banc de R15 (`--exact`), GTX 1070, Vulkan, Standard,
scène `debordement`, sans calme. Non mesuré sur le M4. La part de Neon (coût par noyau de `calme`, `grand-splash` et
`debordement`, réserve émise, rapport temps simulé / temps réel) reste à faire.

## Ce que le banc sait faire

```sh
node scripts/realism-bench.mjs --preset=environments --shots --out=<dossier>
node scripts/realism-bench.mjs --preset=environments --only=A2-impact+3,A0-repos --repeat=3 --out=<dossier>
```

- **Jeu de cas `environments`**, à côté de `reference`. Chaque cas fixe la scène, l'instant, la caméra et les gestes en
  mètres et en secondes simulées. Les gestes s'appliquent au début de leur quantum. `--exact` est imposé dès qu'un cas
  a des gestes ou des vues, et la graine des embruns suit le tick (R15).
- **Gestes** : `stopTaps` ferme les robinets de la scène, `addBody` lâche un galet (sphère de granite de 3,5 cm, 2 700 kg/m³),
  `impulse` donne une poussée verticale.
- **Deux caméras par cas.** `general` est la vue en trois quarts de la scène. `gros-plan` montre le bord, la face avant
  et le pied du verre (cible [0,04 ; 0,06 ; 0,09], 30 cm, lacet 0,45, tangage 0,35). Les images s'appellent
  `<cas>--<mode>--<vue>.png`. Chaque image est prise après seize images de TAA à l'arrêt.
- **Masque `verre`** : il suit les boîtes de verre de la scène (`world.glassColliderIds`), plus seulement le bac
  extérieur. Dans `debordement`, le bac extérieur est le domaine de calcul, pas l'aquarium.
- **Bilan de l'eau (`spill`)**, au tick atteint, depuis `sim.snapshot()` (20 flottants par particule, position en
  mètres, volume dx³/8). Chaque particule entre dans une seule classe :
  - `interieur` : dans l'ouverture, sous le bord ;
  - `surplomb` : au-dessus de l'emprise de l'aquarium, plus haut que le bord ;
  - `paroi` : dans l'épaisseur d'une vitre, sous le bord. Une valeur non nulle signale une fuite ;
  - `exterieur` : hors de l'emprise. `table` en est la part à moins de deux mailles du plateau.

  `faces` indique au-delà de quelle face (`x-`, `x+`, `z-`, `z+`) l'eau extérieure se trouve le plus loin.
  `tick` donne l'instant réellement atteint.
- **`solverMsPerFrame`**, à côté de `renderMsPerFrame` : le temps GPU des noyaux du solveur par quantum.

## Cas et résultats

> **Correctif du 17 décembre** ([E1b](E1b-pilote.md)) : contre une vitre, le moteur traitait le galet comme un cube de
> 1,8 rayon. Le galet des cas A2 et A3 finissait près du centre du bac, en (4,5 ; 0,9 cm) au lieu de (5,0 ; 2,0 cm). A3
> n'était donc pas un coin. Les volumes ci-dessous valent pour ces positions et pour le moteur d'avant la correction.

L'aquarium a une ouverture de 21,6 × 14,4 cm, un bord à 10,82 cm et 9,9 cm d'eau (3 067 mL). La maille fait 7,2 mm.
Le galet est lâché à 1 s, au repos, à 15 cm de haut. Les volumes sont en mL.

| Cas | Intérieur | Surplomb | Paroi | Extérieur | dont table |
| --- | --- | --- | --- | --- | --- |
| A0 · repos, robinet fermé, 60 s | 3 067 | 0 | 0 | 0 | 0 |
| A1 · impulsion de 0,4 m/s au centre, 3 s | 3 067 | 0 | 0 | 0 | 0 |
| A2 · avant le lâcher (0,9 s) | 3 067 | 0 | 0 | 0 | 0 |
| A2 · galet en (5,0 ; 2,0 cm), +0,15 s | 2 970 | 97 | 0 | 0 | 0 |
| A2 · +0,5 s | 2 974 | 68 | 0 | 25 | 4 |
| A2 · +1 s | 2 984 | 17 | 0 | 66 | 50 |
| A2 · +3 s | 2 973 | 18 | 0 | 76 | 72 |
| A2 · +8 s | 2 950 | 12 | 0 | 106 | 100 |
| A3 · coin droit (5,8 ; 2,2 cm), +3 s | 2 976 | 16 | 0 | 76 | 71 |
| A3 · coin gauche (−5,8 ; 2,2 cm), +3 s | 2 976 | 18 | 0 | 73 | 67 |
| A4 · robinet de la scène, 10 s | 3 173 | 79 | 0 | 1 345 | 777 |
| A4 · même, 40 s | 3 173 | 11 | 0 | 1 412 | 1 121 |

**Sortie E1 côté banc.**

- **A0 et A1 restent secs.** La vague d'A1 monte puis retombe dans le bac.
- **A2 est reproductible.** Trois passages d'A2 +3 s donnent le même nombre de particules dans chaque classe, à la
  particule près, et le même nombre d'écume (8). Trois passages d'A0 sont aussi identiques.
- **Aucune vitre n'est traversée.** `paroi` vaut 0 dans tous les cas.
- **Le total se conserve.** A4 contient 4 597 mL à 10 s et 4 596 mL à 40 s. Comme le robinet a vidé sa réserve
  d'environ 1,5 L avant 10 s, l'eau n'augmente pas sans apport.

**Faces de sortie.**

- A2 +8 s (galet à droite, x > 0) : x+ 961 particules, z− 584, z+ 570, x− 156. L'eau sort surtout du côté du galet,
  mais aussi beaucoup par les deux grandes faces.
- A3 est presque symétrique en miroir : à droite, x+ 690 et x− 68 ; à gauche, x− 600 et x+ 84. Les totaux diffèrent de
  4 %.

**Coût.** Le rendu prend 4 à 7 ms par image. Le solveur prend 8,4 ms par quantum au repos, 12,4 ms après l'impact, et
14 à 16 ms dans A4 avec l'eau sur le plateau. Ces temps sont seulement indicatifs. Sur trois passages identiques d'A0,
le solveur a varié de 8,5 à 20,6 ms, ce qui montre que le GPU n'était pas libre. Le coût par noyau et la comparaison
sur M4 reviennent à Neon (`liquid-pace --gpu-idle`).

## Constats pour E1b

- **Le galet ne tombe que de 1,6 cm au-dessus de l'eau.** Le domaine est fermé à 21,6 cm. Lâché à 16 ou 17 cm, le
  galet reste collé au plafond, car l'enveloppe de sa forme touche la limite haute. Le pilote doit laisser de l'air
  au-dessus, comme la fiche le prévoit.
- **Les coins sont étroits.** Près d'un coin, l'ajout d'un objet est refusé à moins de 1,8 rayon d'une boîte fixe. Le
  galet des cas A3 est donc posé à 5,8 cm du centre et non plus près de la vitre.
- **L'eau continue de sortir entre +3 s et +8 s** (76 puis 106 mL), alors que l'impact a eu lieu à +0,15 s. Le niveau
  du bac est 9 mm sous le bord et le ressac suffit à le franchir. Il faudra en tenir compte pour la marge du pilote.
- **Après le robinet, 11 mL restent au-dessus du bord**, sur le haut des vitres. C'est le contact de l'eau avec le
  sommet d'une vitre d'une maille d'épaisseur. À surveiller quand l'eau sera transférée à la table (E2).

## Ce que montrent les images

[Gros plan, +0,5 s](../revue/2026-12-17/E1a-A2-impact-0.5--gros-plan.jpg) ·
[gros plan, +8 s](../revue/2026-12-17/E1a-A2-impact-8--gros-plan.jpg) ·
[vue générale, A4 à 40 s](../revue/2026-12-17/E1a-A4-repos--general.jpg)

- **À +0,5 s, les gouttes volantes sont dessinées comme de longs traits verticaux** au-dessus du bord droit, en arc.
  C'est le travail de R19 (gouttes de présentation).
- **À +8 s, quelques éclats sombres flottent dans l'eau**, autour du galet. L'eau sortie forme une lame mince au pied
  de la vitre droite, pas encore une flaque. C'est l'objet d'E2.
- **Dans A4, le bas des rebords du plateau est taché sur leur face extérieure.** Ce mouillage est probablement dessiné
  du mauvais côté de la boîte, comme la fiche le craint pour `13-wetness.wgsl`. À vérifier avant E3.

## Pause et historique (A4, A5), même jour

Le bilan donne aussi une empreinte des positions de toutes les particules (`hash`, FNV-1a sur leurs bits) et la liste
des corps. Même empreinte veut dire même eau, au bit près. Deux gestes s'ajoutent au banc :

- `hold` dessine des images sans quantum, comme une pause ;
- `rewind` appelle le retour arrière du moteur. Les gestes marqués `branch: 1` deviennent alors dus à partir du tick
  restauré, et la mesure attend qu'ils aient tous eu lieu.

| Cas | Comparé à | Résultat |
| --- | --- | --- |
| A4-pause : 600 images sans quantum à 20 s, mesure à 40 s | A4-repos | même empreinte (`f4d61b4e`) |
| A5-retour : galet à 1 s, retour de 3,05 s à 4 s, mesure à 0,95 s | A5-avant, sans galet | même empreinte, aucun corps, table sèche |
| A5-rejeu : même retour, puis lecture jusqu'à 4 s | A2-impact+3 | même empreinte (`98cc7787`), un seul galet |
| A5-autre : même retour, galet à gauche lâché pendant la pause à 0,95 s | A5-gauche, lâché d'emblée à 0,95 s | même empreinte (`78c996fb`), un seul galet |

La pause ne fait pas dériver l'eau. Le retour arrière rend une table sèche. Le rejeu redonne l'impact au bit près. Un
autre geste ne laisse rien de la branche abandonnée.

**Le modèle du produit est celui d'un magnétoscope.** Après un retour, la lecture rejoue les gestes enregistrés. Un
nouveau geste coupe le futur enregistré à partir de son tick. Un premier essai d'A5 lâchait le second galet à 1 s, au
tick même du galet enregistré : la lecture avait déjà rejoué l'ancien, et les deux galets coexistaient. C'est la
sémantique voulue du journal, pas une fuite de branche. Un visiteur qui veut un autre geste le fait avant le tick de
l'ancien. Le cas A5-autre le lâche donc pendant la pause.

## Franchissements (E1b, point 5), même jour

`--flux` (ou `flux: true` dans un cas) lit les particules à chaque quantum. Il teste le segment parcouru contre les plans
verticaux des côtés de l'emprise. Une particule qui entre ou sort compte une fois, sur le côté dont elle rencontre le plan
en premier, x avant z en cas d'égalité. Monter au-dessus du bord ne compte pas. Deux compteurs signalent les cas
suspects :

- `underRim` : le plan est rencontré sous le bord. Cela arrive aussi quand une goutte passe l'arête et tombe dans le
  même quantum ;
- `throughWall` : les deux bouts du segment sont sous le bord, donc la particule a traversé une vitre.

Le retour arrière remet le décompte à zéro. Le banc devient plus lent, car il lit 5 Mo par quantum.

Particules (une particule vaut 46,7 µL) :

| Cas | Sorties x− / x+ / z− / z+ | Entrées | Sorties − entrées | Eau dehors au bilan | `underRim` | `throughWall` |
| --- | --- | --- | --- | --- | --- | --- |
| A2-impact+3 | 102 / 808 / 382 / 461 | 127 | 1 626 | 1 626 | 39 | 0 |
| A3-coin-droit | 97 / 816 / 367 / 465 | 115 | 1 630 | 1 630 | 42 | — |
| A4-versement, 10 s | 5 722 / 5 367 / 7 974 / 9 777 | 17 | 28 823 | 28 823 | 655 | 0 |
| A5-autre, depuis le retour | 710 / 103 / 372 / 447 | 132 | 1 499 | 1 500 | 36 | — |

- **Le décompte est juste.** Sorties moins entrées redonnent l'eau dehors au bilan, à la particule près. Dans A5-autre,
  une particule n'est pas comptée : soit elle a coupé un coin sans rencontrer un côté de l'emprise, soit elle est
  sortie dans le quantum qui suit le retour, qui n'est pas suivi.
- **Aucune particule ne traverse une vitre.** `throughWall` vaut 0.
- **Les passages sous le bord sont des gouttes qui passent l'arête.** Les 39 à 655 `underRim` passent l'arête en
  tombant pendant le même quantum. Le décompte n'a pas d'effet sur la simulation : l'empreinte d'A2-impact+3 reste
  `98cc7787`.
- **Le galet décentré à droite fait sortir l'eau surtout par x+ (46 %),** mais aussi par les deux grandes faces z
  (48 %). Lâché à gauche, la sortie passe par x−, symétriquement.
- **L'eau qui sort revient peu** : 7 % rentrent dans le bac après le galet, presque rien sous le robinet.

## Reste à faire

- **Part de Neon.** Mesurer `calme`, `grand-splash` et `debordement` par noyau et sur le M4, puis construire le pilote
  `aquarium-table`. Le pilote doit laisser de l'air au-dessus de l'eau pour le galet.
- **Part de Claude dans E1b, après le pilote.** Le galet saisissable, la commande « Lâcher le galet », et la lisibilité
  du débordement en portrait.
