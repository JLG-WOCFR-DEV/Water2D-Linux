# RF-24 — premier moment du transfert hors bille

12 octobre 2026. La [revue du prototype précédent](rf24-joint-solid-projection-2026-10-12.md)
avait trouvé un défaut orbital : renormaliser les poids du stencil quadratique
après retrait des nœuds dans le disque déplaçait le barycentre du dépôt. La
correction de vitesse tentée en premier cassait la translation uniforme.
Le [transfert f64 actuel](../../../src/next/mpm/solidDiskTransfer2d.ts) corrige
**les poids**, sans corriger les vitesses : somme des poids égale à 1,
barycentre égal à la position de la particule et poids non négatifs.
Ces conditions conservent masse, impulsion linéaire et moment orbital au
**P2G** pour les positions géométriquement couvertes. Elles reproduisent
une vitesse uniforme ; le retour PIC n'a toujours pas d'état angulaire APIC.

La correction minimise le changement pondéré des poids sur les ensembles
actifs admissibles (au plus neuf nœuds). Si les équations normales sont mal
conditionnées, un triangle barycentrique fournit un repli faisable, sans
prétention d'optimalité. Chaque candidat est contrôlé après résolution.
Le choix du stencil est stabilisé au voisinage d'une demi-maille. Une
particule proche de cette frontière, `[0,12499999 ; 0,1] m`, que la première
version déclarait impossible, conserve désormais son premier moment avec
des poids positifs ; le test couvre aussi `[0,1249999 ; 0,1] m`.

La [sonde conjointe](../../../scripts/rf24-joint-projection.ts) conserve les
132 particules/33 kg du cas précédent : masse déposée dans le disque `0 kg`,
erreur maximale du premier moment `1,25×10⁻¹⁶ m`, résidu orbital P2G
`4,96×10⁻¹⁷ kg·m²/s`, impulsions bille/eau opposées
`+0,355148/−0,355148 kg·m/s` en x, résidu interne maximal
`1,67×10⁻¹⁶ kg·m/s`. Les 12 stencils coupés ont au moins sept nœuds ;
le changement maximal d'un poids est `0,08085`. Eau et bille à `[1 ; 0] m/s`
conservent `17,5 J`, sans itération de projection, avec erreur de vitesse
`≤2,23×10⁻¹⁶ m/s`.

La [campagne de couverture](../../../scripts/rf24-firstmoment-coverage.ts)
compare le transfert à un oracle géométrique indépendant fondé sur les
triangles formés par les nœuds admis, pour 72 angles à cinq distances du
disque (`r=0,15 m`, `dx=0,05 m`) :

| Distance hors disque | Positions faisables / 72 | Refus géométriques / 72 |
| --- | ---: | ---: |
| `1 mm` | 32 | 40 |
| `5 mm` | 32 | 40 |
| `12,5 mm` | 64 | 8 |
| `25 mm` | 72 | 0 |
| `50 mm` | 72 | 0 |

Sur ces 360 points : zéro faux refus, faux support ou erreur inattendue ;
écart maximal des poids après translation de `1 m` : `3,18×10⁻¹³`.
La particule `[0,149 ; 0,02] m` est bien hors du disque, mais tous ses
nœuds admis ont `x≥0,15 m` : aucun poids positif ne peut placer leur
barycentre à `x=0,149 m`. L'échec n'est donc pas un manque d'itérations.
Un transfert utilisable au contact demande un support enrichi à la frontière
(nœuds/cellules coupées ou schéma particule–corps cohérent), avec réaction
sur le corps et conservation de l'énergie étudiées ensemble. Un stencil
simplement renormalisé ou corrigé par une vitesse absolue ne suffit pas.

Ces fractions décrivent uniquement cette grille, ce rayon et ces angles ;
elles ne préjugent ni de la stabilité multipas, ni de la flottabilité,
du GPU/3D ou des scènes RF-20. Aucun backend produit ni contrat v1 ne change.
RF-24, G-SOLVER et G0 restent ouverts.

Bruts locaux ignorés : [couverture](../../../output/refonte-w1/rf24-firstmoment-coverage-v3.json)
SHA-256 `903ad7803697e78fa6358410b0f180e6318c45f8fc306947826de3e2e4ce4ca0` ;
[sonde conjointe](../../../output/refonte-w1/rf24-joint-firstmoment-v6.json)
SHA-256 `0f19907e6650c9caa59583d9bdf177bc39c4f7fac22de8ce17b5dafaa46cfb9f`.
Répétitions JSON identiques via Portly `tmp_04626490`, code 0 ; tests ciblés et
typage `tmp_8edb8018`, code 0. La revue Astra indépendante a confirmé les
360 classements, les trois cas de bord et le rejet d'une campagne entièrement
en échec (`tmp_c058730f` puis `tmp_24c0c956`, codes 0). L0 `tmp_230a1e4a`,
code 0 : 1 636 tests/211 fichiers, lint, typage et build. Liens/paramètres/diff
`tmp_b7114ec6`, code 0 : 2 442 liens, zéro nouveau cassé, définitions exactes
et roadmap à 120 lignes.
