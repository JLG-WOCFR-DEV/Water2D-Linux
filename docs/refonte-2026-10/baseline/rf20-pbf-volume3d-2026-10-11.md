# RF-20 — volume spatial du PBF GPU avant correction

11 octobre 2026. [Harnais](../../../scripts/rf20-pbf-volume3d.mjs) et
[estimateur](../../../src/next/dev/particleVolume3d.ts) dans la branche next ;
`Sim3D` et les shaders historiques restent inchangés. Relevé final
[diagnostic-v5.json](../../../output/refonte-w1/rf20-pbf-volume3d/diagnostic-v5.json)
(brut local ignoré), SHA-256
`f7b4a94ccf23cd6c936ec9fbc527461520f2f717434b568adde11e9979c0ae81`.
Portly `tmp_f8f0f0aa`, code 0 ; Apple Metal-3, Chrome 154, zéro erreur GPU,
page, console ou réseau. Le JSON porte les empreintes du solveur, du shader,
de l'estimateur et du harnais.

Deux scènes du PBF 3D historique, **repos** et **rupture de barrage**, partent
chacune de 6 000 particules avec graine `0x202026`. À chaque cas : état
initial, 120 pas à `1/120 s`, état après 1 s ; aucun rendu. Bac
`[-220,220] × [0,300] × [-220,220]` en unités héritées, espacement nominal
16, gravité 1 400 unités/s², parois actives, sans émetteur ni drain.
La conversion en SI n'est pas établie. Les états sont lus dans les tampons
de positions GPU réels, sans passer par le guide de vagues.

L'estimateur donne à chaque particule un cube fixe de côté 16. Dans chaque
voxel, le maximum des fractions d'intersection donne une **borne inférieure**
de l'union des cubes ; la somme plafonnée à 1 donne une **borne supérieure**.
Ces bornes sont géométriquement valides pour ce noyau cubique, mais le noyau
n'est **pas** la surface physique exacte de l'eau. Les pas de voxel 4 et 8
quantifient la sensibilité de l'estimation. Deux domaines sont intégrés :
le bac et le bac élargi de 12 unités de chaque côté pour mesurer séparément
la troncature des cubes au contact des parois. Les positions restent dans
le bac dans tous les états ; le domaine élargi ne simule aucun débordement.

Valeurs ci-dessous en **millions d'unités héritées³**, voxel 4. Chaque
intervalle est `[borne inférieure ; borne supérieure]` de l'union des cubes.

| Scène | Nominal début→fin | Dans le bac début→fin | Domaine élargi début→fin |
| --- | ---: | ---: | ---: |
| Repos | 24,576 → 24,576 | [19,037 ; 20,914] → [16,555 ; 18,141] | [19,037 ; 20,914] → [18,000 ; 19,643] |
| Rupture de barrage | 24,576 → 24,576 | [16,871 ; 24,576] → [15,700 ; 17,093] | [16,871 ; 24,576] → [17,241 ; 18,702] |

Le volume nominal et le nombre de particules restent constants, alors que
l'occupation spatiale estimée change. En fin de run, les cubes de 1 916
particules au repos et 2 116 dans la rupture touchent le bord du bac ; aucun
cube n'est tronqué dans le domaine élargi. Pour le repos, les intervalles
**dans le bac** ne se recouvrent pas, mais les intervalles **élargis** se
recouvrent. L'effet du bord explique donc une partie substantielle de la
baisse apparente ; ce relevé ne prouve pas une perte d'eau ni un taux de
compressibilité. Pour la rupture, les intervalles se recouvrent également.
Au voxel 8, les intervalles sont plus larges (voir brut) : une seule
résolution ne suffit pas à qualifier le volume. L'erreur de densité intérieure
moyenne absolue historique à 1 s vaut 8,74 % au repos et 12,73 % dans la
rupture ; l'état initial du repos n'a **aucun** échantillon de densité
intérieure, et ses zéros ne sont pas une mesure de densité parfaite.

Les premiers bruts `diagnostic.json`, `diagnostic-v2.json`,
`diagnostic-v3.json` et `diagnostic-v4.json` restent locaux : le premier
utilisait l'occupation binaire au centre des voxels et pouvait dépasser le
volume nominal ; les suivants ont ajouté les fractions, les bornes, puis le
domaine élargi. Le v5 avec schéma 2 et contrôle `inférieure ≤ supérieure ≤
nominal` est le relevé retenu. Six [tests géométriques](../../../tests/nextParticleVolume3d.test.ts)
couvrent volume unitaire, décalage de grille, chevauchement, bornes,
troncature et entrées invalides.

`measurementStatus=preliminary`, `physicsVerdict=not-assessed` : deux scènes
de 1 s ne satisfont pas les sept scénarios RF-20, les mesures longues, le
volume reconstruit depuis une surface signée, les flux de paroi ou le bilan
d'énergie/impulsion. La [sonde du guide GPU](rf20-wave-field-2026-10-11.md)
et la [sonde PBF CPU](rf20-preliminary-2026-10-11.md) restent des éléments
distincts. RF-20, RF-21/23 et G-SOLVER demeurent ouverts.

Reproduction après `portly status`, avec une sortie neuve :

```sh
portly temp 'node scripts/rf20-pbf-volume3d.mjs --base http://127.0.0.1:4186 --output output/refonte-w1/rf20-pbf-volume3d/diagnostic-next.json' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```
