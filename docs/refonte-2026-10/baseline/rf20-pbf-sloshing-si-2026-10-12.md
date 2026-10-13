# RF-20 — ballottement des particules PBF 2D en repère SI

12 octobre 2026. Le [harnais](../../../scripts/rf20-pbf-slosh-si.ts)
pilote l'ancien PBF CPU 2D, sans modifier le moteur historique. Il reprend
le [calibrage SI du repos](../../../src/next/rf20/legacyRest2d.ts) : bac de
1 m, colonne initiale de 0,5 m, 512 particules de 0,9765625 kg, gravité
9,81 m/s², pas `1/120 s`, pas d'émetteur, drain, corps ou guide de vagues.
Le noyau PBF, la vorticité et la cohésion restent les lois historiques.

Le réseau de particules repose pendant 240 pas (2 s). Ses vitesses sont
ensuite réinitialisées avec une impulsion horizontale uniforme de 0,05 ou
0,35 m/s, suivie pendant 600 pas (5 s). La première amplitude approche
le régime linéaire ; la seconde correspond à l'élan de la sonde MPM f64,
mais les états de repos des deux solveurs ne sont pas équivalents. Le centre
de masse horizontal est lu toutes les dix étapes ; les périodes sont les
écarts entre passages de même sens par le centre du bac. Chaque impulsion
repart d'une simulation indépendante avec la même graine.

| Itérations PBF | Aire candidate fraîche → après repos, m² | Centre de masse vertical après repos, m | Impulsion, m/s | Périodes observées, s | Médiane, s |
| --- | ---: | ---: | ---: | --- | ---: |
| 3 | 0,49927 → 0,44305 | 0,21078 | 0,05 | 1,0577 ; 1,1414 ; 1,1603 | 1,1414 |
| 3 | identique | identique | 0,35 | 1,0488 ; 1,0960 ; 1,2224 | 1,0960 |
| 4 | 0,49927 → 0,44684 | 0,21312 | 0,05 | 0,9397 ; 1,0903 ; 1,1718 | 1,0903 |
| 4 | identique | identique | 0,35 | 1,1039 ; 1,1341 ; 1,1955 | 1,1341 |

La période linéaire théorique à **0,5 m** est `1,18182 s`. Les hauteurs
latérales estimées **après repos** sont déjà `0,422/0,431 m` à trois
itérations et `0,438/0,440 m` à quatre. Les comparer sans corriger le
changement de profondeur ou les oscillations transitoires surestimerait la
précision du solveur. À trois itérations, l'aire reconstruite candidate
baisse de **11,26 %** pendant le repos ; à quatre, de **10,50 %**. Le centre
de masse descend de `0,25 m` initial à `0,211/0,213 m`, observation
indépendante du calcul d'aire qui confirme le tassement. Le nombre de
particules reste 512 et aucun voisin omis n'est relevé. Quatre itérations
améliorent un peu le repos mais ne suppriment pas ce défaut.

L'aire utilise le champ candidat Zhu–Bridson calculé depuis les mêmes
particules ; ce n'est ni un SDF certifié ni une mesure exacte du volume.
La hauteur de flanc est une médiane de sommets de colonnes de particules,
également approximative. La sonde donne une **ligne de base avant correction**,
pas une qualification de période, de réflexion ou de volume. Elle n'inclut
pas le travail du piston, les réactions des parois, une étude de résolution,
un GPU/3D ni les sept scénarios RF-20. RF-20/23/25 et G-SOLVER restent ouverts.

Les sorties locales ignorées par Git sont
`output/refonte-w1/rf20-pbf-slosh-iterations-3.json` et
`output/refonte-w1/rf20-pbf-slosh-iterations-4.json`, SHA-256 respectifs
`e6fe9b302bb691d43aa345de0d015070bf3f3fd1358f58bf52044de83b5e0e7d`
et `836be214a01f62b0ee7406ead9d1199986214c27591e9c6acced0b7f0ca4402d`.
Une seconde exécution à trois itérations est identique octet pour octet
(`tmp_20ffc603`/`tmp_326aa75b`, codes 0). Quatre itérations :
`tmp_c6edadc2`, code 0. Les premiers bruts sans relaxation et avant
l'option d'itérations restent locaux et ne sont pas utilisés pour ce bilan.

Reproduction via Portly, une campagne CPU à la fois :

```sh
portly status
portly temp './node_modules/.bin/vite-node scripts/rf20-pbf-slosh-si.ts --output output/refonte-w1/rf20-pbf-slosh-reprise.json --iterations 3' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```
