# C6 — contrat de scène versionnée

8 septembre 2026. Ticket Codex (plan Astra/high). Réalisé dans cette session **grok-4.6**, effort **non exposé**. **Code livré (bibliothèque + oracles).** Pas de G8/G9 (UI après H2). `persist.ts` et `main.ts` / `main3d.ts` non rebranchés : G8 câble les clés locales.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | Astra/high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Document `water2d.scene` v1 : mode, unités world, IDs, bac, objets, quaternions canoniques (`w ≥ 0`), caméra, `seed` / `visualSeed`.
- Couches explicites : l’export restaure la scène éditable et la caméra ; pas les préférences, ni le snapshot particulaire, ni un replay.
- Migration v0 (`SceneState` sans schema) → IDs `body-n` / `rock-n` / `light-n`, quaternion identité, `seed = 0`.
- Import transactionnel : échec = document actif inchangé (`tryImportSceneDocument`).
- Commandes undoables + historique 100 entrées / 1,5 Mio ; un glisser coalescé.
- Contrat : [docs/contracts/scene-c6-v1.md](../../contracts/scene-c6-v1.md). Exemples : [docs/contracts/examples/c6/](../../contracts/examples/c6/).

## Tests (logiciel)

29/29 ciblés : `tests/sceneDocument.test.ts`, `tests/editHistory.test.ts`, `tests/persist.test.ts` (régression v0). ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_84a569ff` (puis `tmp_6e4d78e7` après correctifs TS), lint `tmp_5c59027c` / `tmp_985c0e32`, typecheck `tmp_43662439`.

## Limites

- Boutons exporter/importer, quota localStorage, messages UI : **G8**.
- Undo/Redo visibles, duplication UI : **G9**.
- Snapshot GPU / replay : hors lot.
- `documentToLegacyScene` **perd** le quaternion : G8 doit écrire le JSON v1, pas réutiliser seulement `*.scene` v0.
- Suite 644 non rejouée. Pas de campagne GPU.

## Prochain ticket

**C7** — picking et déplacement de caméra. Pas G7–G15.
