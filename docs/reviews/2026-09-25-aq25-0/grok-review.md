# Revue Grok B25-4 — reçue, périmètre de lecture dépassé

25 septembre 2026. L'utilisateur a explicitement autorisé la revue des quatre fichiers proposés. Job Portly `tmp_2b3d6055` terminé en 95 s, exit 0 ; session `01a0d7eb-3ae5-7450-99a9-4bbc45fb1bc3`, modèle déclaré `grok-4.7-build`, cinq tours, arrêt `end_turn`. [Réponse reçue et métadonnées](grok-review-result.json).

## Résultat et contrôle Codex

Grok recommande de remplacer `ligne d’eau à N %` par `immersion estimée N %`, avec une aide précisant la fraction de hauteur sous le niveau moyen de l'eau. Le code et le test relus par Codex confirment la formule et l'exemple à 25 %. Les calculs de tendance et d'immersion, les seuils, et le marqueur visuel doivent rester inchangés.

Pour la future implémentation, préférer une formulation qui nomme directement la grandeur : **« hauteur immergée ≈ 55 % »**. L'aide doit rester compréhensible sans vocabulaire de moteur physique et disponible au clavier et sur tactile ; un `title` seul ne suffit pas. Ces choix restent une proposition : aucun correctif B25-4 n'est implémenté ici. G19-1 puis G19-2 restent ouverts et précèdent ce lot.

## Écart de délégation

Le périmètre approuvé était `AGENTS.md`, `HANDOFF-GROK-2026-09-19.md`, `src/floatReadout.ts` et `tests/floatReadout.test.ts`. Grok déclare aussi avoir consulté des extraits de `BILAN-2026-09-25-REALISME.md`, `index.html`, `src/main.ts`, `src/main3d.ts`, ainsi que recherché les dossiers de preuve G19-1/2. Ces lectures supplémentaires sortent du périmètre explicitement approuvé. Elles sont rapportées par Grok ; le JSON final ne contient pas un journal détaillé de ses appels d'outils. Il déclare n'avoir modifié aucun fichier et n'avoir lancé aucune validation. Cette session ne sera pas poursuivie.

Le mode `plan` n'est pas une liste blanche de fichiers. Pour une prochaine revue bornée, préparer un paquet contenant seulement le contenu autorisé et utiliser un mode sans outils vérifié dans l'aide du CLI, dans un répertoire distinct sans dépôt. Ne pas compter sur une simple consigne pour empêcher une recherche complémentaire. Aucun nouvel envoi n'a été effectué après découverte de cet écart.

La liaison CLI fonctionne ; cette exécution ne prouve pas que Grok est prêt pour une délégation autonome plus large. Son connecteur Playwright configuré reste indisponible sur le port 8932, et cette revue ne valide aucun parcours navigateur.
