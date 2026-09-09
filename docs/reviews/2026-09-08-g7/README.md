# G7 — contrôles clavier et précision des objets

9 septembre 2026. Ticket Grok, lot H2. **Code livré.** Pas de G8.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Carte `src/keyboardMap.ts` + cibles `src/keyboardTarget.ts` : raccourcis hors `input` / `select` / `textarea` / `contenteditable`. Espace sur un bouton (Pause) n’est pas volé.
- 2D : G pulse `StirCommand2D` au viseur puis `release()` ; D/B/O/L posent au point visé ; flèches déplacent la sélection (Shift = rotation) sinon panoramiquent ; T cadre ; Z recentre ; Échap `abort()` puis désélection.
- 3D : F avant la carte ; en Nager WASD/flèches/D bougent l’œil (D n’ajoute pas de canard) ; D/B/O/L/P au rayon visé ; Z `recenterCamera3D` ; T `focusObject3D` ; G impulse `StirCommand3D`.
- `#sceneSummary` (`aria-describedby` du canvas) : description courte, sans particules, pas à chaque frame.

## Tests (logiciel)

73/73 ciblés : `tests/keyboardMap.test.ts`, `aimedCommands2d`, `panel`, `stirCommand2d`, `stirCommand3d`, `cameraCommands3d`, `navigation3d`, `hudCopy`, `cameraInput3d`. ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_4a4ed9ee` (premier essai `tmp_10f3d62d` : `Element` absent en Node, D-nager attendu `ignore` au lieu de `swim-keys`), lint `tmp_c2696c21`, typecheck `tmp_fb979f5c`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5197`. Preview `tmp_f025ce20`. 2D 3200 particules ; 3D hybride 6000. Parcours clavier : G (+48 d’impulsion) → D → flèche → Shift+flèche → Suppr → Z ; D depuis `#o_preset` sans placement ; F puis D en Nager sans canard supplémentaire. Job `tmp_dce4b813`.

## Acceptation visuelle

Captures [captures/](captures/) : 2D après le parcours (outil Agiter, bac visible) ; 3D Canard 2 sélectionné avec gizmo, inspecteur ouvert.

## Limites

- VoiceOver/NVDA sur machine nommée : **non joué** (description publiée, lecteur d’écran réel hors de cette session).
- Tactile réel : non qualifié (G5).
- Persistance quaternion / JSON v1 : G8.
- Undo UI : G9.
- Performance 30/60 toujours différée.
- Suite 644 non rejouée.

## Prochain ticket

**G8** — sauvegarde, export et import de scène (après revue de G7 si demandée).
