# G2 — mode Simple et hiérarchie des actions

8 septembre 2026. Ticket Grok, lot H1. **Code livré.** IDs `data-tool`, `o_tapOn`, `o_pause`, `camRecenter`, `uiSimple`/`uiExpert` conservés.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé | medium |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Barre : Agiter, Sélectionner, Ajouter, Robinet, Pause, Recentrer, visibles avec libellés.
- Modes « 2D », « Bassin 3D », « Eau + objets ». `uiExpert` affiche « Laboratoire ».
- Menu Ajouter (`#addBtn` / `#addMenu`) : Canard, Balle, Rocher, Lumière, Verser, Effacer. Outil actif dans `#toolStatus`. Échap ferme le menu ou annule la pose.
- Panneau Simple : qualité visuelle, adaptation auto, cadence 3D, ambiance, Composer le bassin. Particules, sous-pas, optique et physique dans Laboratoire (`data-expert`).
- HUD court via `src/hudCopy.ts` : « Glissez sur l'eau pour l'agiter. » Contexte pose / nage / sélection. Pas de jargon PBF/SSFR.
- Changer Simple ↔ Laboratoire ne mute ni population ni gravité.

## Tests (logiciel)

25/25 ciblés : `tests/panel.test.ts`, `tests/boot.test.ts`, `tests/cameraInput3d.test.ts`, `tests/hudCopy.test.ts`. ESLint des fichiers touchés et `tsc --noEmit` verts. Suite 644 non rejouée.

## Exécution GPU

Chromium Playwright 151.0.7922.34 headed, `http://127.0.0.1:5195/?mode=pbf` (preview G0 :5194 expiré). Hybride, 6 frames, 6000 particules. Parcours sans ouvrir Laboratoire sauf pour prouver que les particules y réapparaissent. Job `tmp_9c064c42`.

## Acceptation visuelle

Captures [captures/](captures/) : Simple 1280, menu Ajouter, après Recentrer. Actions de première minute atteignables. Particules absentes de Simple.

## Limites

- Sous-groupes Labo et saisies numériques : G3.
- Tokens / opacité des panneaux : G4.
- Cibles 44 px et feuille unique : G5.
- Erreurs / live regions : G6.
- Performance 30/60 toujours différée.
- Preview G2 sur le port **5195**.

**Prochain ticket : G3.**
