# Les grosses bulles au cœur de la mousse · 31 décembre 2026

Branche `feat/ecume-nids`, depuis `201418e7`. Demande de l'utilisateur : apprendre de
[ce message](https://x.com/jeantimex/status/2138428052870975759), de [foam](https://github.com/jeantimex/foam) (révision `85c35a9`) et de
[Intertidal](https://github.com/jeantimex/Intertidal) (révision `a79ac5c`), tous deux MIT. Lus, aucun code repris. Dessin seul : l'eau
et l'épaisseur de la mousse ne changent pas.

## Ce qu'ils nous apprennent

| Leur idée | Chez nous |
| --- | --- |
| Une grosse bulle naît petite et grossit par fusions, là où la mousse la tient de tous côtés. On regarde l'épaisseur la plus faible à 12 mm autour | **Repris** : nos tailles étaient tirées au sort, et les grosses se posaient au bord ou seules sur l'eau |
| Un coussin de mousse fine au pied des grosses bulles | **Repris** |
| L'air entre où un jet rapide rencontre une eau plus lente et assez profonde | À essayer : notre règle regarde le brassage et la crête, pas la profondeur |
| Une fente entre roche et eau trop fine pour une particule se vide et entasse l'eau : la compter comme de la roche | À vérifier sur nos deux roches, arrondies à la main pour l'éviter |
| Chaque bulle est une particule qui repousse ses voisines et fusionne au contact | Écarté pour l'instant : une seconde population à calculer. Nos bulles viennent d'un motif, porté par l'eau |

## Ce qui change (`foamNest`, `sampleDomeLayer`, `09-foam.wgsl`)

- Chaque bulle lit la mousse à 12 mm autour de **son** centre, dans quatre directions. La plus mince décide de son rayon : 1 mm sans mousse
  autour, jusqu'à 8 mm au cœur d'une plaque épaisse.
- Dans une plaque épaisse, les grosses bulles sont plus nombreuses ; elles ne traînent plus seules sur l'eau.
- Le repos reste nécessaire (`DOME_REST`) : dans l'eau battue, seulement de la mousse fine.
- On voit l'eau, plus sombre, à travers les grosses.
- Le bain moussant et l'écume laissée sur le sable ou la roche ne changent pas.

| Avant · après | |
| --- | --- |
| « Grand splash », 4 s | ![](bulles-nichees/grand-splash.jpg) |
| « La crique », vagues arrêtées à 8 s, vue à 13 s | ![](bulles-nichees/crique.jpg) |

## Mesures et contrôles

Durée d'une image, GTX 1070 partagée avec un autre projet : « Grand splash » 24,5 → 24,5 ms, « Plage » 15,2 → 15,3, « La crique »
14,9 → 14,8. Première visite sans écart net.

`foam-kinds-check` (durées mesurées inchangées), `cove-check --only=gather,views`, `laid-foam-check`, `aspect-check`, `foam-compare-check`,
`final-picture-check`, `tsc`, `oxlint`, 50 modules de shader, 1 233 tests. Pas de contrôle automatique de la place des bulles : jugée sur
images. M4 et Safari non mesurés.
