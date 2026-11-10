## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status`. Reuse a healthy managed server. Never stop another project's process.
- For builds, tests, code generation, previews, demos, and other bounded work, use `portly temp '<command>' --path <folder> --timeout 30m`, then `portly wait <job-id>` to obtain the real exit status.
- Never launch persistent development servers directly, in the background, or through another supervisor.

## Current execution

- **État actuel** : [bilan du 31 octobre 2026](docs/refonte-2026-10/bilan-2026-10-31.md) — 33 expériences jouables, 23
  défis, moteur APIC complet ; l'image (R1–R5, M1–M5) attend le verdict de l'utilisateur ; ni mise en ligne, ni Safari,
  ni téléphone réel. Historique des phases : [feuille de route](ROADMAP.md).
- **À faire maintenant** : [plan du 10 novembre](docs/refonte-2026-10/plan-2026-11-10.md). A1, A2, A3, A5 et A6 faits et
  fusionnés le 10 novembre (journaux A1–A6) ; A4 (chargement et paquet) en cours dans sa session. Verdict de
  l'utilisateur attendu sur la [revue A1–A3](docs/refonte-2026-10/revue/2026-11-10.html), qui pose aussi la décision B7
  (une étoile sans geste sur Bois et pierre).
- **File de travail** : [roadmap O1–O6](docs/refonte-2026-10/bilan-2026-10-31.md#7-roadmap-proposée). O1 (faire juger et
  ranger) attend le verdict de l'utilisateur ; [O2](docs/refonte-2026-10/journal/O2.md) (budget de cadence) clos le
  10 novembre, dix scènes lentes en exceptions décidées, garde `node scripts/pace-table.mjs --compare` ; O3 à O6
  attendent sa validation. Aucune nouvelle couche visuelle avant le verdict d'O1.
- **Règles** : [cadre des agents v4](docs/refonte-2026-10/agents/CADRE.md), une page. Aucun déploiement sans changement
  explicite de consigne (O3 le demandera). Une session qui écrit du code travaille dans son propre worktree : deux
  sessions dans le même dossier ont déjà mélangé un commit. Les mesures de cadence ne valent que GPU libre
  (`liquid-pace --gpu-idle`) : le verrou GPU ne couvre pas les autres projets de la machine.
- Apple M4/Metal seul GPU qualifié. Le moteur historique est au tag `legacy-final` ; l'encre 3D reste gelée au tag
  `ink-3d-freeze`. Décisions et état du 17 octobre : [bilan du 17 octobre](docs/refonte-2026-10/bilan-2026-10-17.md),
  [état archivé](docs/archive/agents-current-execution-2026-10-17.md).
