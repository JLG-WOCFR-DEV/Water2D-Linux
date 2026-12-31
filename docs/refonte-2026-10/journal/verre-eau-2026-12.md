# Le verre d'eau · 31 décembre 2026

Branche `feat/verre-eau`. 50ᵉ expérience (`verre-eau`, `content/scenes/glassScene.ts`), acceptée le 31 décembre après l'étude des
[bulles sous l'eau](bulles-verre-2026-12.md) : un verre droit à pied épais se remplit au robinet, quatre fois plus lentement que dans la
vie. Inspiré du verre de [foam](https://github.com/jeantimex/foam), aucun code repris.

## La scène

- Verre de 64 mm de diamètre intérieur et 95 mm de haut, paroi de 2 mm, pied de 12 mm. Un doigt d'eau au départ, car le calcul ne sait
  pas ouvrir une cuve vide ; le robinet ajoute 0,2 litre en 4,8 s et s'arrête seul.
- `world.pouredLitres` : une cuve ronde n'accepte un robinet qu'avec sa mesure. Elle règle la maille et la réserve de particules pour le
  verre plein, et le nombre de sous-pas pour la vitesse du filet.
- `world.footMetres` : l'épaisseur du pied ; les autres cuves rondes gardent leur fond mince.
- `OPENING_RATES` (`play/openings.ts`) : la vitesse du temps à l'ouverture, ×0,25 ici ; le visiteur la change comme ailleurs.

## L'image

- Le pied est tracé en vrais rayons, renvoyés entre la table et l'eau jusqu'à leur sortie (`acrossFoot`, `06-shading.wgsl`).
- Le robinet se tient sur la table derrière le verre et se voit à travers lui (`tapBehind`).
- Une bulle se place là où la paroi ronde la montre (`imageThroughWall`, `08-splashes.wgsl`), élargie comme par une loupe. Cela vaut pour
  toutes les cuves rondes.

## Les défauts trouvés en chemin

| Défaut | Cause | Correction |
| --- | --- | --- |
| Presque pas de bulles : 3 naissances par pas | Un filet de 5 mm se lit « peu dense » jusque dans l'eau (0,30 à 0,45) : ses bulles étaient prises pour de l'air et effacées ; et elles naissaient sur le chemin parcouru, donc au-dessus de la surface | `bubbleWater`, `entersPool` : l'eau autour du filet décide. 29 naissances par pas |
| Une nappe blanche sur l'eau du robinet | Le brassage et chaque bulle éclatée nourrissent l'écume, à une échelle faite pour un bac | `foamKept` : 4 % dans le verre (choix visuel) |
| Des bulles qui tournent sans fin sous la surface, en Haute | Un flocon d'écume retombé sous l'eau redevenait une bulle, puis un flocon | Dans le verre, il se dissout |
| Filet en perles en qualité Haute | Toute l'eau d'un pas quittait le bec à la même vitesse ; les paquets s'écartaient en tombant | `streamFall` : la première sortie tombe déjà. Seulement avec `pouredLitres` |
| Deux taches grises vues de haut | Bulles dont aucun rayon ne passe par la paroi, dessinées quand même | Elles ne le sont plus |

MESURES
