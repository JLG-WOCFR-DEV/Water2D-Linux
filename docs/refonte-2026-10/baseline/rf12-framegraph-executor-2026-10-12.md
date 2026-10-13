# RF-12 — exécution bornée du graphe GPU, 12 octobre 2026

## Portée

[`FrameGraphExecutor`](../../../src/next/runtime/FrameGraphExecutor.ts) transforme les deux slots physiques du [`FrameGraph`](../../../src/next/runtime/FrameGraph.ts) en textures louées au [`ResourcePool`](../../../src/next/runtime/ResourcePool.ts), encode puis soumet une fois. Les slots restent loués pendant la soumission ; après une fence réussie, seul le slot de sortie est transmis au demandeur. L'entrée importée et sa durée de vie restent sous la responsabilité de ce dernier. Annulation, perte du contexte, erreur d'encodage ou fermeture du pool ne publient aucune sortie. Une fence rejetée ne prouve pas la fin du travail : les slots restent retenus jusqu'à la fin du contexte.

## Preuves

| Contrôle | Résultat observé |
| --- | --- |
| Tests CPU | 24 tests ciblés sur le pool et l'exécuteur, dont chevauchement des images, sortie encore louée, refus de budget par lot, rollback d'allocation, annulation, perte du device et fence rejetée ; Portly `tmp_3f283e58`, code 0, avec typage et lint ciblé. |
| Metal, cinq passes et profil | Portly `tmp_e0a9c6ae`, code 0. Sur Apple `metal-3`, deux plans recompilés et soumis successivement : 16/16 texels égaux à l'entrée + 5 à chaque soumission ; deux textures physiques, 128 octets nominaux au pic et les mêmes slots réutilisés ; deux leases avant chaque fence, une sortie après, zéro lease/octet après libération et nettoyage. Le profileur à timestamps rapporte cinq labels et cinq durées finies par plan, dans le même encodeur. Capture PNG locale vérifiée ; aucune erreur de validation GPU, page ou console. Ces dix observations ne qualifient aucune cadence. |
| Perte et reprise du graphe | Portly `tmp_100dc907`, code 0. La génération 1 publie 16/16 texels puis perd le device avec la sortie encore louée : lecture révoquée, pool et cache terminaux, zéro lease/octet. La génération 2 recrée contexte, pool, cache et exécuteur ; 16/16 texels exacts, zéro ressource après fermeture. Captures locales vérifiées, zéro erreur GPU/page/console. La perte est injectée après la fence ; l'annulation en vol reste couverte par les tests CPU. |
| Contexte et reprise isolés | Portly `tmp_e447f28a`, code 0 : deux générations de device, destruction forcée de la première, calibrations de 200 ms avec 650/665 échantillons, deux allocations/destructions de 65 536 octets nominaux, zéro erreur GPU/page. La mesure inclut l'ordonnancement navigateur et la fence ; elle ne mesure pas un temps GPU exclusif. |

Bruts locaux ignorés : `output/refonte-w1/framegraph-executor-profiled-metal-final.json` (SHA-256 `bb63e7eafb95656aec812273d58ed60d67ced1d8de2757da1c3ade6350aaa20b`), `output/refonte-w1/framegraph-recovery-metal.json` (SHA-256 `9ccdafe2d5e475531fc3aec50e8b05fab5ccc2d24368d778320236c59d6d5a07`) et `output/refonte-w1/gpucontext-smoke-post-cap.json` (SHA-256 `bd729d7810d9db21a0fac9891ef2d34cf628fb409181a037ba79e00aa2dbc033`). Captures : `output/refonte-w1/framegraph-executor-profiled-metal-final.png` et `output/refonte-w1/framegraph-recovery-metal.png`. Les runs initiaux de l'exécuteur sont conservés localement.

## Limites et suite RF-12

Il s'agit d'une démo de calcul sur un seul GPU et de tests de cycle de vie, pas d'un backend `SimBackend` v1 ni d'une qualification de cadence ou de mémoire pilote. Les paliers S/A/B/C n'ont pas de seuils portables approuvés. Le profilage et la reprise démontrés ici doivent encore être raccordés au backend réel et à ses budgets ; une perte en vol et un second GPU restent à vérifier matériellement. G0, RF-12 et G-SWITCH restent ouverts.

## Ticket du même encodeur

L'exécuteur utilise maintenant le [propriétaire de soumission](../../../src/next/runtime/GpuSubmissionOwner.ts)
pour la soumission physique et expose son `SubmissionTicket`. Un propriétaire
injecté d'une autre génération est refusé avant toute allocation ; le ticket
retourné est lié à l'encodeur effectivement soumis. Les [tests ciblés](../../../tests/nextFrameGraphExecutor.test.ts)
vérifient l'identité, l'unicité et les gardes de cycle de vie : typage et
14 tests sur trois fichiers `tmp_7d6cc007`, code 0.
Le smoke Metal `tmp_6d8d86d7`, code 0, vérifie deux IDs distincts et les
deux fences : 16/16 texels corrects par frame, deux slots physiques, cinq
timestamps par frame et zéro ressource après nettoyage. La reprise Metal
`tmp_ea61db6c`, code 0, conserve zéro lease/octet après perte de la première
génération puis fermeture de la seconde. Bruts ignorés :
`output/rf12-framegraph-ticket-2026-10-12.json` et
`output/rf12-framegraph-ticket-recovery-2026-10-12.json`.

Ce ticket n'est pas encore partagé par une transaction RF-23 encodée dans
le même frame graph ; le backend v2, les budgets réels et le second GPU
restent ouverts.
L0 `tmp_6ee8958c`, code 0 : lint/typage/build, 1 733 tests/227 fichiers,
paramètres exacts, 2 658 liens sans nouveau cassé, diff propre et roadmap
à 120 lignes.
