# Les gouttes sur les vitres se rassemblent et coulent · 29 décembre 2026

Branche `feat/gouttes-vitres`. Demande de l'utilisateur : l'humidité collée aux bords doit se regrouper en gouttes et couler dans l'eau.

## Ce que c'était

De l'eau seulement dessinée (R13, 15 décembre) : des perles tirées au sort sur la vitre, immobiles, effacées sur place en une minute. Dans
le solveur il ne restait rien d'accroché : « Rupture de barrage », 65 255 particules, toutes gardées, dont 28 lentes contre une vitre à
plus de deux mailles au-dessus du niveau après 5 s. Le bac n'a donc jamais perdu de masse.

## Ce que c'est

`18-glass-drops.wgsl`. Chaque vitre porte une grille de cases de 4,5 mm, une goutte par case au plus : position, volume, vitesse.

1. L'eau quitte une case : elle y laisse une perle de 0,65 à 1,7 mm de rayon.
2. Tant que le film est mouillé, une perle va vers la plus grosse à sa portée. Celles qui se touchent n'en font qu'une, volumes ajoutés.
3. Au-dessus de 1,9 mm environ (cela varie d'un point du verre à l'autre), la goutte se décroche et court d'autant plus vite qu'elle est
   grosse. Elle prend les perles sur son chemin et laisse une traînée qui s'efface en 1,6 s.
4. Le verre retient de moins en moins (constante de 14 s) : les petites finissent par descendre aussi.
5. À la surface ou au pied de la vitre, la goutte rejoint l'eau.

`aimDrops` décide où va chaque goutte, à moins d'une case ; `gatherDrops` fait ramasser à chaque case ce qui lui arrive : aucun volume ne se
perd entre les deux. La gravité de l'expérience commande le sens. Rien en pause ; tout s'efface au retour arrière, comme avant.
Ces gouttes ne sont pas retirées au solveur : 6 mL au plus sur 3 L, soit 0,2 %, que le bac compte toujours.

## Mesures (GTX 1070, `scripts/glass-drops-check.mjs`)

| Rupture de barrage | 1,2 s | 2 s | 3 s | 5 s | 8 s | 14 s | 30 s |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gouttes, quatre vitres | 2 356 | 1 580 | 1 272 | 1 359 | 1 070 | 864 | 241 |
| Eau accrochée (mL) | 6,6 | 6,3 | 5,0 | 3,6 | 2,4 | 1,9 | 0,2 |
| La plus grosse (rayon, mm) | 3,4 | 4,2 | 4,4 | 4,2 | 3,0 | 3,9 | 1,7 |

Coût du dessin, avec puis sans aucune goutte : 5,13 contre 4,85 ms par image (« Rupture de barrage », 3 s), 5,70 contre 5,60
(« Grand splash »). Le solveur n'est pas touché.

## Limites

- Comme avant, on ne voit que les gouttes de la vitre par laquelle entre le regard, pas celles des vitres du fond.
- Rien dans le bocal, la cuve ronde et les aquariums de table (`wetGlassOn`), ni sur les boîtes et les objets.
- Les constantes (retenue, vitesse, durées) sont réglées à l'œil, pas mesurées. Ni M4, ni Safari.
