# Réfraction et reflets · 31 décembre 2026

Branche `feat/refraction-reflets`, depuis `201418e7`. Lot 6 de l'audit du 30 décembre. Dessin seul : l'eau ne change pas.

## Méthode

Une bulle est dessinée par-dessus l'image ; une bille est tracée, rayon par rayon, à travers le verre et la surface. Posées tour à tour au
même endroit, elles doivent se voir au même pixel. Six vues : par une vitre de face et de biais, par la surface, à angle rasant, l'œil
dans l'air du bac.

## Défauts trouvés et corrigés

| Défaut | Avant | Maintenant |
| --- | --- | --- |
| Bulles placées en ligne droite, sans réfraction | À 48 et 89 pixels de leur place par une vitre de biais, 15 et 31 par la surface (image de 960) | 0,8 à 2,8 pixels |
| Bille juste sous la surface | Un trou au sommet (303 pixels) | Pleine |
| L'œil dans l'air du bac | Aucune bulle dessinée | Dessinées, à 2,7 pixels |
| Vue qui tourne : l'anticrénelage suivait la vitre, pas ce qu'on voit au travers | 74 à 79 % du détail gardé | 80 à 81 %, plus proche de l'image fixe de 0,1 à 0,9 dB |
| Verre vu de biais | Reflétait le sol lointain de la pièce | Reflète la table ; à peine visible, aux angles rasants seulement |

Une bulle a jusqu'à trois images : par la vitre avant, par la vitre de côté, par la surface. Elle est cachée par ce qui se trouve devant
elle le long du rayon courbé, plus par ce qui est devant à l'écran.

| | |
| --- | --- |
| Bulle avant, bulle maintenant, bille au même endroit | ![](refraction/bulle-et-bille.jpg) |
| Bille sous la surface, avant et maintenant | ![](refraction/bille-sous-la-surface.jpg) |
| Galets, la vue tourne : avant, maintenant, image fixe | ![](refraction/galets-vue-qui-tourne.jpg) |

## Vérifié, sans rien changer

Le passage de la réflexion totale à la transparence aux angles rasants est juste. Reste une petite encoche sombre au coin bas du bac.

## Pour la suite

- Tout ce qui se dessine par-dessus l'image et se trouve dans l'eau se place par `imageOf` (`08-splashes.wgsl`), jamais par la seule
  projection de la caméra, et se cache par `imageShown`.
- La profondeur opaque notée avec l'eau est une longueur le long du rayon courbé (`bentOpaque`, `06-shading.wgsl`).
- L'anticrénelage choisit entre le passé de la surface et celui de l'objet vu au travers, sauf au contour de l'eau (`amidWater`).
- La cuve ronde et le bocal gardent la ligne droite : on n'y dessine pas de bulle.

## Mesures et contrôles

Durée d'une image, GTX 1070 partagée avec un autre projet, `compare-builds.mjs --mode pace` : bac au repos 14,3 → 14,5 ms, bois et pierre
18,5 → 18,3, grand splash 23,9 → 24,5, crique 63,3 → 65,6, souffleur 32,0 → 32,9, canard sous le jet 90,5 → 91,4, écume et bulles
17,1 → 17,1 (−1 à +4 %). Première visite sans écart net (entre −6 et +15 % selon la passe).

`scripts/refraction-check.mjs` (GPU, dix secondes) : les six vues, la bulle cachée derrière une bille et vue devant, la bille sans trou.
`render-reuse-check` attend désormais que la pause soit posée avant de compter : il échouait parfois au ralenti, avec l'ancienne
version aussi.

`tsc`, `oxlint`, 50 modules de shader, 1 233 tests ; sur la carte : image finale, réemploi, ouverture, ralenti, écumes, crique, souffleur,
lumière, gouttes, mer lumineuse, vues, contraste. M4 et Safari non mesurés.
