# I1 — paroi droite mobile

13 septembre 2026. **Le piston pousse le liquide existant dans les trois expériences.** Il déplace uniquement la paroi droite, de 0 à 30 % de compression, à 60 unités monde par seconde. Le mouvement est avancé par le temps physique, indépendamment du débit des événements du curseur. La largeur minimale reste de 140 unités.

L’icône Piston ouvre un curseur de compression. La valeur affichée distingue position courante et cible pendant le mouvement. La pause arrête la paroi à sa position présente et désactive le curseur ; reprendre ne rejoue pas l’ancienne cible. Échap, annulation du pointeur, perte de focus et masquage de la page arrêtent aussi la commande. Un changement extérieur des dimensions établit une nouvelle largeur de repos.

## Intégration

`WaterPiston` n’écrit aucune position de particule et ne crée pas de liquide. Les boucles 2D/3D transmettent la nouvelle limite droite au solveur avant chaque sous-pas. Les collisions existantes déplacent le fluide et les corps. La grille 3D garde sa couverture originale : son origine et les autres limites restent fixes, la paroi reste à l’intérieur de cette couverture. Aucun respawn ou regrid n’est nécessaire pendant le geste.

En 2D, les dimensions utilisées pour l’export et les réglages de largeur/centrage suivent le mouvement. En 3D, les limites du guide de surface et les sources partagées du rendu sont actualisées sans recréer leurs buffers. Le laplacien du guide tient compte de la différence entre pas horizontal et longitudinal : comprimer la largeur ne doit pas accélérer artificiellement les vagues dans la profondeur. Le guide reste une approximation de surface ; sa mise à jour ne remplace pas la physique particulaire.

## Vérifications

Le [banc GPU](piston.html) exécute les solveurs de production au pas de 1/120 s : repos 360 sous-pas, compression à 25 % et stabilisation 600 sous-pas, réouverture et stabilisation 600 sous-pas. Robinet et trou coupés ; un corps dans le cas flex. Il lit positions, vitesses et flags actifs. [Rapport complet](piston-gpu.json), Apple / metal-3 :

| Mode | Particules conservées aux trois captures | Hausse de la position verticale moyenne pendant la compression | Retour exact de la paroi |
| --- | ---: | ---: | --- |
| 2D | 900 / 900 | 23,53 unités | Oui |
| PBF | 6 000 / 6 000 | 11,97 unités | Oui |
| PBF + solides | 6 000 / 6 000 | 12,03 unités | Oui |

Paroi gauche inchangée, aucun dépassement de la paroi droite, positions/vitesses finies, buffer de positions conservé et aucune erreur GPU. Le contrôle du nombre actif prouve ici la conservation des particules ; il ne constitue pas à lui seul une mesure d’incompressibilité ni une validation de tous les remplissages possibles.

Les tests CPU contrôlent vitesse identique à 60/120/240 sous-pas par seconde, arrêt et retour, largeur minimale et nouvelle origine après redimensionnement. Le scénario physique CPU comprime réellement 600 particules : compte conservé, montée du centre moyen et frontières respectées.

## Vérification dans l’application

- Bassin Hybride : [avant](piston-3d-before.png), [compression 25 %](piston-3d-compressed.png). La géométrie du bac et le liquide suivent la même paroi.
- Réouverture interrompue par Pause : commande figée à environ 24 %, curseur désactivé, horloge stable à 53,72 s et 6 000 particules dans le HUD. Aucun avertissement/erreur dans les logs lus.
- 2D : commande à 30 %, puis pause. [Capture finale à 320×800](piston-2d-mobile.png). Barre haute de 119 px, cinq commandes de rendu/interaction sur une même rangée, cibles de 44 px ; extrémité droite maximale 312 px pour un viewport de 320 px. Le premier essai mobile, avant réduction des espacements, est conservé dans `piston-2d-mobile-before-layout.png`.

Les captures viennent du serveur de développement Portly. Elles ne prétendent pas qualifier le bundle de production ou le tactile réel.

## Validation logicielle et suite

Typecheck et tests physiques ciblés : `tmp_320994df`, quatre tests verts. Build/lint/suite complète : `tmp_49d076fc`, **803 tests / 113 fichiers verts**. Après correction du guide rectangulaire et finition mobile : `tmp_0406de81`, build/lint et **27 tests / quatre fichiers verts**. Le filtre `tests/heightfield.test.ts` ne correspond à aucun fichier ; les quatre fichiers réellement exécutés sont piston, surface partagée, boot et panel. Le shader du guide corrigé a ensuite fonctionné dans le parcours applicatif 3D ci-dessus.

Le premier banc GPU a buté sur la réutilisation d’un adaptateur déjà consommé par ce navigateur. Chaque scénario demande désormais son propre adaptateur et détruit son device avant le suivant. Aucun échec numérique n’a été masqué par cette correction du banc.

Build final après ajout du nom accessible explicite au curseur : `tmp_b3ee7ac4`, build et lint verts. Bundles `main-CPDerEO9.js`, `main3d-BH4SP2j6.js`, `index-CNc0PErR.js` ; [empreintes des sources](piston-source-sha256.txt).

La poussée réglable et son banc de cadences sont depuis livrés ([rapport](stir.md)). Restent le tactile matériel, les interactions avec import/redimensionnement en pause, les remplissages extrêmes et Q1. Le piston n’éteint pas automatiquement un robinet ni ne ferme un trou demandé par l’utilisateur. La finition W1 et les lampes L3–L5 restent ouvertes. Aucun timing sous charge partagée n’est présenté comme une qualification p95/C8.
