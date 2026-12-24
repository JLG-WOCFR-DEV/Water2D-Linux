# Densité neutre, étapes E0 et E1 (24 décembre 2026)

Suite du [plan](../plan-densite-neutre-2026-12.md). Branche `feat/densite-neutre`, base `6bdae881`. GTX 1070, 65 536
particules sauf mention. **Bilan : l'hypothèse d'E1 est réfutée, le plan s'arrête à sa règle d'arrêt, et les deux mesures
faites ensuite ne désignent pas de cause unique.** Produit inchangé.
Rien n'est mesuré sur le M4, la RTX 4080 ou un téléphone.

## E0 · Le bilan d'énergie

`EnergyLedger` (`src/next/dev/energyLedger.ts`, option `ledger=1` de `scenario=energy`) lit les particules après chaque
passe de chaque sous-pas, dans l'ordre réel, bocal compris. Il sépare ce que donne la correction de densité (S4) et ce que
donne l'avance. La somme retrouve la variation lue sur les particules à moins de 0,001 mJ près. Il remplace `stageCapture` pour
ce bilan : dans le bocal, où S4 passe avant l'avance, `stageCapture` copie toujours ses deux états au même endroit.

Ajoutés aussi : `scene=product-base` et contrôle par fenêtres de deux secondes dans `energy`, `scenario=crowd`, options
`bowlDamping`, `sloshDamping`, `slowViscosity`, `advection`, `affine`. Retiré : le bloc de pression inséré par erreur avant la
viscosité.

**Produit identique au bit près**, avant et après, sur huit cas : bac, `fontaine-vasques`, `bocal-rond`, `vinaigrette`,
`eureka`, `plage`, `aquarium-table`, et Haute. `oxlint`, `tsc`, 1 048 tests et construction passent.

Non faits, l'arrêt en E1 les rendant inutiles : témoins de `decay` sur quatre graines, bocal à 40°, `aquarium-table` avec et
sans freins.

## E1 · D'où vient le tassement

### Tassement (`compaction`, poussées de 0,9 m/s, `livelyFlip=1&surfaceDensity=1` en Standard)

| Avance des particules | Pression à 3 s⁻¹, Standard | Pression à 3 s⁻¹, Haute | S4 coupée, Standard |
| --- | --- | --- | --- |
| `blend` (aujourd'hui) | 4,88 % | 4,62 % | 35,30 % |
| `grid` | 4,41 % | | |
| `grid_rk2` | 4,40 % | 3,70 % | 34,96 % |
| `grid_rk2`, affine centré | 4,48 % | | |

Il fallait 2 % au plus. Le témoin retrouve les 4,85 % et 35,30 % de N2.

### Bocal penché de 10°, sans `BOWL_DAMPING`

Travail en mJ par seconde, secondes 2 à 4. L'eau contient alors environ 3 mJ d'énergie cinétique.

| Réglage | S4 | Avance | Vitesse | Net | Balancement, fenêtres 0–2 s et 2–4 s |
| --- | --- | --- | --- | --- | --- |
| `blend` | +8,0 | −8,2 | +1,4 | +1,2 | 2,0 → 3,3 mm |
| `grid` | +7,2 | −7,1 | +1,3 | +1,3 | 2,2 → 3,4 mm |
| `grid_rk2` | +2,7 | −1,9 | +2,1 | +2,9 | 2,3 → 3,8 mm |
| `grid_rk2`, FLIP nul | +2,9 | −2,6 | +1,5 | +1,7 | 2,1 → 3,5 mm |
| `grid_rk2`, sans confinement de vorticité | +2,8 | −1,7 | +2,0 | +3,1 | 2,2 → 3,7 mm |
| `grid_rk2`, pression bien plus précise | +2,7 | −1,6 | +1,9 | +3,1 | 2,2 → 3,6 mm |
| `grid_rk2`, S4 coupée | 0 | −2,7 | 0,0 | −2,8 | 2,0 → 1,0 mm, mais 362 particules dans une maille |

Sur dix secondes, les six variantes d'avance grandissent toutes, de 2 à 8–10 mm.

### Avec les réglages en ligne (S4 active)

| Mesure | `blend` | `grid_rk2` |
| --- | --- | --- |
| Ballottement, amplitude gardée | 91,3 % | 89,7 % (affine centré seul : 91,3 %) |
| `decay`, niveau à 20 s, graines 1 et 2 | 171,7 et 171,6 mm | 170,1 et 169,9 mm |
| `decay`, niveau à 26 s | 172,8 et 172,6 mm, monte encore | 169,8 et 170,0 mm |
| `decay`, énergie cinétique à 26 s | 1,62 et 1,56 mJ | 1,85 et 0,95 mJ |
| `crowd`, bac redressé | 0,92 %, 65 au plus | 0,65 %, 21 au plus |
| Temps par quantum, trois essais | 4,31 / 4,17 / 4,72 ms | 4,64 / 4,56 / 4,59 ms |

Deux graines et 26 secondes ne suffisent pas à dire l'eau calmée, dans aucun des deux cas.

### Dix secondes de bocal sans frein : l'avance finit par donner de l'énergie

Travail total en mJ. La colonne « avance » réunit ici hauteur et vitesse.

| Réglage | S4, 0–4 s | Avance, 0–4 s | S4, 4–10 s | Avance, 4–10 s | Net sur 10 s |
| --- | --- | --- | --- | --- | --- |
| `blend` | +29,0 | −21,2 | +96,6 | −63,3 | +41,1 |
| `blend`, FLIP nul | +20,5 | −14,6 | +61,1 | −47,7 | +19,3 |
| `grid_rk2` | +12,2 | −0,4 | +11,9 | +21,2 | +44,9 |
| `grid_rk2`, FLIP nul | +12,2 | −3,8 | +14,3 | +22,1 | +44,8 |

Avec la pression à 3 s⁻¹ à la place de S4, sans frein : la vague s'éteint en six secondes (énergie cinétique 0,4 → 0,02 mJ), même
en `grid_rk2` où l'eau reste peu tassée (61 particules au plus dans une maille ; 546 en `blend`).

## Ce qu'on en retient

- **Le tassement ne vient ni du bruit FLIP ni du pas d'Euler.** Les retirer ne gagne qu'un demi-point en Standard, un point en
  Haute.
- **Une grande part du travail de S4 ne fait que réparer l'erreur d'avance.** Le point milieu divise ce travail par deux
  à dix dans le bocal.
- **Le gain net, lui, reste, et vient de deux endroits.** Tout disparaît quand S4 est coupée. Mais avec le point milieu, après
  quatre secondes, l'avance elle-même donne de l'énergie, à peu près autant que S4 sur dix secondes. Ce gain reste
  sans FLIP : le mélange des vitesses n'en est pas la cause.
- **S4 n'agit pas seulement en gardant l'eau peu tassée.** Avec la pression à sa place, l'eau peu tassée se calme.
- **Le terme affine non centré, second suspect, est sans effet mesurable.**
- Le `grid_rk2` n'est pas proposé au produit : meilleur sur les amas, moins bon sur les vagues et le niveau, un peu plus cher.

## Suite

Règle d'arrêt du plan : hypothèse abandonnée, version en ligne gardée, pas de nouveau frein. E2 n'est pas lancée : la
pression seule laisse plus de 3,7 % de tassement, et S4 n'a pas de rampe qui rattrape cet écart.

Les deux pistes restantes, l'ordre des passes et la couche de surface, sont mesurées plus bas.

## Relecture par Neon (Gemini 4 Neon, 24 décembre)

« Valides avec réserves » : aucune erreur ne peut fabriquer le résultat négatif, arrêt avant E2 approuvé. Corrigé ensuite :

- total de la première fenêtre du bilan toujours nul (les tableaux additionnaient les passes, ils ne changent pas) ;
- freins et calme absents du trajet d'essai `grid`/`grid_rk2` ; après correction, ballottement et `decay` donnent les mêmes valeurs ;
- niveaux de `decay` à 20 s attribués à 26 s, et eau dite calme à tort ;
- gain de l'avance après 4 s et essai du bocal sous pression, absents de la première version de ce journal.

Son premier essai (FLIP nul prolongé à dix secondes) est fait, tableau ci-dessus : il écarte l'explication par le FLIP. Après ces
corrections, bac, `bocal-rond` et `aquarium-table` restent identiques au bit près, et les 1 048 tests passent.

## Les étapes séparées (24 décembre, après-midi)

Le bilan suit maintenant chaque étape du sous-pas : transfert vers la grille, pesanteur, tourbillons, pression, lecture (le
décalage dû à S4 dans le bocal), retour aux particules. Il sépare aussi la surface de la profondeur, avec la limite du solveur
(deux mailles). Contrôle : sans FLIP, le retour aux particules vaut 0,00 en profondeur. Bocal penché de 10°, sans frein, dix
secondes ; travail en mJ par seconde de 4 à 10 s, surface puis profondeur.

| Réglage | S4 | Hauteur + pesanteur + pression | Transfert | Retour | Net sur 10 s |
| --- | --- | --- | --- | --- | --- |
| `blend` | +12,7 / +3,4 | −7,8 / +2,7 | −16,5 / +0,7 | +6,9 / −0,6 | +41,1 mJ |
| `blend`, S4 après l'avance | +12,9 / +3,6 | −4,2 / +2,0 | −20,1 / +0,4 | +11,2 / −0,3 | +41,5 mJ |
| `grid_rk2` | +3,1 / −1,1 | +5,1 / +5,4 | −17,8 / +0,7 | +9,1 / −0,5 | +44,9 mJ |
| `grid_rk2`, S4 après l'avance | +3,4 / −1,4 | +9,3 / +11,0 | −22,7 / +0,6 | +12,5 / −0,4 | +87,1 mJ |
| `blend`, S4 coupée | 0 / 0 | −2,4 / −0,1 | +0,1 / 0,0 | −0,2 / 0,0 | −25,8 mJ |

- **L'ordre des passes n'est pas coupable** (`shiftOrder=after`) : remettre S4 après l'avance ne change rien en `blend` et double le
  gain en `grid_rk2`. L'ordre du bocal reste le bon.
- **S4 travaille surtout en surface** : 79 % en `blend`. Mais elle y répare surtout ce que l'avance vient de perdre.
- **Les tourbillons ne comptent pas** (0,02 au plus).
- **Le gain vit entre la pression et la hauteur, et seulement si S4 agit.** L'eau se tasse à un moment de la vague, S4 la détend
  à un autre. C'est une lecture des chiffres, pas une preuve : aucune passe ne la porte seule.

## Énergie bornée, d'après la recherche

[FEPR](https://users.cs.utah.edu/~ladislav/dinev18FEPR/dinev18FEPR.html) (Dinev et al., ACM TOG 2018) fait un pas ordinaire puis ramène
l'état à son énergie. Essai de banc : `EnergyBudget.ts`, `energyBudget=1` (fraction de vitesse prise au plus par seconde), avec
un frottement de 0,06 par seconde. Cette valeur est l'ordre de grandeur de la couche limite sur le verre.

| Bocal | Frein actuel (0,5 par seconde) | Essai |
| --- | --- | --- |
| 10°, balancement par fenêtres de 2 s, sur 12 s | 1,6 1,3 1,1 0,5 0,4 0,3 mm | 1,7 1,8 1,5 0,8 0,7 0,5 mm |
| 40°, même mesure | 11,6 8,6 6,4 5,2 4,6 3,6 mm | 11,7 9,6 6,8 5,8 5,1 4,3 mm |
| 40°, énergie totale à 14 puis 24 s | 2,8 puis 14,1 mJ : elle remonte | 7,7 puis 8,3 mJ, 10,7 au plus |

- Juger sur l'énergie totale ne marche pas pour une petite vague : l'eau qui se détend après le geste passe pour un gain, et la
  vague de 1 mm s'arrête en deux secondes. L'essai juge l'énergie cinétique moyennée sur une demi-seconde.
- **Bac ordinaire : échec.** Le ballottement ne garde que 50 % de son amplitude (91,3 % sans l'essai), le balancement normal passant
  pour un emballement. Avec un FLIP plus vif, 52 et 56 %.
- **Non proposé au produit.** L'écart ne se voit guère avant douze secondes, où la mise au calme prend le relais, et l'état porté d'un
  pas à l'autre devrait entrer dans le retour arrière. Non mesuré en Haute.

Lus et écartés : [ST-FLIP](https://ge.in.tum.de/download/ST-FLIP.pdf) (SIGGRAPH 2026) sert les très grands pas de temps et ses auteurs
le disent moins bon sur l'eau calme ; [Cell-Constrained Particles](https://arxiv.org/abs/2402.17088) demande des secondes par image.

## Comparaison avec de vraies images

[Pierre jetée dans une rivière](https://commons.wikimedia.org/wiki/File:Super_Slo-Mo_using_a_Samsung_S21_Ultra_(hummingbird,_water_splash,_and_more).webm),
960 images par seconde (CC BY 3.0), contre un galet de 7 cm lâché dans « Le bac au repos », une image toutes les 50 ms. Pierre, vitesse
et profondeur diffèrent : la comparaison vaut pour les formes, pas pour les mesures.

- **Juste** : la cavité, sa fermeture, le jet central, à peu près aux mêmes instants.
- **Couvercle invisible (défaut)** : dans un bac fermé, `clampInside` arrête les gouttes à la hauteur du bord. Elles s'y étalent
  à plat, sans vitre à cet endroit. La vraie colonne monte puis retombe.
- **Pas de couronne** : la vraie pierre lève un voile de gouttes dès 50 à 150 ms. Chez nous, rien ne sort avant le jet.
- **Eau trop claire** : la vraie gerbe est blanche, pleine d'air, dès 250 ms. La nôtre reste transparente.

## Contrôles de l'après-midi

Bac, `bocal-rond` et `aquarium-table` identiques au bit près, `oxlint`, `tsc` et 1 048 tests passent. GTX 1070 seulement.
