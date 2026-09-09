# G8 — sauvegarde, export et import de scène

9 septembre 2026. Ticket Grok, lot H2. **Code livré.** Pas de G9.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Serializer DOM-free `src/scenePersist.ts` : JSON `water2d.scene` v1, IDs, quaternion canonique, caméra, gravité / remplissage / population cible, pas de snapshot particulaire ni de pause.
- Clés locales `*.scene` écrites en v1. Lecture v0 migrée (IDs `body-n` / `rock-n` / `light-n`) **plus** jointure de `*.cam` / `view2d`. Quota et plafond 256 Kio : pas d’écrasement de la clé.
- Import transactionnel : fichier tronqué, version future, NaN, mode 2D/3D distinct → scène active inchangée, message dans `#sceneFileStatus`.
- UI : `#o_exportScene`, `#o_importScene`, `#sceneFile`, aide « Exporter enregistre les objets et la caméra, pas l’eau. »

## Tests (logiciel)

61/61 ciblés : `tests/scenePersist.test.ts`, `sceneDocument`, `persist` (régression v0 `clampScene`), `editHistory`, `hudCopy`, `cameraInput3d`, `sceneVisible3d`, `boot`. ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_f3e1a983`, lint `tmp_dd12cd63` / `tmp_85906a50`, typecheck `tmp_d5446483` (13 erreurs TS, corrigées) puis `tmp_0904ac5c`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5198`. Preview `tmp_f2d809de`. 2D 3200 particules ; 3D hybride 6000. Pause, rotation, export JSON v1, rechargement (quaternion / angle et IDs conservés dans la clé locale), import `valid-3d-duck.json`, import tronqué et 2D-dans-3D sans clobber, eau et pause non restaurées. Job `tmp_73dc6601` (premier essai `tmp_9ee2087e` : assertions sur le quaternion *live* pendant la physique).

## Acceptation visuelle

Captures [captures/](captures/) : 3D après import d’exemple + message de mode distinct ; 2D après rechargement d’un canard tourné. Export [captures/g8-export-3d.json](captures/g8-export-3d.json) : schéma v1, objets et caméra, pas de particules.

## Limites

- Undo / duplication visibles : G9.
- VoiceOver/NVDA : non joué.
- Performance 30/60 toujours différée.
- Suite 644 non rejouée. Pas de campagne GPU longue.

## Prochain ticket

**G9** — annuler, rétablir et dupliquer (après revue de G8 si demandée).
