# R5a — contrat v1, caméra qui franchit la nappe

Critères écrits avant modification du shader, 7 septembre 2026.

Un seul trajet : l’œil **dans le bac**, de l’air à l’eau à travers
`y = waterY`. Les trajets 1 et 2 ne sont pas rouverts. SSFR, caustiques
et surface agitée restent hors contrat.

## Géométrie

La nappe se retourne (air→eau, Snell/TIR du trajet 2) dès que l’œil est
**strictement sous** le plan, dans le domaine XZ, au-dessus du fond.
Aucun décalage de −0,25. À `y = waterY` l’œil est encore dans l’air.

Hors du bac en XZ, même sous `waterY`, l’œil est dans l’air (côté
aquarium). Le fondu 10 unités des parois (`waterY − 6` → `waterY + 4`)
ne sert qu’au F0 du verre, pas à retourner la nappe ni à déclencher le
TIR du vitrage.

## Cas gelés

Bac R3, `waterY = 150`.

| Œil | Nappe / TIR vitrage | Fondu paroi |
| --- | --- | --- |
| `(0, 200, 0)` | air | 0 |
| `(0, 150, 0)` | air | ~0,4 |
| `(0, 149,9, 0)` | eau | > 0 |
| `(0, 80, 0)` | eau | 1 |
| `(400, 80, 0)` hors XZ | air | 0 |

## Shader heightfield

`fsWater` et `fsWall` partagent `heightfieldCameraUnderwater`.
`fsWall` garde `heightfieldCameraImmersion` pour F0/alpha seulement.

SSFR n’est pas modifié dans ce lot.

## Preuve

Oracle CPU et câblage WGSL. Pas de campagne GPU obligatoire : le
franchissement est un état continu, pas un angle d’audit figé.
