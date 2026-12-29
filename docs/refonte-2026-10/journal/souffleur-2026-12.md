# Le souffleur, seconde roche (29 décembre 2026)

Branche `feat/seconde-roche`. 47ᵉ expérience, `souffleur` (`src/next/content/scenes/blowholeScene.ts`) : la vague s'engouffre dans une
grotte et jaillit par une cheminée. La vitre avant coupe la grotte en deux, on suit l'eau tout du long.

Aucun moteur nouveau : la roche est décrite par `world.rock`, comme celle de la crique, et creusée de trois ellipsoïdes (grotte, gorge,
cheminée).

## Ce qui décide du jet

- **Le rythme.** À 0,88 Hz, le balancement propre du bac s'ajoute à chaque poussée. « Hors résonance » dans le menu Forces : plus rien ne
  sort. Les vagues brèves de la crique donnaient des jets faibles.
- **Le fond de la grotte.** Trop plat, il laissait à l'arrière une fente plus fine qu'une maille (17,7 mm). L'eau ne pouvait pas y entrer
  et l'image y montrait un reflet de fenêtre. Fentes mesurées : 26,9 cm³ avant, 6,3 cm³ avec un fond arrondi ; le reflet a disparu et la
  maille la plus pleine est passée de 81 à 48 particules.

## Limite

L'air enfermé et comprimé par la vague n'est pas calculé, alors qu'il chasse une partie des embruns d'un vrai souffleur. Le texte de
l'expérience le dit.

## Mesures

GTX 1070, 10,5 s d'eau, dix relevés par seconde, avec les corrections du lot 1 (`fix/defauts-46`) :

| | Standard (66 k) | Haute (260 k) |
| --- | --- | --- |
| Sommet du jet, selon la vague (roche à 20 cm) | 51 à 75 cm | 59 à 117 cm |
| Eau dans la roche, eau perdue | 0 et 0 | 0 et 0 |
| Maille la plus pleine | 48 | 225, un instant |

Le sommet est celui de la goutte la plus haute, pas du gros du jet.

En Haute, le front de la vague se resserre dans la gorge contre la vitre et remplit quelques mailles pendant 0,1 à 0,2 s, en filant à plus
de 2 m/s ; il se redisperse dans la cheminée. Environ 1 % de l'eau est concerné. Accepté : le contrôle refuse ce qui dure (trois relevés de
suite), pas ce passage.

Cadence en Standard, sans geste, 8 s : 60 i/s, temps réel à 96 %, image dessinée à 78 % de sa taille en moyenne (crique : 60 i/s, 97 %,
89 %). Non mesuré : Haute, M4, Safari.

**Contrôle** : `node scripts/blowhole-check.mjs --base=… [--tier=high]` (30 s en Standard) : jets au bon rythme, silence hors résonance,
aucune eau dans la roche ni perdue, retour arrière au bit près.
