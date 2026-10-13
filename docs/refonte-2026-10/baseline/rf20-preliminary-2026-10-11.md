# RF-20 — premier diagnostic avant correction

11 octobre 2026. [Code et fixture](../../../src/next/water/rf20Preliminary.ts),
[commande JSON](../../../scripts/rf20-preliminary.ts) et
[tests](../../../tests/nextRf20Preliminary.test.ts). Ce relevé est une sonde
**préliminaire** du PBF CPU 2D historique et de l'oracle CPU de la passe
vague→corps de la prévisualisation. Il ne remplit aucun des sept scénarios
complets de [RF-20](../PLAN-CODEX.md#rf-20--suite-de-scénarios-et-métriques-physiques--m).

Fixture bornée : graine `0x202026`, 256 particules, bac fermé sans source ni
drain, 120 pas de 1/120 s (1 s simulée). Unités **historiques** ; la conversion
en mètres n'est pas calibrée. Le PBF fixe puis restaure ses coefficients
(`grav=1500`, `vortEps=4`, `cohK=45`, Y positif vers le bas). La passe
vague→corps utilise `grav=1400` et Y positif vers le haut : ses résultats ne
sont pas combinés au bilan PBF. Les poses corps sont neuf échantillons fixes :
rapports de densité 0,45/1/2,8 et centres à −1,2/0/+1,2 rayon de la surface.
L'oracle géométrique de fraction immergée est indépendant du polynôme de la
passe vague ; l'impulsion observée vient de l'oracle CPU de cette passe seule.

| Mesure | Début | Fin / observation | Portée |
| --- | ---: | ---: | --- |
| Particules | 256 | 256 | PBF CPU 2D |
| Aire nominale | 30 976 unités² | 30 976 unités², dérive 0 % | Produit du compte et de l'espacement ; pas une preuve d'incompressibilité |
| Aire estimée par densité intérieure | 34 408,36 unités² | 31 785,51 unités², −7,62 % | Estimateur, pas une intégrale de surface libre |
| Corps 0,45, centre à la surface, vague +12 unités | — | Δv vertical +9,5542 unités/s par pas | Passe vague→corps seule, sans trajectoire ni contre-impulsion |

Le JSON de sortie porte `measurementStatus: preliminary` et
`physicsVerdict: not-assessed`. Il liste explicitement les éléments absents :
volume reconstruit indépendamment, 3D, période/réflexion de vague, bilan
d'impulsion, trajectoires et équilibre des corps, conversion SI et seuils RF-20.
Les neuf valeurs d'immersion ne doivent pas être interprétées comme une
flottabilité qualifiée. Le [protocole RF-03/RF-20](rf03-rf20-protocol-2026-10-11.md)
reste à figer puis à exécuter sur des scénarios complets.

Brut local ignoré : [diagnostic-v2.json](../../../output/refonte-w1/rf20-preliminary/diagnostic-v2.json),
SHA-256 `0afb8079b75400b29fdb1942559d1d54fab30ecac163dfee012a75898833456c`.
La v2 ajoute le runtime, l'empreinte de la fixture et sept empreintes de
sources ; toutes les mesures sont identiques au premier export, conservé sous
`diagnostic.json`. Portly `tmp_fc61acbc`, code 0. Les premiers contrôles
`tmp_49632c79` (lint/typecheck/5 tests) et `tmp_c71959a0` (export) avaient
également code 0.

Commande bornée à lancer via Portly :

```sh
portly temp 'npx vite-node scripts/rf20-preliminary.ts --output output/refonte-w1/rf20-preliminary/diagnostic-next.json' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```

Créer le dossier local ignoré avant l'exécution et choisir un nom de sortie
neuf : la commande refuse d'écraser un résultat existant. Le brut local et
les identifiants Portly effectivement exécutés sont consignés dans le
[journal W1](../journal/W1.md).
