# RF-23/31 — bilan du volume matériel publié

13 octobre 2026. La [publication du pilote MPM extérieur](../../../src/next/mpm/exteriorPublication3d.ts)
expose désormais `materialBalance(grid)` sur sa dernière révision acceptée.
La méthode refuse une soumission en attente et une grille ne couvrant pas
exactement le monde SI. Elle lit les particules déjà revenues du GPU après la
fence, puis utilise le [dépôt conservatif RF-31](../../../src/next/mpm/materialVolumeGrid3d.ts)
pour répartir `ΣV₀J` et la masse entre bac, extérieur et bord du monde.
La classification par centre est fournie séparément. Les seuls résidus négatifs
de sommation f64 admis par le dépôt sont ramenés à zéro dans ce bilan ; une
valeur négative dépassant cette borne est refusée. Aucun état du solveur n'est
modifié.

Sur le trajet Metal à huit particules, révision publiée 511, la masse totale
est `0,512000024 kg`. Le dépôt attribue `0,127609926 kg` au bac et
`0,384390099 kg` à l'extérieur ; la classification des centres donnait
respectivement `0,128000006` et `0,384000018 kg`. Le volume matériel vaut
`0,000495687411 m³`, dont `0,000127600982 m³` dans le bac et
`0,000368086429 m³` à l'extérieur. La somme est fermée ; le résidu hors monde
est nul à l'arrondi. La masse est conservée, mais ce volume est environ
**3,19 % sous** les `0,000512 m³` initiaux : le défaut constitutif/frontière
reste ouvert. Le rapport brut est conservé sous
`output/refonte-w1/rf23-published-balance-final-8.json` (ignoré par Git).

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) passe à 1 et 8
porteurs (`tmp_7df22dd6` et `tmp_067ad9e2`), puis à huit après traitement
des résidus (`tmp_9211fc79`) : zéro erreur GPU/page. `tmp_e3fe10cf`, code 0,
montre que les résultats physiques hors nouveau bilan sont strictement
identiques à la campagne précédente et que toutes les catégories publiées
sont non négatives. Le [test ciblé](../../../tests/nextExteriorPublication3d.test.ts)
vérifie aussi qu'une particule au rebord reste classée entièrement dans le
bac par son centre alors que le noyau attribue environ la moitié de sa masse
de chaque côté ; typage, lint et 9 tests passent (`tmp_a92ee673`, code 0).
L0 final `tmp_dbcfd455`, code 0 : lint, typage, 1 986 tests/265 fichiers,
build et 2 958 liens contrôlés sans nouveau cassé.

Cette répartition est un **proxy de noyau échantillonné**, pas une interface
eau–air, un volume géométrique de collision ou un champ de pression. Elle est
calculée à la demande sur CPU après readback, sans budget de coût produit ni
second GPU. Pression/parois communes, continuité de surface, corps, encre,
huile et `SimBackendV2` restent ouverts ; ni RF-20/23/31 ni G-SOLVER ou
G-RENDER ne sont qualifiés.
