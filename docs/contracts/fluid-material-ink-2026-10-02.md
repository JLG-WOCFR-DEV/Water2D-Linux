# Matière et encre aqueuse passive — contrat du 2 octobre 2026

**Statut : contrat M1 et incréments futurs.** Le code M1 conserve les attributs dans les vrais chemins CPU/GPU 2D derrière activation explicite ; son état de qualification est consigné dans le [dossier M1](../reviews/2026-10-02-passive-ink/README.md). Absorption intérieure 2D, diffusion contrôlée, transport et optique 3D restent des incréments futurs. L’ordre [GPU/budgets → surface/optique → caustiques → aquarium → AQ25-6](../archive/ROADMAP-2026-10-03.md#ordre-actif-ia--effort--validé-le-27-septembre) reste applicable. Préparer les données ne déclare pas le lot panaches livré et ne remplace pas la qualification R31-b.

Le [bilan de veille](../reviews/2026-10-02-fluid-state-of-art/README.md) motive la séparation colorant passif, propriétés variables et phases immiscibles. Les règles ci-dessous sont des décisions d’architecture proposées pour Water2D, pas des propriétés déjà mesurées ni des coefficients physiques d’une encre commerciale.

## 1. Modèle et limites

Une seule phase mécanique aqueuse ; particules de masse porteuse identique dans chaque simulation. Un unique colorant soluble, dilué et purement absorbant, est porté par cette phase. La concentration ne modifie ni masse/inertie, ni densité de repos, pression, viscosité, tension superficielle, collisions, IOR ou trajectoires. « Passif » inclut l’absence de flottabilité propre : un panache descend uniquement si l’eau porteuse descend. Aucun changement du solveur, de la population ou du timestep pour maintenir les FPS.

La couleur affichée vient d’une absorption RGB linéaire locale intégrée à l’intérieur du liquide. Une couleur de surface, un mélange de couleurs sRGB ou une mousse colorée ne satisfont pas ce contrat. L’encre ne crée pas une interface réfractive eau/encre. Pigments diffusants, sédimentation, chimie, concentrations modifiant la mécanique, rhéologie du sang et séparation eau/huile nécessitent d’autres contrats.

Le catalogue initial distingue :

- `materialId = 0` : phase porteuse aqueuse actuelle, seules propriétés mécaniques autorisées ;
- `speciesId = 1` : colorant aqueux du profil global actif, avec concentration scalaire par particule ;
- aucun identifiant huile/sang opérationnel. Les IDs inconnus sont refusés, sans rabattement silencieux sur l’eau.

Un profil d’absorption ne peut pas être changé pendant que du colorant subsiste : cela transformerait toute l’encre existante. M1 retient une règle plus stricte : le profil est immuable pour toute l’instance après activation, même à Q = 0 et après reset ; un profil différent est refusé `unsupported`. Le changer nécessite une nouvelle instance explicitement créée ; plusieurs espèces relèveront d’un autre stockage contractualisé. Un catalogue de propriétés ne signifie donc pas que le produit simule déjà plusieurs matières actives.

## 2. Points d’ancrage vérifiés dans le code actuel

| Chemin | Propriété actuelle | Conséquence pour la matière |
| --- | --- | --- |
| `src/sim.ts` | Positions/vitesses SoA ; `buildGrid` trie `ord`, sans permuter les particules ; `cull` remplace une morte par la dernière ; `emitTap` ajoute en fin | Les attributs restent en place au tri et suivent exactement l’échange dans `cull` |
| `src/simGpu.ts`, `src/wgslComp.ts` | `pvBuf = [x,y,vx,vy]` ; le tri construit `sidx` ; `aliveScan`, `compactA/B` compactent et émettent | Ne pas appliquer `sidx` aux attributs 2D ; gather avec `aliveDst` avant que `compactB` réécrive `alive` |
| `src/sim3d.ts`, `src/shaders/3d/kernels.ts` | `pvBuf` et `velBuf` séparés ; tri des positions prédites puis réordonnancement physique A/B ; B remplace `sidx[i]` par `i` | Gather matière **avant B**, à partir de la même permutation ; puis compaction commune |
| `Sim3D.growCapacity` | Jeu candidat publié après allocation/copies validées ; positions, vitesses et masque copiés | Ajouter les attributs au même jeu et à la même transaction, pas à une allocation ultérieure indépendante |
| `Sim3D.renderSelectionActive` | Sélection de surface possible au-delà de 32 000 slots | Le champ de concentration utilise toute la population physique vivante, jamais seulement `renderIndexBuf` |
| `src/wgsl.ts` | Champ 2D et profondeur sous la surface ; Beer artistique existant | Ajouter un champ de concentration intérieur et une profondeur optique colorant distincte ; préserver le résultat eau seule |
| `src/shaders/3d/shade.ts`, `src/heightfieldRender3d.ts` | Beer produit avec conversions/calibrations existantes ; SSFR/hybride ne fournissent pas aujourd’hui un volume monde universel de composition | La matière 3D n’est pas qualifiée optiquement par le seul ajout de `sigma` au hit écran |
| `src/sceneDocument.ts` | `dynamicSnapshot: false` | Un export de scène ne devient pas un snapshot exact des particules/encre |

Ne pas utiliser `pv.w`, le paquet `outBuf`, `lam`, `curl` ou une composante libre supposée comme stockage persistant : ils ont déjà un rôle et certains sont recalculés. Ne pas assimiler `N`, parfois anticipé par le CPU pendant émission, au nombre vivant GPU effectivement publié.

## 3. Unités, état canonique et identité

La longueur `u` désigne l’unité de simulation actuelle : coordonnées 2D nominalement en pixels de simulation, coordonnées monde 3D dans l’échelle du solveur. Le temps est la seconde simulée. Aucun facteur mètre/kilogramme n’est inventé. Le zoom, DPR, résolution de champ et qualité du rendu ne changent pas les unités.

`c = concentration01` est la fraction de la concentration de référence artistique `cRef`, avec `0 ≤ c ≤ 1`. `cRef` décrit une solution déjà supposée diluée ; `c = 1` ne signifie pas du colorant pur. Tous les porteurs ont une masse de référence `m0 = 1` en unité de masse porteuse. La quantité de colorant normalisée est `Q = Σvivants c_i`; la quantité dimensionnée serait `m0 × cRef × Q`. On peut publier en complément `S^d × Q` comme volume de référence coloré, avec `S` espacement initial et `d` dimension, sans le présenter comme un volume reconstruit mesuré. Un resize du viewport ne change jamais `Q`.

Stockage optionnel canonique CPU/GPU, **16 octets par slot** :

```wgsl
struct FluidMaterialParticle {
  particleId : u32,     // offset 0, 0 réservé aux slots inactifs
  materialId : u32,     // offset 4, 0 uniquement dans ce lot
  concentration01 : f32,// offset 8
  reserved : u32,       // offset 12, toujours 0 en version 1
};
```

Deux buffers de même stride, courant et travail, suffisent au transport sans diffusion. CPU : un ArrayBuffer avec vues u32/f32 identiques, ou SoA explicitement empaqueté au même format ; pas de conversion numérique f32 d’un ID. Une troisième copie persistante n’est pas autorisée sans mise à jour du calcul mémoire. Diffusion : ping-pong concentration additionnel décrit en §7, pas d’écriture concurrente dans l’état lu.

L’identité complète est `(simulationEpoch, particleId)`. L’epoch change au reset/recréation du solveur ; `particleId` est monotone et jamais réutilisé dans cette epoch. Activation tardive : attribuer les IDs aux vivants de l’état figé puis publier l’ensemble. Réserver un intervalle d’IDs par émission, indexer chaque naissance par son rang réel `i - liveCount`. Les réservations non consommées peuvent laisser des trous ; elles ne comptent pas comme émission. Refuser une commande provoquant le dépassement u32 avant mutation, sans wraparound. Les IDs ne participent pas au tri physique et ne remplacent pas `sidx`.

Mode désactivé par défaut : état implicite eau pure, aucun buffer/pass/readback matière. Activation à concentration nulle : les ressources optionnelles existent, mais positions, vitesses, population, RNG physique et décisions du solveur restent inchangés. Le test compare ce mode au défaut, pas seulement deux appels au nouveau helper.

## 4. API minimale proposée

Ces signatures sont retenues dans `src/fluidMaterial.ts` et les owners `Sim`/`SimGPU` 2D de M1. Leur extension à `Sim3D` reste future ; le présent contrat ne la déclare pas implémentée.

```ts
type InkProfile = Readonly<{
  schema: 1;
  speciesId: 1;
  reference: 'artistic-dilute';
  absorptionPerUnitAtReference: readonly [number, number, number]; // u^-1
  diffusionPerSecond: number; // u^2/s ; strictement 0 dans M1/M2
}>;

type MaterialResult =
  | { ok: true; epoch: number; revision: number }
  | { ok: false; reason: 'invalid' | 'unsupported' | 'budget'
      | 'allocation' | 'aborted' | 'stale' | 'id-exhausted' };

// Dans Sim / SimGPU, puis Sim3D après revue de M1/M2.
enablePassiveInk(profile: InkProfile, signal?: AbortSignal): Promise<MaterialResult>;
setEmitterConcentration(value: number): MaterialResult;
addInk(command: {
  epoch: number;
  center: readonly number[]; // 2 coordonnées en 2D, 3 en 3D
  radius: number;           // u, strictement positif
  dose01: number;           // [0,1], incrément maximal de c au centre
}): MaterialResult;
readMaterialSnapshot(signal?: AbortSignal): Promise<MaterialSnapshotV1>;
```

Le profil accepte trois coefficients finis positifs ou nuls. Plage initiale : `[0, 0.2] u⁻¹` pour chaque canal, `dose01 ∈ [0,1]`, concentration émetteur `[0,1]`. En M1, les coordonnées d'injection sont bornées à `±1e12 u`, et le rayon est compris entre `2^-126 u` (f32 normal minimal) et `1e12 u` ; les valeurs sont converties une fois en f32 à l'admission. NaN, infini, rayon nul et valeurs hors domaine sont refusés, pas clampés à l’entrée. Les presets restent à choisir visuellement après preuve optique. Premier incrément : diffusion non nulle retournée `unsupported`. Une API acceptant D puis l’ignorant est interdite.

`addInk` traite les vivants de l’état courant à la prochaine frontière de pas réservée : `w(r) = max(0, 1-r²/R²)^3`, `Δc_i = min(dose01 × w(r_i), 1-c_i)`. C’est une **dose locale**, pas une promesse de masse totale donnée. Le reçu asynchrone/diagnostic du pas rapporte `acceptedQ = ΣΔc_i`, ainsi que la part plafonnée ; hors liquide `acceptedQ = 0`. La révision publiée permet d’identifier le pas qui a appliqué la commande. Un appel `ok` accepte la commande dans la file, il ne prétend pas que le GPU l’a déjà exécutée. Prévoir un `flushMaterialCommands` interne au harnais/snapshot pour attendre cette révision. Aucune sélection par indice CPU périmé.

Au plus 32 commandes en attente, traitées dans leur ordre d’acceptation ; file pleine : `budget`, pas perte silencieuse. Une commande refusée à l’admission ou devenue d’epoch périmée avant sa soumission n’est pas appliquée. Un signal déjà interrompu à l’entrée d’un flush ou d’une lecture empêche cette opération de soumettre les commandes ; celles déjà acceptées restent en file pour une prochaine frontière valide. En revanche, interrompre la lecture après soumission annule sa livraison, sans annulation rétroactive de la dose éventuellement déjà appliquée sur le GPU. Les repères de révision **acceptée**, **soumise** et **appliquée** restent distincts : un flush ne doit pas annoncer comme appliquée une commande admise pendant son attente. Une lecture interrompue ou échouée n’acquitte pas le journal ; une nouvelle lecture reprend les événements non acquittés et les ajoute au bilan hôte exactement une fois, après validation complète. En pause, une commande validée peut provoquer une unique mise à jour d’attributs et de rendu, sans avancer positions, temps ou diffusion. Changer le réglage d’émetteur affecte uniquement les naissances futures. Les propriétés de matière ne sont pas modifiables directement via des champs publics non validés.

La réservation propriétaire sérialise pas, injection, reset, lecture et destruction. Réutiliser [AQ25-7b](gpu-session-aq25-7b.md) en 3D ; ajouter un propriétaire borné pour les nouvelles opérations 2D, coordonné avec la boucle et les lectures existantes, sans prétendre que toute la capture 2D a été refondue. Les copies de snapshot de plusieurs buffers appartiennent au même encoder et à la même révision.

## 5. Cycle de vie et ordre des opérations

**Initialisation/reset.** Tout vivant nouveau a un ID unique, `materialId = 0`, `c = 0`, sauf concentration d’émission explicite. Reset efface le colorant et le bilan de l’epoch, invalide les commandes et les lectures tardives. Les tails inactifs ont ID/c nuls. Désactiver l’affichage conserve le transport et l’encre ; libérer la matière alors que `Q > 0` nécessite une action destructive explicite distincte, jamais une baisse automatique de qualité.

**Advection D = 0.** La quantité est attachée au porteur ; aucune passe d’interpolation de `c` à chaque déplacement. Après mouvements, tri, changement de renderer et resize, `c(id)` est identique bit à bit tant qu’aucune source/suppression n’intervient. Un blur de rendu ne doit jamais réécrire le buffer matière.

**2D CPU.** Les tableaux matière suivent tous les échanges dans `cull`. Enregistrer `c` du mort dans le bilan de sortie avant écrasement. `spawn` et `emitTap` initialisent les attributs au même instant que le porteur. `packInto` conserve son format ; ajout d’un attachement matière séparé pour le renderer CPU.

**2D GPU.** Après le scan vivant, effectuer `materialCompactA` vers le buffer travail avec l’ancien `alive` et `aliveDst`. Cela doit précéder `compactB`. Ensuite une passe de publication matière distingue les survivants `[0, counters[5])`, les naissances `[counters[5], counters[0])` et la queue inactive. Utiliser les compteurs de la même soumission, pas `this.N` reçu par polling. Les IDs et la concentration d’émission utilisent exactement les naissances réellement écrites par `compactB`.

**3D GPU, incrément ultérieur.** Ajouter `materialGridGather` avant `gridReorderB` ; la permutation est consommée une fois, avant son écrasement. La publication des positions et attributs est indivisible du point de vue des lecteurs. Les arrêts de passe diagnostiques `maxPass` ne doivent pas publier un demi-réordonnancement comme état exploitable. Puis même schéma de compaction que la 2D. Les deux kernels dédiés évitent d’ajouter des bindings aux kernels physiques déjà chargés ; contrôler les limites du device réellement demandé, sans supposer 16 buffers disponibles.

**Croissance 3D.** Inclure courant/travail matière et staging optionnel dans `allocateParticleCapacityGpuSet`, le jeu candidat, les copies, rebinds et destructeurs. Copier tous les slots nécessaires à l’état autoritaire, pas seulement une valeur `aliveN` éventuellement périmée ; tail nouveau nul. Un refus laisse capacité, attributs, catalogue, groupes de liaison et bilan précédents exploitables. Interdire pas/commande/snapshot pendant publication. La 2D garde `CAP2D_MAX = 12 000`, sans inventer un `growCapacity` inexistant.

**Sorties.** Une particule drainée emporte sa quantité ; pas de renormalisation des survivantes. Whitewater demeure une représentation secondaire, sans masse de colorant supplémentaire et sans double débit de `Q`. Un changement de backend/mode recréant l’eau constitue aujourd’hui une nouvelle epoch : l’annoncer et tester ce reset ; ne pas promettre un transfert conservatif CPU↔GPU ou 2D↔3D sans implémentation dédiée.

## 6. Bilan, snapshots et persistance

Pour chaque epoch : `Q_live = Q_initial + Q_injected + Q_emitted - Q_removed`, à l’erreur d’arrondi déclarée près. Les quantités sont celles **effectivement acceptées**, pas `tap.rate × dt`, ni le nombre d’IDs réservés. `Q_removed` est mesuré avant compaction avec le masque des morts. Pas de décroissance, clamp correctif global, redistribution ou normalisation pour masquer une dérive.

Le bilan audité somme en f64 sur CPU les états lus et les contributions par événement/particule. Un compteur GPU f32 cumulant indéfiniment n’est pas l’oracle. Éviter les atomiques flottantes : au besoin contributions par slot puis réduction déterministe bornée. Les allocations de réduction sont comptées. Dans M1, un harnais peut lire à chaque événement contrôlé pour établir ce bilan ; le produit ne doit pas avoir besoin d’un readback par frame.

`MaterialSnapshotV1` contient au minimum : version, epoch/revision, dimension, unités, profil immutable, capacité, nombre réellement vivant, positions et vitesses physiques alignées avec IDs/matériaux/concentrations, paramètres d’espacement, temps simulé et registre des sources/sorties. Les données sont des copies possédées, jamais des vues sur un buffer mappé réutilisé. Snapshot GPU : figer la révision, copier positions/vitesses, matière et compteur autoritaire ensemble, attendre/map/unmap sous le cycle de vie prévu. Snapshot vide valide, device perdu/abandon explicite, résultat tardif d’une ancienne epoch rejeté.

Ce snapshot sert d’abord aux preuves et comparaisons de rendu. Il ne promet pas la reprise exacte du solveur : corps, RNG, contrôleurs et autres états devront être inclus pour une restauration complète. Ne pas modifier les snapshots/oracles R31-a/b. Ne pas appeler `getPhysicalState` actuel un snapshot complet de composition : il retourne principalement des agrégats.

M1 ne modifie pas le format d’export scène. Avant UI pérenne, Sol devra versionner et valider le profil et les réglages d’émetteur dans la persistance ; une ancienne scène ouvre de l’eau pure. Une nouvelle scène sans état dynamique conserve son avertissement : elle recharge les paramètres, pas le dessin courant de l’encre. Aucun stockage local volumineux des particules ajouté implicitement.

## 7. Diffusion — incrément séparé M3

L’advection transporte un motif ; elle ne constitue pas une diffusion moléculaire. D = 0 doit préserver les valeurs individuelles. Pour D > 0, utiliser un échange symétrique à masse porteuse égale, et non une moyenne locale normalisée indépendamment par ligne.

Sur les positions figées au début du sous-pas matière, choisir le noyau symétrique `w_ij = max(0, 1-r_ij²/h²)^3`, nul hors support ou si le segment entre les deux porteurs traverse un solide. `h` et l’espacement de référence sont les unités du solveur. Calculer sur le réseau de repos de même dimension `M2 = Σj w_ij × r_ij² / (2d)` une fois dans la spécification du profil numérique ; `a_ij = D × w_ij / M2`, en s⁻¹. Ce coefficient définit un modèle de diffusion discrète isotrope au repos ; sa précision en nuage déformé reste à mesurer, pas à qualifier de diffusion continue convergée.

```text
c_i(next) = c_i + δt × Σj a_ij × (c_j - c_i)
a_ij = a_ji ≥ 0
δt × max_i Σj a_ij ≤ 0.9
```

La symétrie conserve la somme ; la borne assure une combinaison convexe donc les bornes sans clamp. CPU/GPU lisent le même état ancien et écrivent dans un autre buffer. Ne pas réutiliser la liste CPU limitée à 40 voisins, ni une boucle GPU qui tronque les candidats : une sélection non réciproque détruit la conservation. Parcourir toutes les cellules du support à partir d’un index conforme aux positions de ce sous-pas ; les cellules/candidats saturés invalident la preuve. Le prédicat de séparation par solide doit être symétrique et commun aux deux sens. Les obstacles/corps non pris en charge explicitement rendent D > 0 indisponible pour ce cas, pas diffusant à travers la paroi.

Avant toute mutation du pas mécanique, calculer les sommes de taux, leur maximum et `K = ceil(dt × maxRate / 0.9)` ; D = 0 n’exécute rien. Sous-cycler uniquement la diffusion avec `δt = dt/K`, positions et graph fixes, K limité à 64. Si le maximum est invalide, le support incomplet ou K > 64, refuser le pas avant avance mécanique et signaler la limite ; ne pas réduire silencieusement D ni allonger dt. Le lancement GPU peut utiliser un nombre borné de dispatches conditionnés sur K sans readback par frame. La stratégie de publication sans état mécanique partiellement avancé doit être revue avant code M3. Aucun objectif FPS ne choisit D/K.

Évaluer conservation, bornes, décroissance de variance et croissance du second moment d’une tache au repos. Comparer deux résolutions/espacements en gardant les unités et D, sans confondre erreur de reconstruction visuelle et diffusion matérielle. L’augmentation de diffusion pour cacher un aspect granuleux est un réglage physique utilisateur, jamais un filtre de rendu caché.

## 8. Absorption intérieure — M2 2D puis M5 3D

### Champ de composition

Reconstruire depuis les **positions physiques et tous les vivants** : `A(x) = Σw_i(x)c_i`, `B(x) = Σw_i(x)`, `c(x) = A/B` si B est suffisamment supporté. La frontière liquide vient du chemin géométrique retenu, pas d’un isoseuil de concentration ; c = 0 reste de l’eau. Déclarer le seuil B et retourner `unsupported`/diagnostic si un segment liquide n’a aucun support, sans inventer une concentration lointaine.

Ne pas interpoler un champ déjà divisé à travers un voxel vide : interpoler A et B avec la même base, diviser ensuite et masquer par le domaine liquide/solides. Même opérateur de filtrage pour A/B ; pas de concentration réinjectée dans les particules. Un poids non négatif garantit que c interpolée demeure dans l’enveloppe des concentrations supportées. Lissage en espace écran et baisse de résolution peuvent changer l’image mais pas Q. Fixer les paramètres du champ dans les captures comparatives.

Première réalisation 2D proposée : champ régulier monde de couples f32 A/B, calcul par gather dans un index spatial des positions finales. Pas de blending f32 supposé disponible. Le producteur peut réutiliser la structure et les kernels d’indexation du solveur sur des buffers **privés au champ**, avec compteurs séparés ; il ne réutilise pas un `sidx` antérieur à la compaction ni ne réécrit les statistiques physiques. La référence CPU peut fournir ce même index pour la voie `?cpu`. Ce choix coûte des passes et des buffers explicitement comptés en §9.

### Loi commune

Pour un segment liquide Γ de longueur en unités u : `tauInk = sigmaInkRef × ∫Γ c(x) ds`, canal par canal, puis `TInk = exp(-tauInk)`. Multiplication en radiance linéaire avant exposition/tone mapping ; jamais dans sRGB. Absorption pure, sans émission ni halo diffusant inventé. L’atténuation de l’éclairage incident et celle du trajet vers la caméra sont distinctes ; chacune appliquée une fois sur son trajet. Les réflexions de surface ne sont pas toutes multipliées par une traversée liquide inexistante.

La Beer eau existante reste le résultat de référence à c = 0 ; le facteur colorant vaut exactement 1. M2/M5 n’entreprennent pas de recalibrer ses coefficients ni R30. Le facteur colorant s’ajoute uniquement aux composantes ayant traversé le volume correspondant. Une occultation opaque arrête l’intégrale à son premier hit ; un candidat géométrique rejeté ne remet pas à zéro la profondeur optique déjà accumulée.

### Spécificité 2D

La 2D est une coupe avec éclairage et épaisseur visuelle, pas une simulation de volume 3D. Déclarer une épaisseur de tranche `slabDepthUnits > 0`, indépendante du zoom/DPR ; la concentration est supposée uniforme selon l’axe absent. L’absorption vue de face utilise cette tranche et c(x,y), modulée uniquement par une couverture liquide déclarée. Pour l’éclairage dans le plan, intégrer c le long du trajet liquide de la source au point, exclure les segments solides et interrompre l’éclairage à l’opaque. Le modèle eau actuel utilisant `surfDepth` n’est pas une intégrale de concentration ; remplacer seulement `hSurf` par `hSurf*c(hit)` est interdit.

Au premier M2, qualifier source directionnelle verticale et fond de mire avec masque opaque connu. Les lampes/GI qui ne consomment pas encore l’intégrale restent explicitement hors qualification ; leur comportement doit être indiqué dans le diagnostic, sans libellé « toutes lumières validées ». Avant activation UI générale, couvrir les chemins réellement proposés ou rendre la combinaison indisponible. Cette étape exige une vraie coupe intérieure colorée visible dans le renderer 2D produit, pas seulement une page oracle.

### Spécificité 3D

M4 attache les données à Sim3D ; M5 seulement après revue de l’interface géométrique/optique produit. R31 demeure isolé tant qu’une décision séparée n’a pas intégré un owner de champ monde. Le prototype composition peut consommer un snapshot figé complet et ses intervalles, mais son succès ne déclare ni le SSFR, ni l’hybride, ni le produit complet corrigés.

L’intégration doit définir les mêmes c(x), unités et limites pour segments caméra, transmissions réfractées, réflexions internes, caméra immergée et éclairage/ombres pris en charge. Ne pas colorer seulement la première couche visible. L’IOR reste celui de l’eau, indépendamment de c. La composition n’ajoute aucune surface réfractive interne. Le heightfield seul ne décrit pas des poches/bulles séparées ; les trajets non représentables restent refusés ou explicitement approximatifs, jamais certifiés par une épaisseur écran.

Intégration numérique : découper aux interfaces et aux bornes opaques, puis quadrature dans le champ ; comparer au CPU f64 sur les mêmes nœuds, avec référence analytique indépendante pour concentration constante/linéaire. Rapporter budget de pas, erreur et cas non résolus. Épuiser le budget ne vaut pas transmittance zéro ni intégrale complète. Les mesures/captures doivent comparer l’encre devant/derrière un opaque et deux poches dans les deux ordres ; une simple lame homogène ne suffit pas à qualifier le produit.

## 9. Budgets et transactions

Réutiliser les scopes/publications de [AQ25-7d](render-allocation-aq25-7d.md) et les réservations de lifecycle. Les **384/768 Mio** existants restent le plafond des cibles redimensionnables couvertes par AQ25 ; ce n’est pas un crédit disponible pour la matière ni une borne mémoire globale. Les budgets additionnels ci-dessous sont des plafonds proposés, vérifiés avant création ; ressources pilotes/pipelines non chiffrables rapportées séparément.

| Ressource nouvelle | Estimation avant création |
| --- | --- |
| Attributs courant + travail | `32 × CAP` octets ; 384 000 à CAP 12 000, 3 200 000 à CAP 100 000 |
| Snapshot GPU ponctuel 2D | `32 × CAP + compteurs alignés` au maximum : pv 16 + attributs 16 ; durée de vie bornée |
| Snapshot GPU ponctuel 3D | `48 × CAP + compteurs alignés` au maximum : pv 16 + vel 16 + attributs 16 |
| Champ 2D A/B | `8 × nx × ny` pour un buffer vec2f ; pas de mips implicites |
| Index spatial privé du champ 2D | `12 × nCells + 4 + 4 × CAP`, plus uniforms/compteurs/prefix scratch réellement nécessaires |
| Champ 3D A/B candidat | `8 × nx × ny × nz`, **additionnel** à la géométrie ; aucune réutilisation implicite du plafond R31 |
| Diffusion future | Deux scalaires concentration/taux si requis : détailler le ping-pong, réduction max, contributions de bilan et scratch exact avant réalisation |

Plafonds additionnels demandés : **M1 données 2D : 2 Mio résident, 4 Mio simultanés avec activation/snapshot** ; **M2 2D total matière/champ : 16 Mio résident, 32 Mio de pic** ; **M4 données 3D : 8 Mio résident, 16 Mio de pic**, incluant ancien+candidat pendant croissance. Le snapshot CPU double éventuellement le stockage hôte ; en consigner les octets séparément. M3 et M5 exigent un tableau exact validé avant allocation ; cible initiale M5 **32 Mio résident / 64 Mio pic pour le module matière/composition**, pas pour toute l’app. Pas de 65³ ajouté par habitude : les dimensions suivent le domaine/résolution explicitement demandés et le plafond.

Compter le pic réellement simultané, pas deux maxima indépendants. Bloquer snapshot pendant croissance peut éviter de cumuler staging + ancien + candidat ; le plan de réservation doit rendre cette exclusion vraie. Dépassement, device limits, validation, OOM ou abandon : détruire seulement le candidat, conserver l’état courant, signaler intention/effectif et permettre un nouvel essai explicite. Pas de downgrade de population ou de destruction de l’encre. Fermeture terminale interdit toute publication tardive.

Désactivation du **rendu** encre : aucune passe champ/optique, libération des ressources propres après réservation, attributs conservés et transportés. D = 0 : aucune passe de diffusion. Eau pure sans activation : zéro coût/allocation matière. Les mesures de durée, si disponibles, identifient transport, indexation, champ et optique séparément ; p95 isolés et OOM matériels ne sont pas requis ni revendiqués par ce lot.

## 10. Incréments et critères de sortie

### M1 — réalisable par Sol après libération du gel R31-b

Livrer API, layout, enable transactionnel, injection locale, émission, cull/compaction, IDs, snapshot/bilan pour **Sim CPU 2D et SimGPU 2D réels**, diffusion strictement nulle. Activation explicite de développement ; défaut eau inchangé. Ce lot est intitulé « transport de colorant passif 2D », sans prétendre fournir encore l’apparence finale. Aucun nouveau contrôle utilisateur permanent avant API validée.

Fichiers autorisés à cette réalisation : nouveaux `src/fluidMaterial.ts`, `src/fluidMaterialGpu.ts`, `src/fluidMaterialSnapshot.ts` et tests/sondes associés ; modifications circonscrites de `src/sim.ts`, `src/simGpu.ts`, `src/wgslComp.ts`, `src/simPassPlan.ts` pour lifecycle/attributs ; `src/main.ts` pour activation de développement et sérialisation. Réutiliser `src/renderTargetAllocation3d.ts` sans élargir ses plafonds. Pour le seul affichage diagnostic de concentration, `src/renderer.ts`/`src/wgsl.ts` sont hors M1 et entrent en M2. Aucun changement de shader physique PBF/Flex, constante mécanique, R31, oracle existant ou assert numérique historique. Les fichiers sources sont **interdits de modification tant que la campagne R31-b les fige**.

M1 doit fonctionner dans l’application et sur sa population 2D nominale puis CAP 12 000 ; quelques particules analytiques complètent ces essais sans les remplacer. Un helper qui permute trois valeurs ou un second solveur isolé n’est pas une preuve du transport réel.

### M2 — encre visible dans la coupe 2D produit

Après M1, ajouter `src/inkField2d.ts`, le consommateur `src/renderer.ts`/`src/wgsl.ts`, captures et parcours de contrôle. Inclure index final, champ intérieur, Beer colorant, limites de lumière, budgets, resize/capture/pause et désactivation effective. Premier essai prototype borné sur snapshot ; sortie M2 exige branchement au vrai runtime CPU/GPU et émission active, sans replay R30. UI bornée ensuite confiée à Grok sur l’API livrée.

### M3 / M4 / M5

M3 : diffusion conservatrice qualifiée 2D, puis adaptée à la 3D ; M4 : attribution/émission/tri/capacité/snapshot Sim3D à diffusion nulle ; M5 : composition et intégration optique 3D sur owner produit qualifié. Astra revoit les points difficiles, Sol réalise ; chaque statut reste distinct. M4 peut être préparé après M2 sans attendre une diffusion avancée, mais l’extension visuelle demeure à la place prévue dans AQ25-6.

Les propriétés actives et immiscibles requièrent un futur contrat : unités de masse/densité, viscosité variable/loi de cisaillement, transfert de quantité de mouvement, interface par paire, mouillage, séparation et ordre des milieux optiques. Ne pas réserver de succès « eau–huile » ou « sang physique » à une variation de sigma/dose.

## 11. Preuves rouges/vertes à conserver

Exécution toujours par Portly ; CPU et GPU séquentiels ; aucun serveur lancé hors Portly. Les références R30/R31-a acquises ne sont pas rejouées pour faire monter un compteur de tests. Avant campagne matière, enregistrer sources/hash, device, options effectives, capacité/population, seed ou positions figées et unités. Une assertion échouée n’est pas résolue en élargissant sa tolérance sans contrat motivé.

| Cas | Rouge discriminant / oracle | Vert exigé |
| --- | --- | --- |
| Défaut et c = 0 | Compter allocations/passes ; comparer vrai runtime avec matière désactivée puis activée nulle | Défaut sans ressources nouvelles ; trajectoires/naissances identiques à seed/commandes égales ; image M2/M5 eau seule identique sur même snapshot |
| Transport 2D CPU | IDs/c irréguliers, morts au début/milieu/fin, cull avec échange ; vrai pas avec vortex/obstacle | Exactitude bit à bit de c(id) des survivantes à D = 0, aucune duplication ; Q_removed correspond aux morts |
| Transport 2D GPU | Drainage+émission même pas ; polling CPU retardé volontairement ; activations et injections en pause | Même mapping identité/c après compactA/B ; naissances selon counters réels ; snapshot cohérent |
| Tri 3D | Nuage réel de plusieurs cellules, permutations non triviales pendant plusieurs pas, pas de comparaison par indice | c(id) exacte ; le test rouge exécutant gather après B échoue ; positions/vitesses physiques non modifiées |
| Injection | Bord de rayon, dose saturée, absence de porteur, commande stale/NaN, file pleine | acceptedQ réel, bornes, aucun colorant créé hors porteur ni quantité comptée deux fois |
| Durée/échelle | Population nominale et capacité maximale prévue, 600 pas contrôlés, émission/vidange ; snapshots périodiques | Tous IDs vivants uniques ; aucune donnée non finie ; bilan à chaque événement et fin, pas seulement aux trois premiers pas |
| Capacité 3D | 12 000 vers capacité supérieure (dont cas franchissant 32 000), tri/émission avant et après ; candidat refusé/abandon | Attributs de tous les vivants conservés ; pas de dépendance à la sélection de surface ; rollback intact |
| Snapshot/lifecycle | Capture pendant demande de reset/destroy/resize ; map rejeté ; ancienne epoch | Révision unique cohérente ou échec explicite, jamais snapshot mixte ; ressources libérées et absence de publication tardive |
| Diffusion | Paire/chaîne analytique, voisinage asymétrique volontaire, nuage dense > 40 voisins, cloison mince | Q conservé, bornes sans clamp, variance non croissante ; cloison imperméable ; D = 0 exact ; K/refus visibles |
| Champ intérieur | Concentration uniforme, deux taches, poche vide, opaque, mêmes porteurs avec permutation différente | Même champ à précision annoncée ; frontière eau indépendante de c ; aucune concentration étalée à travers solide |
| Beer | Lame constante : T = exp(-sigma*c*L), deux concentrations et longueurs ; champ linéaire analytique | Monotonie, ordre et longueurs corrects ; c = 0 donne TInk = 1 ; oracle CPU indépendant du helper WGSL |
| Rendu produit | Encre au fond/sous surface, vortex, robinet eau claire dans eau colorée, obstacle ; zoom/DPR/résolutions | Tache transportée à l’intérieur, dilution et occultation cohérentes ; invariance d’un même trajet en unités monde |
| 3D optique | Caméra air/eau, face/arrière, deux poches, opaque entre poches, sortie/réentrée, réflexion interne | Absorption limitée aux vrais segments, aucun oubli/compte double ; limites/non-résolus rapportés |

Tolérances proposées à figer **avant** réalisation des sondes : M1 D = 0, c/IDs et permutations exacts ; bilan calculé f64 `|Q_live - Q_budget| ≤ 1e-6 × max(1,Q_budget_abs)` pour sources f32, où `Q_budget_abs` additionne les valeurs absolues des contributions. Diffusion M3 : `c ∈ [-2e-6, 1+2e-6]`, bilan relatif/absolu `1e-5 × max(1,Q_budget_abs)` sur 600 pas ; toute correction clamp serait une erreur de test. Optique analytique en radiance linéaire sur buffer f32 : erreur absolue T ≤ `1e-4` pour constantes, ≤ `1e-3` pour champ interpolé avec quadrature qualifiée ; comparer aussi deux budgets de quadrature et déclarer les cas qui ne convergent pas dans cette tolérance. L’exposition/8 bits n’est pas l’oracle numérique.

Les tests rouges sont des fautes injectées ciblées (attribut non compacté, gather 3D trop tard, sigma appliqué au hit seul, masque solide omis) exécutées contre le même cas puis retirées ; conserver leur preuve sans laisser un mode cassé produit. Les tests CPU mathématiques, doubles GPU de lifecycle, exécution matérielle et acceptation visuelle sont quatre résultats distincts. Aucun nombre de tests ne remplace la lecture des captures.

Pour les captures : même état physique/composition, caméra, lumière, exposition, résolution et qualité effective ; mire derrière le liquide, image native, image concentration intérieure et image transmittance, plus Q et révision. Montrer au moins repos, brassage et émission/drainage réels. Le panache non diffusif peut s’étirer en filaments ; son aspect seul ne prouve pas une diffusion. Rapporter les limites d’éclairage, autres GPU, temporalité et performance non mesurées.

## 12. Livraison de ce document

Lecture du code et des contrats existants seulement. Aucun source `src`, contrat/harnais/oracle R31 ou paramètre physique modifié ; aucune campagne CPU/GPU, aucun serveur ou benchmark démarré par cette préparation. La libération du gel, la réalisation M1 et les preuves suivantes restent à exécuter par la coordination du lot courant.
