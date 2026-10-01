# AQ25-7c — Allocations des cibles de rendu 3D

27 septembre 2026. **Implémenté et validé dans le périmètre ci-dessous.** [Contrat](../../contracts/render-allocation-aq25-7c.md). Ce sous-lot ne clôt pas l’ensemble des allocations ni les budgets des effets futurs.

Astra élevé : diagnostic et contrat des transactions/budgets. Sol élevé : implémentation des renderers et tests. Grok faible : message et protocole, [relus et corrigés](grok-reviewed.md). Codex parent : intégration, revue et validation Portly/navigateur. Le protocole Grok n’est pas une preuve d’exécution.

## Résultat et limites

Les trois renderers préparent les nouvelles textures, vues et bindgroups sans détruire les anciennes ; ils attendent les scopes WebGPU, puis publient. En cas de refus récupérable pendant resize, le host conserve le rendu valide et les intentions utilisateur, affiche l’avertissement relu et permet une demande ultérieure. L’auto-qualité cesse ses réessais après refus ; une réussite ultérieure efface l’erreur. L’annulation interdit toute publication tardive. `pending` inclut l’attente de validation ; les diagnostics directs et le selftest attendent également le resize.

Plafonds de politique : 384 Mio pour les candidates, 768 Mio pour ancien+candidat d’un même renderer. Comptabilité estimée des seules cibles redimensionnables, pas de mesure de VRAM ou de consommation totale. Textures fixes, buffers physiques, `setHeadless` séparé, coexistence entre renderers et surcoûts pilotes hors garantie. Pas de baisse de population physique ni de timestep, aucun benchmark p95.

## Validation

- `tmp_d6035419` : lint/build réussis, exit 0. Avertissement Vite sur le chunk principal 3D dépassant 500 kB ; aucun seuil relevé pour le masquer.
- `tmp_15794c17` : lint/build et **917 tests / 129 fichiers** réussis, exit 0. [Première validation](validation-first.log).
- La couverture a ensuite été complétée pour refus avant allocation, validation différée, rejet d’un scope avec l’autre encore en attente, erreur de vue, capture attendant la fin du resize et conservation temporelle sur échec.
- **`tmp_335df2b4` : lint/build et 921 tests / 129 fichiers réussis, exit 0.** [Validation finale](validation.log). Aucun seuil numérique ni timeout augmenté. `git diff --check` propre.

CPU via Portly avant navigateur ; aucune saturation de mémoire réelle pour forcer une erreur. Astra a relu les sources : gardes après attente, exclusivité du selftest et contrôle avant `setHeadless` corrigés ; aucun blocage restant identifié dans ce périmètre.

## Parcours navigateur nominal

Preview du build via Portly `tmp_952e2f54`, origine de test `http://127.0.0.1:4305/?mode=3d&preset=low`, navigateur intégré Codex. Bibliothèque constatée vide ; aucune donnée de la bibliothèque réelle modifiée. Les rendus ont été inspectés dans l’outil ; aucune capture d’écran n’est archivée comme fichier.

| Action réelle | Observation |
| --- | --- |
| Hybride, pause puis Fluidité → Équilibré | 1024×576 → 1280×720, 3000 particules, pause conservée à 4,43 s |
| Bascule Heightfield puis viewport 980×660 | Renderer sélectionné et URL cohérents ; cibles 980×660, bassin/eau/canard visibles |
| Restaurer viewport puis Capturer | « Image PNG enregistrée. 1280×720. » |
| Bascule Particules puis viewport 900×600 | Cibles 900×600, 3000 particules, temps en pause inchangé |
| Bascule SSFR puis Fluidité | État « Application de la qualité… », puis cibles 450×300 ; surface et canard visibles |
| Restaurer viewport puis Capturer | Confirmation PNG 1280×720 ; fichier téléchargé non ouvert ni archivé séparément |
| Retour Hybride et reprise/pause | Temps passe de 4,43 à 10,42 s, cibles 640×360, 3000 particules |
| 3D → 2D → 3D | Nouvelle session opérationnelle, pause à 6,73 s, un objet, 3000 particules |
| Reset graphique | Équilibré, 1024×576 → 1280×720, temps et particules conservés |

Console warn/error vide après le parcours. Viewport restauré, onglet de test fermé, preview arrêté volontairement (exit 143 après SIGTERM). Les passages de resize/bascule sont nominaux ; aucun délai GPU artificiel ni OOM matériel provoqué. Les tests logiciels valident les erreurs de ressources ; ce parcours ne valide pas visuellement l’avertissement d’un OOM réel. Les défauts optiques B25-2/B25-3 restent ouverts. Aucun p95 ni débit qualifié sous charge partagée.

## Empreintes SHA-256

| Fichier | Empreinte |
| --- | --- |
| `dist/index.html` | `b73501817368c83008a7d729931c7ade08af71e17179887bf3eb8931e3b164a2` |
| `src/renderTargetAllocation3d.ts` | `fa818ffb19dcde14c1e5fe7efe3a8857f70875885a876a751ae624e7268c7776` |
| `src/render3d.ts` | `fc29650d1dbe45b01f9340708f9f01f0fbbe7bbb1b6096a54bdbc793b0643a79` |
| `src/heightfieldRender3d.ts` | `031be69bbe0e40b49ea4720d6653bdb25c7637e5455cea352683e2c0c16f54a8` |
| `src/billboardRender3d.ts` | `be482be5a9b40b664fb9bc9336744df10e255a0cf4790fadbf1eba1d01e18a22` |
| `src/main3d.ts` | `135876bca11cf461cefab84c293204ab50157aa446836198cdd5b510610055a5` |

Suite du lot 1 : allocations fixes/hors écran, transactions des buffers physiques et pic de coexistence entre renderers, puis plafonds des effets à leur implémentation. Les épreuves matérielles/device loss et p95 restent distinctes. Aucun agent ou job Grok actif ; tous les changements locaux antérieurs sont préservés. Aucun commit ni déploiement dans ce sous-lot.
