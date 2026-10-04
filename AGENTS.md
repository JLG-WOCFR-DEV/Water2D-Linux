## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status`. Reuse a healthy managed server. Never stop another project's process.
- For builds, tests, code generation, previews, demos, and other bounded work, use `portly temp '<command>' --path <folder> --timeout 30m`, then `portly wait <job-id>` to obtain the real exit status.
- Never launch persistent development servers directly, in the background, or through another supervisor.

## Current execution

- **4 octobre 2026 — poursuite W1 sous réserves.** Après ouverture de l'app, l'utilisateur dit « ok, très bien, continue » ; retour retenu comme validation de l'incrément visible et autorisation de préparer W1. Lire [le plan](docs/refonte-2026-10/PLAN-CODEX.md), [G0](docs/refonte-2026-10/G0.md) et [W1](docs/refonte-2026-10/journal/W1.md). Les critères techniques G0 ne sont pas déclarés acquis ; RF-01/RF-03 et la relecture explicite PRODUCT/DESIGN restent ouverts.
- Baseline Apple M4/Metal : deux runs de onze scènes ×600 frames, zéro erreur GPU/page, charge concurrente ; planche absente, reproductibilité ±10 % non acquise, deux observations de profilage partielles. [Rapport](docs/refonte-2026-10/baseline/README.md). Réservation de lecture corrigée, deux smokes30 frames ; [bornes natives](docs/refonte-2026-10/baseline/timestamp-audit.md) observées sur trois frames et chevauchement confirmé ; aucun coût exclusif ni requalification600. L0 :1250tests/162fichiers.
- RF-10/RF-11 réalisés sous `src/next` : shaders et registre exhaustif96contrôles, FR/EN, valeurs appliquées, persistance/URL ; [paramètres générés](docs/params.md). L0 final `tmp_132cd72e`, code0 :1281tests/166fichiers, lint/typecheck/build,2972fichiers historiques inchangés ; L1 final `tmp_852eb9cc`, code0 :9modules/10758préfixes/28mots, zéro erreur ; UI10contrôles verts. Pas de nouveau solveur, shell produit ou performance qualifiée ; RF-40 à suivre.
- **5 octobre — RF-15 contrats v1 gelés :** [contrat](docs/refonte-2026-10/PLAN-CODEX.md#5-contrats-dinterface-v1--rf-15-gelé), unités/temps/leases/snapshots/support optique/outils ; garde CPU sans allocations GPU,25tests nouveaux. L0 `tmp_de20691e`, code0 :lint/typecheck/build et1306tests/167fichiers,1971liens sans nouveau cassé,2972fichiers historiques/23images inchangés. Conformité matérielle RF-12/20/32/33 encore ouverte ; G0 sous réserves.
- L'encre 3D M4/M5/G1/N1 est gelée au tag `ink-3d-freeze`. RT3 reste livré dans le produit actuel. Aucun nouveau diagnostic r32 ni prolongement O n'est lancé.
- Le checkpoint détaillé est conservé byte exact dans [l'archive du 3 octobre](docs/archive/agents-current-execution-2026-10-03.md). R30/R31/M1–M5/RT3/G1/N1 sont historiques sous leurs SHA : ne pas rejouer leurs campagnes.
- Nouveau code produit sous `src/next/**`, opt-in `?engine=next`. Ancien moteur conservé jusqu'à G-SWITCH ; contrats v1 dans `src/next/contracts`, toute évolution incompatible versionnée et documentée au §5 du plan.
- Portly pour tous serveurs et jobs ; CPU/GPU séquentiels, une campagne GPU à la fois, Vitest `--maxWorkers=1`. Ne jamais arrêter un autre projet.
- Preuve L0/L1/L2, un journal par vague ; captures et bruts locaux ignorés, références visuelles et rapports de porte sélectionnés. Inputs et preuves historiques référencées conservés.
- Aucune adaptation de physique selon les FPS ; aucun FFT ocean, Hillaire ou DOF cinématique ; aucune GitHub Action ni déploiement ; aucune purge Git.
- Apple Metal local pour démarrer, autres GPU non qualifiés. Second GPU obligatoire avant G-SWITCH. Les performances sont des mesures du build et de l'environnement observés, jamais déduites des références publiques.
- Commit/push ordinaires autorisés, sans push forcé. Préserver `.impeccable/critique/` et tous changements locaux sans rapport. Poursuite préparatoire W1 autorisée sous réserves ; aucun critère G0 fabriqué, aucune nouvelle baseline isolée sans isolation réelle et aucun G-SWITCH sans décision utilisateur.
