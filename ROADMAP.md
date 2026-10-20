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
| 4 · Contenu (partiel) | Planète d'eau, Ondes de Faraday, Seau de Newton (18 octobre), puis Soleil et caustiques, Fenêtre de Snell, Encre, Doigts de Rayleigh, puis Écume et bulles, Miel, Vinaigrette, Tour de densité, Eurêka, puis Goutte en apesanteur et Fontaine de Colladon (19 octobre) : 22 expériences jouables sur 22 | [S6](docs/refonte-2026-10/journal/S6.md), [P4](docs/refonte-2026-10/journal/P4.md), [P8](docs/refonte-2026-10/journal/P8.md) |

## À faire

| Phase | Codex (moteur) | Opus (image, interface, revue) | Critère de fin |
| --- | --- | --- | --- |
| **5 · Revue** | Fait (Codex) : contacts SDF, neuf flottaisons à ± 5 %, cube 900 immobile ([S2](docs/refonte-2026-10/journal/S2.md#fin-de-s2-phase-5)) | Fait : [page de revue](docs/refonte-2026-10/revue/2026-10-18.html) (verdict de l'utilisateur attendu), balles en pin, glisser-déposer ([P3](docs/refonte-2026-10/journal/P3.md)) ; points sombres de l'arête non repris | Verdict visuel rendu ; formes à ± 5 % : fait |
| **6 · Lumière et colorant** | Fait (Codex) : `dye` conservé à 0,003 %, `salinity` Boussinesq, 4 doigts à 5 s, couche stable ([P6](docs/refonte-2026-10/journal/P6.md)) | Fait : soleil mobile, vue sous l'eau, encre dans l'image et au toucher, couches lourd dessus/dessous ([P6](docs/refonte-2026-10/journal/P6.md)) | T2 complète, Encre et Rayleigh jouables : **15 / 22** |
| **7 · Matières** | Fait (Codex) : `pour` (réserve de particules, robinet déterministe), `overflow` (Eurêka +6,6 %), `viscosity` (miel à −19 % de Lamb), `oil` (vinaigrette 90 % en 19 s), masses conservées à 0,01 % ([P7](docs/refonte-2026-10/journal/P7.md)) | Fait : robinet chromé rastérisé, bouton Verser, huile et miel teintés, Débordé en mL, son des bulles (Minnaert) et scène Écume et bulles ([P7](docs/refonte-2026-10/journal/P7.md)) | **20 / 22** jouables : fait |
| **8 · Temps et finitions** | Fait (Codex) : `rewind` GPU sans perte, dix secondes rejouées au bit près (177 MiB, copies 1,17 µs/quantum amorties) ; CSF, goutte à 1,043 à 3 s (oscillations ensuite : 1,161 à 10 s) ; buse de Colladon à 0,05 L/s, portée 8,02 cm ; API 8 et deux scènes T4 ([P8](docs/refonte-2026-10/journal/P8.md)) | Fait : frise branchée sur `rewind` (saut à la relâche, effets temporels remis à zéro), lumière guidée dans le jet (fil tracé depuis la parabole, diffusion dans l'eau), anticrénelage temporel (Halton, reprojection, pincement 3 × 3, `?taa=0`), thème clair/sombre mémorisé, bouton Jet pour la buse ([P8](docs/refonte-2026-10/journal/P8.md)) ; test sur téléphone non fait | **22 / 22** jouables : fait ; [revue finale](docs/refonte-2026-10/revue/2026-10-19.html) : verdict de l'utilisateur attendu |
| **9 · Vitesse** | Partiel (Codex, `codex/p9-speed`) : deux passes/quantum, CG fusionné, tampon f32 64 + 16 octets, fractions unitaires ; gain solveur libre 5,8 %, suite complète identique et rembobinage exact. Candidat 48 octets f16 et bande étroite refusés physiquement ([P9](docs/refonte-2026-10/journal/P9.md)). Défaut 65 k et FLIP 0,7 / 0,5 conservés | Fait : écume par unité de surface (la Fontaine ne noie plus le bassin, [P8](docs/refonte-2026-10/journal/P8.md)) ; fusion de la branche entière (bande étroite désactivée par défaut), pas du tampon particulaire (64 octets, `tapFlags.w`) repris par le rendu | **Non atteint** : `vagues` agitée à 262 k **×0,465, 13,6 i/s** sur GPU libre ; cible ≥ ×0,9. Physique et rembobinage préservés |
| **10 · Jouer avec les forces** (brief : [phase-10-forces.md](docs/refonte-2026-10/phase-10-forces.md)) | Fait (Codex, `8e91cca`, API 9) : batteur en cellules coupées, quatre émetteurs, `moveField` à 12 octets, relecture exacte ; H/S +11,31 / +3,95 % à 65 k dans le canal absorbant ; 16 non-régressions identiques, verify 623 tests, 5 smokes et captures regardées. Branchement UI/rendu à reprendre par Claude ([P10](docs/refonte-2026-10/journal/P10.md#20-octobre-2026--codex--moteur)) | Fait (Opus, fusionné) : menu Forces de l'atelier libre — cadran de gravité et « au centre » (boule d'eau), machine à vagues sur la secousse, buse posée et visée au doigt, trois vignettes d'atelier ([P10](docs/refonte-2026-10/journal/P10.md)) ; batteur branché sur le bouton Vagues et plaque dessinée, panneau téléphone repris (Fable) ; [revue 9–10](docs/refonte-2026-10/revue/2026-10-20.html) | Boule d'eau, vague réglable et jet dirigé sans notice : fait à la souris ; rembobinage au bit près conservé ; verdict de l'utilisateur attendu |

Couplage eau-objet monolithique : proposé par Codex à la fin de la phase 9 s'il est sur le chemin critique, pas avant.

Historique : [feuille de route du 18 octobre au matin](docs/archive/ROADMAP-2026-10-18-matin.md), [du 17 octobre](docs/archive/ROADMAP-2026-10-17.md).
