# RF-20 — colonne de colorant CPU avant correction

11 octobre 2026. Ce diagnostic complète la ligne de référence partielle
RF-20 sans rejouer la campagne historique d'encre 3D gelée. Il observe le
traceur passif du PBF CPU 2D, pas l'encre soluble du futur backend. Le
[protocole proposé](rf03-rf20-protocol-2026-10-11.md#4-rf-20--préenregistrement-physique-proposé)
et les unités SI restent à figer avant un verdict physique.

Le [harnais](../../../scripts/rf20-dye-column-core.ts) colore à concentration
1 les 139 porteurs initiaux situés à gauche de la médiane du bac (256
particules au total), puis simule 60 s à 1/120 s dans un bac fermé, sans
source ni drain. Deux runs partagent seed, état initial et trajectoire
physique : diffusivité 20 unités héritées²/s et témoin 0. L'empreinte des
positions et vitesses des 256 porteurs est identique aux checkpoints 0, 30
et 60 s entre les deux runs. Les doses sont posées à t=0 sur le réseau de
particules ; la frontière initiale n'est pas une interface continue parfaite.

| Temps | Q total, diffusion 20 | Q total, témoin 0 | Q à droite, diffusion 20 | Q à droite, témoin 0 |
| --- | ---: | ---: | ---: | ---: |
| 0 s | 139 | 139 | 0 | 0 |
| 30 s | 139,000094 | 139 | 13,629602 | 13 |
| 60 s | 139,000263 | 139 | 12,033728 | 11 |

À 60 s, le résidu du bilan du traceur est +0,000263 Q, soit environ
`1,89 × 10⁻⁶` de la dose initiale ; les concentrations restent dans [0,1]
et le nombre de porteurs demeure 256. Le témoin sans diffusion conserve Q
exactement. Comme l'eau suit la même trajectoire binaire, l'écart de Q à
droite (+1,033728 à 60 s) mesure l'effet net de la diffusion sur cette
partition. Il ne donne pas le flux diffusif instantané ni la diffusion
moléculaire d'une encre réelle. Le Q à droite peut diminuer entre 30 et 60 s
par le transport des porteurs ; il ne s'agit pas d'une dose perdue.

Deux runs complets avec diffusion sont identiques octet pour octet
(`tmp_6a59bf96`). Les bruts locaux ignorés sont
[diffusion 20](../../../output/refonte-w1/rf20-dye-column/diffusion20-v3.json),
SHA-256 `c2fb4fbf5d1a204e6c765355d7249ffc388dcb96ca77dbabf4145d29d80f241f`,
et [témoin 0](../../../output/refonte-w1/rf20-dye-column/transport-only-v3.json),
SHA-256 `af65707de55bd01b441bfcdf36558fb3a2ad5b4329393d39aa325ebbc184ad6b`.
Les JSON incluent fixture, versions du runtime et empreintes des sources.
Tests courts et typage `tmp_6a59bf96`, code 0 ; L0 global
`tmp_cd8b0a36`, code 0 : 1 586 tests/199 fichiers, lint, typage, build,
paramètres, 2 222 liens sans nouveau cassé et `git diff --check`.

`measurementStatus=preliminary`, `physicsVerdict=not-assessed`. Q est une somme
de concentrations à masse porteuse unitaire, sans conversion SI ; la
diffusivité choisie n'est pas calibrée. Il manque les seuils RF-20, le
colorant 3D du nouveau backend, le volume d'eau, et la séparation détaillée
des flux advection/diffusion. RF-20, G0 et G-SOLVER restent ouverts.
