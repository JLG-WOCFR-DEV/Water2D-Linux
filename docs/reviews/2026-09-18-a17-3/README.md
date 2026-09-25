# A17-3 — cadrage après resize

18 septembre 2026. Pas d’Actions, pas de p95, pas de commit. État UI `overview` / `free`, **non persisté**.

## Défaut

1280→390 tronquait le bac ; Recentrer le recadrait. `applyRes3` sert aussi la qualité/DPR : un Recentrer aveugle déplacerait la caméra.

## Règle

| Situation | Resize |
| --- | --- |
| Vue générale (`overview`) | Adapter le cadrage au nouvel **aspect** CSS |
| Orbite zoomée / restaurée (`free`) | Préserver la pose ; Recentrer reste disponible |
| Nage (`flyEye`) | Préserver œil, mode, direction |

Un changement de netteté à aspect CSS identique ne recadre pas.

## Preuves

CPU `tmp_f7b8a2e2` : **867/867**. UI `tmp_84d56d74`, Apple / metal-3.

| Cas | Résultat |
| --- | --- |
| 1280→390 overview | œil éloigné, bac entier ([02](captures/02-overview-390.png)) |
| molette puis 390 | même œil ([03](captures/03-zoom-kept-390.png)) |
| nage 1280→568 | mode swim, œil inchangé |
| `o_qual` sans resize CSS | pose inchangée |

[01-1280.png](captures/01-1280.png), [ui.json](ui.json).

## Limites

Pas de tactile réel. Démarrage **froid** 390 non isolé (resize en session). 320×568 non capturé. U3 pad non rejoué dans cette capture (CSS inchangé).

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui | 867/867 | Chromium headed, Apple metal-3 | non | non |

## Prochain sous-lot

**A17-4 UI** — preuves d’annulation/capture ; défauts backend → Codex.
