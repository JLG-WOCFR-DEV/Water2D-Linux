# L'écume qui dérive et se rassemble (29 décembre 2026)

Branche `feat/ecume-derive`, dernier point du lot 2. Mer seulement (crique, souffleur, plage, île, marées, ou l'aspect « Mer ») ; le
robinet et le bain moussant ne changent pas. Dessin seul : l'eau garde ses empreintes.

## Ce qui n'allait pas

L'écume restait assez longtemps, mais pâlissait partout pareil, en mouchetis régulier. Neuf secondes après l'arrêt des vagues, le
vingtième le plus chargé de la surface n'en portait que 11 %, comme au début.

## Ce qui a changé (`foamFieldStep`, `09-foam.wgsl`)

| | Avant | Maintenant |
|---|---|---|
| Rassemblement | Aucun | Chaque case échange de l'écume avec huit autres à 12 mm, la mince donne à l'épaisse (`foamGather`) : les objets qui flottent s'attirent [1]. Les tourbillons étirent ensuite les îlots en filets |
| Durée | La même partout | L'écume isolée part 2,2 fois plus vite que l'écume serrée : la nappe se déchire. Idée d'Intertidal [2], sans code repris ; en mer, les grandes nappes durent plus longtemps, et une nappe de 0,2 à 10,4 s [3] |
| Courants qui convergent | Comptés à 35 % | Comptés en entier dans l'eau calme |

La vitesse du rassemblement est un choix visuel.

## Mesures

- Crique, vagues arrêtées à 8 s : la part du vingtième le plus chargé passe à 0,23 à 13 s, 0,49 à 17 s, 0,74 à 21 s (avant 0,11 et 0,11).
- Durée de l'ensemble : 3,82 s pour 3,85 mesurées en laboratoire (`foam-kinds-check`).
- Coût : moins de 0,05 ms par image sur la GTX 1070, sans écart mesurable avec l'ancien calcul.

## Écarté

- **Faire glisser l'écume vers la plus épaisse** : de très beaux filets, mais le calcul fabriquait de l'écume, qui ne partait plus (18 s).
  L'échange entre cases ne crée ni ne perd rien.
- **Le même, affaibli avec l'âge de l'écume** : tout disparaissait en 8 s.

**Contrôle** : `node scripts/cove-check.mjs --only=gather`. `foam-compare-check` accepte `--base` : Vite refuse un second serveur
pour le même dossier. Non mesuré : M4, Safari.

## Sources

1. Vella et Mahadevan 2005, « The Cheerios effect », <https://arxiv.org/abs/cond-mat/0411688>
2. Intertidal (jeantimex, MIT), <https://github.com/jeantimex/Intertidal>, lu à la révision `6821264`, `docs/whitewater.md` §6.6
3. Callaghan et al. 2012, <https://data-ww3.ifremer.fr/BIB/Callaghan_etal_JGR2012.pdf>

## Intertidal, mises à jour du 28 et du 29 décembre

Lu, pas lancé. Encore à prendre, si l'utilisateur le veut : avancer l'eau dessinée selon sa vitesse entre deux pas (ralenti fluide,
écrans à 120 Hz) ; les grosses bulles seulement dans l'eau au repos depuis environ 3 s.
