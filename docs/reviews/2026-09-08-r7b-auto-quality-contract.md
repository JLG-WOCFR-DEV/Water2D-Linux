# R7b — contrat v1, régulation 30/60 (hystérésis réversible)

Critères écrits avant modification, 8 septembre 2026.

Un seul trajet : **l’auto-qualité 3D** (échelle interne, CF, blur). Pas de
campagne p95 60 s, pas de changement de population / solveur / dt, pas
d’auto-qualité 2D.

## Défaut

Sous 18 / 14 / 12 FPS la résolution peut remonter, mais CF et blur ne
reviennent pas. Les seuils sont trop tardifs pour une cible 60. Aucun
profil 30/60 nommé.

## Terme

| Profil | Défaut | Dégrade si | Restaure si |
| --- | --- | --- | --- |
| 60 | GPU matériel, `fpsCap ≥ 45` | fps < 0,8·cible, 2 fenêtres | fps > 0,95·cible, 3 fenêtres |
| 30 | adaptateur logiciel ou `fpsCap < 45` | idem | idem |

Cible = `min(profil, fpsCap)`. Un levier par fenêtre, dans l’ordre
descente `échelle → CF → blur`, remontée `blur → CF → échelle`, vers la
qualité demandée (sliders), bornes échelle `[0,7 ; 1]`, CF ≥ 2, blur ≥ 1.

Pause / auto décoché : aucun pas. `particles` / `substeps` / horloge
absents de la sortie.

## Preuve

Oracle CPU des streaks, des leviers et du câblage `main3d`. Capture GPU
= compile only, pas une clôture p95 Pascal.
