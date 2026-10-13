# RF-23 — publication v2 d'une sortie GPU détachée

13 octobre 2026. Le [propriétaire v2](../../../src/next/scene-v2/detachedGpuPublication.ts) est distinct du contrat de publication v1 gelé. Il exige un buffer candidat différent de la source, refuse de commencer sous lease et soumet l'encodeur exact par `GpuSubmissionOwner`.

L'admission est appelée seulement après la fence. Un refus physique conserve source, révision et dette portée par l'état ; un défaut de ticket, fence, lecture ou admission devient terminal. Annulation avant soumission, abandon après fence, ticket copié et perte du device sont couverts par les [tests](../../../tests/nextDetachedGpuPublication.test.ts). Ciblé `tmp_7b561cf2`, code 0 : 8 tests/2 fichiers et typage.

Sur Apple M4/Metal, le [harnais RF-23](../../../scripts/rf23-initial-water-gpu.mjs) publie le buffer final de deux sous-pas à `0,001 s` avec une révision et deux ticks ; les deux candidats restent bit-identiques au témoin séquentiel.

Un essai séparé de copie GPU provoque un refus `budget` après la fence : les `1 152` octets de la source et `0,002000000095 s` de dette restent intacts, puis une nouvelle soumission publie la révision 1. Ce second essai vérifie la reprise du propriétaire, pas une variation physique de l'eau. Portly `tmp_fae4ec17`, code 0 : zéro erreur GPU, scope ou page ; brut local ignoré `output/rf23-detached-batch-owner-2026-10-13.json`.

Le propriétaire ne peut pas inspecter les commandes déjà encodées : son appelant doit garantir que la source est seulement lue et retenir les deux buffers jusqu'à la fence. Reset/restore, commandes impulsionnelles, croissance, budgets GPU et intégration au `SimBackendV2.encodeFrame` restent à réaliser. Cette preuve ne clôt ni RF-23 ni G-SOLVER.

L0 Portly `tmp_1558e8ff`, code 0 dans le journal du job : lint, typage, 2 026 tests/271 fichiers et build. Liens `tmp_d5d161c0`, code 0 dans le journal : 3 069 contrôlés, aucune nouvelle rupture. `portly wait` n'a pas rendu la main après la fin des deux jobs ; les codes sont donc attestés par leurs journaux Portly.

Le même propriétaire accepte maintenant un ticket émis hors de lui par le propriétaire de soumission du frame graph, uniquement pour l'encodeur exact. La préparation se fait avant `queue.submit` ; un échec de soumission incertain devient terminal. L'[essai d'intégration](../../../tests/nextFrameGraphExecutor.test.ts) garde la sortie non publiée jusqu'à la fence et restitue le bail de texture ensuite. Ciblé Portly `tmp_1dd0c08b`, code 0 : 18 tests/2 fichiers et typage. Le [harnais Metal](../../../scripts/rf23-initial-water-gpu.mjs) soumet les deux pas MPM par ce ticket externe et retrouve les deux candidats bit-identiques au témoin, une révision publiée, huit particules, 1 kg et 0,001 m³ ; `tmp_b25c6226`, code 0, zéro erreur GPU/scope/page. Le brut local est `output/rf23-detached-external-ticket-2026-10-13.json`.

L0 final `tmp_e55a87f6`, code 0 : lint, typage, 2 029 tests/271 fichiers et build. Liens `tmp_256c606c`, code 0 : 3 072 contrôlés, aucune nouvelle rupture. Roadmap 120 lignes ; `git diff --check` propre.
