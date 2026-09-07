# SSFR — contrat v1, caustiques sans bruit

Critères écrits avant modification du shader, 8 septembre 2026.

Un seul trajet : **`termCaustics`**. Le bruit `vnoise` est un échec.
La passe heightfield `fsCaustic`, `projectedCaustics`, R5a et le filtre
NR restent hors contrat.

## Défaut

Le fond et les parois SSFR mélangent un bruit animé (`termCaustics`)
avec la projection du depth. Les taches bougent toutes seules, sans
suivre la nappe.

## Terme

`termCaustics(hp) = sheetCaustics(hp)`.

Sans heightfield, `sheetCaustics` vaut 1 : seule `projectedCaustics`
(laplacien du depth SSFR) module le fond. Avec heightfield, le rapport
d’aires déjà câblé sur la nappe s’applique aussi aux parois, au canard
mouillé et aux rochers.

| Cas | `termCaustics` |
| --- | --- |
| Pas de nappe | 1 |
| Nappe plane | ~1 (clamp shader `[0,38 ; 2,6]`) |
| Foyer | > 1 |

Aucun `vnoise` dans `termCaustics`.

## Preuve

Oracle CPU identité / clamp. Câblage WGSL. Capture GPU SSFR = diagnostic.
