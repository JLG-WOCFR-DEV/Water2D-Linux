# Préparation Codex avant handoff Grok

12 septembre 2026. Base `cabb1ad6a078c2e20a0c44ad0506b7e6ce1977c4` + workspace local. [Roadmap](../../archive/PLAN-CODEX-GROK-2026-09-12.md), [handoff et prompt](../../archive/HANDOFF-GROK-2026-09-12.md), [contrat](../../contracts/library-capture-2026-09-12.md).

## Changements de cette préparation

- `src/sceneLibrary.ts` : enveloppe locale v2 publiée par une écriture, compatibilité v1, erreurs sans faux succès, restauration sans duplication/écrasement. Format exportable C6 v1 inchangé.
- `src/sceneLibraryBar.ts` : afficher les erreurs du backend pour lecture, sauvegarde, renommage et suppression ; conserver l’état en cas d’échec. Les défauts de disposition, focus et choix d’actions restent dans G16–G19.
- `src/frameCapture.ts` : libération dans `finally` dès l’allocation du buffer ; attente, mapping et copie conservés.
- `tests/libraryIntegrity.test.ts`, `tests/frameCaptureLifetime.test.ts` : régressions réelles de conservation et de durée de vie. `tests/sceneLibrary.test.ts` adapte le contrôle de taille à l’enveloppe UTF-8 complète, sans modifier les plafonds.
- Plans, contrats et pointeurs de reprise actualisés. Les modifications du bilan précédent et les travaux G14 préexistants sont préservés dans le checkpoint.

## Résultats

| Vérification | Résultat | Job Portly / preuve |
| --- | --- | --- |
| Nouveaux tests avant correction | 10 échecs, 4 succès ; signal rouge attendu | `tmp_a4cef372`, `regression-before.log` |
| Régression bibliothèque/capture après correction | 20/20, 4 fichiers | `tmp_474858e9`, `regression-after.log` |
| Lint, build, tests ciblés scène/édition/persistance | 46/46, 7 fichiers ; lint/build verts | `tmp_6fae4644`, `lint.log`, `build.log`, `tests.log` |
| Suite complète sérielle | **779/779, 106 fichiers, 35,50 s** | `tmp_b73347ae`, `tests-full.log` |
| Chromium headed, nouveau bundle | **3/3 modes**, aucun `pageerror` ni erreur GPU signalée sur le smoke | `tmp_e4c98be7`, [browser-smoke.json](browser-smoke.json) |
| Bibliothèque dans l’UI et vrai readback | Sauvegarde/miniature, quota, erreurs, annulation, rechargement, PNG 1280×720 réussis | Même smoke, assertions dans [browser-smoke.mjs](browser-smoke.mjs) |

Environnement : Node 22.23.2, Chromium 153.0.8010.12, adaptateur `apple` / `metal-3`, 1280×720, DPR 1. 3D/Eau + objets : 6 000 particules ; 2D : 1 964. Contextes neufs, séquentiels. CPU terminé avant navigateur. Le preview `tmp_5e7e4962` a été arrêté volontairement après validation (code 143 attendu), tous les contextes navigateur fermés.

Le cas de quota remplace temporairement `Storage.prototype.setItem` dans un contexte de test neuf pour refuser la clé de bibliothèque. Le test vérifie le message utilisateur et l’égalité exacte de la valeur conservée après Renommer puis Supprimer. L’accès refusé remplace temporairement le getter `localStorage` après démarrage ; l’interface annonce l’indisponibilité et propose l’export. Ces injections sont locales au navigateur de test, restaurées, et aucun stockage utilisateur préexistant n’est touché.

Captures examinées : [quota](captures/library-quota.png), [stockage inaccessible](captures/library-unavailable.png). Le smoke conserve aussi accueil, bureau par mode et mobile ; le mobile est redimensionné en pause et sert seulement de preuve du chrome, pas de cadrage final.

Le build utilise `index-C2ccTQR_.js`, `sceneLibraryBar-B2wmjLBU.js`, `main-CQnUnyG1.js`, `main3d-BM6dTcmd.js`. Empreinte de l’index et ressources réellement chargées dans le JSON navigateur ; toutes les empreintes source/dist sont dans [checkpoint-manifest.json](checkpoint-manifest.json).

## Limites conservées

- Les 9 timeouts du bilan et les 4 du rejeu antérieur sont historiques ; cette exécution complète est verte sans changement des délais. Cela ne clôt pas les campagnes matérielles G14 ou C8.
- La capture matérielle réussie ne reproduit pas une vraie perte de device ; les erreurs encodeur/queue/map/range sont couvertes par doubles dans les tests. Aucun shader, solveur, nombre de particules ou seuil numérique modifié.
- Stockage local : un éditeur actif, pas de fusion/verrou inter-onglets. Les données v1 corrompues ne sont pas réparées automatiquement ; elles sont conservées et le refus expliqué. La migration augmente parfois l’espace nécessaire à cause de l’enveloppe et peut être refusée par quota sans effacer v1. Une ancienne app ne connaît pas l’enveloppe v2.
- Le warning Vite sur le futur chargeur natif et l’import JSON sans attributs dans `vite.config.ts` reste un point G15 ; le build et le preview actuels fonctionnent. Aucun flag ne masque cet avertissement.
- La disposition mobile et les dialogues ne sont pas corrigés ici. F3 et F8 sont traités par Codex ; les sept autres défauts du bilan et l’accueil sont la file Grok.

## Checkpoint et reprise

Le patch contient tous les changements suivis depuis HEAD ; l’archive des nouveaux fichiers contient les sources/tests/plans/preuves non suivis ainsi que les logs de cette préparation. Le bundle est joint séparément. Le script [create-checkpoint.mjs](create-checkpoint.mjs) reconstruit ces artefacts, extrait la base Git dans un dossier temporaire, applique patch et nouveaux fichiers, puis vérifie toutes les empreintes. Il est destiné à une nouvelle remise, pas à être relancé au milieu d’un ticket pour écraser les preuves.

[verify-checkpoint.mjs](verify-checkpoint.mjs) contrôle le workspace remis et les archives, sans modifier les fichiers. Il doit être exécuté avant le premier ticket, via Portly. Après modifications, créer les preuves propres au nouveau ticket. Ne pas réappliquer le checkpoint dans le workspace où il est déjà présent.
