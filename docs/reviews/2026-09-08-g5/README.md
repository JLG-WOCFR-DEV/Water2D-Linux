# G5 — responsive et usage tactile

8 septembre 2026. Ticket Grok, lot H1. **Code livré.** Cibles 44 px = confort, pas une qualification WCAG AA. **Tactile réel non qualifié.**

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé | high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Une feuille à la fois sous 1200 px / hauteur ≤500 px. ≥1280 : panneau et inspecteur peuvent coexister.
- Sous 720 px ou hauteur ≤500 : feuille basse, max `min(70dvh, 100dvh − barre − 16px)`, onglets fermés 44 px sous la barre. Safe-areas.
- Outils / Pause / Recentrer à 44 px de haut. Scroll `#pbody` en `pan-y`. Échap ferme la feuille compacte (hors champ numérique).
- Hauteur de barre `--chrome-h` resynchronisée au resize (évite le recouvrement Pause au zoom 200 %).

## Tests (logiciel)

29/29 puis 18/18 ciblés : `shouldShareOneSheet` / `shouldDockSheetBottom`, HTML `70dvh` / `--ui-hit`. ESLint + `tsc --noEmit` verts. Jobs `tmp_97df5650`, `tmp_b6594621`, `tmp_1e098026`.

## Exécution GPU

Chromium 151.0.7922.34 headed. Hybride, 6000 particules. Viewports 360×800, 390×844, 768×1024, 1280×720, 1440×900, 640×360 (zoom 200 %). Job final `tmp_8ffe2468` (ok). Premiers essais : inspecteur sous la feuille (`tmp_18101af9`), onglet masqué (`tmp_42720821`), zoom qui fermait le panneau (`tmp_e5dcb92a`), recouvrement Pause tant que `--chrome-h` restait à 52 px (`tmp_950884dc` / `tmp_3c1a47f3`).

## Acceptation visuelle

Captures [captures/](captures/). Pause non recouverte à 360. Recentrer visible. Canvas encore visible au-dessus de la feuille.

## Limites

- **Pas d’appareil tactile réel** : ne pas qualifier l’expérience doigt / capture / `pointercancel`.
- Erreurs / live regions : G6.
- Performance 30/60 toujours différée.

**Prochain ticket : G6.**
