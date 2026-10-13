# RF-13 — rapport de budgets par passe (préparatoire)

L'outil [`next-performance-budget.mjs`](../../scripts/next-performance-budget.mjs) lit un profil JSON et un fichier de budgets JSON. Chaque fichier porte `schemaVersion: 1` et le même `deviceKey`. Le profil contient `complete: true` seulement si la capture de toutes les passes attendues est achevée ; `passes` contient des couples `{ "name": "...", "samplesMs": [0.1, ...] }`. Les budgets sont des couples `{ "name": "...", "p95Ms": 1, "minimumSamples": 60 }`. Les seuils doivent provenir d'une décision de qualification propre à l'appareil ; aucun seuil matériel n'est fourni par ce prototype.

```sh
node scripts/next-performance-budget.mjs --profile profile.json --budgets budgets.json --output report.json
```

Le rapport calcule le p95 par rang le plus proche pour chaque passe, indique les échantillons manquants et les passes sans budget. Un appareil différent, une capture incomplète ou un nombre d'échantillons insuffisant donne `unassessed`. Sans `--gate`, la sortie est informative (`passed: null`) même en cas de dépassement. `--gate` active une décision L2 et un code de sortie non nul si un budget est dépassé, inévaluable ou si une nouvelle passe n'a pas de budget.

Les intervalles de timestamps peuvent se chevaucher ; leur somme n'est pas un coût GPU exclusif. Trois passes de fixture couvrent le calcul et l'outil, sans qualification d'un appareil.

Le [convertisseur](../../scripts/next-profile-export.mjs) lit maintenant les vrais `GpuPassProfiler.read()` du smoke [FrameGraphExecutor](baseline/rf12-framegraph-executor-2026-10-12.md). Il impose les noms/ordres attendus, les durées finies, zéro erreur GPU/page et l'absence de fallback ; une frame partielle n'est pas remplie par des zéros. L'export local `output/refonte-w1/rf13-framegraph-profile.json` (Portly `tmp_adde47fa`, SHA-256 `ba3e4c01e42b119dee3c75947d3779874c25ed349701f06fa12d5f2b619180de`) contient deux échantillons pour chacune des cinq passes, sous la clé `apple/metal-3`. `complete: true` décrit **ces deux frames seulement** ; aucun budget L2, débit GPU ou solveur n'est qualifié. Le runner WGSL a passé son L1 Apple M4/Metal sur trois cas ; les tolérances d'images et la douzième scène restent à décider.
