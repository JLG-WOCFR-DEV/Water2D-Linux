# Transmission à Grok par CLI

État vérifié le 25 septembre 2026.

L'outil de contrôle des applications refuse explicitement `com.mitchellh.ghostty`. Aucun réglage permettant de lever ce refus n'a été établi. Ne pas tenter de le contourner par une autre automatisation de la fenêtre.

Le CLI indépendant `/Users/legoussejerome/.grok/bin/grok` est installé (version du binaire 1.0.41). Un appel sans outil ni lecture de fichier a répondu `GROK_HANDOFF_OK`, avec le modèle déclaré `grok-4.7-build`, un tour et exit 0. Session du test : `01a0d7dd-3e7a-75a0-9657-7bb798c8801e`. Cela valide la connexion, pas encore une remise de code. Ghostty peut rester l'interface interactive de l'utilisateur.

Pour une prochaine revue bornée : préparer un paquet contenant seulement le contenu des fichiers autorisés, dans un répertoire distinct sans dépôt, puis vérifier dans l'aide du CLI comment désactiver tous les outils. Le mode `plan` seul ne limite pas les fichiers consultables. Exécuter via Portly avec `--prompt-file`, `--max-turns`, `--output-format json`, `--no-subagents`. Attendre le job, conserver le résultat et son identifiant de session, puis vérifier les preuves avant le lot suivant. Ne pas employer `--continue` sans identifier la session à reprendre ; ne pas désactiver les approbations.

La première revue portait sur `AGENTS.md`, `HANDOFF-GROK-2026-09-19.md`, `src/floatReadout.ts`, `tests/floatReadout.test.ts`. Après le refus initial d'approbation automatique, l'utilisateur a explicitement autorisé ces quatre fichiers. La [revue est reçue](reviews/2026-09-25-aq25-0/grok-review.md), job `tmp_2b3d6055`, exit 0. Grok déclare avoir aussi consulté des extraits du bilan réalisme, d'`index.html`, de `src/main.ts` et `src/main3d.ts` et recherché les dossiers G19. Ce dépassement du périmètre de lecture est consigné et signalé à l'utilisateur. Ne pas poursuivre cette session. Aucun correctif B25-4 livré par cette revue.

Le connecteur Playwright configuré pour Grok ne répond pas sur `127.0.0.1:8932`. La QA navigateur reste à réaliser dans un environnement fonctionnel ; ce canal ne la valide pas encore. Le problème apparent de Portly (`kLSNoExecutableErr`) a été résolu : son exécutable était présent et les commandes fonctionnent hors du bac à sable avec approbation. Les autres projets n'ont pas été arrêtés.

Les contrats et l'ordre de travail restent ceux du [handoff actif](archive/HANDOFF-GROK-2026-09-19.md) : G19-1 puis G19-2 pour Grok ; rendu, GPU, physique et stockage conservés par Astra/Sol. Cette procédure ne clôture aucun de ces lots et n'autorise ni publication ni modification supplémentaire.

## Nouvelle remise autorisée — trois missions UI

L’utilisateur a explicitement autorisé le [paquet du 25 septembre](reviews/2026-09-25-grok-ui-batch/prompt.txt). Job `tmp_abe83969` réussi, session `01a0d8a9-ef9a-7062-9de4-b71b1aa20d76`, un tour sans appel d’outil enregistré. [Livrables, relecture et limites](reviews/2026-09-25-grok-ui-batch/README.md). Le drapeau `--tools ""` n’a pas supprimé la liste annoncée des outils ; ne pas revendiquer une isolation prouvée sur cette base. La règle deny globale était également configurée. La réponse est issue du paquet ; code produit non modifié. Ce nouvel accord ne vaut pas autorisation d’envoyer n’importe quel fichier du dépôt.

Suite : les protocoles G19 ont été exécutés par Codex ; le patch B25-4 de cette remise, ajusté à la relecture, est intégré et validé (lint/build, 892 tests, trois modes à 320 px). Les tickets UI Verser attendent toujours leur API physique.
