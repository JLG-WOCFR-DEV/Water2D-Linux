# Contrat Codex — bibliothèque locale et capture

12 septembre 2026, préalable à la passation UX à Grok. Périmètre : F3 et F8 du bilan. Le format de scène exportable C6 reste **version 1** ; seule l’enveloppe interne de la bibliothèque devient version 2.

## Publication et migration

Autorité unique : `water2d.library.v1` (nom historique conservé), valeur JSON `{ version: 2, entries: [...] }`. Chaque entrée comprend ses métadonnées publiques et les champs internes `document` (JSON de scène v1) et `thumb` (data URL PNG ou null). Les fonctions publiques ne retournent pas ces champs dans `LibraryEntry`.

Chaque sauvegarde, renommage, suppression et restauration calcule un nouvel état en mémoire, vérifie son plafond puis appelle **une seule fois `setItem`**. Le refus de cette écriture laisse l’ancienne valeur disponible. Cela s’appuie sur l’ordre de l’algorithme [`Storage.setItem`](https://html.spec.whatwg.org/multipage/webstorage.html#dom-storage-setitem), qui vérifie la possibilité de stockage avant de modifier la map. Aucune compensation par une deuxième écriture susceptible d’échouer n’est nécessaire.

Une bibliothèque v1 est lue avec ses anciennes clés document/miniature. La première mutation réussie publie toute l’enveloppe v2, puis tente de nettoyer les anciennes clés. Aucun nettoyage ne précède la publication. Si le nettoyage est refusé, les anciennes clés sont sans autorité et les scènes v2 restent lisibles ; elles peuvent encore occuper de l’espace sur l’origine. Une migration manquant de quota échoue sans supprimer les données v1. Le titre de la liste est retenu pour réconcilier les renommages v1 partiels.

Une enveloppe mal formée, d’une version inconnue, avec doublons ou document manquant/incompatible ne doit pas être remplacée silencieusement par une liste vide. L’UI reçoit une erreur et laisse les données stockées intactes. Cette protection n’est pas un outil automatique de réparation des bibliothèques déjà corrompues.

Plafonds conservés : 12 scènes, 1 800 000 octets UTF-8 pour l’enveloppe réellement sérialisée, plus plafond C6 par document. Les anciens compteurs hors enveloppe ne sont plus la source du quota. Le JSON imbriqué et les métadonnées font désormais partie du compte exact.

## API que Grok consomme

| Fonction | Contrat |
| --- | --- |
| `loadLibraryIndex()` | Métadonnées seulement ; `error` facultatif si lecture impossible. Ne pas traiter l’erreur comme une bibliothèque réellement vide |
| `readLibraryDocument(id)` / `readLibraryThumb(id)` | Valeur lue depuis l’autorité courante, null si absente/illisible |
| `saveLibraryDocument(doc, title, thumb)` | Nouvelle copie, nouvel ID ; résultat discriminé `ok`. Aucun remplacement implicite |
| `duplicateLibraryEntry(id)` | Copie de la scène stockée sélectionnée |
| `renameLibraryEntry(id, title)` | Ancien titre après succès, null si ID absent ; peut lever une erreur de stockage, à afficher via `libraryErrorMessage` |
| `removeLibraryEntry(id)` | Corbeille complète seulement après succès, null si absent ; peut lever une erreur. L’UI conserve sa corbeille précédente en cas d’échec |
| `restoreLibraryTrash(trash)` | Résultat discriminé ; refuse ID déjà présent, quota et bibliothèque pleine, sans écrasement |
| `libraryStatusMessage(code)` / `libraryErrorMessage(error)` | Messages utilisateur communs pour succès/refus/quota/conflit |

`defaultLibraryStore()` ne simule plus une sauvegarde durable en mémoire lorsque `localStorage` est refusé. Le code `unavailable` invite à exporter la composition. Aucun compte, cloud, autosave ou stockage temporaire n’est ajouté.

Le contrat est local et synchrone, pour un éditeur actif. Ce lot ne fournit ni verrou inter-onglets ni fusion de modifications concurrentes ; le standard demande explicitement de ne pas présumer un verrou sur localStorage. Une collaboration multi-onglets nécessiterait un contrat Codex distinct.

## Capture et propriété des ressources

`readGpuTextureRgba(device, texture)` crée son propre buffer, attend la soumission, copie les pixels dans une allocation CPU indépendante, puis détruit ce buffer dans `finally`. Il ne détruit ni texture ni device, qui appartiennent à l’appelant. `unmap()` est appelé seulement après un mapping réussi ; `destroy()` reste tenté même si `unmap()` lève une erreur.

Les tests négatifs couvrent encodeur, attente de queue, mapping et lecture mappée ; le test positif contrôle alignement de lignes à 256 octets, conversion BGRA→RGBA et durée de vie. Ces doubles de GPU vérifient le contrat logiciel ; le smoke navigateur vérifie en complément une vraie capture sur l’adaptateur indiqué, sans qualifier toutes les pertes de device ou tous les pilotes.

La sortie « avec UI » actuelle dessine un titre et une légende. G19 doit expliciter ce libellé, conserver PNG 1280×720 et ne pas modifier le readback pour capturer des panneaux HTML.

## Fichiers protégés et preuves

Codex possède `src/sceneLibrary.ts`, `src/frameCapture.ts`, `tests/libraryIntegrity.test.ts`, `tests/frameCaptureLifetime.test.ts` et le présent contrat. Grok modifie leur présentation dans `sceneLibraryBar.ts`, pas la transaction, le format ou la synchronisation.

Les nouveaux tests ont été exécutés avant correction : 10 échecs / 4 succès. Après correction : les 46 tests ciblés bibliothèque/capture/scène/édition passent, lint et build passent. Résultats complets et empreintes à la remise : [README de validation](../reviews/2026-09-12-handoff/README.md).
