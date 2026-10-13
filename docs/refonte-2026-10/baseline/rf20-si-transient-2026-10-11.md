# RF-20 — rupture de barrage et impact 2D calibrés en SI

11 octobre 2026. Le [pont transitoire](../../../src/next/rf20/legacyTransient2d.ts)
exécute deux familles du [manifeste SI](../../../src/next/rf20/manifest.ts)
sur le PBF CPU historique inchangé. Ce sont des diagnostics **préliminaires**,
pas une qualification RF-20 ou G-SOLVER. Le bac mesure 1 × 1 m, avec 1 m
d'épaisseur 2D ; `dx=1/32 m`, `ρ₀=1 000 kg/m³`, `g=9,81 m/s²`,
`dt=1/120 s`, 1 200 pas et graine `0x202026`. La conversion explicite
est `0,00284090909 m/unité héritée`. Cohésion et vorticité gardent leurs
coefficients empiriques historiques, sans équivalent SI établi.

La rupture commence par une colonne de `0,25 × 0,5 m` : 128 porteurs,
`0,125 m³` et `125 kg` nominaux. La séparation est retirée à `t=0`, sans
impulsion. L'impact place 512 porteurs dans un bain de `0,5 m` et 32 dans
une goutte discrète de rayon analytique `0,1 m`, dont le bas est à `0,75 m`.
La goutte discrète vaut `0,03125 m³`, soit `−0,53 %` face au disque
analytique extrudé ; ensemble, `544` porteurs, `0,53125 m³` et `531,25 kg`.

| Scène | Instant | Masse / volume nominaux | Front maximal x | Volume candidat reconstruit | Candidat hors bac / centres hors bac |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rupture | 0 s | 125 kg / 0,125 m³ | 0,2344 m | 0,12427 m³ | 0 / 0 |
| Rupture | 0,25 s | 125 kg / 0,125 m³ | 0,5538 m | 0,10583 m³ | 0,00641 m³ / 0 |
| Rupture | 0,5 s | 125 kg / 0,125 m³ | 0,9886 m | 0,10156 m³ | 0,00952 m³ / 0 |
| Rupture | 10 s | 125 kg / 0,125 m³ | 0,9886 m | 0,09113 m³ | 0,00842 m³ / 0 |
| Impact | 0 s | 531,25 kg / 0,53125 m³ | 0,9844 m | 0,53003 m³ | 0 / 0 |
| Impact | 0,167 s | 531,25 kg / 0,53125 m³ | 0,9886 m | 0,46387 m³ | 0,01068 m³ / 0 |
| Impact | 0,25 s | 531,25 kg / 0,53125 m³ | 0,9886 m | 0,49298 m³ | 0,01074 m³ / 0 |
| Impact | 10 s | 531,25 kg / 0,53125 m³ | 0,9886 m | 0,47058 m³ | 0,01135 m³ / 0 |

Le front de la rupture atteint la paroi droite vers `0,5 s` ; ce point ne
mesure ni la force ni la qualité de la réflexion. Le maximum de vitesse
à l'impact est `2,45 m/s` à `0,25 s`. Les populations et masses nominales
restent constantes dans les deux runs et leurs répétitions. Le champ de
surface candidat est échantillonné à `dx/4` depuis **les mêmes porteurs** :
sa variation ne démontre pas une perte physique de masse ou de volume.
Il dessine au contraire du volume hors du bac sans centre extérieur. Son
biais initial faible ne suffit donc pas à le valider en dynamique.

Les exports [rupture](../../../output/refonte-w1/rf20-si-transient/dam-break.json)
et [impact](../../../output/refonte-w1/rf20-si-transient/droplet-impact.json)
sont des bruts locaux ignorés, avec empreintes des sources, du manifeste et
de la fixture. SHA-256 respectifs :
`8a69274ce556e5ef89f40b78ffdbfbb49e8037132836ae1c3f2f76763df5c65a`
et `41ccbd824a631666fc2fc1cb0d9bb39b7091a3c88012ec2cd2f54f06435ee2eb`.
Répétitions identiques octet pour octet : Portly `tmp_cb1e8590` et
`tmp_c91aa722`, code 0. Deux tests ciblés, typage et premiers exports :
`tmp_5a3da5ef`, code 0. L0 global `tmp_e1584a1c`, code 0 :
1 591 tests/201 fichiers, lint, typage, build, paramètres, 2 232 liens
sans nouveau cassé et `git diff --check`.

`measurementStatus=preliminary`, `physicsVerdict=not-assessed` : il manque
un témoin indépendant de volume et de convergence du front, les impulsions
des parois, le travail de pression, la dissipation, la version 3D, la
convergence en résolution, les coûts GPU et les seuils approuvés. Les autres
variantes RF-20 et les portes G0/G-SOLVER restent ouvertes.
