# R6a — contrat d’agitation v1

Critères fixés avant patch le 6 septembre 2026. Seuils gelés ; toute
relaxation pour obtenir du vert est refusée.

Les événements pointeur n’écrivent plus une vitesse d’eau. Ils
alimentent un accumulateur. Chaque tick physique R7a (1/60 s) consomme
la commande une seule fois, y compris si le tick a plusieurs sous-pas
PBF. Caméra, panneau et pause restent indépendants de ce temps.

## Commande

Un déplacement écran `(dx, dy)` devient un delta monde
`8 · (dx · right − dy · up)`. Les deltas d’un même tick s’ajoutent.
La vitesse soumise au shader est `mv = pending / Δt_tick`.
L’impulsion de commande d’un tick est `pending · force`.
`force = 1` pendant le geste et pour le reliquat terminal ;
`force = 0,55` reste le survol Flex sans déplacement.

Un même trajet horodaté, échantillonné à 30, 60 ou 120 événements/s,
éventuellement regroupé, produit la même impulsion intégrée à **±2 %**
près de la référence analytique `pixels · 8` selon l’axe du geste.
La somme des pixels consommés par tick respecte le même ±2 %.

## Annulation

- **Événement terminal** (`pointerup`, `pointercancel`,
  `lostpointercapture`) : le reliquat peut encore s’appliquer **au plus
  tard au tick suivant**. Les ticks d’après ont `mv = 0` et
  `force = 0` (hors survol Flex).
- **Perte de focus / masquage / pause** : le reliquat est jeté
  immédiatement. La reprise ne dump pas une impulsion accumulée.
  Un glisser encore tenu peut reprendre au prochain `pointermove`.

Les événements reçus pendant la pause n’alimentent pas l’accumulateur.
Un cadrage caméra en pause n’appelle pas `consume`.

## Réponse physique

Oracle CPU d’une particule libre, même gain shader PBF `14`
(`14 + 6 · step(1, tension)` avec tension nulle hors Flex) :

- vitesse finale = `14 · impulsion`, à ±2 % ;
- position finale à ±8 % de la référence 60 Hz (la date d’application
  dans le tick peut bouger, pas l’intégrale).

GPU, même geste, cadences d’événements 30/60/120, ticks à 60 Hz, fluide
stabilisé 181 ticks, preset moyen, 4 000 particules :

- même compte, aucun NaN, aucune sortie de domaine ;
- énergie cinétique moyenne à ±15 % ou ±2 unités (plancher) de la
  répétition 60 Hz ; déplacement du centre ≤4 unités.

Ces tolérances macroscopiques ne promettent pas le bit-exact.
Le clic heightfield à `pointerdown` reste un impact discret. Le glissé
nappe consomme les pixels du tick, sans biais `+15` ni filtre 28 ms
par événement.

## Hors contrat

2D (`vx = Δx / FRAME_DT` par événement), collisions caméra/objets,
qualité de surface R4b, flottabilité R6b, auto-qualité R7b.
Pas de modification de shader pour ce lot.
