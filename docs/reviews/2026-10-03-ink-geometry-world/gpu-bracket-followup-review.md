# G1 — bracket initial après le premier rouge matériel

3 octobre 2026. Revue Astra des sources et du rapport, sans runtime. Les anciens contrats, avis, oracles et preuves ne sont pas réécrits.

## Rapport conservé

Le job parent `tmp_bd61350b` termine code 1. Le rapport `gpu-result-fixtures-2026-10-03T11-20-34-386Z-69e08595-48b6-421f-b3e0-45031643acd1.json` conserve 208 bruts, 159 métadonnées, deux programmes WGSL, sources et inputs inchangés, zéro erreur GPU/page. L’échec porte sur `exhaust-nodes`, qui renvoie `roots` au lieu du motif prédéclaré `budget`.

Les sorties archivées montrent notamment des sphères axiales refusées avant le premier raffinement, tandis que les cas anisotrope et long segment produisent des intervalles complets. Cette différence localise un défaut d’initialisation plausible : la boîte conservative peut être si proche de la surface que son bord n’établit pas un signe extérieur avec l’arithmétique d’intervalles. Les 26 entrées archivées avant arrêt ne constituent pas l’acquisition de la campagne ni de ses minima utiles. Aucun attendu n’est modifié pour accepter le mauvais motif d’épuisement.

Le shader rouge porte le SHA `d089de47689b17642cbb5064fde07d391895f94d92cf4f5c9dede1d027a53f1a`. Sa source exacte est notamment conservée dans `output/playwright/ink-geometry-world/software-2026-10-03T11-19-30-328Z/src-inkGeometryWgsl3d.ts.source` ; son logiciel vert reste historique.

## Correctif relu

`src/inkGeometryWgsl3d.ts`, SHA `12d0a93e9015949da6bbeaa66a86f86cb38df07b463702d18f5ee0fbf6ae7cd5`, conserve le modèle q≤1, les clips, les enclosures, le plafond de largeur, les seuils et les 48 raffinements par racine. Aucun oracle, fixture, minimum utile, shader physique ou allocation n’est changé.

Le recentrage utilise désormais l’intersection de la boîte conservative et des slabs de clip avant de choisir λc/s, conformément au §63. Ces valeurs matérialisées restent fixes pendant la recherche locale. Les évaluations conservent les erreurs outward ; aucun coefficient global n’est substitué au modèle local.

Le bracket cherche un signe extérieur strict `q.lo > 0` par au plus 32 évaluations et expansions dyadiques locales, sans dépasser le segment déclaré. Ses limites de sondage sont prises vers l’intérieur de l’enclosure de conversion λ→v : une sonde scalaire ne prétend pas être le vrai endpoint. Un helper distinct évalue directement λmin/λmax, avec p0/p1 exacts pour λ=0/1. Seul un signe intérieur strict à ce vrai endpoint autorise le rôle `segmentLimit`. Une égalité mathématique exactement encadrée garde le rôle proxy ; une indécision demeure un refus.

Une réserve de revue a été corrigée avant gel : les bornes intérieures des sondes ne doivent pas servir à prouver le vide en omettant une bande près du vrai endpoint. La preuve de vide évalue maintenant le minimum sur le domaine extérieur complet, distinct des sondes intérieures. Le raccourci de tangence exacte exige également que la sonde coïncide avec le minimum singleton. Il ne transforme aucune tangence ambiguë en branche acceptée.

L’expansion cherche une preuve de signe ; elle n’étend ni le liquide ni le clip, ne comble pas de gap et n’ajoute aucun epsilon. Les rôles après clipping et le refus d’ordre indécidable sont conservés.

Le mot existant `rootIterations` compte désormais le travail cumulé de recherche : une évaluation du vrai endpoint et au plus 32 sondes locales par côté, puis les raffinements effectivement exécutés, toujours ≤48 par racine. Il ne doit plus être décrit comme le seul nombre de raffinements. Les revisites de feuilles s’additionnent comme auparavant. Cette initialisation bornée n’ajoute aucun buffer et n’est pas présentée comme un coût nul ou une qualification de performance.

## Versionnement de la relance

Les trois deltas de lanceurs ont été relus :

| Fichier | SHA-256 |
|---|---|
| `software.mjs` | `61395b1b57f909563e4267dc32a43c3da49364c7a7f00ed5dcfdc64839ed03db` |
| `gpu.mjs` | `ff452720d72501bd272a0a8cc67653a096201dff29180e2940ed5b0efc868515` |
| `consolidate.mjs` | `4d2e54d4951598e95b18c135316f713ceab323cbe78d53ad2acb62930c733991` |

Chaque tentative logicielle écrit un rapport immuable `wx` et imprime son nom. Le premier `software-result.json` est conservé sur `EEXIST`, sans écrasement. Le lanceur GPU accepte un basename `--software-report` strictement validé, vérifie les SHA complets source/inputs contre ce rapport et enregistre son nom. La consolidation exige le même rapport sélectionné pour les trois scopes et les mêmes empreintes. Sélectionner par erreur l’ancien vert ne peut pas valider les nouvelles sources : la comparaison d’empreintes refuse. Les 40 mires CPU acquises restent réutilisables uniquement sous leurs guards historiques.

**Avis statique favorable à une nouvelle validation logicielle du correctif, puis aux nouvelles fixtures matérielles après succès.** Aucun résultat vert de ce correctif n’est encore acquis. Les assertions et minima précédents doivent rester discriminants ; un nouveau rouge sera archivé avant toute intervention. G global, visibilité, back natif, optique, image et panache restent ouverts.

Document GEL sur ces versions. Aucun runtime ni modification produit/harnais/oracle par le reviewer.
