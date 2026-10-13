# RF-13 — runner de conformité GPU

13 octobre 2026. [Runner](../../scripts/gpu-conformance.mjs) sur un serveur
source Vite géré par Portly. Il ouvre Chromium réel, exige Apple Metal,
compile trois fichiers WGSL, soumet les passes, relit leurs sorties et les
compare exactement aux [oracles entiers](../../src/next/dev/gpuConformanceCases.ts).

| Cas | Entrée | Sortie attendue |
| --- | --- | --- |
| Affine | 17 entiers de −8 à 8 | `2x+3`, de −13 à 19 |
| Laplacien | 17 carrés `i²` | 0 aux bords, 2 aux 15 points intérieurs |
| Histogramme atomique | 64 valeurs `i mod 7` | comptes `[19,18,18,9]` |

Le runner vérifie aussi les messages de compilation, les erreurs
GPU/page/HTTP, l'identité matérielle exposée par Chromium et les SHA-256
de ses sources avant/après. La sortie JSON est locale et ignorée.

```sh
portly temp 'node scripts/gpu-conformance.mjs --base http://127.0.0.1:4186 --output output/refonte-w1/rf13-gpu-conformance.json' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```

Les oracles CPU passent (`tmp_37e2abd4`). L0 final `tmp_5895bf3f`, code 0 :
1 965 tests/262 fichiers, lint/typage/build. Liens `tmp_8b8d7665`, code 0 :
2 926 contrôlés, zéro nouveau cassé. L1 `tmp_7e228cf9`, code 0 :
Apple M4/Metal, Chromium 153.0.8010.12, adaptateur `apple/metal-3`, trois
cas exacts, zéro erreur GPU/page/HTTP et zéro source modifiée pendant le run.
Le résultat local est `output/refonte-w1/rf13-gpu-conformance.json`, SHA-256
`849c22054f1e0be0c489152a9f95c9b6e2d630facb684a80d8db500f7e29cf25`.
Le premier essai `tmp_fdff8285` avait échoué avant les kernels sur une
navigation Vite et un favicon 404 ; le harnais attend désormais un résultat
stable après navigation et fournit un favicon local.

Ce runner vérifie trois petits cas de l'infrastructure. La physique de l'eau,
le rendu, les performances, le second GPU et la porte RF-13 restent ouverts.
