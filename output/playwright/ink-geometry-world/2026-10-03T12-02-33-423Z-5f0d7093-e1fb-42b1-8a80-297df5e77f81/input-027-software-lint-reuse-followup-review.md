# G1 — correction lint et réutilisation de la référence CPU

3 octobre 2026. Revue Astra des deltas en lecture seule, sans runtime. Les anciens avis, inputs exacts et rapports restent conservés.

Le job parent `tmp_cd6b8bfc` termine code 1 au lint après les contrôles de syntaxe et l’oracle CPU. Le [rapport logiciel rouge](software-result-1791025478295.json) attribue bien une étape `geometry oracle` code 0 avant cet arrêt. Les 40 mires de référence sont acquises dans ce job ; typecheck, build, suite produit et GPU G1 ne le sont pas.

Le diff de `src/inkGeometryGpu3d.ts` contre `output/playwright/ink-geometry-world/software-2026-10-03T11-04-31-607Z/src-inkGeometryGpu3d.ts.source` remplace exclusivement la déclaration `let publication` suivie de son affectation par un `const publication` annoté et initialisé. La fermeture `isCurrent` conserve sa référence différée à cette même constante ; elle n’est pas appelée pendant l’initialisation de l’objet. Aucun ordre d’encodage, token, allocation, guard, shader ou attendu ne change. Ancien SHA `283fb02fa24ac15dd15f3d4ce97a04aa6629aa1ed7b2545665c8059e1f9e01e3`, nouveau SHA `de8b9c36e5cc13cb7cdf37a86ce5384f972842b9289ee3e77f8bec70cb508afc`.

Le rapport CPU canonique `geometry-cpu-result.json` est strictement identique, vérifié par comparaison de fichiers, à `output/playwright/ink-geometry-world-cpu/8559c986-cc1d-4112-84e0-312f8f3ca054/result.json`. SHA commun : `3da5313b07a8403cea520f37fc3b09b61f48d5a7fc249f15a51cf4a687c3047c`. Il déclare `ok`, `caseCount=expectedCases=40`, `phase=cpu`, `sourcesUnchanged`, référence pure et absence d’exécution produit.

La nouvelle branche de `software.mjs` réutilise cet acquis seulement si le rapport est vert, ses deux comptes valent le nombre attendu, ses sources sont inchangées, et les SHA actuels de l’oracle, du runner CPU et de son plan égalent les trois SHA acquis. Le rapport immuable doit en outre avoir les mêmes octets, contrôlés par SHA, que le canonique. L’étape future porte explicitement `reused: true` et le chemin de l’acquis ; elle ne prétend pas à une nouvelle exécution numérique. Un désaccord refuse au lieu de relancer silencieusement une autre référence.

Un défaut de lookup a été trouvé pendant cette revue, avant exécution : l’inventaire conserve un double slash dans les clés de ce dossier, alors que le rapport CPU emploie le chemin canonique. Le correctif relu cherche désormais exactement une clé dont les slashes consécutifs sont normalisés au seul effet du rapprochement ; zéro ou plusieurs correspondances refusent. Les inventaires et archives historiques ne sont pas réécrits. SHA final relu de `software.mjs` : `c127c6c9021f6884efdadeaa92d14f7981cc385fdbc454b59751f0a6ca79d351`.

**Avis favorable à la relance parent : réutilisation des 40 mires acquises, puis lint, typecheck, build et 1 228 tests attendus.** Aucun résultat GPU, intervalle matériel, panache ou performance n’est déduit de cet avis. Les limites des revues précédentes sont maintenues.

Addendum GEL. Aucun produit, test, oracle ou ancien document n’a été modifié par le reviewer.
