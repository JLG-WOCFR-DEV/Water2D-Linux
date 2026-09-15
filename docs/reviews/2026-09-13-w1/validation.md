# Validation de la correction physique W1

- `tmp_cbedeb86` : typecheck et huit tests CPU après retrait de la double projection, sortie 0.
- `tmp_c63f5905` : typecheck et 41 tests CPU/shaders après projection solide à chaque itération GPU, sortie 0.
- `tmp_dcea2cb5`, `tmp_c73727d1` : typecheck des diagnostics de sortie, drainage et conservation, sortie 0.
- Campagnes GPU séquentielles dans le navigateur intégré, serveur Portly existant sur 4186, Apple / metal-3. Rapports détaillés conservés dans ce dossier. Aucun benchmark de performance qualifié sous la charge des autres projets.
- `tmp_a6053fae` : **build, lint, 797 tests dans 111 fichiers, gate contenu et diff check**, sortie 0. Build : `main-KIXgQJmz.js`, `main3d-Duo31ZEm.js`, `index-uIqSyoHj.js`. Avertissement Vite JSON natif préexistant.

Le gate contenu consomme `contained-instant.json` exporté du DOM du banc GPU ; il n’exécute pas un nouveau navigateur. Ses onze scénarios conservent 900 particules, sans erreur GPU ni pénétration mesurée. La petite poche fermée entre les balles jointives est soutenue ; elle se vide à leur écartement. Le gate historique W0 et ses assertions n’ont pas été modifiés.

Après cette campagne, les anciens paramètres diagnostiques `no-friction`, `no-cluster-contact` et `no-tension` ont été explicitement refusés : les utiliser sur le solveur corrigé aurait produit des substitutions sans effet. Les rapports W0 restent historiques, avec leur manifeste. Le chemin `baseline` exécuté ici n’est pas modifié par ce nettoyage.

W1 reste ouvert pour la finition de reconstruction et un rejeu final progressif. Les assertions numériques C5, C8 et les autres GPU ne sont pas requalifiés par le nouveau gate de diagnostic.
