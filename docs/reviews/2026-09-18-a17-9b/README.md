# A17-9b — extraction inspecteur : push puis coalesce

18 septembre 2026. Deuxième extraction A17-9, une responsabilité. Pas de refonte de `main3d.ts`.

## Défaut verrouillé

A17-1a : `beginCoalesce` **avant** le premier `push` d’un nouveau champ fusionnait taille et densité. L’ordre correct est : `endCoalesce` → mutation → `push` → `beginCoalesce`.

Ce séquence était encore copiée dans `applyInsp` / `applyObjInsp` (2D) et `applyInsp3` (3D).

## Extraction

Dans `inspectorRatio.ts` :

- `beginInspectorField` — termine le coalesce courant si le champ change
- `commitInspectorField` — **push puis** `beginCoalesce('modify:id')`
- `clearInspectorField` — fin de geste (pointerup / change)

Les deux points d’entrée appellent ces helpers. Pas de changement de plage 0,34 / 0,35 ni d’historique numérique.

## Preuves

Ciblé `tmp_946cfa94` : 24/24. CPU `tmp_743e9a87` : **883/883** dans 123 fichiers. [validation.log](validation.log).

Le test d’ordre exige `end`, `push`, `begin`, `end`, `push`, `begin` pour taille puis densité. Sans delta de payload : `end` seulement.

## Limites

Pas de headed (A17-1a reste la preuve UI densité). Pas de 3ᵉ extraction. Bundle `index-DvKNa_cj.js`.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui | 883/883 | non rejoué | non | non |

## Suite

A17-10 attend A17-5. File autonome d’extractions A17-9 (capture + inspecteur) close pour ce tour.
