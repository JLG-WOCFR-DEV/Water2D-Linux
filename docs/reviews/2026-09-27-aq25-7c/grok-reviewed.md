# AQ27-G2 — Message et protocole Grok relus

Grok `grok-4.7-build`, raisonnement faible, un tour ; Portly `tmp_9ba37835`, exit 0, 17 s. Session `01a0e371-41e5-7362-8ee1-6afa569c9d29`. [Brief neuf seul transmis](grok-prompt.txt), [réponse brute](grok-response.txt), [métadonnées filtrées](grok-metadata.json). Aucun fichier source joint ni appel d’outil observé ; aucune QA navigateur exécutée par Grok. Les restrictions d’outils ne constituent pas une isolation OS.

Message retenu pour intégration Sol : « Cette résolution n’a pas pu être appliquée. Le rendu précédent est conservé. Réduisez la résolution pour réessayer. » Le mot rendu évite de laisser entendre que toute la simulation est figée. La cause interne reste dans les diagnostics ; ne pas afficher les budgets comme de la VRAM libre.

Corrections du protocole reçu :

- Les scénarios qui commencent « après cet échec » dépendent d’un échec forcé et restent des parcours de harness, même si l’action suivante est une commande normale. Les scénarios 2 et 4 ne sont donc pas des preuves nominales indépendantes.
- Une bascule crée un nouveau renderer et détruit l’ancien après succès ; l’application ne conserve pas le dernier jeu de chaque renderer dans un cache. Vérifier la conservation du renderer actif si le candidat échoue, pas un historique de chacun.
- Aucun succès d’export PNG, de bibliothèque ou de reprise n’est établi par la proposition. Les vérifier dans le parcours ou les tests pertinents avant de les annoncer.
- Le parcours navigateur nominal couvre un resize réussi, capture et reprise, puis un changement de renderer et de mode. Refus de budget, OOM, validation et abandon forcés restent des tests logiciels avec doubles GPU ; ne pas saturer la machine.

Le protocole conserve les préférences et la physique, la bibliothèque de test distincte, les exclusions mémoire et le report des p95. Ce fichier prévaut sur la réponse brute.
