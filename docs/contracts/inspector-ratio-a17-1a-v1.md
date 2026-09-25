# A17-1a — fidélité de la densité dans l’inspecteur v1

18 septembre 2026. Contrat UI **avant** le correctif. Aucun changement de physique, de parseur de scène ni de format d’export.

## Constantes physiques (inchangées)

| Mode | Objet | `ratio` | Sens |
| --- | --- | --- | --- |
| 3D / flex | Canard | `DEFAULT_DUCK_DISPLACEMENT_RATIO_3D` = **0,34** | Masse / volume sphérique de référence, pas densité du mesh. Proxy ≈ 56 % → densité effective ≈ 0,61 |
| 3D / flex | Balle | `DEFAULT_BALL_DISPLACEMENT_RATIO_3D` = **0,58** | Jouet creux |
| 2D | Canard | **0,68** | Contrats 2D existants |
| 2D | Balle | **0,82** | Contrats 2D existants |

Interdit : remplacer 0,34 par 0,61, 0,35 ou 0,68 ; « harmoniser » les trois modes ; assouplir `buoyancy.test.ts` ; arrondir la donnée stockée parce que le libellé a deux décimales.

## Deux domaines distincts

| Domaine | Règle |
| --- | --- |
| Document de scène v1 | `ratio` fini accepté tel quel. Pas de clamp à l’import/export pour ce ticket. |
| Plage d’édition UI | Contrôle `input[type=range]` du mode **courant** seulement. |

Plages d’édition :

| Mode | min | max | pas |
| --- | --- | --- | --- |
| 2D | 0,35 | 1,15 | 0,01 |
| 3D / flex | **0,34** (nominal canard) | 1,15 | 0,01 |

Le HTML conserve `min="0.35"` comme défaut 2D. Chaque mode **configure explicitement** min/max/pas à l’entrée et au remplissage. Un attribut 3D ne doit pas rester en 2D, et inversement.

`clampScene` (`persist.ts`, chemin v0) borne encore 0,35…1,15. Ce n’est pas le document v1 vivant. Ne pas s’en servir pour « corriger » 0,34. Si ce chemin v0 devait encore normaliser un canard 3D, le cas va à Codex.

## Synchronisation modèle → UI

Le remplissage du panneau n’écrit pas la scène et n’ouvre pas l’historique.

1. Configurer la plage du mode, **puis** poser la valeur.
2. Libellé : deux décimales si la valeur est représentable sur le pas ; sinon le nombre fini tel quel (ex. `0.3437`).
3. Si `ratio` est dans la plage **et** sur le pas : le range affiche cette valeur. Texte et `valueAsNumber` concordent.
4. Sinon : **état hors plage**. Le libellé et `aria-valuetext` portent la valeur conservée. Le pouce peut s’aligner visuellement sur la borne/le cran le plus proche, **sans** que cette position soit présentée comme la valeur réelle (classe `ratio-preserved`, `aria-invalid`). Une édition de taille **ne lit pas** ce pouce.

## Édition utilisateur → modèle

| Geste | Écrit |
| --- | --- |
| Densité | seulement `ratio` |
| Taille | seulement `r` / `radius` |
| Ouverture/fermeture du panneau | rien |

- Lire avec un test de finitude. `parseFloat(x) \|\| ancien` est interdit : 0 n’est pas une entrée invalide, NaN ne doit pas être écrit.
- Une entrée absente/invalide : aucun NaN, aucune normalisation de l’autre champ, aucune commande d’historique.
- Une densité volontaire hors plage d’édition n’est pas écrite (le range ne peut pas la produire). La valeur importée hors plage reste tant qu’on n’édite pas la densité.
- Conserver IDs, coalescence d’un geste, captures `from`/`to` (`modifySnapshot`). Si seul le rayon change, `ratio` est identique dans `from` et `to`.

## Preuves minimales

Canard 3D neuf : 0,34 modèle = texte = contrôle. Taille 30 → 35 puis undo/redo : ratio inchangé. Densité volontaire puis undo/redo. Balle 3D 0,58 ; canard/balle 2D 0,68 / 0,82. 3D → 2D → flex → 3D : plage du mode courant. Composition `0.3437` : sélection, taille, export/réouverture ne normalisent pas. Champ invalide : pas de NaN ni d’historique parasite.
