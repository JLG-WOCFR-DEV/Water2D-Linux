# Éclaboussures : couvercle, couronne, jet blanc (24 décembre 2026)

Branche `fix/eclaboussures`, partie de `6bdae881`. Comparée à une vidéo réelle d'une pierre qui tombe dans l'eau, filmée
à 960 images par seconde (« Super Slo-Mo using a Samsung S21 Ultra », Wikimedia Commons, CC BY 3.0), l'éclaboussure du
bac avait trois défauts.

## Corrections

1. **Couvercle invisible.** `clampInside` arrêtait l'eau à hauteur du bord : le jet s'étalait à plat sous un couvercle
   qu'on ne voit pas. Au-dessus du bord, une goutte suit maintenant la seule pesanteur (`freeFlight`), puis retombe. Les
   parois se prolongent vers le haut pour elle : aucune eau n'est perdue. Le couvercle reste pour une boîte en cours de
   réglage, une pesanteur penchée de plus de 20 degrés, les champs de force et le bocal. Le colorant d'une goutte en vol
   n'est ni échangé ni diffusé (`matter.wgsl`).
2. **Couronne de gouttes.** Un objet qui entre à plus de 0,8 m/s projette un anneau de gouttes (`emitCrown`), plein à
   2 m/s. Leur nombre suit la profondeur entrée et la surface balayée, pas la durée d'une image ni la maille. Elles sont
   dessinées seulement, sans masse, et disparaissent en retombant.
3. **Jet blanc.** Une particule isolée était dessinée comme une bille d'un centimètre. Elle est dessinée comme les
   gouttelettes d'environ 2 mm de rayon en lesquelles elle se serait brisée, douze au plus, à volume à peu près égal.
   Les embruns montrent la scène à travers eux, comme les gouttes du solveur.
4. **Air emporté.** La cavité ouverte par l'objet se referme en déchirant l'air qu'elle tenait : l'eau qui converge
   des deux côtés à la fois vers l'axe, au-dessus d'un objet, émet des bulles (`emitCavity`). Un courant ou une vague,
   qui viennent d'un seul côté, n'en font pas, ni une scène sans objet.

Essayé puis retiré : quatre fois plus de bulles autour de toute poche d'air fermée. L'effet ne se voyait pas sur le galet et
remplissait de bulles le réservoir des Jets de Torricelli.

## Vérifications (GTX 1070)

- Galet de 7 cm lâché de 50 cm, 3 s : nombre de particules constant (calme en Standard et Haute, encre, tour de densité),
  aucune valeur invalide, pas d'entassement (1,2 % de l'eau au plus dans des mailles trop pleines, 1,6 % avant).
- État identique au bit près quand rien ne dépasse du bord : bac en Standard et en Haute, aquarium sur table, canard sous
  le jet, jets de Torricelli, bocal rond ; de même `wavemaker`, `dye`, `energy`, `decay`.
- Retour arrière déterministe (`forces-rewind`). `vinaigrette` passe. `wavemaker` échoue, avant comme après, avec les
  mêmes nombres.
- Cadence inchangée sur grand-splash (Standard, Haute) et Fontaines croisées ; durée simulée par seconde aussi.
- Pas de bulles parasites autour d'un objet qui flotte ou repose : bois et pierre, canard, canard sous le jet, balle.
- 1 047 tests, oxlint et tsc ; paquet construit et ses 41 expériences ouvertes (`artifact-check`).

## Reste

- Les grandes vagues lisses après l'impact montrent toujours de larges reflets bruns : c'est la pièce vue à travers l'eau.
- Une goutte tombée contre une vitre y glisse lentement, 1 à 2 cm/s.
- Rien n'est mesuré sur le M4 ni sur un téléphone.
