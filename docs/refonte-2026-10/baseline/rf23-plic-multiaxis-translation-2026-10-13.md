# RF-23 — transport PLIC diagonal en espace libre

13 octobre 2026. La [géométrie de boîte PLIC](../../../src/next/mpm/plicBox3d.ts),
auparavant sous `tests/oracles`, est disponible dans `src/next` ; l'ancien
chemin réexporte la même implémentation pour les témoins historiques. Le
[remappage f64](../../../src/next/mpm/plicTranslation3d.ts) translate chaque
polyèdre d'eau à vitesse uniforme, puis calcule son intersection avec les
cellules de destination. Une translation sur x/y/z transporte donc le volume
directement vers les voisins diagonaux, sans additionner trois prismes de face
qui se recouvrent aux coins. La masse suit chaque volume transféré avec la
densité de son donneur ; aucun écrêtage ne fabrique la conservation.

Dans le [test borné](../../../tests/nextPlicTranslation3d.test.ts), une
demi-cellule liquide `x≥0,5 m` déplacée de `(0,25 ; 0,2 ; 0,1) m` alimente les
huit cellules voisines. Le voisin diagonal reçoit `0,005 m³` et `0,05 kg` ;
le total reste `0,5 m³` et `5 kg`. Une cellule pleine et deux donneurs de
densités différentes vérifient le partage géométrique et la masse. Une sortie
réelle du monde, un mouvement sous l'ULP et un transfert de masse sous la
résolution sont refusés. Ciblé Portly `tmp_582957df`, code 0 : typage, lint,
13 tests/2 fichiers.
L0 `tmp_2f8c8de6`, code 0 : lint, typage, 1 985 tests/265 fichiers,
build et 2 952 liens contrôlés sans nouveau cassé.

Ce module est une **référence en espace libre à vitesse uniforme**, pour un
seul pas de moins d'une largeur de cellule par axe. Il ne franchit pas les
parois du bac : le couplage géométrique aux faces solides et au rebord doit
rejeter les trajets occultés avant usage produit. La réunion des parcelles
dans une cellule peut ne plus être représentable par un seul plan PLIC ; il
faut reconstruire la normale, puis raccorder le flux à la pression/APIC et
valider plusieurs pas sur GPU. RF-20/23/31 et G-SOLVER restent ouverts.
