# Cadre des agents — version 4

17 octobre 2026. Remplace le cadre v3 et la roadmap Codex, archivés dans
[`docs/archive/CADRE-v3-2026-10-16.md`](../../archive/CADRE-v3-2026-10-16.md) et
[`docs/archive/ROADMAP-CODEX-2026-10-16.md`](../../archive/ROADMAP-CODEX-2026-10-16.md), sur décision de l'utilisateur
(bilan du 17 octobre, §7). La file de travail est le [plan du bilan](../bilan-2026-10-17.md#8-plan-proposé).

## Invariants

Ces règles valent pour tout agent (Claude, Codex) et pour toute tâche.

1. **Portly** pour tout serveur et tout job borné : `portly temp '<commande>' --path <dossier> --timeout 30m`, puis
   `portly wait <id>`. Ne jamais arrêter un autre projet ni le serveur `Water2D/dev`.
2. **Verrou GPU** : une seule campagne WebGPU à la fois, `node scripts/gpu-lock.mjs acquire|release <nom>`.
   `scripts/liquid-spike.mjs` et `scripts/liquid-smoke.mjs` le prennent eux-mêmes.
3. **Physique indépendante de l'affichage** : le temps de simulation vient de `completedTicks × QUANTUM_SECONDS`. Aucun pas,
   population, force ou itération ne dépend de la cadence, de `performance.now()` ou de `Date.now()`. Seul le rendu
   s'adapte.
4. **Déterminisme** : aucune addition atomique en flottant ; réductions à ordre fixe ou atomiques entières.
5. **Valeurs physiques sourcées** : titre, éditeur, année, URL et date de consultation, dans le code ou le JSON.
6. **Honnêteté des preuves** : « tests verts », « mesuré sur GPU » et « accepté visuellement » sont distincts ; un critère
   non vérifié est écrit « non vérifié ». L'acceptation visuelle appartient à l'utilisateur.
7. **Git** : commits et push ordinaires, jamais de push forcé, de purge d'historique, de GitHub Action ni de déploiement.
   Ne pas toucher `.impeccable/critique/` ni les changements locaux sans rapport.
8. **Langue** : code et identifiants en anglais ; textes visibles en FR et EN dans `src/next/ui/copy/` ; documentation
   en français.
9. **Dépendances** : aucun ajout npm sans accord de l'utilisateur.

## Preuves attendues

| Changement | Preuve |
| --- | --- |
| Tout changement | `npm run verify` via Portly, vert |
| Solveur (`src/next/liquid/**`) | `npm run liquid:suite` avant et après, chiffres dans le message de commit ou le journal |
| Rendu ou interface visible | `npm run liquid:smoke` (captures dans `output/`) et une capture montrée à l'utilisateur |

Les tolérances physiques du [plan V2 §6](../PLAN-V2.md) restent les objectifs mesurés ; elles ne bloquent pas un
changement visible qui ne les dégrade pas.

## Revue visuelle

Une fois par semaine, ou à la fin d'une phase du plan, l'agent publie une page de captures avant/après et l'utilisateur
tranche. Il n'y a plus de portes de tranche, de fiches de mission obligatoires, de carte de propriété des fichiers ni de
rapport par mission ; un journal court par phase suffit (`docs/refonte-2026-10/journal/`).
