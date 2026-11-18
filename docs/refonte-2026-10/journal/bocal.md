# Bocal rond : une boule de verre à moitié pleine (18 novembre 2026)

Demande de l'utilisateur le 17 novembre, devant le projet libre « Globes » (W. Waltz, licence MIT, lu sur
https://github.com/jeantimex/water-ball) : « essaie d'apprendre quelque chose de ce projet open source et de proposer
une boule aussi », puis « Oui, lance-le » sur la proposition, **verre sphérique compris** : la règle « aucune nouvelle
couche visuelle avant le verdict d'O1 » est levée par l'utilisateur pour ce cas. Branche `claude/bocal-rond`. Aucun code
de Globes n'est repris.

## Ce que Globes apprend

- **Pencher sans tourner la grille** : la boule ne tourne jamais dans le repère du calcul ; une sphère étant la même
  dans toutes les directions, la pencher revient à pencher la pesanteur. Repris ici.
- **Lisser la surface après une éclaboussure** (déplacement des particules le long de la surface, d'après Lind et al.
  2012, cité par leur document) : piste pour nos scènes calmes. Non fait.
- **Entretenir une vague comme une balançoire** plutôt qu'à période fixe : piste pour la machine à vagues. Non fait.
- **Le ménisque est dessiné, pas simulé.** Non fait.
- Leur règle de temps réel (allonger le pas quand l'image ralentit) ne nous convient pas : notre pas fixe porte le
  retour arrière et le rejeu à l'identique.
- Échelle : 3,8 millions de particules sur RTX 4090 chez eux, 65 536 sur M4 ici. Notre bocal fait 31 mailles de large.

## Ce qui est fait

- **Scène** `bocal-rond`, 35ᵉ expérience : `world.tankShape: 'sphere'` désigne la sphère inscrite dans les bornes
  (cubiques) du bac, fermée. Rayon intérieur 9 cm, moitié pleine, verre de 3 mm : conditions choisies, pas des mesures.
- **Solveur** : la paroi sphérique est un obstacle fixe de plus (`fixedGeometry`), avec une distance et une normale
  radiales ; elle réutilise telles quelles les mailles coupées, les images fantômes et les contacts des boîtes de la
  fontaine. Le volume d'eau de départ est une calotte sphérique, exacte : le palier de particules est tenu (65 562).
  Refusés : bornes non cubiques, eau qui n'est pas un remplissage à niveau, boîte fixe, buse ou bonde dans le bocal.
- **Rendu** : le bac est tracé comme une coque de verre sphérique mince (réfraction à l'entrée et à la sortie, reflet de
  Fresnel, réflexion totale vue de dessous), l'ombre de contact sur la table est celle d'une sphère (forme close). Près
  du verre, le champ de densité est lu deux voxels à l'intérieur : sans cela l'eau se décollait de la paroi courbe.
- **Geste** : tirer le bocal de côté le penche (jusqu'à 45°) ; relâché, il revient droit en un tiers de seconde. C'est
  la pesanteur qui penche dans le repère du bocal, par la commande de « Gravité libre » du menu Forces. Les trois
  nombres du geste sont un ressenti, pas de la physique.

## Mesures (M4, Chromium, 65 k, banc `scenario=bowl`)

| Critère | Résultat |
| --- | --- |
| Particules hors du verre, perdues ou non finies | aucune (la plus lointaine à 89,994 mm du centre, verre à 90 mm) |
| Centre de masse au repos | 56,26 mm ; théorie d'une demi-boule (3R/8 sous la surface) : 56,25 mm |
| Niveau après ballottement | centre de masse 1,1 mm plus bas (0,19 maille) : l'eau se tasse un peu contre le verre |
| Période de ballottement | **0,481 s**, neuf oscillations lues, soit ω²R/g = 1,566 |
| Déterminisme | deux exécutions identiques ; retour arrière de 2 s rejoué à l'identique |

- **Référence** : McIver, *Sloshing frequencies for cylindrical and spherical containers filled to an arbitrary depth*,
  J. Fluid Mech. 201, 1989, https://doi.org/10.1017/S0022112089000923 (titre et résumé vérifiés le 18 novembre). Ses
  tables n'ont **pas** été ouvertes (PDF illisible par les outils de la session) : la valeur de 1,56 dont je me souviens
  pour la sphère à moitié pleine n'est donc pas vérifiée à la source, et n'est citée nulle part dans l'app. Le texte de
  l'expérience ne donne aucun nombre.
- **Tests verts** : `tests/nextBocal.test.ts` (géométrie, calotte, mailles coupées, refus, geste, lecture de période).

## Limites connues

- **Tassement** : la correction de densité est coupée à moins de deux mailles d'un obstacle fixe, soit une part
  notable d'un bocal de 16 mailles de rayon. 1,1 mm de niveau perdu après douze secondes de ballottement ; non suivi
  sur une longue durée.
- **Effets coupés dans le bocal** : embruns, mousse, bulles, rides et caustiques ne connaissent que le bac carré ; ils
  traversaient le verre. Le bocal n'a donc ni éclaboussures dessinées ni caustiques sur la table.
- **Geste** : l'image du bocal ne tourne pas (une sphère n'a pas d'orientation visible) et son centre ne se déplace
  pas : il manque l'élan du pivot qu'a Globes. Remuer l'eau du doigt est retiré (le bocal est fermé). La bulle d'aide
  de la première visite parle encore de « glisser dans l'eau ».
- **Qualité** : qualifié à 65 k seulement ; l'expérience est tenue à la qualité normale (`play/quality.ts`).
- **Objets** : aucun objet n'est proposé dans le bocal ; leur contact avec la paroi courbe est écrit mais non essayé.
- **Cadence** (18 novembre, GPU libre, `e8b15f3`) : **31,8 i/s au repos** (89 % du temps réel), **15,3 i/s quand on
  le penche** (52 % du temps réel ; 15,4 à DPR 2 : c'est le calcul, pas l'image). C'est la scène la plus lente de l'app
  sous le geste. Temps du solveur par pas, au repos puis penché : 4,5 puis 8,5 ms, dont `g2p` 1,8 puis 3,6,
  `p2gTiled` 0,5 puis 1,0, `fixedGhostP2g` 0,4 puis 1,0, `levelSet` 0,3 puis 0,7. Le chemin des obstacles fixes
  (images fantômes par particule, vitesses réfléchies relues à chaque nœud du gabarit) pèse d'autant plus que l'eau
  est contre le verre, et penchée elle l'est presque toute. Essayé sans effet : envoyer le geste droit au moteur au
  lieu de passer par le menu Forces (15,7 i/s). Piste non faite : calculer les vitesses fantômes une fois par pas sur
  la grille plutôt que par particule ; elle servirait aussi la fontaine à vasques.
- **Non fait** : Safari, Firefox, téléphone réel. **Acceptation visuelle** : à l'utilisateur.
