# AQ27-G3/G4 — Statut qualité après refus de resize

27 septembre 2026. **Livré : correction UI sur l’API AQ25-7c.** Grok faible a proposé le formateur et l’aide (G3), puis les cas de régression et le parcours navigateur (G4). Sol élevé a relu et intégré ; Codex parent a revu et exécuté les validations. [Relecture des propositions](grok-reviewed.md).

## Résultat

Le résumé ignorait `resizeError` et pouvait afficher une adaptation automatique après un resize refusé. Il distingue maintenant « Application de la qualité… », « Résolution non appliquée » et les états nominaux. Le détail reprend l’erreur du moteur ; une publication saine suivante efface l’ancien message. Les valeurs de presets et la physique sont inchangées.

Une aide statique explique la séparation image/physique et demande/rendu effectif. Le sélecteur et la case automatique y sont reliés par `aria-describedby`. Aucune région live ajoutée aux chiffres fluctuants. Périmètre code : `src/visualQuality.ts`, `index.html`, `tests/visualQuality.test.ts`.

## Missions exécutées

| Mission | Portly / résultat | Livrable |
| --- | --- | --- |
| AQ27-G3 | `tmp_dedbedb7`, exit 0, 44 s | [Brief](01-prompt.txt), [réponse](01-response.txt), [métadonnées](01-metadata.json) |
| AQ27-G4 | `tmp_35d10aa4`, exit 0, 43 s | [Brief](02-prompt.txt), [réponse](02-response.txt), [métadonnées](02-metadata.json) |

Modèle réel : `grok-4.7-build`, raisonnement faible, un tour par mission. Collecte filtrée : `tmp_9b546ec7` et `tmp_c6c484e6`, exit 0. Briefs neufs bornés, aucun fichier source joint. Aucun job Grok ou agent encore actif pour ce lot.

## Validation logicielle

**`tmp_e218c04b` : lint, build et 924 tests / 129 fichiers réussis, exit 0.** [Log complet](validation.log). Trois nouveaux tests groupés couvrent priorités, écarts effectifs, seuil de comparaison et transition DOM erreur → succès 2D. Les tests nominaux existants restent verts. Avertissement Vite préexistant sur le chunk 3D dépassant 500 kB ; seuil inchangé. `git diff --check` propre.

## Parcours navigateur exécuté par Codex

Après la validation CPU, preview Portly `tmp_31d8390f` sur `http://127.0.0.1:4307/?mode=3d&preset=low`, navigateur intégré Codex, origine de test distincte. Aucune bibliothèque utilisateur modifiée.

- 3D mis en pause : preset Fluidité et aide présents.
- Viewport 320×568 : Équilibré sélectionné ; Tab depuis le sélecteur donne le focus à la case automatique. Aide lisible dans la carte ; focus visible. Capture inspectée dans l’outil, non archivée comme fichier.
- Les deux `aria-describedby` valent `qualityHelp`, l’aide n’a pas `aria-live`. Pendant l’application : statut d’attente, détail vide et masqué.
- Espace coche l’adaptation automatique : une fois stabilisé, « Équilibré », détail vide/masqué. Espace décoche ; passage à Détail puis restauration du viewport : « Détail », détail vide/masqué.
- Passage en 2D, pause, choix Détail maximal, case cochée puis décochée : état final « Détail maximal », détail vide/masqué. Contrôles fonctionnels dans les deux modes.
- Console warn/error vide. Onglet fermé, viewport restauré ; preview arrêté volontairement puis attendu, exit 143 lié au SIGTERM.

Refus de resize et nettoyage d’erreur validés par tests logiciels ; aucun OOM matériel provoqué. Ce parcours ne certifie ni lecteur d’écran réel ni performance. Les alertes CSS préexistantes du hook design n’ont pas été modifiées. Le lot 1 reste partiel : allocations fixes/hors écran, buffers physiques et coexistence de renderers attendent leur contrat Astra/Sol. Pas de nouveau moteur optique ou physique livré, pas de commit ni déploiement dans cette passe.

## Empreintes SHA-256

| Fichier | Empreinte |
| --- | --- |
| `dist/index.html` | `1c11a1f84b52b93c18af5d99d741d274829a164a1b3244146e5946181a11ee78` |
| `src/visualQuality.ts` | `ed0cabda0d6ede34c161a4c14227f3b7eaaa013554b974bdf005137315d9ec1f` |
| `tests/visualQuality.test.ts` | `6c98036a965336dbe1d39e16e4999941d87d3db3266c21a0bbb968d13be8ef73` |
