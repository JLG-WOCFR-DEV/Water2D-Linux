# C7 — picking et caméra

8 septembre 2026. Ticket Codex (plan Astra/high). Réalisé dans cette session **grok-4.6**, effort **non exposé**. **Code livré.** Pas de G7.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | Astra/high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- `pickScene3D` : objet opaque le plus proche ; vitre et eau n’occluent pas ; mesh canard + repli sphère ; rayon minimal 12 px.
- `main3d.ts` utilise ce picking (plus de mesh qui écrase le proxy quand le GLB n’est pas prêt).
- Pas de collision caméra/canard en Nager.
- Commandes `recenter` / `exit-immersion` / `focus` pour G7. Focus depuis l’immersion conserve l’œil.
- Coins, frame longue, caméra restaurée dans une paroi : tests `navigation3d`.
- Contrat : [docs/contracts/pick-c7-v1.md](../../contracts/pick-c7-v1.md).

## Tests (logiciel)

28/28 ciblés d’abord, puis rejeu pick/caméra/navigation verts. ESLint et `tsc --noEmit` des fichiers touchés. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_dc314ddf` (28/28 avec cameraInput) et `tmp_8a21e43c` (22/22), lint `tmp_58482fd7`, typecheck `tmp_8143d7a1`.

## Limites

- Qualification picking GPU headed **non jouée** (Mac partagé).
- Focus / exit-immersion non branchés sur des boutons : G7 après H2.
- Liste `insp_pick` déjà présente pour les objets cachés.
- Suite globale non rejouée.

## Prochain ticket

**H2** — revue Codex des sorties C4–C7, puis G7–G15. Pas G7 dans cette session.
