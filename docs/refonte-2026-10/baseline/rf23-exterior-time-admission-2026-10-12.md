# RF-23 — admission temporelle du plateau extérieur (12 octobre 2026)

`src/next/mpm/time3d.ts` expose désormais `planExteriorMpm3dTime` et
`runExteriorMpm3dTimePlan`. Ce chemin utilise la même borne SI dépendant de
l'état et le même bilan de temps que le pilote MPM 3D ordinaire, mais admet
chaque sous-pas par `packExteriorMpm3d`. Un plafond numérique optionnel borne
le pas du solveur sans le lier à la cadence d'affichage. Le paquet contient le
transfert, la force radiale et le collider ; le chemin sans contact continue
de refuser une scène v4 qui demande un collider extérieur.

Chaque candidat est revérifié avant de devenir l'état du pilote : domaine,
support de grille, collision avec l'intérieur du solide, stabilité et limites
de transfert. En l'absence d'émetteur, le nombre de particules, la masse et
le volume de repos par slot doivent être conservés à la précision f32 du
transfert. Le callback reçoit une copie profonde des vecteurs de particules :
un refus ou une exception ne peut muter l'état précédemment accepté par cette
référence. La dette de temps revient au pilote avec le motif de refus.

Preuve ciblée : `tmp_fed00bfb`, code 0, 14 tests sur les deux modules de temps
et de plateau, plus typage. Les tests couvrent le refus du paquet ordinaire,
l'admission extérieure complète, un premier candidat accepté puis une erreur
GPU injectée, le refus d'un candidat dans le solide, le refus d'une variation
de masse et une mutation du vecteur source suivie d'un refus.
L0 `tmp_058bde74`, code 0 : lint, typage, build, 1 717 tests/222 fichiers,
paramètres exacts, 2 625 liens contrôlés sans nouveau cassé et diff propre.

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) emploie maintenant
ce pilote sur **les 510 sous-pas** du trajet à huit particules. Il demande
`0,757368560066 s`, simule la même durée et restitue `0` : chaque quantum est
ici représentable exactement. Le rebord est franchi au pas 7, la moitié de la
masse est hors bac au pas 267 et le soutien du plateau commence au pas 443 ;
`0,512000024 kg` restent dans le monde, dont `0,384000018 kg` hors bac.
Le résidu maximal d'impulsion verticale par pas est `5,43×10⁻⁵ kg·m/s`.
Deux runs Metal `tmp_81868fc1` et `tmp_497b2ff1` ont des objets `result`
identiques ; le trajet entier est bit à bit identique au
[rapport multiparticle](rf23-rf31-exterior-multiparticle-2026-10-12.md)
antérieur (`tmp_a69d2ff9`). Zéro erreur GPU/page.

Après le trajet, un pas supplémentaire piloté dure `0,001863389974 s`, avec
un résidu vertical eau–gravité–paroi de `1,46×10⁻⁵ kg·m/s`. Un second passage
GPU valide est refusé intentionnellement avant publication : `0` sous-pas,
temps demandé `0,001863390056 s` entièrement restitué et buffer source
identique octet pour octet. Le scénario à une particule passe également par
le pilote sur ses 525 sous-pas (`tmp_1ba3cbd7`).

Depuis l'état final sur le plateau, le même harnais demande `0,1 s` par
tranches de `1/60 s` (6 frames) puis de `1/120 s` (12 frames), avec dette
reportée et au plus 24 sous-pas physiques par frame. Sur les huit particules,
les deux cadences donnent **exactement** 53 sous-pas, `0,098759668646 s`
simulées, `0,001240331354 s` restituées et le même état final ; le résidu
vertical maximal par pas est `3,73×10⁻⁵ kg·m/s`. Deux campagnes Metal
`tmp_65a2a2e0`/`tmp_cef50d3a` ont des résultats identiques
(`tmp_70dc0b79`), sans erreur GPU/page. Le mode une particule garde aussi
le même état aux deux cadences (`tmp_fea84b93`, 71 sous-pas).
L0 de la comparaison de cadence : `tmp_52801c17`, code 0, lint/typage/build,
1 717 tests/222 fichiers, paramètres exacts, 2 627 liens sans nouveau cassé,
diff propre et roadmap à 120 lignes.

Le défaut à `1 kPa`, déjà documenté, se reproduit (`tmp_8e2be7f0`, statut
constitutif 1 au pas 238) ; le défaut du harnais vaut donc maintenant
`10 kPa`, paramètre de preuve et non matériau qualifié. Ciblé après ajout du
plafond temporel `tmp_b483ddcc`, code 0 : syntaxe, 14 tests et typage.
L0 après ce raccord : `tmp_5b278420`, code 0, lint/typage/build,
1 717 tests/222 fichiers, paramètres exacts et diff propre.
Documentation `tmp_eec8e343`, code 0 : 2 627 liens sans nouveau cassé et
roadmap à 120 lignes.
L0 après pilotage du trajet entier : `tmp_b8ef2d6c`, code 0, lint, typage,
build, 1 717 tests/222 fichiers, paramètres exacts, 2 627 liens sans nouveau
cassé, diff propre et roadmap à 120 lignes.

Ce raccord est une **préparation du backend v2**, pas un `SimBackendV2`
complet : l'accumulation temporelle est encore dans le harnais et le CPU lit
les particules entre sous-pas. La publication par leases et tickets,
snapshots, budget, scènes denses, stabilité longue et interface de surface
restent ouverts avant RF-23/G-SOLVER. La parité 60/120 concerne `0,1 s` après
le trajet, et non deux trajectoires complètes à ces cadences.
