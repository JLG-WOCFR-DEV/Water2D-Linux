# U3 — pad de nage vs inspecteur v1

16 septembre 2026. Reliquat L4b : le pad WASD recouvre l’inspecteur ouvert. Pas C8, pas d’Actions.

## Règle

Même décalage que `#hud` : `#insp` visible et non replié → `#swimPad` à `12px + --ui-insp-w + 12px`. Inspecteur masqué ou replié → pad à gauche.

En chrome compact (feuille bas), le pad est masqué tant que la feuille Objets (ou Réglages) est ouverte : une feuille à la fois, WASD clavier reste.

## Preuves

Logiciel : `tests/panel.test.ts`. UI Apple : [revue du 16 septembre](../reviews/2026-09-16-u3-swim-pad/README.md).
