# Validation W0

- Portly `tmp_d9c3c19c` : typecheck et lint du banc initial, sortie 0.
- Neuf cas GPU et variantes exécutés séquentiellement dans le navigateur intégré, Apple / metal-3. Sorties détaillées et images dans ce dossier. Le prototype n’est pas appliqué aux shaders de production.
- Portly `tmp_0070c652` : build final, lint et gate de reproduction, sortie 0 ; `REPRODUCED: 2224 single-ball pixels; 4383 two-ball pixels`.
- Portly `tmp_9a4efc3b` : même rapport soumis au gate candidat, sortie **1 attendue**, `Persistent water above withdrawn ball`, `2224 !== 0`. Le garde-fou détecte effectivement le symptôme.

Le build produit reste identique à L2 : `main-RhOqWLkZ.js`, `main3d-Crzu_mKx.js`, `index-DComPKvC.js`. Le banc est une entrée séparée servie par Vite et contrôlée par TypeScript ; il ne fait pas partie des imports de production. Aucun nouveau run de toute la suite CPU : seuls un diagnostic et son validateur ont été ajoutés, les 795 tests de L2 restent leur preuve antérieure. Aucun réglage d’assertion ou de timeout modifié. L’avertissement Vite sur JSON natif est préexistant.

Les rapports historiques avant `baseline-final.json` emploient un compte configuré ; seule la version finale distingue le compte actif et filtre les slots inactifs. `no-tension-all.json` est le rejeu final du prototype sur les neuf cas. Les écarts de quelques pixels entre témoins viennent de l’ordre d’accumulation GPU ; le verdict a été reproduit plusieurs fois, sans prétendre au déterminisme bit à bit.
