# Lumière sur le sable, la roche et les boîtes · 31 décembre 2026

Branche `feat/lumiere-matieres`, depuis `35b6b5f5`. Lot 5 de l'audit du 30 décembre. Dessin seul : l'eau ne change pas.

## Caustiques en hauteur

La carte des caustiques est celle du fond. Un point plus haut y lisait la valeur juste en dessous de lui, à pleine force, quelle que
soit son inclinaison : barres verticales irisées sur les flancs de « L'île », fausses paillettes sur la roche immergée.

- **Position** : le rayon qui touche le point aurait continué jusqu'au fond ; c'est là qu'on lit la carte (`causticRGB`).
- **Mise au point** : la lumière n'a pas fini de se rassembler. À la profondeur d sur D, une concentration c au fond vaut
  1 / (1 + d/D · (1/c − 1)). La carte garde pour cela l'épaisseur d'eau traversée (deux canaux de plus, `CAUSTIC_FORMAT`).
- **Inclinaison et ombre** (`solidLight`) : avec un soleil, seule sa lumière directe est concentrée, selon la pente, et les objets lui
  font de l'ombre ; sous l'eau il arrive réfracté. Sans soleil, seule la part venue d'en haut l'est.

Contre des rayons tracés un à un sous une surface ridée ([rayons.py](lumiere-solides/rayons.py), 12 cm d'eau, quatre états de surface) :

| Lecture | Corrélation avec la vraie lumière, à mi-profondeur | Écart moyen |
| --- | --- | --- |
| Avant : juste en dessous | −0,25 à 0,61 | 0,11 à 0,86 |
| Le long du rayon, à pleine force | 0,92 à 0,99 | 0,07 à 0,45 |
| **Le long du rayon, mise au point corrigée** | **0,93 à 0,99** | **0,01 à 0,15** |

Des cartes à plusieurs profondeurs feraient mieux (0,99 et plus) pour quatre dessins au lieu d'un : écarté, le gain ne se verrait pas.

## Sable et pierre mouillés

- **Sable** (`shadeSand`, « Plage », « L'île », pente du canal d'essai) : juste quitté par l'eau, il garde un film qui reflète la fenêtre et
  le soleil. Le film s'enfonce en deux à quatre secondes ; le sable reste foncé plus longtemps, comme avant (7 s).
- **Sous l'eau**, il n'y a plus de film : la pierre, l'émail et le sable n'y ont presque plus de reflet (`solidF0`), l'eau étant des deux
  côtés. Les coupes contre les vitres restent sèches.

| Avant · après | |
| --- | --- |
| Sable, une seconde après la vague | ![](lumiere-solides/sable-film.jpg) |
| Flancs de « L'île » | ![](lumiere-solides/ile-flancs.jpg) |
| Roche immergée, « La crique » | ![](lumiere-solides/crique-immergee.jpg) |

## Mesures et contrôles

Durée d'une image, GTX 1070, `compare-builds.mjs --mode pace` : crique 15,0 → 15,0 ms, plage 15,3 → 15,5, île 15,4 → 15,3, moulin
30,2 → 30,4, bac au repos 8,0 → 8,0, bois et pierre 11,0 → 11,2, canal d'essai 43,5 → 44,9 (−1 à +3 %, dans le bruit d'une carte
partagée).

Nouveau contrôle `scripts/solid-light-check.mjs` (GPU, trente secondes) : le sable reflète la fenêtre après la vague et plus ensuite ; le flanc
sombre de « L'île » est régulier à 1,4 % près (21,4 % avant). L'ancienne version y échoue. `atmosphere-check` lit la carte des
caustiques à son nouveau format.

`tsc`, `oxlint`, 50 modules de shader, 1 233 tests ; sur la carte : image finale, réemploi, ouverture, écume laissée, gouttes, crique, canal,
lumière, ambiances, vues, contraste. M4 et Safari non mesurés.
