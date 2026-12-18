# E1b : le bac pilote (17 décembre 2026)

Fiche : [E1b dans la feuille de route des environnements](../roadmap-environnements-2026-12.md#e1b--bac-pilote),
points 1 à 3 et 5. La fiche donnait les points 1 à 3 à Neon : l'utilisateur les a confiés à Claude. Base `1f79587b`,
branche `fix/water-realism`. Mesures au banc (`realism-bench.mjs --preset=pilot`, `--exact`, avec `--flux`), GTX 1070,
Vulkan, Standard (65 k, maille de 7,2 mm), sans calme. Non mesuré sur le M4.

## Le pilote

[`aquariumTableScene.ts`](../../../src/next/content/scenes/aquariumTableScene.ts), en trois largeurs :
`aquarium-table`, `aquarium-table-moyen` et `aquarium-table-etroit`.

- **Repris de `debordement`.** L'eau douce, la gravité verticale et le bureau horizontal. Les quatre vitres, épaisses
  de deux mailles, avec le bord à 10,82 cm. L'ouverture de 21,6 × 14,4 cm. Les 9,9 cm d'eau, soit 9,4 mm sous le bord,
  environ 290 mL jusqu'au ras. Le volume d'eau ne change pas, donc la maille non plus : les trois largeurs se comparent
  au même pas, avec les mêmes particules et le même geste.
- **Changé.**
  - Plus de robinet : le geste est le lâcher du galet.
  - Le domaine monte à 40 mailles, 28,8 cm au lieu de 21,6. Le galet, une sphère de granite de 3,5 cm de rayon, est
    lâché à 20 cm, son pied à 6,6 cm au-dessus de l'eau. Il entre dans l'eau à environ 1,1 m/s. Dans `debordement`,
    il ne pouvait tomber que de 1,6 cm.
  - Les rebords du plateau, hauts de 2,9 cm, restent contre les côtés du domaine. Entre le verre et le rebord, il y a
    10 mailles (7,2 cm, comme `debordement`), 6 mailles (4,3 cm) ou 3 mailles (2,2 cm).
- **Alignement.** Chaque face de boîte tombe à 0,2 mm d'un plan de la grille, du côté ouvert.
- **Hors accueil.** Le pilote n'existe que dans une version de développement. Le banc l'ouvre par
  `#/play/aquarium-table`. Aucune liste, carte ou parcours ne le montre, et la version publiée ne le connaît pas.

Test : [`nextAquariumTable.test.ts`](../../../tests/nextAquariumTable.test.ts). Il vérifie que la version large garde
exactement les boîtes de `debordement`, la même maille dans les trois largeurs, les faces sur la grille,
et l'accès par la route sans entrée au catalogue.

## Correction du moteur : le galet contre le verre

**Le défaut.** Lâché à 20 cm, le galet s'arrêtait net à 17,1 cm, en l'air, 2,8 cm au-dessus du bord. Le moteur
traitait un corps de forme (galet, canard, cube) contre une boîte fixe comme un cube grossi de 1,8 rayon le long de
chaque axe. Pour le galet, ce cube faisait 12,6 cm de côté. Il se posait donc sur le haut des vitres, à 6,3 cm de leur
arête, ou bien il était repoussé vers le milieu.

**Conséquence pour E1a.** Les galets des cas A2 et A3 étaient ramenés près du centre du bac. Le galet d'A2, lâché en
(5,0 ; 2,0 cm), finissait en (4,5 ; 0,9 cm). Les cas « coin » d'A3 n'étaient donc pas dans un coin. C'est pourquoi A2
et A3 sortaient presque le même volume (76 mL). Les chiffres d'E1a valent pour ces positions-là.

**La correction** (`fixedObstacles.wgsl`, `shapeContacts.wgsl`, `apic3d.wgsl`).

- **Contact par la forme.** Le corps touche les boîtes fixes par les 256 points de sa surface, comme il touche les
  parois du bac. Le point le plus enfoncé est repoussé selon la normale de la face la plus proche, avec le même rebond
  et le même frottement qu'aux parois.
- **Anti-traversée.** Le balayage continu du centre reste en place, mais avec une portée de 0,35 rayon. Il empêche
  seulement le centre de traverser une boîte mince. Les formes cuites ne s'approchent pas à moins de 0,6 rayon de leur
  origine.

**Résultats.**

- Lâché à 20 cm, le galet tombe dans l'eau.
- Lâché à 8,5 cm d'axe, à cheval sur le bord, il touche l'arête du verre et glisse vers l'intérieur.

**Ce qui change ailleurs.** Toutes les scènes où un corps touche une boîte fixe : les vitres de `debordement`, les
vasques de la fontaine, la cloison des vases et les becs. Aucune scène écrite ne commence avec un corps et une boîte
fixe, donc seuls les objets ajoutés par le visiteur sont concernés. Je n'ai pas requalifié ces scènes une à une, et
leurs bits ont pu changer. L'ancien chemin des sphères sans dynamique de forme ne change pas.

## Mesures

Un geste : le galet lâché à 1 s. Une particule vaut 46,7 µL. « Dehors » compte l'eau hors de l'emprise de
l'aquarium ; « table », l'eau à moins de deux mailles du plateau.

| Cas | Dehors | dont table | Sorties x− / x+ / z− / z+ | Entrées | `throughWall` |
| --- | --- | --- | --- | --- | --- |
| large, repos 20 s | 0 | 0 | 0 | 0 | 0 |
| large, +1 s | 158 mL | 133 mL | 221 / 1 054 / 615 / 1 549 | 50 | 0 |
| large, +3 s | 172 mL | 167 mL | 330 / 1 135 / 715 / 1 639 | 140 | 0 |
| large, +8 s | 190 mL | 183 mL | 387 / 1 265 / 915 / 1 751 | 250 | 0 |
| moyen, +8 s | 190 mL | 184 mL | 394 / 1 290 / 933 / 1 742 | 279 | 0 |
| étroit, +8 s | 192 mL | 185 mL | 370 / 1 281 / 958 / 1 771 | 210 | 0 |
| large, coin droit (5,8 ; 2,2 cm), +3 s | 195 mL | 191 mL | 362 / 1 643 / 963 / 1 307 | 97 | 0 |
| large, coin gauche (−5,8 ; 2,2 cm), +3 s | 188 mL | 184 mL | 1 484 / 339 / 995 / 1 311 | 99 | 0 |

Les trois largeurs restent sèches au repos.

Eau près des limites artificielles, à moins de 1,5 maille du plafond ou des côtés du domaine au-dessus du plateau, au
cas +3 s :

| Largeur | Cellules | Au pire quantum | À +3 s | Plafond | Solveur, ms par quantum |
| --- | --- | --- | --- | --- | --- |
| large | 63 × 45 × 53 | 649 particules (30 mL) | 55 | 0 | 13,6 à 14,9 |
| moyen | 55 × 45 × 45 | 985 (46 mL) | 79 | 0 | 13,8 à 14,6 |
| étroit | 48 × 44 × 38 | 1 309 (61 mL) | 83 | 0 | 13,1 à 13,3 |

Les dimensions de grille sont celles que rapporte le banc. Les temps du solveur ne sont qu'indicatifs : le GPU de la
machine n'était pas réservé.

**Ce qu'on en tire.**

- **Un débordement de référence existe.** Le galet de 20 cm fait sortir environ 160 mL en une seconde, puis 190 mL. Le
  résultat est le même dans les trois largeurs à 1 % près, et il est reproductible : même scène, même bit, comme en
  E1a. Aucune perle n'est ajoutée : ce que montre l'image, c'est l'APIC seul.
- **Le côté du galet domine,** mais les deux grandes faces z laissent passer autant d'eau que lui. Les coins sont en
  miroir à 3,6 % près.
- **Aucune vitre n'est traversée et le plafond reste libre** (pic à 24 à 26 cm pour 28,8). Exception : dans le cas du coin gauche,
  quelques particules, trois au plus à la fois, frôlent le plafond.
- **La largeur ne change pas l'eau qui sort, elle change ce qu'elle devient dehors.** Les embruns atteignent les côtés
  du domaine au-dessus du rebord dans les trois largeurs, même la plus large : environ 30 mL au pire moment. Ils se
  posent sur le haut des rebords, où on les voit en perles. Contre la paroi invisible, ils ne peuvent pas tomber de
  l'autre côté. Le plateau étroit double ce contact. Il ne fait rien gagner de mesurable au solveur, qui reste à
  13–15 ms par quantum dans les trois cas : le coût suit les particules, pas les mailles d'air.
- **Choix proposé : la largeur `large`.** La version étroite est écartée selon la règle de la fiche : une éclaboussure
  y rebondit sur une limite invisible. Les trois largeurs ne passent cette règle que si l'eau qui franchit le rebord
  sort de la simulation. Le transfert vers la table (E2) devra donc aussi recevoir ce qui passe par-dessus les rebords,
  et non seulement ce qui touche le sol.

[Impact +1 s, vue générale](../revue/2026-12-17/E1b-pilote-impact-1--general.jpg) ·
[impact +8 s, gros plan](../revue/2026-12-17/E1b-pilote-impact-8--gros-plan.jpg) ·
[coin droit +3 s, gros plan](../revue/2026-12-17/E1b-pilote-coin-droit--gros-plan.jpg)

## Banc

- `--preset=pilot` contient, pour chaque largeur, le repos et l'impact à +1, +3 et +8 s. La largeur `large` a aussi les
  deux coins.
- `flux.limits` compte les particules près des limites artificielles, en particules-quanta.
- `limitsMost` donne le pire quantum, `limitsLast` l'état à la fin.
- `flux.peakMetres` donne la hauteur de la particule la plus haute.

## Reste

- **Part de Claude** (point 4) : le galet saisissable, « Lâcher le galet » au clavier, la lisibilité en portrait, et
  l'aide qui disparaît après le premier geste.
- **La marge de 5 mm** (deuxième essai du point 2). Monter l'eau change la maille. Abaisser le bord de 4 mm le sort de
  la grille. Le plan le plus proche laisse 2,3 mm de marge.
- **Qualification sur le M4**, et le coût par noyau.
