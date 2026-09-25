# A17-4 UI — preuves d’annulation et de capture

18 septembre 2026. Pas d’Actions, pas de p95, pas de commit. Backend `sceneLibrary.ts` / `frameCapture.ts` **non modifié**.

## Défaut à prouver

R2 a déjà les gardes `AbortSignal` / `withBusy` / `throwIfLibraryAbandoned`. Il manquait une chronologie d’intégration : une copie A encore en `grabPixels`, bascule vers B, opération B commencée, puis résolution **et** rejet de A. Une promesse ne s’arrête pas toute seule ; les boutons sont les mêmes nœuds DOM.

## Correctif UI

`SceneLibraryHost.store` : magasin isolé **uniquement pour les tests**. La production omet le champ et continue d’utiliser `defaultLibraryStore()`. Aucun hook global de délai n’est ajouté dans `grabPixels`.

`freezeLibraryCopy` fige le titre au clic et **ne clone pas** le document. En production, `captureDoc()` construit déjà un nouveau `SceneDocument`.

## Matrice

| Cas | Preuve | Résultat |
| --- | --- | --- |
| Copie A résolue après abort, B en cours | CPU `sceneLibraryBarAbort` | A n’écrit pas ; B reste occupé ; seule « Copie B » |
| Copie A rejetée après abort, B en cours | CPU | idem |
| Titre saisi au clic | CPU | « Midi » conservé malgré édition « Nuit » pendant l’attente |
| Miniature refusée, opération vivante | CPU | copie sans vignette, statut ajoutée |
| Capture A résolue après abort, B en cours | CPU, espion `<a download>` | 0 téléchargement A ; 1 téléchargement B |
| Ouverture de la copie isolée | CPU | `applyDoc` avec le titre figé |
| Quota injecté | CPU | message /plein/, 0 entrée |
| Index illisible | CPU | message /illisible/, `{broken` conservé |
| Copie nominale, rechargement, ouverture | headed | 1/12 « A17-4 copie », titre restauré |
| PNG 1280×720 | headed | 136 275 octets, magie PNG |
| Liste 2D après copie 3D | headed | 0 ici, 1/12 ailleurs |
| Readback retardé **dans le navigateur** | — | **OPEN** (pas d’injection dans `grabPixels` produit) |
| Capture avant première image | headed 19 sept. | barre à 0 frame de boucle ; PNG 1280×720 forcé ([early](../2026-09-19-a17-4-early/README.md)) |
| Perte de device / asset | — | **OPEN**, Codex |
| Pause + picking | C7 | non rejoué ici |

## Preuves

- Ciblé : `tmp_6b3dec0b` 19/19 (`sceneLibraryBarAbort`, `libraryOp`, `sceneLibrary`).
- CPU global : **`tmp_7803ec43` 876/876** dans 122 fichiers, lint + build, sortie 0. [validation.log](validation.log).
- Preview `tmp_7ec867de` `http://127.0.0.1:4190` (arrêté). Bundle `index-CH1oY_dB.js`, `sceneLibraryBar-cJsK7SLZ.js`.
- UI `tmp_d1d06c0b`. Chromium headed, **Apple / metal-3**, 1280×720 DPR 1, `?mode=3d&renderer=heightfield`.

[ui.json](ui.json), [01-saved.png](captures/01-saved.png), [02-reload-open.png](captures/02-reload-open.png), [03-scene.png](captures/03-scene.png), [04-mode-2d.png](captures/04-mode-2d.png).

## Codex

Aucun défaut de transaction observé sur le magasin isolé. `persist.clampScene` v0 continue de clamper le ratio 0,35–1,15 (A17-1a). Pas de verrou inter-onglets (contrat D1). Pour une preuve headed d’abort retardé, il faudrait un délai **hors** chemin produit, à la frontière hôte.

## Limites

Pas d’injection de latence GPU. Pas de tactile. Perte de device OPEN. Capture trop tôt : [complément 19 sept.](../2026-09-19-a17-4-early/README.md). C7 pause non rejoué.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui (injection `host.store`, chronologie abort) | 876/876 | Chromium headed, Apple metal-3 (nominal) | non | non |

Abort headed retardé : **OPEN**.

## Prochain sous-lot

**A17-5 préparation** — fiches d’essais utilisateurs ; les sessions restent ouvertes jusqu’aux vraies personnes.
