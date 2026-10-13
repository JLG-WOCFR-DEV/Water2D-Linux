# RF-24 — échanges de vitesse bille–nœuds, prototype 2D borné

11 octobre 2026. Le [prototype](../../../src/next/mpm/bodyNodeCoupling2d.ts)
agit après les forces nodales et avant G2P, au point d'insertion prévu par
le [pas MPM 2D](../../../src/next/mpm/p2g.wgsl). Chaque nœud fluide actif
dans la couronne du corps reçoit une contrainte normale **unilatérale** :
une vitesse d'approche déclenche une impulsion de contact, une séparation
n'en déclenche pas. Une fraction bornée du glissement tangent est dissipée.
Les masses du nœud et du corps ainsi que l'inertie du disque déterminent
l'impulsion ; le corps et le nœud reçoivent deux impulsions opposées au
même point. Les forces extérieures du corps sont enregistrées avant le
couplage. Le prototype ne déplace ni particule ni pose.

Un cas analytique à un nœud vérifie deux masses `3/2 kg`, un choc frontal
à `2 m/s` et une réponse sans restitution : les deux vitesses deviennent
`1,2 m/s`, l'impulsion opposée vaut `2,4 kg·m/s`, l'énergie cinétique
`6→3,6 J`. Un contact tangentiel distinct produit de la rotation du corps
et un couple opposé sur le fluide. Les [tests](../../../tests/nextBodyNodeCoupling2d.test.ts)
recalculent les bilans depuis les vitesses finales, y compris avec une
force et un couple externes. Ils chaînent aussi la
[traction de pression](../../../src/next/mpm/bodyPressureCoupling2d.ts)
et le couplage de vitesse sur les **mêmes nœuds** : la gravité n'y est
appliquée qu'une fois et les bilans linéaire et angulaire restent fermés.

Le [harnais de mouvement](../../../scripts/rf24-body-node-motion.ts) utilise
une grille 65×65 à `dx=0,02 m`, un disque `r=0,16 m`, densité relative
`0,7`, profondeur `0,1 m`, soit `m≈5,63 kg`. La couronne mesure `0,016 m` ;
quatre balayages enlèvent au plus `12 %` du glissement tangent par balayage.

| Cas | Mesure | Bilan / énergie |
| --- | --- | --- |
| Impact à `2 m/s` | 48 nœuds de couronne, 24 contacts normaux ; bille `vx=1,71896 m/s` ; fluide `+1,58221 kg·m/s` en x | Résidu indépendant x `6,67×10⁻¹⁶ kg·m/s`, angulaire `−2,52×10⁻¹⁷ kg·m²/s` ; `11,259→9,413 J` |
| Rotation initiale `6 rad/s` | Bille `4,52595 rad/s` ; 192 corrections tangentielles | Résidu angulaire `9,72×10⁻¹⁷ kg·m²/s` ; `1,297→0,845 J` |
| Translation sur 24 pas à `120 Hz`, avec entraînement externe `+0,01 kg·m/s` par pas | Centre x `−0,12000→−0,02255 m`, vitesse x `0,8→0,37626 m/s` | Résidu maximal par pas, impulsion ou couple, `5,37×10⁻¹⁵` dans son unité ; dissipation interne à chaque pas |

[Brut JSON local ignoré](../../../output/rf24-body-node-motion.json), SHA-256
`21ba28231b156f10f5013051c51f8cdff9d23461d363beb9ea32fc79b79dc12d`,
identique après régénération `tmp_384417b2`.
Tests ciblés/typage `tmp_6331eecb`, code 0 : neuf tests dans deux fichiers ;
harnais `tmp_90f84a8d`, code 0. L0 global `tmp_19f63341`, code 0 : lint,
typage, 1 614 tests/206 fichiers, build, paramètres exacts, 2 256 liens
sans nouveau cassé et `git diff --check`. Aucun shader ni contrat v1
modifié, donc pas de campagne L1.

**Revue avant intégration.** La contre-impulsion locale tient pour impact,
glissement et translation prescrite. Sur les 24 pas, le masque nodal suit
la bille et renouvelle des nœuds depuis un bain au repos : le bilan est
fermé **par pas**, pas pour le système global avec transport de fluide.
La pression ne provient toujours pas du solveur ; le contact unilatéral
ne représente ni aspiration ni pression de sillage. Aucun traitement des
particules déplacées, de l'advection du fluide, des corps multiples, de la
résolution 3D ou des collisions avec le bac n'est ici qualifié. Le rendu
produit et l'aperçu GPU restent inchangés. RF-23/24, G0 et G-SOLVER restent
ouverts ; ce résultat ne valide pas encore la flottabilité dynamique.
