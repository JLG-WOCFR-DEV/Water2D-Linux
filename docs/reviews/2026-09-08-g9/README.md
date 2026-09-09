# G9 — annuler, rétablir et dupliquer

9 septembre 2026. Ticket Grok, lot H2. **Code livré.** Pas de G10.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Journal borné C6 branché en 2D/3D : `add` / `remove` / `move` / `rotate` / `duplicate` / `modify` / `import`. Un glisser = une entrée (`from` au pointerdown, `to` au pointerup). Échap / `pointercancel` restaure la pose sans entrée fantôme.
- UI : `#o_undo` Annuler, `#o_redo` Rétablir, `#insp_dup` Dupliquer. Ctrl/Cmd+Z, Ctrl+Maj+Z, Ctrl/Cmd+D. Z seul recentre toujours.
- Duplication : nouvel ID `body-n` / `rock-n` / `light-n`, décalage visible, sélection du copie. Pause, robinet et le temps physique n’écrivent pas l’historique.

## Tests (logiciel)

47/47 ciblés : `tests/editHistory.test.ts`, `sceneEdit`, `keyboardMap`, `cameraInput3d`, plus régressions G8 (`scenePersist`, `hudCopy`, `sceneVisible3d`, `boot`). ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_1e48ff2a`, lint `tmp_c472a87e`, typecheck `tmp_b2dad698`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5198`. Preview `tmp_72231750`. 2D 3200 particules ; 3D hybride 6000. Pause, poser, glisser (une entrée), annuler/rétablir, dupliquer (nouvel ID sélectionné), supprimer, importer, Échap pendant un glisser 2D sans entrée fantôme. Pause n’écrit pas l’historique. Job `tmp_069721bb` (essais `tmp_acd57a8d` pose live en pause, `tmp_4252fc91` redo clampé hors bac).

## Acceptation visuelle

Captures [g9-3d-undo.png](captures/g9-3d-undo.png) (après rétablir le glisser 3D) et [g9-2d-abort.png](captures/g9-2d-abort.png) (Échap sans entrée fantôme).

## Limites

- VoiceOver/NVDA : non joué.
- Performance 30/60 toujours différée.
- Suite 644 non rejouée. Pas de campagne GPU longue.
- La visée d’une lampe (poignée) n’est pas une entrée d’historique distincte.

## Prochain ticket

**G10** — trois expériences guidées (après revue de G9 si demandée).
