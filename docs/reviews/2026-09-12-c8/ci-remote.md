# CI GitHub — inspection C8 (13 septembre 2026)

G15 avait noté « aucun déclenchement distant ». Après les push `62e765a` … `07c4302`, la CI **n’a toujours pas** tourné sur ces SHA.

## Cause

`GET /repos/JLG-WOCFR-DEV/Water2D-Linux/actions/permissions` → `{ "enabled": false }`.

Les workflows `CI` (`.github/workflows/ci.yml`) et `Physical GPU qualification V24` (`gpu-qualification.yml`) sont **actifs en fichier**, mais GitHub Actions est **éteint au dépôt**. Aucun `workflow_run` après le 9 septembre 2026. Pas de `[skip ci]` sur les commits suivants.

Ce n’est pas une qualification GPU. Réactiver Actions est une décision de dépôt (minutes, facturation) : **non faite** dans cette passe.

## Dernier run encore visible

[34395300343](https://github.com/JLG-WOCFR-DEV/Water2D-Linux/actions/runs/34395300343) — push `229ddb0` (9 septembre), **failure**.

| Job | Échec |
| --- | --- |
| `checks` | `npm test` : timeout Vitest **5000 ms** — `tests/sim.test.ts` (conservation 240 pas, bac 300 pas, sédimentation 180 pas) et `tests/sceneAssets3d.test.ts` (packing GLB) |
| `webgpu-smoke` | `selftest:gpu` avec `force` (adaptateur logiciel) : `GPU timeout` sur 2D, PBF 3D et flex |

Le `vitest.config.ts` impose déjà `maxWorkers: 1` et `fileParallelism: false`. Les délais de test **ne sont pas augmentés**. Ubuntu latest n’est pas le Mac local ; ce rouge historique reste rouge.

Le smoke `force` n’est **pas** une preuve Apple/metal-3. `gpu-qualification.yml` reste en `workflow_dispatch` self-hosted (nvidia/amd/intel/apple) : non déclenché, pas de runner self-hosted utilisé ici.

## Suite

Pour rejouer la CI distante : réactiver Actions sur le dépôt, puis un push (ou un `workflow_dispatch` s’il est ajouté). Le run suivant échouera encore aux mêmes timeouts et au smoke logiciel tant que ces contrats restent inchangés.
