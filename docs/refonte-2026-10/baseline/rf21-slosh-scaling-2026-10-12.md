# RF-20/21 — période de ballottement selon profondeur et gravité

12 octobre 2026. **Sonde exploratoire CPU f64, pas une qualification du
solveur produit.** Le [harnais paramétrable](../../../scripts/rf21-kick-study.ts)
utilise le même transfert APIC, la même projection nodale à parois fixes
et le même masque provisoire par masse que le [repos RF-21](rf21-rest-projection-2026-10-12.md).
Un bac de 1 m de large contient 250, 500 ou 750 kg d'eau de densité
nominale 1 000 kg/m³ pour les profondeurs 0,25, 0,5 ou 0,75 m. Les
particules commencent sur une grille 1/32 m avec `J=1` et reçoivent
une vitesse horizontale uniforme de 0,35 m/s. Le pas est fixé à 1 ms,
la durée à 5 s, le module volumique de sondage à 50 kPa ; la gravité
verticale prend les valeurs ci-dessous. Les cinq runs sont séquentiels
via Portly et gardent le bac ouvert en haut.

À chaque 100 ms, le harnais soustrait la hauteur moyenne des huit
particules du rang supérieur gauche à celle des huit de droite ; une
interpolation linéaire des changements de signe donne les demi-périodes.
La période mesurée vaut deux fois la moyenne de ces intervalles. Le
repère indépendant de petites vagues dans un bac rectangulaire est
`T=2π/√(gk tanh(kh))`, `k=π/1 m`, d'après les
[notes de mécanique des fluides du MIT](https://ocw.mit.edu/courses/2-20-marine-hydrodynamics-13-021-spring-2005/5d48a5937971d973fd8ca90c051a83f8_lecture20.pdf).
L'amplitude du choc, la discrétisation et le suivi d'un rang matériel
écartent cette sonde des hypothèses idéales de la formule : les erreurs
ci-dessous sont descriptives, sans seuil d'acceptation rétrospectif.

| Profondeur h (m) | g (m/s²) | Période mesurée (s) | Théorie linéaire (s) | Écart | Changements de signe | Volume reconstruit initial→5 s (m³) | Mailles inversées à 5 s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0,25 | 9,81 | 1,4067 | 1,3976 | +0,65 % | 7 | 0,24927→0,24841 | 0 |
| 0,50 | 9,81 | 1,1609 | 1,1818 | −1,77 % | 8 | 0,49927→0,49896 | 0 |
| 0,75 | 9,81 | 1,1221 | 1,1420 | −1,75 % | 8 | 0,74927→0,74823 | 0 |
| 0,50 | 4,905 | 1,6459 | 1,6713 | −1,52 % | 6 | 0,49927→0,49835 | 0 |
| 0,50 | 19,62 | 0,8193 | 0,8357 | −1,95 % | 12 | 0,49927→0,49786 | 0 |

Les 5 000 pas de chaque cas terminent sans refus. La masse nominale
reste fixe, aucun centre n'est hors bac, et le plus grand écart de
volume reconstruit par rapport à son état initial est −0,343 %.
Le plus grand résidu d'impulsion par pas, réactions de paroi et gravité
incluses, est `1,79×10⁻¹³ kg·m/s`. L'ordre des périodes suit la
profondeur et la gravité attendues. **Cela ne valide pas** l'amortissement,
la réflexion sur une paroi mobile, la stabilité à résolution variable,
la vraie surface libre, le débordement ou le rendu GPU.

Bruts locaux ignorés : [h0,25/g9,81](../../../output/refonte-w1/rf21-rest-gpu/slosh-h025-g981.json),
[h0,50/g9,81](../../../output/refonte-w1/rf21-rest-gpu/slosh-h05-g981.json),
[h0,75/g9,81](../../../output/refonte-w1/rf21-rest-gpu/slosh-h075-g981.json),
[h0,50/g4,905](../../../output/refonte-w1/rf21-rest-gpu/slosh-h05-g4905.json),
[h0,50/g19,62](../../../output/refonte-w1/rf21-rest-gpu/slosh-h05-g1962.json).
Portly `tmp_fec6ebd0`, `tmp_cfe4afa1`, `tmp_6070af95`,
`tmp_88a7697b`, `tmp_ace12eb6`, codes 0. RF-20/21 et G-SOLVER
restent ouverts : le critère de période final doit être fixé **avant**
les campagnes qualifiantes, puis mesuré aussi sur les autres scènes,
sur GPU et à plusieurs résolutions.

L0 `tmp_531928a7`, code 0 : lint, typage, build, 1 617 tests/
207 fichiers, paramètres, 2 308 liens contrôlés sans nouveau cassé
et `git diff --check`. Aucun shader modifié dans ce lot, donc L1
n'est pas déclenché.
