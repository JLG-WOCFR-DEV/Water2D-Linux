# Diagnostic 3D — 30 septembre 2026

Lecture statique Astra, sans modification applicative. Captures utilisateur 20:56:56, 20:57:11 et 20:57:40 lues ; dossier G29-2 lu. Portly répond, Water2D/dev :4186 et g30-preview :4291 présents. Aucun test, build, campagne GPU ou nouvelle reproduction lancé par cet agent : l'orchestrateur réserve l'exécution séquentielle. Les faits de code ci-dessous ne constituent donc pas encore une reproduction rouge/verte du symptôme utilisateur.

## 1. Priorité : le masque particulaire décide à tort de l'absorption volumique

**Établi dans le code.** `src/shaders/3d/shade.ts:1649` définit `isWater` comme candidat SSFR valide. Si ce candidat est sous la nappe, mais qu'aucune intersection de nappe n'est visible, `:1666–1667` le supprime (`skipParticle`). `:1690` ne compose alors aucun matériau liquide. Le fallback de nappe `:1813` peut également ne rien toucher. Or l'absorption de secours `:1833–1838` exige `!isWater`, donc reste désactivée pour le candidat supprimé. Au pixel voisin sans candidat SSFR, cette absorption s'applique normalement.

**Conséquence logique :** à trajet identique dans le volume d'eau, présence d'une particule ignorée → fond sec ; absence de particule → fond absorbé. Cela explique qualitativement les évidements verticaux de la capture 20:57:40 (surface supérieure continue, volume discontinu près du montant). L'attribution à cette capture doit encore être vérifiée sur GPU. `punchWall` (`:1739`, `:1777`) peut créer le même état « candidat valide, aucun matériau composé ».

**Refactor minimal :** séparer `particleCandidate`, sélection de la surface effectivement composée et intégration du trajet volumique. Déterminer explicitement si une surface liquide a été composée ; appliquer l'absorption du segment œil→opaque si elle ne l'a pas été. Ne pas élargir artificiellement le domaine liquide ni supprimer l'absorption de secours. Vérifier aussi le cas d'un opaque devant un candidat SSFR : un candidat occulté ne doit pas annuler l'absorption de l'opaque immergé.

**Test rouge spécifique, à exécuter avant correctif :** bassin min=(-100,0,-100), max=(100,200,100), nappe plate y=100 ; œil=(200,50,0), rayon=(-1,0,0), opaque à t=300. Trajet eau attendu=200. Premier pixel : raw/sm=150, donc candidat monde=(50,50,0), sous nappe, hfRayHit invalide car rayon horizontal ; second pixel : raw/sm=0. Les deux doivent produire la même absorption du même fond. Le branchement actuel fournit fond non absorbé dans le premier cas. Compléter avec rayon oblique frappant un opaque immergé avant toute surface.

## 2. Contrat côté optique incohérent

**Établi dans le code.** `termRefract` (`shade.ts:1310–1345`) choisit son indice avec `fromBelow && cameraWaterBlend>0.02`, mais choisit sa scène de transmission seulement avec `fromBelow`. Un observateur extérieur sous la ligne d'eau peut traverser une paroi, parcourir de l'eau, puis atteindre la sous-face : l'interface locale est eau→air alors que la caméra est dans l'air. La condition globale caméra ne suffit pas. La branche principale calcule aussi `waterToAir` et `kSnell` avant de modifier de nouveau la normale (`:1717–1748`).

**Autre divergence établie :** `shade.ts:1032–1041` et `:1399–1400` définissent « sous l'eau » par le fondu >0,02. Au plan y=waterY, ce fondu vaut 0,352 : la branche sous-marine est donc active même sur le plan et un peu au-dessus. Le contrat CPU `waterMedium3d.ts:125` et le renderer heightfield `heightfieldRender3d.ts:280` emploient au contraire y<waterY. Le fondu du medium et le sens Snell doivent être deux données distinctes.

**Refactor minimal :** une résolution explicite de l'interface finale (point, normale géométrique orientée vers l'air, normale face au rayon, milieu incident, eta, cosI, k). Réutiliser exactement cette résolution pour Fresnel et réfraction, après la dernière modification de normale. Garder le fondu caméra pour les effets continus uniquement. Pour un rayon entré par une paroi, le milieu au point d'interface dépend du segment local dans le volume, pas du seul œil.

**Tests :** plan calme vu de dessus, de dessous dans le bac, de dessous depuis l'extérieur à travers une paroi ; angles 0°, 40°, 50°, 80°. Avec IOR=1,33, seuil critique ≈48,75°. Vérifier rayons transmis, TIR, normals et indices sur GPU à partir du helper réellement appelé par le fragment, comparés à un oracle CPU géométrique indépendant. Tester œil y=waterY±epsilon et vagues locales. Une image retournée du canard n'est pas à elle seule une erreur : une vraie réflexion inverse également verticalement.

## 3. Le canard émergé manque dans la transmission de sous-face SSFR/hybride

**Établi dans le code.** `shade.ts:1327–1336` transmet `sky` et `sceneAssetSurface`. Cette dernière (`tapAsset3d.ts:240`) ne teste que robinet et cadre, pas les corps. Au contraire, le renderer heightfield a déjà une branche explicite de transmission des corps (`heightfieldRender3d.ts:443–447`, via `heightfieldSceneReflection`). La réflexion de sous-face SSFR utilise bien les corps via `interiorHitCol`; transmission et réflexion montrent donc des inventaires différents.

**Correctif minimal proposé :** trace de scène partagée pour les surfaces de corps et assets, avec un choix explicite de background et d'intégration du medium. Réutiliser la géométrie existante, éviter de recopier un nouveau troisième parcours. Transmission : départ légèrement dans l'air ; réflexion : départ dans l'eau. Conserver les occlusions au premier hit et l'intégration des deux trajets de réflexion sous-marine.

**Test image déterministe :** nappe plane figée et flotteur positionné pour qu'une portion émergée soit visible dans la fenêtre de Snell. Réduire les termes réfléchis dans une vue de diagnostic et comparer à l'oracle d'intersection mesh CPU : silhouette transmise présente dans chaque renderer. Ajouter une balle pour éviter de lier l'oracle à l'apparence jaune du canard.

## 4. Causes secondaires à vérifier, pas encore attribuées

- `hfRayHit` (`shade.ts:176`) effectue trois itérations fixes sans test de résidu, intervalle de domaine, convergence ou première racine. Aux angles rasants sur nappe agitée, cette méthode n'offre pas de garantie d'intersection correcte. Référence recommandée : intersections CPU à intervalle borné et recherche de racine ; comparer aux hits GPU, pas au même algorithme recopié.
- La nappe de secours (`:1813`) existe seulement pour la vue finale. Les vues `waterMask`/normales peuvent donc exclure la nappe que la vue finale montre en l'absence de particules. Un masque de debug n'est pas automatiquement un oracle de couverture du rendu final. La résolution de surface doit précéder le choix de vue.
- Le liseré d'écume de coupe (`cutPlaneFoam`, `:937`) couvre toute la hauteur de paroi, seulement bornée par `inY`, et ne dépend ni de vitesse ni de contact de surface libre. Le ménisque `:810` possède bien une bande autour de waterLevelY. Cela peut produire des bandes blanches verticales artificielles ; il faut d'abord corriger la couverture et identifier par vue isolée quel terme est réellement visible. Pas de proposition de bruit cosmétique pour cacher une discontinuité.

## Vérifications existantes et trous de couverture

`tests/hybridSheet3d.test.ts` teste des helpers CPU de poids puis la présence de chaînes dans le shader. La branche réelle de sélection utilise surtout `hybridAirborneSplash` et des booléens locaux : les tests des poids ne valident pas la composition ni le fallback Beer. `tests/wgsl.test.ts:394` vérifie même la forme actuelle du branchement par chaîne. Ces tests peuvent rester verts sur le défaut de volume décrit au §1.

L'oracle C2 `scripts/screenContactOracle.mjs` compare le contact flotteur/nappe à partir du champ lu, avec mesh indépendant ; il ne couvre ni l'absorption des coins ni l'inventaire de transmission Snell. `scripts/waterRealismAuditCore.mjs` mesure surtout luminance/structure et masque de contact : cela ne prouve pas la continuité du volume. `scripts/water-realism-audit.mjs --base <serveur Portly>` peut réutiliser le serveur ; ne pas utiliser son lancement Vite implicite.

Pour verrouiller les correctifs : extraire le plus petit helper WGSL de décision effectivement appelé dans `fs`, l'exécuter dans une passe compute à lecture GPU (aucun simple mock ni test de source), puis conserver une capture fragment déterministe avec données figées pour vérifier le call site, les masques et la radiance. Les campagnes CPU, GPU et capture restent séquentielles et sous Portly. Aucun des tests proposés ici n'a encore été exécuté.
