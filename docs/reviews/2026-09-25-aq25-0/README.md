# AQ25-0 — premier correctif du raccord réfracté

25 septembre 2026. B25-1 corrigé dans le cas reproduit ; AQ25-0 reste partiel. B25-2 (contour SSFR irrégulier), B25-3 (escaliers) et la qualification étendue restent ouverts.

## Diagnostic et changement

La paroi intérieure renvoyait son albédo modulé par les caustiques sans éclairage incident. Elle restait donc cyan et lumineuse de nuit. Dans `src/shaders/3d/shade.ts`, `wallCausticCol` applique désormais l'éclairage diffus des lampes et l'environnement, en espace linéaire, comme le fond. Les formules physiques et les seuils numériques sont inchangés.

Le cas minimal utilise une vue recentrée, Nuit, Détail, rendu hybride, pause, viewport 1280 × 720. Retirer les trois lampes et le canard ne supprime pas la bande ; mettre Réfraction à zéro la supprime. Restaurer Réfraction à un avec le correctif laisse la paroi sombre. Cela isole la contribution réfractée ; le verre et l'écume n'ont pas été modifiés.

Avant :

![Bande cyan avant correction](captures/02-minimal.png)

Après :

![Paroi éclairée selon la scène](captures/04-fixed-night.png)

## Vérification

- `check-band.swift` mesure une petite zone connue de cette vue : proportion cyan avant 1,0 (échec attendu), après 0,0 (réussite), seuil 0,25. C'est un diagnostic local, pas une mesure générale du réalisme. Résultats dans `band-before.json` et `band-after.json`.
- Lint et build réussis (`lint.log`, `build.log`). La première suite a détecté une assertion structurelle sur l'ancienne formule (891/892). Après adaptation de cette assertion, **892 tests passent dans 124 fichiers** (`tests-final.log`).
- Captures de jour, de nuit et SSFR inspectées ; le contour SSFR reste irrégulier. Vérification visuelle du build de production dans `captures/07-production-night.png`. Consoles enregistrées sans erreur dans `console-dev.json` et `console-production.json`.
- Le diagnostic pixel automatisé a également réussi sur la capture de production : proportion cyan 0,0 (`band-production.json`), job Portly `tmp_3701b8fe`, exit 0. Le blocage apparent de lancement de Portly (`kLSNoExecutableErr`) a été résolu en exécutant les commandes Portly hors du bac à sable avec approbation ; son exécutable était bien présent.

Les jobs Portly de diagnostic avant/après sont `tmp_5b117a10` (exit 1 attendu) et `tmp_b7dd31b4` (diagnostic, lint et build réussis ; exit 1 sur l'ancienne assertion). La suite finale `tmp_a214c2cc` termine avec exit 0. Le preview de production `tmp_c657f6fe` a été arrêté volontairement (exit 143). Le serveur de développement `tmp_35e1b596` n'était plus enregistré lors de son nettoyage ; le port était libre. Aucun autre projet n'a été arrêté par cette tâche.

## Limites et état

Ce changement corrige la lumière de la paroi réfractée commune aux rendus hybride et SSFR. Il ne livre pas un verre épais complet ni des caustiques physiques par lampe. Les cas d'immersion et d'autres éclairages restent à qualifier. Aucun benchmark p95, autre GPU, commit, push ou déploiement.

Empreintes des fichiers validés (le workspace contient également des changements antérieurs conservés) :

```text
64c6d5fab09042b24e077f86d07507595d9a0019996c9b19c30dd881773dcdea  src/shaders/3d/shade.ts
d023f97724817e2315df50592ce2bb82e8faacb4c4cb9a062be9faec210d36ea  tests/lampCaustic3d.test.ts
21be81ebf24988bad5413a8abfae04a8f24d0968c5aa3a016e84f71e35cd3875  dist/assets/main3d-C1cd-9ES.js
```

La [revue préparatoire Grok](grok-review.md) a été reçue après autorisation explicite de l'utilisateur. Grok déclare des lectures complémentaires hors des quatre fichiers autorisés ; la session ne sera pas poursuivie et la prochaine remise devra limiter matériellement le contenu accessible. Aucun correctif B25-4 n'est implémenté ici. L'ordre G19-1 → G19-2 reste applicable.
