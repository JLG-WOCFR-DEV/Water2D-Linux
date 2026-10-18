# Water2D — feuille de route

17 octobre 2026. Le détail, les critères et les références sont au §8 du
[bilan du 17 octobre](docs/refonte-2026-10/bilan-2026-10-17.md#8-plan-proposé).

| Phase | Contenu | État |
| --- | --- | --- |
| 0 · Ménage | Bascule vers `next` à `/`, tag `legacy-final`, code mort retiré, cadre allégé | Fait le 17 octobre |
| 1 · Moteur | P2G sans atomiques, pression multigrille, 256 k particules, solides en cellules coupées avec rotation, surface libre lissée, correction de densité, champs de gravité | P1, P2 et S1 (convergence, palier haut 256 k) faits le 17 octobre ([P1](docs/refonte-2026-10/journal/P1.md), [S1](docs/refonte-2026-10/journal/S1.md)) ; 256 k par défaut en attente d'une décision (pas de temps réel sur M4) ; S2 (solides coupés, rotation, formes Blender), S3 (surface libre lissée, redistanciée) et S4 (correction de densité) faits le 18 octobre ([S2](docs/refonte-2026-10/journal/S2.md), [S3](docs/refonte-2026-10/journal/S3.md), [S4](docs/refonte-2026-10/journal/S4.md))  ; FLIP gardé à 0,7 par décision du 18 octobre ; S6 fait le 18 octobre : champs APIC et « Planète d'eau » jouable ([S6](docs/refonte-2026-10/journal/S6.md)) |
| 2 · Image | Surface monde, lumière HDR, caustiques, ombres, eau claire, décor et objets Blender, particules diffuses | Surface monde, atelier HDR Blender, caustiques, cadre, objets Blender, ombres et particules diffuses faits le 17 octobre ([journal](docs/refonte-2026-10/journal/P2.md)) |
| 3 · Interface | Ouverture sur l'eau, gestes sans mode, plateau d'objets, barre courte, inspecteur ancré, mobile | Ouverture sur l'eau, gestes, pincement, plateau, barre courte et cadrage portrait faits le 17 octobre ; bulle d'objet ancrée, Tab entre les objets et vignettes le 18 octobre ([journal](docs/refonte-2026-10/journal/P3.md)) |
| 4 · Contenu | Expériences T2 à T4 du [plan V2](docs/refonte-2026-10/PLAN-V2.md) sur le nouveau moteur | P4-A : Ondes de Faraday (T2) et Seau de Newton (T4) jouables côté moteur APIC, API 7 ; profils radiaux et sous-harmonique mesurés sur M4 ([journal P4](docs/refonte-2026-10/journal/P4.md)). ; menus Secouer et Tourner, bac qui bouge dans la pièce et vignettes branchés le 18 octobre |

Historique : [feuille de route précédente](docs/archive/ROADMAP-2026-10-17.md).
