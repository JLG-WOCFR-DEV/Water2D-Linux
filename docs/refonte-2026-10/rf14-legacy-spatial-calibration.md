# RF-14 — calibration spatiale explicite des scènes historiques

13 octobre 2026. Le [pont spatial](../../src/next/scene-v2/legacySpatial.ts)
part du parseur v0/v1 et retourne des bornes, des objets et la caméra enregistrée en mètres, sans
modifier le texte ou la bibliothèque. Il exige `metresPerWorldUnit` ; une scène
2D exige en plus la largeur et la hauteur du canvas historique (`Sim.W/H`).
Cette donnée n'est pas présente dans les fichiers v1.

Le [recensement de l'eau initiale](../../src/next/scene-v2/legacyWaterSeed.ts)
reproduit séparément le nombre de particules **si ces réglages sont transmis
directement au moteur lors d'une réinitialisation** :
`waterFill` est borné à `[0,02 ; 1]`, puis le nombre demandé est limité par
la capacité du moteur et par les rangées réellement disponibles dans le bac.
La capacité 3D allouée et les réglages courants absents du fichier doivent être
fournis explicitement ; le canvas historique reste requis en 2D. Par exemple,
sur le bac 2D de 400×300 unités de la fixture, 12 000 particules demandées à
50 % donnent une cible de 6 000, mais la grille initiale n'a que 465 places :
le moteur CPU en crée 465. Sur le bac 3D de la fixture, 6 000 demandées à 50 %
avec une allocation de 4 000 donnent 2 000 particules. Les tests comparent le
premier cas au véritable `Sim.spawn` historique. Ce recensement ne restaure ni
le hasard de placement, ni la masse, ni le volume, ni la hauteur de surface.
Le curseur de l'ancienne UI peut arrondir une valeur importée ; sa valeur
effective doit être observée séparément pour rejouer exactement une action UI.
L0 final Portly `tmp_9c438254`, code 0 : 1 976 tests/264 fichiers, lint,
typage, build et 2 933 liens contrôlés sans nouveau cassé.

En 2D, le bac était défini par des fractions du canvas et des limites minimales,
avec le sol à `0,93 H` ; les objets étaient en unités écran, Y vers le bas. Le
pont reproduit les bornes de `Sim.applyTank()`, retourne Y vers le haut et
conserve `z=0`. Sur l'[exemple 2D](../contracts/examples/c6/valid-2d-ball.json)
avec `W=1280`, `H=800` et `0,001 m/unité`, le bac est
`[0,0384, 0,056] → [1,2416, 0,552] m` et la balle est à
`[0,18, 0,71] m`, rayon `0,022 m`. La vue par défaut devient une caméra
`orthographic-xy` centrée sur `[0,64,0,4] m` avec une hauteur de `0,8 m`.
Un zoom ×2 avec pan testé donne `[0,365,0,485] m` et `0,4 m` de hauteur. Une scène créée sur un autre canvas exige
sa taille réelle : réutiliser 1280×800 sans preuve déplacerait le bac.

En 3D/flex, l'échelle s'applique directement aux positions, rayons et bornes.
L'[exemple canard](../contracts/examples/c6/valid-3d-duck.json) à
`0,01 m/unité` garde son bac `[-2,2,0,-2,2] → [2,2,3,2,2] m` et
le canard `[0,12,1,4,-0,08] m`, rayon `0,3 m`.

La caméra orbitale enregistrée dans l'exemple canard conserve l'œil et la
base de vue du `camBasis` historique après conversion en mètres. Sa rotation
v4 oriente `+X` vers la droite de l'ancienne caméra, `+Y` vers son haut et
`−Z` vers sa visée ; les tests comparent ces trois axes au calcul historique.
Le champ vertical de 50° et les plans 5/6 000 unités deviennent
`0,05/60 m` dans cet exemple. En mode vol, l'œil est d'abord borné selon
`clampFlyEye`, comme lors du chargement ancien. Une caméra 3D absente reste
absente : le fichier ne porte pas nécessairement la vue courante.

Le fichier v0 ne porte pas le mode ; le parseur exige un `expectedMode` explicite.
Contrôle ciblé caméra/codec `tmp_456d5e88`, code 0 : 69 tests sur deux fichiers, typage/lint. L0 final `tmp_1f058289`, code 0 : 1 972 tests/263 fichiers, lint, typage et build ; liens `tmp_8eb724b7`, code 0 : 2 932 contrôlés, zéro nouveau cassé. Un premier test comparait le décimal `0,7` bit à bit après multiplication ; sa comparaison utilise maintenant une tolérance numérique explicite.

**Portée du pont spatial :** géométrie et vues 2D/3D enregistrées seulement. La caméra
orthographique v4 est validée, conservée dans un checkpoint v2 et refusée à
la projection v1 pour ne pas perdre son mode optique. `waterFill` historique est une fraction de la
**population initiale de particules**, pas une hauteur d'eau : le convertir
en niveau inventerait du volume. L'initialisation physique de l'eau, la masse et le
déplacement du canard, les intensités lumineuses, la gravité et les paramètres
nécessitent une conversion physique explicite. Aucun document v4 complet
n'est publié par ce pont.
Les anciens fichiers et liens continuent de passer par le lecteur transitoire
sans réécriture. La migration complète RF-14 et ses 100 % de scènes de test
restent ouverts ; le matériel ou le backend ne sont pas qualifiés par ces tests.

La conversion de la caméra 3D a passé L0 Portly `tmp_b4cf943a`, code 0 :
1 990 tests/265 fichiers, lint, typage et build. Aucun GPU ni backend n’a été
modifié ; aucun L1 n’était requis.
