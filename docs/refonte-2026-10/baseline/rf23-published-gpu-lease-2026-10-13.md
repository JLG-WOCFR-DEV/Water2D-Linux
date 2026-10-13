# RF-23 — lease GPU de la source publiée après disposal

13 octobre 2026. `ExteriorMpmPublication3d.acquirePublishedPacked()` et `acquireParticles()` portent maintenant une lease GPU explicite en plus de la garde de révision. `dispose()` révoque immédiatement `read()` mais retarde la destruction du pilote jusqu'à la libération de toutes les leases publiées. Une perte du device permet le retrait immédiat, même si la publication avait déjà été disposée. `release()` reste idempotent. Le pilote garde séparément sa réservation de soumission en vol ; les deux conditions doivent être terminées avant la destruction effective de ses buffers.

Les [tests de publication](../../../tests/nextExteriorPublication3d.test.ts) couvrent deux leases simultanées, disposal entre leurs libérations, perte du device et perte après disposal. Portly `tmp_30445bee`, code 0 : 20 tests/1 fichier et typage.

Le [harnais Apple Metal](../../../scripts/rf23-initial-water-gpu.mjs) copie la source publiée vers un buffer de lecture par un ticket GPU distinct, appelle `dispose()` avant la fence du consommateur, puis vérifie 1 152 octets identiques au checkpoint. `read()` est bien refusé dès le disposal ; la lease est libérée après la fence. Portly `tmp_8f2dcc02`, code 0, zéro erreur GPU/scope/page ; brut local ignoré `output/rf23-published-gpu-lease-2026-10-13.json`.

Cela qualifie la durée de vie du pilote fixe pour une source publiée empruntée par une autre soumission. L'appelant doit libérer la lease après sa dernière fence ; une lease oubliée retient volontairement les ressources. Le pool complet du backend v2, capacité variable, reset/restore et le raccord `SimBackendV2.encodeFrame` restent ouverts avant RF-23/G-SOLVER.

L0 final `tmp_847127a8`, code 0 : lint, typage, 2 036 tests/272 fichiers et build. Liens `tmp_1642ded7`, code 0 : 3 088 contrôlés, aucune nouvelle rupture. Roadmap 120 lignes et `git diff --check` propre.
