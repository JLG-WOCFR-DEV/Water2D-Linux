# R8a — contrat v1, caustiques de lampes teintées

Critères écrits avant modification du shader, 8 septembre 2026.

Un seul trajet : **`lampCaustics` sur le fond et les parois** (shade SSFR /
hybride). Fill, IBL, `sunDir`, passe Wallace heightfield, speculaire d’eau
et réfraction restent hors contrat. Pas de FLIP, pas de Three.js.

## Défaut

Les lampes 3D éclairent déjà les meshes en Lambert. Le splat au sol
(`objectCaustic` / `projectedCaustics` / `sheetCaustics`) est un scalaire :
une lampe cyan ne peint pas le carrelage en cyan.

## Terme

`lampCaustics(hp) → vec3`. Sans lampe : `(1,1,1)`. Avec lampes : identité
plus un foyer coloré, projeté le long de la visée jusqu’au plan du hit,
borné `[0,55 ; 3,2]` par canal.

| Cas | Résultat |
| --- | --- |
| 0 lampe | `(1,1,1)` |
| Lampe sous le hit / visée vers le haut | ignorée |
| Cyan au-dessus, hit au foyer | G et B > R |
| Hit hors foyer | proche de `(1,1,1)` |

Le fond : `lit *= lampCaustics(p)`. Les parois : `wet * cau * lampCaustics`.

## Preuve

Oracle CPU du RGB. Câblage WGSL. Capture GPU = diagnostic (identité si
aucune lampe posée).
