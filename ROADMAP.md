# Water2D — feuille de route

18 octobre 2026. Le détail, les mesures et les décisions demandées sont dans le
[bilan du 18 octobre](docs/refonte-2026-10/bilan-2026-10-18.md) ; les phases 0 à 4 viennent du
[bilan du 17 octobre](docs/refonte-2026-10/bilan-2026-10-17.md#8-plan-proposé). Règles : [cadre v4](docs/refonte-2026-10/agents/CADRE.md).

Répartition : **Codex** écrit le moteur, les bancs et les scènes ; **Claude Opus** écrit l'interface, le rendu et les
textes, revoit et fusionne ; l'utilisateur tranche à chaque fin de phase sur une page de captures.

## Fait

| Phase | Contenu | Journaux |
| --- | --- | --- |
| 0 · Ménage | Bascule vers `next` à `/`, tag `legacy-final`, code mort retiré, cadre allégé (17 octobre) | [P0](docs/refonte-2026-10/journal/P0.md) |
| 1 · Moteur | P2G par blocs, pression MGPCG, convergence (S1), solides en cellules coupées avec rotation et formes Blender (S2), surface libre lissée (S3), correction de densité (S4), champs de gravité (S6, Codex), bac secoué et tournant (P4-A, Codex). 65 k par défaut et FLIP 0,7 par décision de l'utilisateur | [P1](docs/refonte-2026-10/journal/P1.md), [S1](docs/refonte-2026-10/journal/S1.md), [S2](docs/refonte-2026-10/journal/S2.md), [S3](docs/refonte-2026-10/journal/S3.md), [S4](docs/refonte-2026-10/journal/S4.md), [S6](docs/refonte-2026-10/journal/S6.md), [P4](docs/refonte-2026-10/journal/P4.md) |
| 2 · Image | Surface monde, atelier HDR Blender, caustiques, ombres, cadre, objets Blender, particules diffuses, rendu HDR avec AgX, bloom, liseré de sélection, caméra bornée | [P2](docs/refonte-2026-10/journal/P2.md) |
| 3 · Interface | Ouverture sur l'eau, gestes sans mode, pincement, plateau avec vignettes, barre courte, bulle d'objet ancrée, Tab entre les objets, feuille basse, menus Secouer et Tourner | [P3](docs/refonte-2026-10/journal/P3.md) |
| 4 · Contenu (partiel) | Planète d'eau, Ondes de Faraday, Seau de Newton (18 octobre), puis Soleil et caustiques, Fenêtre de Snell, Encre, Doigts de Rayleigh (19 octobre) : 15 expériences jouables sur 22 | [S6](docs/refonte-2026-10/journal/S6.md), [P4](docs/refonte-2026-10/journal/P4.md) |

## À faire

| Phase | Codex (moteur) | Opus (image, interface, revue) | Critère de fin |
| --- | --- | --- | --- |
| **5 · Revue** | Fait (Codex) : contacts SDF, neuf flottaisons à ± 5 %, cube 900 immobile ([S2](docs/refonte-2026-10/journal/S2.md#fin-de-s2-phase-5)) | Fait : [page de revue](docs/refonte-2026-10/revue/2026-10-18.html) (verdict de l'utilisateur attendu), balles en pin, glisser-déposer ([P3](docs/refonte-2026-10/journal/P3.md)) ; points sombres de l'arête non repris | Verdict visuel rendu ; formes à ± 5 % : fait |
| **6 · Lumière et colorant** | Fait (Codex) : `dye` conservé à 0,003 %, `salinity` Boussinesq, 4 doigts à 5 s, couche stable ([P6](docs/refonte-2026-10/journal/P6.md)) | Fait : soleil mobile, vue sous l'eau, encre dans l'image et au toucher, couches lourd dessus/dessous ([P6](docs/refonte-2026-10/journal/P6.md)) | T2 complète, Encre et Rayleigh jouables : **15 / 22** |
| **7 · Matières** | **Fait — [P7](docs/refonte-2026-10/journal/P7.md)** : quatre scènes et API matières/versement/sorties, projection à densité variable, viscosité implicite ; masse ±0,013 % sur 300 s, huile ≥90 % dès 19 s après agitation, Eurêka +6,6 %. `verify` et smoke verts ; rendu et contrôles à brancher par Claude. | Rendu de l'huile et du miel ; robinet Blender ; volume déplacé affiché ; son des bulles (`audio-events`, Écume et bulles) | 20 / 22 jouables |
| **8 · Temps et finitions** | `rewind` (instantanés GPU), `surface-tension` (Goutte en apesanteur), jet de la Fontaine de Colladon | Frise de rembobinage ; lumière guidée dans le jet ; anticrénelage temporel ; test sur téléphone ; thème (U6) | 22 / 22 jouables ; revue finale |

Arrière-plan moteur, quand une phase le laisse : couplage eau-objet monolithique, FLIP en bande étroite et particules
de 48 octets pour un 262 k temps réel (aujourd'hui ×0,41 sur M4).

Historique : [feuille de route du 18 octobre au matin](docs/archive/ROADMAP-2026-10-18-matin.md), [du 17 octobre](docs/archive/ROADMAP-2026-10-17.md).
