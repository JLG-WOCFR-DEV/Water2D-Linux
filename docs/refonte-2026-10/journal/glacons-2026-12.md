# Glaçons qui clignotent, « L'île », premier allumage du laser (31 décembre 2026)

Branche `fix/glacons-ile-laser`. Dessin et préparation des programmes seulement : le solveur n'est pas touché.

## Glaçons

**Défaut** (capture de l'utilisateur) : un glaçon qui flotte se couvrait de taches brunes et bleues qui changeaient à chaque image.

**Causes**, dans `throughBody` (`06-shading.wgsl`) :

1. Un rayon entré par l'air et sorti sous l'eau (ou l'inverse) gardait le milieu d'entrée : la lumière était renvoyée dans
   la glace à tort. Le milieu est maintenant relu à la sortie, une maille et quart plus loin que la face (`wetBeside`).
2. Sous l'eau, le reflet d'une face montrait la pièce (le brun). Il suit maintenant l'eau (`mirror`, `partialReflection`).
3. De l'eau à la glace en rasant, le rayon rebondissait sur la face jusqu'à épuisement : il va tout droit (les deux indices
   se valent presque, 1,33 et 1,31).
4. Un rayon qui longe une face n'en trouvait pas la sortie en 24 pas : elle se cherche depuis l'autre côté (formes convexes).
5. Après trop de rebonds internes, la lumière était remplacée par la pièce : elle sort désormais tout droit.

**Mesures** (GTX 1070, « vagues », carré de 320 pixels autour de l'objet, pixels qui sautent de plus de 40 niveaux d'une image à
la suivante) : glaçon vu de haut 2 440 → 88, glaçon dans la vinaigrette 1 132 → 645, prisme 170 → 126, bille 49 → 52. Image avec un
glaçon de près : 7,6 ms avant comme après. Sans objet transparent, l'image est la même au bit près (« vagues », canard et cube).

**Reste** : quelques pixels sombres isolés sur l'arête, que l'anticrénelage fond en usage normal.

Contrôle : `scripts/clear-body-check.mjs` (l'ancienne version y échoue).

## « L'île » et la plage

L'air faux trouvé dans la roche de « La crique » n'y est pas : 0 cm³ en Standard (3 s et 8 s) et en Haute pour « L'île », 0 cm³ en
Standard pour « La plage ». Rien à corriger. `scripts/rock-gaps-check.mjs` accepte maintenant les boîtes posées de travers et
contient « L'île ».

## Laser

Son programme (`USES.laser`) et ceux de la lumière dans l'eau se préparent dès que le menu Lumière s'ouvre (`prepareLaser`,
`compileLaser`), là où un laser peut s'allumer. Paquet construit, première visite, GTX 1070, du clic au rayon vert :

| Menu ouvert depuis | Attente |
| --- | --- |
| 0 s | 8,4 s |
| 3 s | 5,4 s |
| 6 s | 2,4 s |
| 10 s | 0,6 s |

Pendant la préparation l'image reste à 60 i/s, avec une seule image longue (0,2 s) juste après l'ouverture du menu.
Non mesuré sur le M4 ni dans Safari.
