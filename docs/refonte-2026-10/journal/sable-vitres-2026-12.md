# L'écume laissée sur le sable et la roche, le voile d'eau sur les vitres · 30 décembre 2026

Branche `feat/sable-vitres`. Idées prises à [three-waterworks](https://github.com/voyager-so/three-waterworks) (MIT ou Apache-2.0,
`docs/COAST.md` et `src/particles/runoff.ts`, lus le 30 décembre), aucun code repris. Accord de l'utilisateur le même jour, jugement
avant toute fusion. Dessin seul : le solveur ne change pas d'un bit.

## L'écume laissée

L'écume vivait dans un champ porté par l'eau (`foamFieldStep`) : dès que la vague se retirait, elle partait avec elle. Elle reste
maintenant sur ce qu'elle a touché (`20-laid-foam.wgsl`).

1. Une valeur par endroit du sable (256 × 32) ou de la roche (la grille de son film), dans `wetMap` : l'épaisseur laissée.
2. Tant qu'une eau de moins de 3 cm couvre l'endroit, il prend l'écume qui flotte au-dessus.
3. Une fois à l'air, elle s'amincit en 1,3 fois la durée mesurée de l'écume en mer (choix visuel), plus vite sur une pente raide.
4. Elle est dessinée par le programme de l'écume flottante : mêmes bulles, même dentelle, qui s'ouvre en filets. Rien de plus dans
   l'image finale, déjà à ses 16 textures.

« Plage » n'avait presque pas d'écume à laisser : sa vague monte sans se rompre, et le bord de la nappe est trop mince pour que le solveur
le brasse. Ce bord prend donc de l'air tant qu'il avance (`swashEdge`, sable seulement, choix visuel) : la frange blanche des plages, et
la ligne qu'elle laisse au plus haut. Le sable se mouille désormais jusqu'au bout de cette nappe mince, comme la roche.

## Le voile sur les vitres

L'eau quittait la vitre en y laissant aussitôt des perles. Elle laisse d'abord un film continu (`18-glass-drops.wgsl`) : son bord haut
descend derrière elle, de 5 à 42 cm/s selon la bande de verre ; il s'ouvre aussi par des trous, et se rompt en perles, au plus tard
après 2 s environ. Chaque case de la grille des gouttes garde les secondes qu'il lui reste, lues chez ses voisines : la vitesse
ne dépend pas de la cadence. Il ondule très peu ce qu'on voit au travers.

## Défauts trouvés en route

- Le motif suivait la pente de la roche : la dentelle s'enroulait en volutes le long du relief. La même part de hauteur partout.
- Le premier voile avait un bord en escalier et marbrait le bois : son bord s'amincit maintenant en 0,07 s, ses rides descendent, trois fois plus faibles.
- `immersion-check` lisait la fin de `wetMap`, qui n'est plus le film du sable depuis les gouttes du 29 décembre. Il lit le bon endroit.

## Mesures

GTX 1070, 30 décembre, même eau, image à 60 Hz, contre la version en ligne (`compare-builds.mjs`) :

| Scène | Avant | Après |
| --- | --- | --- |
| La crique | 15,5 ms | 15,9 ms |
| Le souffleur | 17,4 ms | 17,7 ms |
| Plage | 16,8 ms | 16,5 ms |
| Rupture de barrage | 12,9 ms | 13,0 ms |
| Grand splash | 12,3 ms | 12,3 ms |
| Calme (seconde mesure, plus longue) | 8,0 ms | 8,1 ms |
| Piscine | 22,4 ms | 23,2 ms |
| Lâcher de balle | 9,9 ms | 10,1 ms |

De −2 à +3 %, à la limite de ce que le banc distingue. « Calme » donnait +10 % à la première mesure, +1 % à la seconde.

Contrôle `scripts/laid-foam-check.mjs` : la vague laisse de l'écume, une pause la garde, il n'en reste presque rien dix secondes après ;
le voile couvre 820 cm² une seconde après la rupture du barrage, 21 cm² à trois secondes. Repassés sans défaut : `glass-drops-check`,
`immersion-check`, `foam-kinds-check` (durées de l'écume inchangées), `cove-check`, `time-travel-check`, `opening-check` et
`final-picture-check` sur les scènes touchées ; 1 216 tests, 46 modules de shaders. Non mesuré sur le M4 ni sous Safari.

## Limites

- L'écume ne se dépose que sur le sable de « Plage » et sur les roches (crique, souffleur), et sur « L'île » depuis le 30 décembre (plus bas) ; pas
  sur les boîtes fixes des autres scènes.
- La plage n'a que 4 cm de large : sa frange ne se voit que de près et d'en haut.
- Le voile ne se dessine que sur la vitre tournée vers l'œil, comme les gouttes.

## L'île (30 décembre, branche `feat/canal-plage-ile`)

Les blocs droits de « L'île » gardent aussi l'écume. Une carte vue de dessus, 128 × 128 cases sur le bac, tient pour le bloc le plus haut de
chaque place l'écume laissée, puis l'humidité du sable (`updateLaidTop`, `topAt`, `topFilm`, à la place de la carte de la plage dans
`wetMap`). Le sable mouillé fonce et sèche en 7 s ; un flanc est aussi humide que le dessus voisin. Actif dans cette scène seulement
(`renderer.tops`, bit 8 de `F.calmLevel.w` ; le ménisque commence désormais au bit 16).

La petite vague d'ouverture ne mousse pas et ne passe pas sur la terre : l'effet vient avec un geste franc, à partir de 1,5 m/s environ.

## Couleurs et forme des bulles (30 décembre, branche `fix/bulles-mer`)

Vu par l'utilisateur dans « Le souffleur » : des bulles irisées comme dans un bain moussant. Les couleurs d'interférence étaient
appliquées à 75 % aux grosses bulles des trois mousses ; elles ne restent que dans le bain, où un savon tient un film assez mince. En
mer et au robinet la bulle ne reflète plus que la pièce. Une bulle réelle peut en montrer un instant juste avant d'éclater : négligé.
Sur la roche raide, les bulles étaient rondes sur le plan et donc étirées en ovales sur la pente ; elles sont maintenant mesurées sur
la surface (`stBubA.back`, cas `laid`). Le bain moussant est identique au pixel près dans la vue comparée (grand-splash, 3 s).
