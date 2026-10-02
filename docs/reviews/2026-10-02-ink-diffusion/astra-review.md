# M3 — revue source Astra en cours

**Statut ultérieur :** cette revue préparatoire est conservée avec ses réserves et levées successives. La [revue finale des preuves](final-review.md) porte l'avis final après logiciel, CPU/Apple Metal et recette applicative ; les mentions « en cours / aucune exécution » ci-dessous sont historiques.

2 octobre 2026. Relecture seule des premiers modules `src/inkDiffusion2d.ts`, `src/inkDiffusionGpu2d.ts` et des neuf tests purs de `tests/inkDiffusion2d.test.ts`. **Aucune exécution, aucun verdict logiciel/matériel/app.** Le [contrat M3](../../contracts/ink-diffusion-m3-2026-10-02.md) reste l'autorité. Cette première lecture précède les hooks Sim/M1, l'orchestration main et la réservation renderer ; elle ne certifie pas leur intégration future.

## Réserves transmises immédiatement

1. **Indirect GPU typé flottant — correction demandée.** Le premier `control` écrit les triplets indirects u32 via `bitcast<f32>` dans `after:array<f32>`. Les valeurs de dispatch usuelles deviennent des subnormaux. La réservation des 768 B est correcte, mais un buffer indirect entier doit être écrit comme `array<u32>` dans un module/layout de contrôle adapté, sans dépendance aux règles des subnormaux. La spécification distingue les garanties de bitcast et les opérations/intermédiaires flottants autorisant le flush ; le typage entier évite cette dépendance inutile pour des commandes GPU. Référence primaire : [WGSL, différences IEEE-754](https://www.w3.org/TR/WGSL/#floating-point-evaluation). Sol a annoncé cette correction ; sa réalisation sera relue.
2. **Compteur de visites débordant — correction demandée.** Le premier `gather` incrémente diagnostics[8] à chaque candidat, y compris pendant chaque sous-cycle. À CAP12k/K64, ce total peut dépasser 2³² ; le diagnostic de travail devient faux. Compter seulement le parcours rates borne le total à CAP², ou expliciter un compteur plus large/saturé. Sol retient la première option ; le compteur ne doit plus être présenté comme le travail total des sous-cycles.
3. **Positions finies extrêmes — garde à compléter.** Le test `abs(p_i−p_j)>=h` arrive après la soustraction f32. Des coordonnées finies opposées proches de f32max peuvent déborder avant le test, alors que le contrat conserve tous les porteurs finis. Écarter d'abord une coordonnée de signes opposés dont au moins une valeur absolue est ≥h ; les différences restantes sont calculables sans overflow. Ne pas compter sur une comparaison fiable d'un Inf créé à l'exécution sous la règle finite-math WGSL.
4. **Taille du buffer d'obstacles — garde à compléter.** `encode` vérifie le nombre total et la présence du buffer, pas encore `obstacles.size >= rockCount×16`. Une lecture hors buffer peut devenir un solide nul et masquer une géométrie absente. Valider cette taille avant les queue writes et intégrer la même condition au préflight sans effet.
5. **Faute de liste CPU — latch à vérifier.** `eachNeighbor` lance `InkDiffusionError('invariant')` pour lien/index corrompu ; `execute` ne convertit pas encore cette sortie en état `faulted` persistant. Les fautes de source/taux/concentration ont déjà un latch. Une corruption déclenchée pendant le parcours doit avoir le même comportement terminal, sans publication canonique partielle.

Ces points visent des invariants du code lu, pas une assertion de panne observée sur Apple Metal. Les corrections doivent être relues avant gel ; aucun changement de tolérance n'est proposé.

## Invariants favorables dans le premier cœur

- Calibration centrée S11/h26 indépendante de RHO0 ; coefficient effectif f32 positif normal ; admission hôte CAP−1 avec marge0,89 et next-up ; dt0 sans consultation/publication de la source.
- Hash privé avec buckets puissance de deux, clamp des coordonnées avant conversion, déduplication des neuf buckets, boucle jusqu'au sentinel et gardeCAP. Aucune limite40/64 de voisins.
- Segment solide orienté par ID croissant ; AABB et cercle analytiques ; graphe et géométrie figés pendant les sous-cycles. La géométrie dynamique GPU dispose d'une passe de copie vers le buffer solide figé.
- Ping-pong cA/cB ; taux, maximum et contrôle séparés ; validation finale dans un dispatch précédant le commit. Le diagnostic global[0] n'est pas effacé par le clear normal. Une faute tardive de sous-cycle ne publie pas son scratch dans le canonique.
- Huit storage dans le groupe de l'opérateur et layout séparé de préparation des solides ; candidats buffers/pipelines/bind groups créés sous scopes. Le ledger des buffers énumérés correspond aux 326 000 B à CAP12k.
- Les diagnostics asynchrones portent epoch/configuration/révision ; une faute ancienne de la même configuration reste terminale, un succès ancien ne valide pas la dernière soumission. La réservation externe demeure nécessaire pour rendre ces hypothèses vraies.

## Limites et intégration encore à examiner

Les hooks Sim/M1 n'étaient pas présents lors de cette lecture. Les modules seuls ne garantissent donc pas le préflight avant effets de frame, l'exclusion avec snapshot/resize/capture, la somme mémoire M1+M2+M3 ou le rejet d'une capture après faute. `encode` écrit uniformes/solides par queue.writeBuffer : chaque encodage doit être suivi de son submit avant qu'un encodage suivant ne les réécrive, ou utiliser un stockage par soumission ; un batch de plusieurs encodages dans un même encoder n'est pas sûr avec ce jeu uniforme unique.

La validation GPU des IDs du premier cœur détecte ID0 et les doublons rencontrés dans un même voisinage ; elle ne fait pas une preuve globale d'unicité des IDs éloignés. L'unicité reste un invariant M1 et les snapshots M1 doivent continuer leur contrôle global. Ne pas annoncer une validation exhaustive de toute corruption d'identité GPU à partir du seul diagnostic M3.

Le domaine solide nouveau est borné à |coordonnées/rayon|≤1e12, avec refus explicite. Les coordonnées des porteurs restent seulement contraintes à être finies. Les primitives invalides doivent être détectées au préflight du batch, pas seulement dans `encode` après `prepareStep`. Le CPU utilise une géométrie empaquetée f32 ; la réciprocité intra-backend ne suffit pas à prouver la parité près d'un bord CPU/GPU : les mires indépendantes restent nécessaires.

Les tests purs présents couvrent calibration, ledger, dt0/coefficient, refus Kcap, paire, amas128, cloison mince avec IDs inversés, coordonnées éloignées et source CPU invalide. Ils n'ont pas été exécutés par cette revue. Chaîne/600 sous-pas, hashcollision discriminante, K64/65, GPU, lifecycles, budget commun et application pleine population restent des preuves séparées à produire ; leur absence actuelle est un état de réalisation, pas une autorisation d'abaisser les gates du contrat.

**Avis à ce stade :** architecture du cœur cohérente, réserves ci-dessus à solder et intégration encore non revue. Aucun avis de livraison M3.

## Complément — première intégration Sim/M1 et application

Lecture des sources encore en travail, après annonce des hooks par Sol/root. Ce complément ne transforme pas les remarques précédentes en résultats exécutés.

Corrections constatées dans la source : contrôle indirect désormais dans un module `array<u32>` séparé ; visites comptées seulement pendant rates (borne CAP², car soi-même est aussi visité) ; garde des coordonnées de signes opposés avant soustraction ; vérification de la taille du buffer d'obstacles ; passe d'unicité globale des IDs utilisant temporairement le même index privé avant sa reconstruction spatiale. Le clear intermédiaire conserve diagnostic[0]. La limite d'identité GPU de la première lecture est ainsi traitée dans le code, à prouver par une sonde avec doublons éloignés.

Les hooks CPU ajoutent une faute matière persistante et une validation source aux entrées de configuration/refresh/flush/snapshot/emprunt rendu/pas. Le préflight reste sans effet ; la tentative de revenir à D0 doit rencontrer ce latch. Les nouveaux tests restent à lire/exécuter sous coordination root.

L'admission de main précède actuellement `clock.take`, `playback.pullStep`, puis les mutations splash/stir/piston de `frameOnce`. La configuration tient frame lock puis renderer lease puis owner M1. Le contexte renderer compte champ courant et tous les retirés ; `checkInkDiffusionBudget` ajoute base+ancien+candidat+snapshot et les plafonds2/4 puis16/32Mio. La configuration GPU attend la queue et les scopes, puis publie sans await et détruit l'ancien owner : pas de retraité M3 omis dans ce chemin. Les commandes M1 en attente provoquent `busy` sans flush implicite. Les tableaux CPU persistants déclarés représentent 372 096 B à CAP12k ; objets JS temporaires/GC et copies snapshot sont distincts de ce compteur de typed arrays.

### Réserves d'intégration remontées

**Lecture M3 supplémentaire par frame, corrigée à relire au gel.** Le premier hook `owned('material-poll')` attendait un map M3 avant le map historique, et `_poll` est demandé en fin de frame. Cela introduisait un nouveau readback obligatoire par frame. Sol annonce et la source montre le retrait de cette validation du poll interne, avec contrôle de faute déjà connue seulement. Les lectures API/snapshot/flush restent validantes ; la surveillance produit M3 est limitée à500ms. Ne pas appeler le poll interne un snapshot matière certifié.

**Ordre poll/rendu GPU, encore à résoudre lors du constat.** `step(sdt,true)` appelle `_poll`, qui acquiert synchroniquement le owner M1, avant le `renderCurrent` de la même pile. L'emprunt M2 voit alors busy et rend legacy/stale. Une capture après wait ou un advance utilisant `poll=false` peut masquer ce défaut dans le parcours animé normal. Demande à root : encoder le rendu M2 avant d'acquérir le poll et qualifier une image native de l'animation GPU avant pause, pas seulement une capture settled. La provenance éventuellement antérieure à M3 ne retire pas ce gate d'intégration produit.

**Refus après reset, correction annoncée par root.** Le premier `diffusionRefusal` survivait au reset malgré une nouvelle epoch saine. Root associe maintenant le refus à son epoch et le nettoie seulement après publication réussie d'une nouvelle epoch ; ne pas le nettoyer avant l'attente du reset GPU. Ce changement et le refus busy avant mutation d'horloge seront relus au gel.

### Nouvelle réserve numérique bloquante : representabilité de l'opérateur

Le majorant de K seul ne borne pas les intermédiaires f32. Exemple analytique sans exécution : beta≈1e35, dt≈1,2e−38 (normal), CAP12k donnent Kcap≈17 admissible, mais un amas dense a rate≈1,2e39, hors f32. Une source valide produirait une faute après la soumission mécanique, contrairement à l'amendement d'admission. Borner séparément `betaAdmission×(CAP−1)` avec la marge de somme avant tout effet, sans modifier D.

Même si rate reste fini, dt/K peut devenir subnormal : beta≈1e34, dt≈1,2e−38, CAP12k, Kcap2 donnent δt≈6e−39. Un flush de δt ferait disparaître une diffusion dont le transfert théorique n'est pas petit. Exiger la représentabilité normale de `dtEffectif/Kcap` ou changer l'arithmétique avec preuve indépendante ; le refus conservateur est conforme. Sol/root ont reçu ces deux cas pour leurs tests purs avant gel.

Enfin, le slab AABB calcule encore des quotients pour des axes entièrement hors boîte ou entièrement dans un slab. Des séparations très petites avec bornes éloignées peuvent déborder ces divisions sur entrées finies. Une exclusion bbox suivie de divisions seulement pour les bornes réellement franchies évite ces intermédiaires non nécessaires. Ce point a été transmis à Sol ; aucune tolérance de géométrie n'est changée par cette revue.

**Avis d'intégration provisoire :** les owners/budgets et l'ordre principal sont cohérents à la lecture, mais la représentabilité extrême et le parcours animé poll/rendu doivent être soldés avant gel. Aucune campagne n'a été lancée par Astra.

## Complément — gardes numériques et trou/piston

La lecture suivante constate `rateMajorant=nextUp(betaAdmission×(CAP−1)/0,99)` vérifié fini en f32, puis une garde sur `dtEffectif/Kcap`. Le rejet de taux fini reste indépendant du test K. La marge au seuil normal minimal de δt doit aussi couvrir l'erreur admise d'une division GPU : une égalité au plus petit normal ne suffit pas à elle seule. Un plancher conservateur avec marge est demandé ; les timesteps usuels ne sont pas concernés.

Les AABB ont maintenant un rejet bbox puis des quotients seulement aux bornes franchies. Le parcours main encode aussi `renderCurrent` avant `pollFrameTelemetry` quand la matière est active, au lieu d'acquérir le poll dans le dernier `step`. Ces corrections sont favorables à la lecture ; la preuve matérielle et l'animation native restent nécessaires.

**Nouveau cas ordinaire trouvé avant gel : trou qui dépasse le bac pendant une compression.** Le constructeur initial de solides créait les segments de fond sans intersection avec `[L−9,R+9]`. Exemple : largeur190, position relative du trou0,1, largeur du trou56 ; son bord gauche vaut L−9. Une petite avance du piston rend ensuite l'AABB gauche inversée. Le batch initialement admis peut alors refuser le sous-pas après consommation du piston, voire après les premiers pas. L'UI permet des ouvertures allant jusqu'à260 et des positions5–95%, donc ce n'est pas une corruption de paramètres. Demande transmise : intersecter les deux segments de fond avec le domaine du fond, omettre les segments vides et accepter un fond entièrement ouvert ; ne pas déplacer ni réduire le trou. Tester le constructeur aux limites et un batch piston/trou. La lecture finale doit constater ce correctif avant qualification.

Les nouveaux tests purs Sim/lifecycle lus couvrent D seul transactionnel, commandes laissées en file sur busy, refus sans consommation, dt0 et injection avant diffusion, corps non supportés, corruption CPU persistante jusqu'au reset, D0 sans perte de Q, ancien diagnostic négatif/positif, annulation candidate et scopes. Ils constituent de bons cas de régression à exécuter par root ; cette revue ne les a pas lancés.

## Relecture avant première validation logicielle

Les sources finales du cœur constatent maintenant `dtEffectif/Kcap ≥ 2×2^-126`, l'intersection des segments de fond avec `[L−9,R+9]` et l'omission des intervalles vides. Le trou n'est pas déplacé ; le fond totalement ouvert reste valide. Le préflight vérifie également que le nombre d'obstacles tient dans le tableau hôte et dans le buffer GPU, même lorsque les rochers ne sont pas dirty. Le latch de corruption de liste CPU est présent. Les réserves numériques et de géométrie ordinaire précédentes sont donc traitées à la lecture.

Main encode M2 avant de lancer le poll lorsque la matière est activée ; le refus hôte est désormais associé à l'epoch et disparaît après publication d'un reset sain, jamais avant. Les signatures globals correspondent aux API de configuration/préflight/diagnostic/avance. Le hold de l'horloge conserve les compteurs publics et les ticks en attente ; les tests lus couvrent aussi sa reprise. Le cœur est favorable à une première validation logicielle, sous la réserve transactionnelle renderer suivante.

**Nouvelle réserve bloquante — emprunt de source pour une simple lecture mémoire après configuration.** Le wrapper `Renderer.withInkMaterialConfiguration` rafraîchit `residentBytes` avec `sim.withInkRenderSource` après le callback, même s'il a retourné `{ok:false,reason:'busy'}`. Dans le vrai Sim CPU, cet emprunt exécute `ink.flush`. Une injection en file peut donc être appliquée alors que la configuration D vient précisément d'être refusée pour ne pas la consommer. Un test de budget utilisant un faux source GPU ne discrimine pas cet effet : demander un cas avec un vrai Sim CPU et rendu M2 demandé.

Sur GPU, la même lecture après succès peut rencontrer un snapshot déjà en attente ayant acquis la lease M1 dès que le configurateur l'a libérée. Elle lance alors `MaterialBusyError` après publication effective de D. Le wrapper échoue pour une opération pourtant commitée. Éviter l'emprunt physique : la mémoire résidente est une donnée scalaire d'owner, lisible sans flush ni réservation GPU, ou peut être retournée par la transaction. Ne pas rafraîchir les métadonnées à travers une opération à effets après un résultat refusé. Ces deux cas ont été remontés à root avant le gel logiciel.

Cette réserve ne nécessite aucun shader ni changement de ledger. La revue reste source seule, sans exécution des 29 tests cœur/Sim/lifecycle annoncés par Sol ni des tests renderer/clock de root.

## Avis source avant gel logiciel

Le dernier correctif est relu : `withInkMaterialConfiguration` retourne un `MaterialResult`, rafraîchit les métadonnées seulement si `result.ok`, et lit `inkMaterialResidentBytes`, getter scalaire sans flush ni réservation. CPU retourne0 octet GPU ; GPU retourne le résident réel du owner M1/M3. Il n'existe plus d'emprunt de source dans cette opération de métadonnées. Les deux tests ajoutés discriminent le vrai cas CPU avec injection en file et le succès concurrent d'une lease de snapshot ; les concentrations, commandes, révisions et profil sont comparés dans le premier.

**Avis favorable borné à la réalisation source relue pour lancer la première validation logicielle, puis les preuves GPU/application prévues.** Toutes les réserves bloquantes consignées dans cette note ont une correction présente à cette dernière lecture. Cela ne prouve ni compilation WGSL, ni conservation GPU mesurée, ni bonne image animée : ces gates restent à exécuter sous sources figées et empreintes par root. Les cas extrêmes, collisions/doublons globaux, 600 sous-pas aux deux populations, refus avant batch, budgets/lifecycle et image native avant pause restent obligatoires. Aucun assouplissement de tolérance, changement d'ancien contrat/harnais ou runtime n'a été effectué par cette revue.
