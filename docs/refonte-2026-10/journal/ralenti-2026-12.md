# Ralenti fluide et bulles au repos

29 décembre 2026, branche `feat/ralenti-fluide`. Dessin seul : le solveur calcule les mêmes bits.

## Le défaut

Le solveur avance par pas entiers. Avec un pas de 1/60 s, l'eau n'a que six positions par seconde à ×0,1 et quinze à ×0,25 : elle
restait figée, puis sautait. Un écran à 120 ou 144 Hz montrait de même des images en double à vitesse normale.

## Ce qui change

Entre deux pas, l'image montre un instant intermédiaire (`liquid/shownTime.ts`), jusqu'à un pas avant le dernier état calculé.

| Élément | Comment il est placé à cet instant |
| --- | --- |
| Eau, jets, gouttes en vol vers la table | Particules reculées selon leur vitesse (`particleAt`, `00-bindings.wgsl`) |
| Objets | Reculés et tournés en arrière (`shownState.wgsl`) |
| Hauteur d'eau par colonne (reflets, caustiques) | Mélange des deux derniers états (`shownState.wgsl`) |
| Batteur, vannes, bac qui bouge | Leur horloge, lue entre deux pas |
| Encre, huile, miel | Lus un peu plus loin sur le trajet de l'eau (`solverLater`) |
| Embruns, bulles, écume | Avancent à chaque nouvel état, puis suivent leur vitesse jusqu'au suivant |
| Rides fines | Calculées à chaque image |

Reculer plutôt qu'avancer : la vitesse d'un état est celle qui y a mené. L'erreur sur la position d'avant est de 0,08 mm sur la crique
pour 2,4 mm de trajet (3 %), contre 0,18 mm en avançant. Rien n'est dessiné au-delà d'un mur sur le point d'être touché. En échange,
l'image a au plus un pas de retard sur le calcul.

S'active seul quand l'écran demande plus d'images que le solveur ne donne d'états (moins de 0,85 par image). À vitesse normale sur un
écran à 60 Hz, rien ne change. En pause, l'image reste où elle est. `?glide=0` revient à l'ancien dessin.

## Mesures (GTX 1070, qualité Haute, ×0,1)

« Saut » : ce que change l'image où arrive un nouvel état, rapporté aux autres. Avant, les autres ne changeaient pas du tout.

| Scène | Saut |
| --- | --- |
| Crique, souffleur | 1,13 |
| Vinaigrette | 1,22 |
| Grand splash, canard sous le jet | 1,5 |
| Moulin (l'eau s'y brise partout) | 1,9 |

En Ultra à ×0,1, en temps réel : 118 images en 2 s, toutes différentes. Coût : l'eau était déjà redessinée à chaque image ; s'y
ajoutent deux très petits calculs.

## Bulles au repos

Les grosses bulles ne se forment plus dans l'eau battue, qui n'a que de l'écume fine ; elles grandissent dans les secondes de calme
qui suivent (`DOME_REST`, `09-foam.wgsl`). En mer tout à fait, au robinet à moitié ; le bain moussant ne change pas. La fraîcheur de
l'écume, déjà calculée, sert d'horloge : rien à garder en plus, et la durée de l'écume est la même.

## Pièges

- Tout ce qui lit une particule dans le dessin passe par `particleAt` et `particleVelocity`, jamais par `particles[…]`.
- Trois durées dans le moteur de rendu : `stepSeconds` (embruns et écume, 0 entre deux états), `elapsedSeconds` (temps écoulé à l'image),
  `behindSeconds` (recul). Un nouvel effet de dessin choisit l'une des deux premières.
- Restent par pas : la pression montrée par la vue du même nom, la lueur du plancton, la flaque sur la table.

**Contrôle** : `node scripts/slow-motion-check.mjs`. Non mesuré : M4, Safari, un vrai écran à 120 Hz.

## Source

Les deux idées viennent d'Intertidal (jeantimex, MIT), <https://github.com/jeantimex/Intertidal>, révision `6821264` :
`web/src/core/pace.ts` (qui avance l'eau au lieu de la reculer) et `docs/whitewater.md` §6.5. Aucun code repris.
