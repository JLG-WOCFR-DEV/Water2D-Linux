# AQ25-7d — Passage headless transactionnel

28 septembre 2026. Contrat réalisé par Grok dans la session courante. Il prolonge [AQ25-7c](render-allocation-aq25-7c.md). Le lot 1 reste partiel.

## Défaut constaté

`setHeadless` de `Render3D`, `HeightfieldRenderer3D` et `BillboardRenderer3D` détruit la cible hors écran courante, puis appelle `createTexture` directement. Ce chemin ne passe ni par `checkRenderTargetBudget3D` ni par `checkedRenderTargetAllocation3D`.

Le resize couvre déjà la cible hors écran **quand `offscreen` est déjà vrai**, via `ssfrRenderTargetBytes3D`, `heightfieldRenderTargetBytes3D` et `billboardRenderTargetBytes3D`. Le premier passage en headless, et tout rappel de `setHeadless` qui recrée la texture, restent hors de cette transaction. Un échec après la destruction perd la cible précédente.

## Périmètre de ce sous-lot

Uniquement `setHeadless` des trois renderers 3D, sur un renderer déjà redimensionné (`bw` et `bh` au moins 8, garde actuelle conservée).

1. Si une cible hors écran existe déjà à la taille courante, ne pas la détruire ni la recréer. Publier seulement l’état headless.
2. Avant toute création, appeler `checkRenderTargetBudget3D` avec l’estimation actuelle et l’estimation de la même taille **avec** hors écran. Réutiliser les plafonds 384 Mio candidat et 768 Mio ancien+candidat. N’ajouter aucun plafond.
3. Créer la candidate avec `checkedRenderTargetAllocation3D`, au format et aux usages déjà employés par chaque renderer. Pour SSFR/Hybride, l’usage reste `ssfrOffscreenTextureUsage3D`.
4. Détruire l’ancienne cible hors écran seulement après acceptation de la candidate. Publier ensuite la texture, `offscreen` et `headlessSet`.
5. Budget refusé, validation, mémoire ou abandon : détruire seulement la candidate, conserver la cible précédente et ne pas passer en headless si ce passage n’était pas déjà publié.

Les paramètres physiques, la taille canvas et les cibles déjà publiées par le resize ne changent pas. Pas de réessai automatique.

## Textures fixes, enchaînées le même jour

`allocateFixedTextures` de `Render3D` et `HeightfieldRenderer3D` crée l’IBL, et pour le heightfield la caustique 512 et les textures factices, dans les mêmes scopes. Elles ne sont publiées qu’après succès. Un second appel ne les recrée pas. Billboard n’en a pas. Elles restent hors des plafonds 384/768 Mio. Lint, build et **929 tests / 129 fichiers**, job `tmp_18710cf5`.

## Buffers du renderer, enchaînés ensuite

`allocateOwnedBuffers` publie les buffers propres à SSFR/Hybride, heightfield et billboard seulement après les scopes. Un échec les détruit sans les publier. Les buffers de Sim3D, fournis par `attach*`, étaient encore exclus à cette étape. Pas de nouveau plafond. Lint, build et **931 tests / 129 fichiers**, job `tmp_b8a50d56`.

## Pic des cibles redimensionnables

Avant de créer le renderer entrant, `replaceFluidRenderer3D` compare les deux empreintes de cibles redimensionnables avec le même contrôle : 384 Mio pour l’entrant, 768 Mio pour sortant + entrant. Au-delà, le changement est refusé, l’ancien renderer reste intact et aucune création n’est lancée. Ce contrôle ne compte ni les textures fixes, ni les buffers, ni la swapchain, ni les pipelines. Quand la somme tient, les deux jeux coexistent encore jusqu’au `destroy` du sortant. Lint, build et **932 tests / 129 fichiers**, job `tmp_53e657c2`.

## Pipelines

`allocatePipelines` des trois renderers crée les pipelines dans les mêmes scopes. Ils ne sont publiés qu’après succès. Un pipeline n’a pas de taille portable : aucun octet n’est ajouté aux plafonds 384/768. Lint, build et **933 tests / 129 fichiers**, job `tmp_d221ba68`.

## Swapchain

`configureCanvasSwapchain` configure le canvas des trois renderers 3D au début de l’initialisation, sous les mêmes scopes. Un usage refusé est retiré, puis l’essai suivant est tenté ; pour SSFR/Hybride, seul le premier essai laisse le bloom actif. Aucune taille n’est comptée. Le renderer 2D fait de même au début de `initPipelines`, avant la compilation des pipelines. Lint, build et **935 tests / 129 fichiers**, job `tmp_27faaf83`.

## Buffers de simulation

`allocateSimulationBuffers` crée, au début de `_init` et avant les pipelines, le jeu initial de Sim3D : particules, corps, rochers, écume, indirects et lecture `stageB`. Ces buffers ne sont publiés qu’après les scopes. Un second appel ne les recrée pas. Mémoire, validation ou abandon : les candidats sont détruits et aucun champ n’est assigné.

`growCapacity` crée le jeu de capacité candidat dans les mêmes scopes. L’ancien jeu reste publié si les scopes, la copie ou l’abandon échouent. Aucun octet n’est ajouté aux plafonds 384/768 Mio.

`regrid` de Sim3D crée la grille candidate dans les mêmes scopes, hors plafond 384/768 Mio. Les dimensions invalides ou inchangées ne créent rien. Mémoire, validation ou abandon : les candidats sont détruits, `lastErr` est renseigné et la grille déjà publiée reste en place. Un appel suivant attend la fin du précédent. Pendant cette attente, la boîte déjà publiée ne change pas. Au retour, `setBoxScale` écrit le nouveau domaine : au succès, la grille correspondante est déjà en place dans le même enchaînement synchrone ; si l’allocation a échoué sans abandon, l’ancienne grille reste avec ce nouveau domaine. L’abandon laisse la boîte et la grille précédentes. Lint, build et **938 tests / 129 fichiers**, job `tmp_4e137593`. Le relevé d’avant la grille reste **937 tests / 129 fichiers**, job `tmp_5a6aada3`.

`GpuPassProfiler.allocate` crée le query set et les deux buffers de lecture seulement si `timestamp-query` est actif, dans les mêmes scopes, hors plafond 384/768 Mio. Sans cette fonctionnalité, rien n’est créé. Mémoire, validation ou abandon : les candidats sont détruits et aucun champ n’est publié. Un second appel ne recrée pas le jeu. Sim3D, la simulation GPU 2D, les trois renderers 3D, le renderer 2D et la surface heightfield attendent cette allocation avant d’utiliser le profiler. Lint, build et **941 tests / 129 fichiers**, job `tmp_4897efe7`.

`allocateSimulationBuffers` de SimGPU crée, au début de `_init` et avant les pipelines, les particules, les corps, les rochers, les solides, l’écume, l’indirect et les trois lectures. `regrid` crée la grille candidate pour les dimensions demandées. Le tampon de lecture d’un redimensionnement est créé dans les mêmes scopes, puis détruit après la copie. Rien de tout cela n’entre dans les plafonds 384/768 Mio. Les dimensions de grille inchangées ne créent rien. Mémoire ou validation : les candidats sont détruits, `lastErr` est renseigné et la grille déjà publiée reste en place ; le domaine n’est écrit qu’au succès, dans le même enchaînement synchrone. L’abandon laisse le domaine et la grille précédents. Un appel de grille suivant attend la fin du précédent. Un second appel des buffers initiaux ne les recrée pas. Les tableaux CPU de `src/sim.ts` ne sont pas des ressources GPU. Lint, build et **944 tests / 130 fichiers**, job `tmp_8e5c47a3`.

`allocateOwnedBuffers` du renderer 2D crée, après la compilation des shaders et avant les groupes de liaison, les particules, les paramètres, les obstacles, les effets, les corps, les solides, l’écume de secours, les lumières et les quatre directions de flou. Ces buffers ne sont publiés qu’après les scopes et restent hors plafond 384/768 Mio. Un second appel ne les recrée pas. Mémoire, validation ou abandon : les candidats sont détruits et aucun champ n’est assigné. Le constructeur ne crée plus ces buffers. Les textures de tuiles restent créées dans le constructeur. Lint, build et **945 tests / 131 fichiers**, job `tmp_195c800e`.

`allocateSurfaceBuffers` de la surface heightfield crée l’état, le travail, les paramètres, les perturbations et la lecture. `create` l’attend après le profiler et avant le pipeline, puis remet les grilles à zéro. Ces buffers ne sont publiés qu’après les scopes et restent hors plafond 384/768 Mio. Un second appel ne les recrée pas. Mémoire, validation ou abandon : les candidats sont détruits, aucun champ n’est assigné, et le pipeline n’est pas construit. Le démarrage 3D et la bascule de renderer transmettent leur signal d’abandon. Lint, build et **947 tests / 132 fichiers**, job `tmp_9a2ce9ab`.

`allocateTileTextures` du renderer 2D crée l’albedo et les normales du carrelage après les buffers du renderer et avant les groupes de liaison. Les mipmaps sont écrits sur les candidats. Ces textures ne sont publiées qu’après les scopes et restent hors plafond 384/768 Mio. Un second appel ne les recrée pas. Mémoire, validation ou abandon : les candidats sont détruits et aucun champ n’est assigné. Le constructeur ne crée plus ces textures. Les échantillonneurs restent dans le constructeur. Lint, build et **948 tests / 133 fichiers**, job `tmp_35f8563e`.

`PbrTextures3D.allocate` publie les tableaux couleur et normales seulement après les scopes. Les mipmaps sont écrits sur les candidats. Une carte de 1024 garde 11 niveaux. L’échantillonneur n’est créé qu’après la publication. Un second appel ne recrée ni les textures ni l’échantillonneur. Mémoire, validation ou abandon : les candidats sont détruits et aucun champ n’est assigné. Ces textures restent hors plafond 384/768 Mio. Lint, build et **949 tests / 134 fichiers**, job `tmp_7663371f`.

## Encore ouvert

Surcoûts pilote, non mesurables ici. 384/768 Mio ne sont pas une borne mémoire globale de l’application. Les buffers nommés de cette chaîne, la surface heightfield, les textures de tuiles du renderer 2D et les textures PBR passent par ces scopes. Les buffers de l’asset de scène dans `src/tapAsset3d.ts` et le buffer de paramètres de `src/splash.ts` restent hors de ces scopes. Les lectures ponctuelles de diagnostic aussi.

Pas de qualification d’abandon ou de readback retardé dans le navigateur, de perte matérielle du device, ni de p95.

## Validation

Doubles GPU, sans saturer un GPU réel : publication du billboard après les scopes et absence de seconde allocation ; mémoire refusée sans perdre la cible déjà publiée ; validation et abandon du heightfield ; refus de budget SSFR avant `createTexture`. Lint, build et **927 tests / 129 fichiers** au 28 septembre, job `tmp_7d2e6ef8`. Grille Sim3D : publication seulement après les scopes, conservation de la grille précédente si la mémoire est refusée, lint, build et **938 tests / 129 fichiers**, job `tmp_4e137593`. Profiler à horodatage : publication seulement après les scopes, et seulement si `timestamp-query` est actif ; mémoire refusée sans rien publier ; lint, build et **941 tests / 129 fichiers**, job `tmp_4897efe7`. Simulation GPU 2D : particules, lectures et grille publiées seulement après les scopes, domaine conservé si la mémoire est refusée, lint, build et **944 tests / 130 fichiers**, job `tmp_8e5c47a3`. Renderer 2D : buffers du constructeur publiés seulement après les scopes, mémoire refusée sans rien publier, lint, build et **945 tests / 131 fichiers**, job `tmp_195c800e`. Surface heightfield : état, travail et lecture publiés seulement après les scopes, mémoire refusée sans pipeline ni remise à zéro, lint, build et **947 tests / 132 fichiers**, job `tmp_9a2ce9ab`. Tuiles 2D : albedo et normales publiés seulement après les scopes, mémoire refusée sans rien publier, lint, build et **948 tests / 133 fichiers**, job `tmp_35f8563e`. Textures PBR : couleur et normales publiées seulement après les scopes, échantillonneur seulement ensuite, mémoire refusée sans rien publier, lint, build et **949 tests / 134 fichiers**, job `tmp_7663371f`. Aucun parcours navigateur ni OOM matériel pour ce sous-lot.
