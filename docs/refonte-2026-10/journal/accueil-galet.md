# Le galet à l'accueil

23 décembre 2026. Décision de l'utilisateur : l'aquarium au galet devient public et ouvre l'application.

## Ce qui change

- L'adresse seule ouvre « Le galet et l'aquarium », 41ᵉ expérience : un galet de granite tenu au-dessus d'un aquarium
  presque plein. Un bouton (ou la touche L) le lâche, l'eau passe le verre et reste sur le bureau.
- L'atelier libre garde toutes ses actions, à `#/atelier`, en tête du menu Expériences. La visite guidée y reste.
- La page d'entrée de l'artefact propose le galet, puis l'atelier libre, puis le parcours.
- L'eau débordée est étalée et dessinée sur la table pour tout le monde dans cette expérience (`spill/mode.ts`), plus
  seulement en développement. `?spill=off` ou `observe` la coupent pour les bancs.
- Une carte qui n'accepte pas neuf tampons par étage ouvre quand même l'expérience, sans la flaque.
- Les deux essais à plateau plus étroit (moyen, étroit) restent en développement.

## Cadence (GTX 1070, 1280 × 720, passages troublés par un autre programme écartés)

| | | Images/s sans la vue fluide | Avec | Vitesse de l'eau sans | Avec |
| --- | --- | --- | --- | --- | --- |
| Le galet et l'aquarium | immobile | 26 | 32 | 0,79 | 0,75 |
| | on tourne | 29 | 60 | 0,83 | 0,65 |

Au moment de l'éclaboussure, l'eau est plus lente : 0,51 à 0,60 du temps réel.

## Vérifications

- `npm run verify` : 1 039 tests.
- `spill-check` (sept cas), `spill-transfer-check` (aucune unité d'eau perdue, retour arrière identique),
  `desk-water-check` (100 % des cellules mouillées sont vues), `still-tank-check` (cinq cas, flaque comprise),
  `smooth-view-check` sur les deux aquariums.
- `a11y-check` : deux écrans de plus, l'accueil au bureau et au téléphone, aucune violation.
- `workshop-ui-check` : le cas « a late card » comptait les envois ; la vue fluide en fait plusieurs par image. Il compte
  maintenant les images en attente, trois au plus.
- `first-minute-check` passe d'abord par le galet, puis par l'atelier libre.

## Limites

- L'accueil est plus lourd que l'atelier libre. Non mesuré sur le M4, la RTX 4080, ni un téléphone réel.
- En portrait, l'aquarium occupe un tiers de la largeur de l'écran et la moitié haute reste vide. À juger.
