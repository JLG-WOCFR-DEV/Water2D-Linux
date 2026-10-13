# RF-20/23/31 — volume transitoire et seuil de surface du MPM extérieur

12 octobre 2026. L'[audit reproductible](../../../scripts/rf23-volume-trace-audit.mjs)
lit les états **acceptés** aux checkpoints des deux trajets Metal
[RF-23](../../../scripts/rf23-exterior-box-gpu.mjs). La nouvelle trace
conserve positions et `V₀J` par particule ; sans cette clé, les résultats
physiques complets sont identiques aux témoins précédents. Captures Portly
`tmp_2938620d` (huit particules) et `tmp_b194583d` (une), code 0, aucune
erreur GPU/page. Les bruts locaux ignorés sont
`output/rf31-iso-trace-{8,1}.json` et
`output/rf23-volume-trace-audit.json` ; l'audit se relance avec
`node scripts/rf23-volume-trace-audit.mjs --eight output/rf31-iso-trace-8.json --one output/rf31-iso-trace-1.json --output output/rf23-volume-trace-audit.json`.

La masse et le nombre de particules restent constants sur ces trajets, mais
la somme `ΣV₀J` change. Les rapports ci-dessous comparent **le volume courant
du solveur** au volume initial, et non une mesure de maillage :

| Cas | Avant contact du plateau | Après contact / atterrissage | Plage observée |
| --- | ---: | ---: | ---: |
| Huit, `V₀=0,000512 m³` | pas 400 : 0,914573 (−8,54 %) ; premier effet du sol au pas 443 | pas 500 : 1,308356 (+30,84 %) | 0,914573–1,308356 |
| Une, `V₀=0,000200 m³` | pas 400 : 1,000989 (+0,10 %) ; premier effet du sol au pas 448 | pas 515 : 0,607119 (−39,29 %) | 0,607119–1,068258 |

Le trajet à huit particules échantillonne déjà une réaction verticale des
parois au pas 376 (`0,00855 kg·m/s` sur ce pas), alors que le trajet à une
particule n'en échantillonne aucune jusqu'au pas 426. « Avant effet du sol »
ne signifie donc pas « sans contact » pour le groupe de huit ; cette
coïncidence guide le prochain essai mais n'établit pas la cause du volume.

Sur une grille d'audit fixe de `85×75×60`, voxels de `0,02 m`, le noyau
normalisé intègre `ΣV₀J` à au plus `0,00277 %` d'erreur relative aux
checkpoints. Cela vérifie le raster, **pas** la conservation physique du
volume. Un seuil choisi au départ pour représenter environ le volume de
repos donne 64 cellules dans le cas à huit particules ; avec ce même seuil,
il en donne 50 au pas 100 et **zéro dès le pas 200**, alors que l'eau est
encore présente. L'isovaleur ajustée au volume initial passe de `0,159671`
à `0,068872` entre les pas 0 et 500. Pour une particule, le seuil fixe
passe de 24 cellules initiales à zéro au pas 515 ; la grille ne peut pas
représenter exactement les 25 cellules demandées au départ à cause d'ex æquo.

Ces chiffres sont un diagnostic de seuil et de déformation, pas une preuve
de disparition dans un maillage ni de continuité visuelle. Une isovaleur
recalibrée à chaque checkpoint masque la dérive de `ΣV₀J` et ne corrige
pas le solveur. Deux essais exploratoires à `20 kPa`, avec une particule
(`tmp_f6d156a3`) et deux par axe (`tmp_8d6fad5a`), ont été refusés au
contrôle de cadence pour désaccord sur `J` ; ils n'isolent ni la pression
ni le contact comme cause.

**Suite RF-20/23 :** séparer la contribution de la loi volumétrique, du
transfert APIC et des parois/contacts au moyen d'un trajet libre puis de
contacts contrôlés ; vérifier `ΣV₀J`, masse, impulsion et énergie à chaque
étape avant de figer la surface RF-31. Comparer ensuite un seuil constant,
un seuil calibré et le volume du maillage sur la même suite de snapshots.
RF-20/23/31, G-SOLVER, G-RENDER et G0 restent ouverts.
L0 `tmp_ad32a598`, code 0 : lint/typage/build, 1 735 tests/228 fichiers,
paramètres exacts, 2 671 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.
