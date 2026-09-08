# R8b — contrat v1, deux ambiances d’éclairage 3D

Critères écrits avant modification, 8 septembre 2026.

Un seul trajet : **midi / nuit via azimut, élévation, clé et fill**.
Pas de nouvel HDR, pas de son, pas de 2D `skyDay`, pas de fillDir/IBL
rewritten.

## Défaut

Le bac n’a qu’un midi dur (129°, 59°, clé 1, fill 0,42). L’utilisateur
ne peut pas comparer deux looks nommés. R8b demandait deux ambiances.

## Terme

| Id | Azimut | Élévation | Clé | Fill |
| --- | ---: | ---: | ---: | ---: |
| `midi` | 129 | 59 | 1,00 | 0,42 |
| `nuit` | 210 | 12 | 0,20 | 0,15 |

Nuit : élévation et clé **strictement inférieures** à midi. URL
`?ambiance=nuit` applique après la persistance (comme les vues debug).
Le select `o_ambiance3` écrit les quatre sliders. Défaut inchangé si
l’URL n’impose rien.

## Preuve

Oracle CPU des deux tuples. Câblage flags / `main3d` / HTML. Capture
GPU midi vs nuit = diagnostic, pas une clôture sonore R8b.
