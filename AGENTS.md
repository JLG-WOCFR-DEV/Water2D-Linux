## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status`. Reuse a healthy managed server. Never stop another project's process.
- For builds, tests, code generation, previews, demos, and other bounded work, use `portly temp '<command>' --path <folder> --timeout 30m`, then `portly wait <job-id>` to obtain the real exit status.
- Never launch persistent development servers directly, in the background, or through another supervisor.

## Current execution

- **17 octobre 2026 — bascule et ménage (phase 0 du [bilan du 17 octobre](docs/refonte-2026-10/bilan-2026-10-17.md)).**
  Décision de l'utilisateur : « bascule vers next par défaut avec tag legacy-final, suppression du code mort et allègement
  du cadre ». `/` ouvre l'atelier `next` ; le moteur historique, la recherche MPM/RF-20, l'aperçu PBF et leurs tests sont
  retirés et restent consultables au tag `legacy-final`. « Planète d'eau » repasse en « bientôt » jusqu'aux champs de
  gravité dans APIC (S6).
- **Règles** : [cadre des agents v4](docs/refonte-2026-10/agents/CADRE.md), une page. Le cadre v3, la roadmap Codex et
  l'ancien état d'exécution sont archivés ([état archivé](docs/archive/agents-current-execution-2026-10-17.md)).
- **File de travail** : [plan du bilan](docs/refonte-2026-10/bilan-2026-10-17.md#8-plan-proposé) — phase 1 moteur
  (P2G sans atomiques, pression multigrille, 256 k particules, solides en cellules coupées), phase 2 image (surface monde,
  lumière, assets Blender), phase 3 interface (ouverture sur l'eau, gestes sans mode).
- Apple M4/Metal seul GPU qualifié. L'encre 3D reste gelée au tag `ink-3d-freeze`.
