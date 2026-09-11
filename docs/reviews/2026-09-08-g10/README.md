# G10 — trois expériences guidées

10 septembre 2026. Ticket Grok, lot H2. **Code livré.** G11 livré ensuite.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | medium |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Accueil : section « Trois expériences courtes » (`#bootFloat` / `#bootDam` / `#bootWaves`) sans retirer l’atelier.
- Coach `#guidedCoach` : une phrase d’objectif, trois actions, **Atelier libre**. URL `?experience=float|dam|waves` (2D).
- Flotte ou coule : densités C5 0,45 / 2,8, inverser, réinitialiser l’eau, recommencer.
- Barrage : trois rochers, passage (trou 120 px), robinet, recommencer. Remplissage 68 %.
- Vagues : un obstacle, agiter une fois, réinitialiser l’eau, recommencer.
- Seed `0x20260904` + document v1. Pas d’écriture de la scène d’atelier tant que l’expérience est active. Aucune promesse de mesure scientifique.

## Tests (logiciel)

43/43 puis 35/35 ciblés : `tests/guidedExperience.test.ts` (C5 flotteur vs dense), `boot`, `scenePersist` (skip restore), `buoyancyScenes`, plus `hudCopy` / `keyboardMap` au premier passage. ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_71fb7d71` / `tmp_04382dfe`, lint `tmp_ef33138a`, typecheck `tmp_efb059cf`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5198`. Preview `tmp_af9343f9`. Accueil sans GPU. Flotte ou coule 3200 particules 2D : inverser, recommencer, Atelier libre (`?mode=2d`). Barrage 2176 particules, passage 120 px, robinet. Vagues : obstacle + agiter une fois. Job `tmp_03c29e74` (essai `tmp_9dd1651a` : variable `damScene` manquante dans verify).

## Acceptation visuelle

Captures [g10-home.png](captures/g10-home.png), [g10-float.png](captures/g10-float.png) (canard haut, balle plus bas), [g10-dam.png](captures/g10-dam.png), [g10-waves.png](captures/g10-waves.png).

## Limites

- VoiceOver/NVDA : non joué.
- Performance 30/60 toujours différée.
- Qualification GPU 3D des flotteurs toujours ouverte (C5). Les trois parcours sont en 2D.
- Suite complète non rejouée. Pas de campagne GPU longue.
- Les rochers du barrage reposent au fond : le « barrage » utile est le bac fermé, le passage ouvre le trou.

## Prochain ticket

**G11** — deux scènes 2D et cohérence avec la 3D.
