# RF-24 — oracle particules–bille sans masse de frontière dupliquée

12 octobre 2026. Le [transfert P2G au premier moment](rf24-positive-first-moment-2026-10-12.md)
ne peut représenter certains points très proches de la bille avec des poids
nodaux positifs. Ce [prototype f64 2D](../../../src/next/mpm/particleDiskProjection2d.ts)
teste une autre représentation **sur un seul pas, à géométrie figée** : les
particules portent toute la masse d'eau ; les points de frontière construisent
des contraintes, sans masse additionnelle. La projection pondérée par les
masses résout ensemble divergence locale et vitesse normale relative au disque.
Le [harnais](../../../scripts/rf24-particle-disk-oracle.ts) fixe ses entrées et
refuse tout résultat hors des bornes annoncées.

La pression expérimentale est une divergence MLS sur voisinages visibles
depuis chaque point d'échantillonnage. Ses gradients reproduisent les champs
affines ; les segments traversant le disque et les supports sans rang sont
refusés. Le contact est radial et bilatéral dans une bande de `0,05 m`.
Une seule masse par particule entre dans l'opérateur, les impulsions
extérieures sont appliquées avant la projection, et les impulsions intérieures
eau–bille sont opposées. Le solveur travaille dans le repère de la vitesse
prédite de la bille ; les énergies diagnostiques sont mesurées dans ce repère.
Il vérifie chaque ligne après résolution, avec son propre seuil, au lieu de
juger seulement une norme globale mêlant divergence et glissement.

| Cas fixé | Mesure observée |
| --- | ---: |
| 360 positions sur cinq anneaux près du disque | 360 contacts admis ; glissement maximal `2,97×10⁻¹⁶ m/s` |
| Balayage de contact, bilan d'impulsion | résidu maximal `1,39×10⁻¹⁷ kg·m/s` |
| Balayage, moment orbital / identité énergétique | résidus maximaux `5,55×10⁻¹⁷ kg·m²/s` / `4,16×10⁻¹⁷ J` |
| Nuage 132 particules, 33 kg, 13 voisines pour une ligne de pression et 12 contacts | 4 itérations ; vitesse bille `0,106244 m/s` contre `0,107143 m/s` sans pression |
| Nuage, divergence / glissement / bilan d'impulsion | `1,53×10⁻¹⁶ s⁻¹` / `1,12×10⁻¹⁶ m/s` / `2,78×10⁻¹⁷ kg·m/s` |
| Nuage, bilan orbital / énergétique | `0 kg·m²/s` / `9,99×10⁻¹⁶ J` |
| Translation du repère / boost commun | écarts de vitesse maximaux `5,69×10⁻¹⁶` / `1,11×10⁻¹⁶ m/s` |

La revue Astra a reproduit un défaut du premier solveur : quatre voisines
extrêmement proches créaient une ligne MLS satisfaite mais d'amplitude
numérique élevée ; elle masquait un contact indépendant de `10⁻⁴ m/s`.
Un boost commun de `10¹³ m/s` masquait aussi un glissement de `1 m/s`.
Après correction, les deux cas demandent une itération ; le premier donne
`1,111111111×10⁻⁵ m/s` à la bille et glissement nul, le second conserve un
glissement interne `5,55×10⁻¹⁷ m/s`. Le retour des vitesses dans le grand
repère peut être arrondi à l'ULP de `10¹³` ; le diagnostic de contrainte
provient donc du repère de projection. La sonde Astra `tmp_ef3e36b7` est
reproductible par les deux tests de régression intégrés.

Ce cas ne démontre **ni** pression hydrostatique, **ni** flottabilité selon
le volume immergé, **ni** flux de volume par cellules coupées. Les multiplicateurs
locaux ne sont pas qualifiés comme pressions en pascals. Le disque n'a ni
rotation ni séparation sèche ; les supports, rangs et contacts peuvent changer
au pas suivant. P2G/G2P, APIC, advection, transport de volume, parois ouvertes,
GPU, 3D, multipas et backend produit restent à réaliser. Les 360 admissions
prouvent le contact de cet oracle, pas la couverture du solveur cible.
RF-24, RF-20 et G-SOLVER restent ouverts ; G0 demeure sous réserves.

Brut local ignoré : [JSON](../../../output/refonte-w1/rf24-particle-disk-oracle-v2.json),
SHA-256 `e9460b7b50463ecd43858cf1d582c000a018b9598bf1c6620b6904fef1164b93`.
Portly `tmp_f169e1cc` et répétition `tmp_57dd82f0`, codes 0 ; octets identiques
vérifiés par `tmp_57fbc960`, code 0. Tests ciblés et typage
`tmp_1daebf09`, code 0 : neuf tests. L0 `tmp_5a4bb996`, code 0 : lint,
typage, 1 645 tests/212 fichiers et build. Liens/paramètres/diff
`tmp_f09e04c2`, code 0 : 2 448 liens contrôlés, zéro nouveau cassé,
définitions exactes ; roadmap à 120 lignes.
