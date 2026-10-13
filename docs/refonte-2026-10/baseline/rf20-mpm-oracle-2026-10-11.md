# RF-20/21/22 — noyau de référence MLS-MPM f64

11 octobre 2026. [Oracle CPU 2D/3D](../../../tests/oracles/mpmReference.ts)
et [sept tests analytiques](../../../tests/mpmReference.test.ts). Portly
`tmp_15417c0e`, code 0 : sept tests, lint et typage. Cet oracle est dans
`tests/`, indépendant du futur backend WebGPU et de la prévisualisation PBF.
Il suit les transferts APIC/MLS-MPM à noyau B-spline quadratique de
[l'exemple fluide de Taichi](https://github.com/taichi-dev/taichi/blob/master/python/taichi/examples/simulation/mpm88.py)
et de [l'implémentation originale de Hu et al.](https://github.com/yuanming-hu/taichi_mpm/blob/master/mls-mpm88.cpp).

Chaque pas reconstruit en f64 une grille dense, disperse masse et quantité de
mouvement par P2G, ajoute une pression isotrope proportionnelle à `J−1`,
applique la gravité sur les nœuds occupés, puis interpole vitesse et matrice
affine par G2P. `J` suit `J × (1 + dt × trace(C))`. Les bornes de J et les
stencils complets sont vérifiés ; un pas rejeté ne modifie pas l'état.
En 2D, masse et volume au repos représentent une tranche de profondeur
unitaire ; en 3D, ils représentent le volume réel. Les fixtures futures
doivent fixer explicitement cette profondeur et leurs unités SI.

Les tests vérifient en 2D **et** en 3D : partition de masse de la grille,
transport uniforme, fermeture du bilan d'impulsion sans force externe et
expansion symétrique de deux particules comprimées sans impulsion nette.
Le cas 3D avec gravité distingue l'impulsion externe de la réaction interne.
Une exécution répétée à entrées identiques est bit à bit identique dans ce
processus JavaScript ; cela ne qualifie pas le déterminisme GPU.

L'étape suivante ajoute des **plans de paroi statiques à glissement libre**,
avec haut ouvert ou fermé. Leur projection de vitesse sur les nœuds et le
rattrapage d'une traversée de particule produisent une impulsion de réaction
explicite. Le résidu compare la variation de quantité de mouvement aux
impulsions de gravité **et** de paroi. La lecture `tankMass` classe la masse
nominale par centre de particule : dans le bac, dehors, au-dessus du rebord.
Une particule peut monter au-dessus du rebord et avancer latéralement dans
la grille élargie ; le trajet inverse à travers une paroi sous le rebord est
barré. Les [douze tests](../../../tests/mpmReference.test.ts) vérifient aussi
la réaction des parois en 2D/3D et la différence haut ouvert/fermé. Ciblé
Portly `tmp_1bef56fb`, code 0 ; le premier essai à pas 0,1 s a dépassé la
borne J du modèle et reste un échec conservé (`tmp_52c5c421`). Les tests
retenus utilisent 0,01 s sans changer cette borne pour cacher l'instabilité.

Le transfert sépare maintenant **deux canaux de grille** sur les mêmes
coordonnées de nœuds : le bac et l'espace relié au-dessus du rebord ouvert
d'une part, l'extérieur sous le rebord d'autre part. P2G et G2P d'une
particule n'utilisent que son canal ; la projection normale de paroi prend
le sens correspondant. Le bilan donne `gridMassByChannel`. Sur des paires
placées à 0,04 m de part et d'autre du mur en 2D/3D, les états après un pas
sont identiques aux deux exécutions isolées : aucune impulsion tangentielle
ne traverse le nœud partagé géométriquement. Deux particules au-dessus du
rebord partagent au contraire le canal et interagissent. [Quinze tests](../../../tests/mpmReference.test.ts),
lint/typecheck ciblés Portly `tmp_349dcf5c`, code 0. SHA-256 de l'oracle
`718f6902380438005425a4a7e94c39e5ecb3f01e813c8629ffb6f57f48c4eec6`,
des tests `12e2f8f9d10f43c6ff2e1704f980472f284138f31c31692abc5c51f2b1ce34d6`.

Ce prototype **ne prouve pas un débordement fluide**. Le canal est choisi
d'après le **centre** à chaque pas : son changement au voisinage du rebord
peut être discontinu, et la géométrie des coins n'est pas résolue par CPIC
ou SDF. La classification `tankMass` n'est pas une intégrale du volume
reconstruit. Le rattrapage de position reste discret et la grille finie
refuse tout stencil sortant. Objet, émetteur, correction de densité, tension
de surface et traceur manquent. Les tests analytiques ne sont **aucun** des
sept scénarios RF-20 de durée complète ; leurs bilans ne fixent ni seuil de
volume ni verdict G-SOLVER. La suite est de raccorder les fixtures SI, les
contacts de coin et les diagnostics de volume, puis de comparer ce témoin
aux GPU RF-21/22 et au PBF.
