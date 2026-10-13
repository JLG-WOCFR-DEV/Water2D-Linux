# RF-24 — contact bille–eau dans des pas MPM GPU 2D bornés

11 octobre 2026. Le [harnais](../../../scripts/rf24-mpm-body-bridge.mjs)
enchaîne sur Apple Metal les passes réelles `clear → countOccupancy → p2g →
updateGrid` du [spike MLS-MPM](../../../src/next/mpm/p2g.wgsl), puis
`clear → prepare → contact → publish → resolve` du
[contact bille–nœuds](../../../src/next/mpm/bodyNodeGpu.wgsl), puis `g2p`.
Il démarre avec 16 particules immobiles de 0,1 kg en couronne, une bille
de 1 kg à 1 m/s, une grille 21×21 à pas 0,1 m et une gravité nulle. La masse
et la vitesse nodales proviennent donc du P2G de ce même pas, plus d'une
grille construite à la main. Le champ de pression MPM est nul dans ce cas
(`J=1`) : cette preuve isole le transfert de contact et ne mesure pas une
flottabilité.

| Observation, pas accepté | Mesure |
| --- | ---: |
| Nœuds en contact / vitesses changées | 35 / 35 |
| Vitesse x de la bille | `1 → 0,69629669 m/s` |
| Impulsion x bille / grille | `−0,303703308 / +0,303703306 kg·m/s` |
| Résidu linéaire x / y | `−2,47×10⁻⁹ / +1,44×10⁻¹⁰ kg·m/s` |
| Résidu angulaire bille + grille | `3,82×10⁻⁶ kg·m²/s` |
| Quantité de mouvement x des particules après G2P | `+0,303703312 kg·m/s` |
| Vitesse maximale d'une particule | `0,776093 m/s` |
| Énergie cinétique bille + particules | `0,500000 → 0,321724 J` |

Le même pas accepté rejoué deux fois produit les mêmes bits pour les
particules, la grille et le registre d'impulsions. Avec un plafond de **un**
contact, les 35 contacts tentés donnent le statut `1` : le candidat n'est
pas publié, la grille reste bit à bit identique à sa valeur avant contact,
la bille garde son état d'entrée, et G2P ne transmet aucune vitesse dans
ce cas immobile sans force. Le statut P2G/G2P reste `0`. Zéro erreur GPU,
page ou console dans les deux exécutions.

Le harnais réinjecte ensuite la sortie G2P et l'état de la bille dans
**12 pas successifs de 0,01 s** ; le centre est avancé au pas fixe avec la
vitesse obtenue du GPU. Les 12 pas ont chacun 30–35 nœuds en contact et
aucun statut de refus. Le centre x passe de `0` à `0,0655194 m`, la vitesse
x de `1` à `0,467976 m/s` ; le maximum de `J` atteint `1,04181`.
Le résidu maximal de quantité de mouvement **corps + particules** sur la
séquence est `4,25×10⁻⁶ kg·m/s`, sans force externe dans cette fixture.
La séquence complète est reproductible bit à bit dans le même processus
et à empreinte identique entre deux processus.

[Brut local ignoré](../../../output/refonte-w1/rf24-mpm-body-bridge/smoke.json),
SHA-256 `272cbd18ac312d015b12ad8520e276b547f20a11ee299ab0ba0ae3dd163fdca6`,
identique à la répétition Portly `tmp_d98bf8bf`. L'essai 12 pas avec lint et
contrôles d'impulsion, de moment et d'énergie est `tmp_0b8749a3`, code 0.
L0 global `tmp_37156017`, code 0 : lint, typage, 1 616 tests/207 fichiers,
build, paramètres exacts, 2 269 liens sans nouveau cassé et
`git diff --check`. L1 Metal `tmp_ee9f41d4`, code 0 : 24 modules compilés,
zéro erreur et 2 972 fichiers historiques intacts.

**Revue du prototype XL.** Ce pont exécute douze pas sur un seul corps et
une couronne de particules, sans gravité, pression hydrostatique, paroi ni
débordement. Une contrainte apparaît dès que `J` quitte 1, mais l'énergie
du seul premier pas ne couvre pas le travail élastique de toute la séquence.
Le résidu angulaire du premier pas est sous la borne du harnais mais
demande encore une étude de précision lorsque les bras de levier grandissent.
Le refus local du contact ne constitue pas encore une transaction atomique
du backend entier. Il faut intégrer les statuts de toutes les passes,
plusieurs corps et le solveur choisi, puis qualifier 3D et un second GPU.
La surface et la prévisualisation produit restent inchangées. RF-24,
G-SOLVER et G0 demeurent ouverts.
