# AQ27-G5 — Statuts documentaires réconciliés

**Statut : répondu le 28 septembre 2026 et intégré.** La réponse vient de la session Grok où le brief a été collé, pas du lanceur Ghostty. Quatre remplacements documentaires sont dans `ROADMAP.md`, `AGENTS.md` et `HANDOFF-GROK-2026-09-19.md`. Texte approuvé : [response.txt](response.txt). Aucun moteur, UI, test, commit ou déploiement. Le lot 1 reste partiel.

| Fichier | Statut réconcilié |
| --- | --- |
| `ROADMAP.md`, ligne C19-0 | G19-1 livré le 25 septembre dans son périmètre UI documenté |
| `ROADMAP.md`, bilan 7b | Transactions des cibles redimensionnables livrées par AQ25-7c ; lot 1 encore partiel |
| `AGENTS.md`, reprise du 25 septembre | Priorité « Astra en dernier recours » conservée comme historique ; ordre actif du 27 septembre |
| `HANDOFF-GROK-2026-09-19.md`, bilans 7a/7b | `resizeError` et AQ27-G3/G4 intégrés ; suite Astra/Sol inchangée |

La phrase du handoff qui présentait encore les transactions d’allocation comme suite réservée a été mise au passé dans le même paragraphe, pour ne pas contredire le remplacement approuvé.

## Préparation du 27 septembre — historique

**Préparée, non envoyée par Ghostty.** L’appel `cua.getApp('Ghostty')` a été refusé : « Computer Use is not allowed to use the app 'com.mitchellh.ghostty' for safety reasons. » Aucun lancement de substitution effectué. Aucun job Grok lancé par ce lanceur.

Mission faible/S : proposer quatre corrections documentaires sur les statuts devenus contradictoires, après le [bilan](../../archive/BILAN-2026-09-27.md). [Brief autonome](prompt.txt). Aucun droit de modification du moteur n’était délégué. Ne pas relancer ce lanceur.

Commande alors préparée, à ne plus lancer :

```sh
bash /Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-27-grok-g5/run.sh
```

Le lanceur devait inspecter Portly, créer un dossier temporaire distinct et lancer une seule mission avec timeout 10 min. Il utilise le CLI Grok déjà installé, le brief seul, les outils désactivés et un tour maximum ; ces options ne sont pas une isolation OS. Aucun fichier source joint, aucun serveur, test GPU ou déploiement n’était prévu.

`response.txt` est la réponse de la session du 28 septembre, pas une archive du lanceur. `job-id.txt` et `metadata.json` restent absents : le lanceur n’a pas tourné. La validation du lanceur ne vaut pas envoi.

Contrôle local : `bash -n` via Portly `tmp_dd3224c8`, exit 0. Aucun appel Grok exécuté par cette vérification.
