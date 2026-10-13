# RF-23 — ressources GPU retenues entre préparation et ticket

13 octobre 2026. Le pilote MPM 3D réserve maintenant ses buffers dès que le candidat et sa copie de lecture sont scellés, avant l'appel à `queue.submit`. Cette réservation bloque l'annulation et empêche `dispose()` de détruire les buffers tant que le ticket n'a pas été traité. Le trajet autonome, le ticket externe du frame graph, le pilote direct et le lot de deux pas passent par cette réservation. Si la soumission échoue sans ticket, `abandonSubmission()` attend la fin vérifiable de la queue ; une fence rejetée ou impossible à créer ne libère rien avant la perte du device.

Le [test de retrait incertain](../../../tests/nextExteriorGpuRetirement.test.ts) couvre fence réussie, fence rejetée et création de fence impossible. Le [test de publication](../../../tests/nextExteriorPublication3d.test.ts) vérifie réservation sur les tickets autonome/partagé et abandon sur échec de queue. Portly `tmp_ba356267`, code 0 : 20 tests/2 fichiers et typage.

Le [harnais de scène Metal](../../../scripts/rf23-initial-water-gpu.mjs) soumet une frame avec ticket externe, détruit la session **avant** de remettre le ticket à la transaction, puis attend la lecture GPU. Elle se termine avec `disposed` sans publication (révision 0) et sans erreur GPU/scope/page : `tmp_e8c7f6b2`, code 0 ; brut local ignoré `output/rf23-ticket-window-retention-2026-10-13.json`. Le [harnais extérieur](../../../scripts/rf23-exterior-box-gpu.mjs) retrouve les 525 pas acceptés et ses bilans : `tmp_c6a25cd6`, code 0, zéro erreur GPU/scope.

Cette preuve ferme la fenêtre de destruction du pilote borné. Elle ne qualifie pas encore les leases de sortie entre plusieurs soumissions, le pool complet de `SimBackendV2`, reset/restore, budgets/capacité, ni G-SOLVER. Un appelant qui réserve sans jamais remettre de ticket ni signaler l'échec garde volontairement les ressources jusqu'à la perte du device : cette obligation doit être portée par l'adaptateur frame graph.

L0 final `tmp_02f7ecbf`, code 0 : lint, typage, 2 033 tests/272 fichiers et build. Liens `tmp_9e1240c3`, code 0 : 3 083 contrôlés sans nouvelle rupture. Roadmap 120 lignes ; `git diff --check` propre.

Suite : la [lease GPU de source publiée](rf23-published-gpu-lease-2026-10-13.md) retarde aussi la destruction du pilote lorsque le consommateur rend encore une frame après le disposal.
