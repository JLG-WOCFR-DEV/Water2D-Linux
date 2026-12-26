# La flaque se retire et laisse le bois humide (A3b, 26 décembre 2026)

Branche `feat/trace-humide`, lot 5 de la [feuille de route](../../../ROADMAP.md#point-du-25-décembre-2026--ordre-des-travaux).
À juger par l'utilisateur. En ligne le 26 décembre.

## Pourquoi la flaque doit d'abord reculer

Avant ce lot, l'eau tombée s'étalait puis restait figée : dans « Le galet et l'aquarium », elle ne quittait que 95 cases sur
6 700 mouillées (1,4 %). Une trace seule n'aurait rien montré.

## Le recul du bord

`spill/spread.ts` et `apic/spillSpread.wgsl` vont ensemble, au bit près.

- Une case du bord se retire quand le niveau moyen autour d'elle passe sous 1,2 mm : 2 ℓc sin(θ/2) pour un angle de recul de
  26°. Le bord avance à 2,2 mm : entre les deux il tient, comme sur du vernis. Choisi à l'œil dans cette plage.
- Une pointe se retire d'abord, un creux en dernier (`STRAIGHT`, `BEND`). Sans cela, une flaque ronde perdait sa rondeur.
- L'eau passe aux cases voisines qui ne reculent pas, 63 % en 0,25 s. Un filet mince se rassemble en gouttes. Rien ne se perd.
- Aucun état nouveau pour l'eau : le retour arrière est inchangé.

| Eau versée | 1 mL | 5 mL | 10 mL |
|---|---|---|---|
| Aire atteinte, puis au repos | 4,8 puis 4,8 cm² | 41,2 puis 36,4 cm² | 107 puis 80,7 cm² |

## Le bois humide

- `apic/spillGlow.wgsl` garde par case, une fois par quantum, l'humidité du bois (15 bits) à côté de la lueur de l'eau (16 bits au
  lieu de 24) : entière sous l'eau, puis perdue à pas constant en 25 s. L'eau ne la lit pas.
- Elle entre dans les points de reprise du retour arrière.
- Au dessin (`14-desk-water.wgsl`, `tableColour`) : le bois est plus sombre, moins que sous l'eau, et un peu plus luisant. La
  trace garde le contour qu'avait l'eau et pâlit d'un bloc. Aucune texture ni liaison de plus.
- Vingt-cinq secondes est un choix : un vrai film met des minutes à sécher.

## Contrôles

`spill-spread-check` (loi identique sur processeur et carte, 10 000 pas sans perte), `tests/nextSpillSpread.test.ts` (le film se
retire puis tient). Le centre d'une flaque de 5 mL se déplace de 0,53 case, contre moins de 0,5 avant : le bois retient un côté
plus que l'autre ; le test suit maintenant le critère de la fiche, une case.

Tous passent le 26 décembre : 1 143 tests ; `spill-transfer`, `spill-flight`, `spill` (sept cas), `glowing-sea`, `time-travel`,
`rest`, `first-minute`, `tries`. `desk-water-check` connaît maintenant le bois humide : une case quittée doit être plus sombre
que le bois sec (67 sur 67 à 5 s), une case jamais mouillée inchangée (37 079 sur 37 079).

Coût sur la GTX 1070, table de 256 × 236 cases, 600 passes d'affilée, quatre mesures en alternance avec l'ancienne version :
étalement 0,15 ms par pas avant et après, mémoire du bois 0,006 ms par pas.

En qualité haute, dans la même scène : pas de damier ; la flaque du coin, épaisse, ne recule presque pas et ne laisse donc
presque pas de trace.

## Reste

- L'eau n'avance pas plus facilement sur le bois déjà humide.
- A5, l'eau qui glisse sur la face du verre jusqu'à la flaque.
- Non mesuré sur le M4.
