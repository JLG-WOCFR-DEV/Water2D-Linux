# M5-P — contrat des frontières F et du support nodal GPU

3 octobre 2026, ouverture sur `7f17712a9a1d2b1c16a22ccece50181a76a7c575`. **Préparation non exécutée.** Ce contrat ajoute un scope `fragment-boundaries`. Il ne réécrit ni les sources produit, ni les anciens oracles/harnais, ni leurs preuves. Les 182 F acquis restent attribués à leur campagne ; tous leurs owners valent 0 et leurs B mathématiques sont loin du seuil. Le présent lot doit observer de nouvelles catégories et relier les vrais points F au champ GPU acquis.

## 1. Résultat et exclusions

Profil : vrais Sim3D PBF anisotropes avec M4 sain, D=0 ; populations observées exactement 600 ou 12 000, CAP réelle 12 000 ; vrais Render3D SSFR/hybride. Les variantes de caméra, rayon visuel et guide sont déclarées comme entrées de chaque observation, sans modifier leurs paramètres après les sorties. La physique, les shaders historiques, hComposition=28, Δ=8, Z=392235/117649, seuils et tolérances restent inchangés. Aucun import du diagnostic R31 dans le produit.

Deux acquisitions distinctes :

1. décisions des corps historiques front/back aux frontières, observées par F isolé avec les provenances déjà exigées ;
2. huit nœuds de la **vraie texture RG32F** aux points F uniques, comparés à la référence fullalive et reconstruits sans substituer c du porteur propriétaire.

Arbitrage final : **F-only avec le programme F80 acquis**, ≤48 F par observation et plafond absolu96 inchangé ; aucune nouvelle passe R globale, R isolée, replay natif ou bridge half. Les raisons de branche GPU et la certification portable des classifications f32 restent ouvertes. Une éventuelle trace128 relève d'un scope ultérieur distinct ; elle n'est pas incluse dans ce lot.

Pas d'index de proxies, union G, frontière liquide native certifiée, Snell, Beer, O, panache, intégration UI, qualification temporelle, FPS, p95, OOM ou autre GPU. La provenance du rayon/gagnant natif reste un scope ultérieur. Ni une bbox, ni l'égalité half ne valent témoin natif.

## 2. Frontières de sélection et identité

Le harnais archive trois déclarations, dans cet ordre :

- **scénario**, avant les sorties de la nouvelle frame : population/CAP, commandes réelles, nombre de pas/dt, options ptR/guide, règles de classement des descripteurs, poses/caméras et catégories/minima recherchés ;
- **requêtes F**, à partir des inputs canonique, smooth/G, index/draw et guide figés, puis des paramètres f32 réellement publiés à cette pose ; maximum48 F isolées, sous le plafond absolu96, avant toute lecture F ;
- **nœuds**, après les records F et leur contrôle indépendant mais **avant toute lecture A/B** : ensemble géométrique des huit coins de tous les points F admissibles, sans filtre de couleur, concentration, B, support prévu ou résultat précédent.

Une pose peut être choisie par calcul analytique depuis les inputs, jamais par recherche adaptative sur les pixels GPU. Rangs, tie-break par instance croissante, offsets et nombre maximal de candidats sont figés avant exécution. Chaque absence de candidat reste visible. Il est interdit de remplacer un candidat après avoir vu son F, de relancer jusqu'à obtenir une catégorie ou de retenir uniquement les points à B positif. Les coordonnées projetées hors viewport restent absentes/non acquises ; elles ne sont pas rabattues sur un pixel favorable.

La publication associe : les huit champs de `InkSourceIdentity3D`, propriétaire M4 et références canoniques, publication proxy complète, buffers/plages BG effectifs, pipelines front/back, Sph/ENV/R réels, identité du guide, dimensions et draw ; puis propriétaire du champ, domaine, solides déclarés et `fieldRevision`. Les références host seules ne remplacent pas `source.isCurrent(true)`.

La même lease AQ25 reste détenue depuis l'acquisition de la source jusqu'à l'archivage des lectures nodales. Aucun pas, injection, publication dérivée, nouveau draw, déplacement de caméra ou guide ne se glisse entre F et nœuds. Les callbacks `withInkRenderSource`, `withDescriptors`, `withField` sont synchrones ; aucune Promise dedans. Les attentes de scopes/maps restent à l'extérieur des borrows. Vérifier l'identité complète avant encode, après chaque attente et immédiatement **avant getMappedRange**, puis avant livraison. Une map réussie ne prouve pas la fraîcheur. Fermeture, faute, abort ou identité périmée interdisent un vieux succès.

## 3. Catégories et minima non vacus

La matrice publie chaque catégorie séparément pour chacun des quatre couples population/renderer. Un minimum manquant signifie `not-acquired-category`, pas succès global par catégories restantes. La réussite du transport des diagnostics n'implique pas que toutes les catégories aient été acquises.

| Catégorie | Préconditions vérifiables dans les inputs | Minimum matériel utile par couple ciblé |
| --- | --- | --- |
| `solid-owner1` | Ellipsoïde réellement coupé par une des cinq faces solides du bac ; la racine front est hors boîte, puis face de clip admissible | ≥1 F front unique accepté, comparé, owner GPU et référence =1 |
| `bulk-owner2` | Vrai guide disponible et mouillé ; centre source dans son volume ; prédicat `bulkWallSupport` réel ; absence de priorité `solidClip` | ≥1 F front unique accepté/comparé, owner=2 ; guide et source archivés |
| `inside-proxy` | Caméra strictement dans l'ellipsoïde mathématique du candidat, billboard effectivement devant near=5 | ≥1 même couple instance/pixel avec invocation F front unique rejetée conformément à la loi et F back unique accepté/comparé |
| `near` | Poses calculées depuis les racines d'inputs, de part et d'autre de t=.002, sans déplacer le plan near du renderer | ≥1 rejet front invoqué et ≥1 acceptation front comparée, avec catégories near strictement déterminées ; sinon frontière non acquise |
| `lip` | Centre à l'intérieur/extérieur du rayon XZ 22 réel autour du tap ; plafond effectif réellement différent et trajet qui l'exerce | ≥1 paire prédéclarée montrant une décision/admission différente du contre-calcul lip désactivé, et le côté extérieur sans extension ; une simple activation du booléen ne suffit pas |
| `clip-residual` | Le chemin exerce réellement le clip et le calcul de q, pas une racine déjà intérieure | ≥1 F accepté/comparé avec référence q dans (1,1.08] et ≥1 rejet invoqué avec q>1.08 ; décisions encadrées, pas un test de bbox |
| `reach` | Candidat de reach effectif maximal selon inputs, matrice régulière ; poses/offsets périphériques déclarés | ≥1 point F accepté/comparé périphérique pour chacun des profils ptR=15 et ptR=32 ; publier reach, distance au centre et B sans obligation de support positif |
| `isolation` | Voisinage réel g.w ; rangs min/max avant sorties, aucune écriture de G | ≥1 F front comparé dans chacun des ensembles n≤4 et n≥16 ; intermédiaires publiés séparément, pas transformés en ces classes |

Owner1 signifie ici **clip solide du bac**, pas intersection avec un rocher, un corps ou le BVH. Owner2 est une provenance bulk, pas une nouvelle interface air/eau. Ces deux owners sont front uniquement ; fsBack retourne owner0. Un guide absent rend owner2 non admissible. Une variante SSFR avec guide réel est nommée explicitement ; elle n'est pas réattribuée au profil SSFR sans guide.

La caméra exactement au centre du proxy n'est pas une recette inside valide : billboard à profondeur nulle. `_viewProj` conserve near=5/far=6000 ; sélectionner une pose intérieure décalée dont le plan peut être rasterisé, ou déclarer l'absence. Le shader front rejette la racine proche négative ; exiger deux faces acceptées serait contraire à sa loi.

Le diagnostic F80 n'invente pas une raison GPU de discard. Il observe une invocation unique, son endpoint/origine, et l'admission ; la référence indépendante classe la raison. Les colonnes acquises sont donc **catégorie de référence corrélée avec admission/owner observés**, jamais « branche GPU directement tracée ». Les catégories ambiguës dans une nouvelle enclosure f32 demeurent `unresolved-boundary`. Elles ne comptent pas dans les minima de classification certaine. Les comparaisons historiques sont toujours exécutées et conservées : un écart contre elles reste rouge, même si une analyse d'intervalle ultérieure explique une ambiguïté. Aucun epsilon empirique ne convertit un rouge en vert. Les minima near/lip/résidu peuvent rester non acquis faute de classification sûre ; aucune absence de mismatch ne les rend certains.

Tolérances inchangées : F `2e-4 + 2e-5*max(1,abs(t_ref))`, owner exact ; scalaires du descripteur `1e-4 + 4e-6*max(1,abs(ref))`, extents `1e-4 + 2e-5*max(1,abs(ref))`. Si l'isolation F est comparée, utiliser la tolérance scalaire acquise et préserver la classe de voisinage indépendante. Une classification positive n'est pas une mesure de couverture native.

## 4. Scénarios bornés et limites honnêtes

Le plan `proxy-boundaries-next.md` fixe les règles de candidats et une enveloppe de campagnes finie. Les sessions de base gardent les vrais 600/12 000 vivants. Les candidats absents ne sont pas fabriqués en écrivant smooth/G/index/IDs/c, ni en remplaçant la source canonique par des proxies synthétiques.

La lèvre demande probablement une scène d'émission distincte de spawn+3pas, dont les porteurs restent au fond. Une fixture neuve peut partir de population finale−32, puis produire **32 vraies naissances** avec les API existantes ; seuls les snapshots de population finale exacte 600/12 000 sont admissibles aux colonnes correspondantes. Les timings, débit et checkpoints doivent être fixés avant exécution. Cette fixture est étiquetée « émission », jamais « nominal inchangé ». Une perte, naissance inattendue ou catégorie absente refuse la qualification locale ; pas de correction de N/alive ni de quota caché. Aucun replay M4 ou des anciens lots n'en découle.

Les profils ptR15 et ptR32 utilisent l'option réelle, explicitement déclarée. Ils ne changent ni h28 ni les positions canoniques. Une modification de rayon visuel ne peut servir à résoudre un rouge : les deux profils et leurs dénominateurs sont conservés. Toute extension future de hComposition exige un témoin rouge archivé et un nouveau choix contractuel.

## 5. Champ réel et lecture des huit coins

Créer `InkFieldGpu3D` acquis, sans modifier sa chaîne WGSL ni son normalisateur. Le domaine est aligné Δ8, calculé et archivé **avant F** depuis le bac, la vraie sortie d'émission, toutes les positions vivantes et les enveloppes d'inputs de tous les proxies soumis par le draw. Le padding de domaine n'augmente pas le rayon du noyau. Tout support canonique p±28 doit tenir dans ce domaine. Si une enveloppe est non résolue, annoncer cette limite de domaine ; un point ensuite hors domaine reste non acquis, jamais manque confirmé. Un dépassement de budget ou de domaine se refuse explicitement ; jamais un nouveau domaine choisi après B.

Le champ est reconstruit une fois sur la publication canonique finalisée sous lease, puis soumis avant la sortie du borrow. Valider le diagnostic : epoch/revision, census et nombre de nœuds complets, pas seulement faultFlags=0. Un champ `unsupported` ou `faulted` interdit les statuts de support ; ne pas réencoder pour effacer un latch. La reconstruction est pleine CAP, pas N host, renderIndex ou liste limitée de voisins.

Après validation de tous les F, chaque point admissible produit sa cellule demi-ouverte `floor((point-origin)/8)` ; à la frontière supérieure exacte seulement, utiliser la dernière cellule valide. Un point hors domaine reste `outside-domain`, sans clamp. Les huit coins sont ordonnés x puis y puis z comme `x+2*(y+2*z)`. Dédupliquer par coordonnées entières dans l'ordre des queries prédéclarées ; garder les huit références de chaque point. Le cache f64 et la lecture GPU partagent le même ensemble, **≤512 nœuds par observation**, jamais remis à zéro pour contourner le plafond. Un point sans huit coins ne reçoit aucune qualification partielle. Le budget dépassé produit `unresolved-node-budget` et empêche de clore la comparaison nodale de l'observation.

La lecture utilise `withField` et `copyTextureToBuffer` sur la vraie texture COPY_SRC : copies 1×1×1, destination `256*nodeIndex`, 8 octets utiles RG32F, un staging réservé de **512*256 = 131 072 B**. Aucun noyau de lecture/reconstruction nouveau n'est requis. Le staging brut, y compris padding, et la table des coordonnées/offsets sont archivés avant toute assertion A/B. Les bits exacts des deux f32 sont conservés. Pas de `readField` complet, pas de sample filtré, pas de readback par frame produit.

La DI validée et l'identité retenue sont revérifiées après la map du staging nodal ; le harnais garde la texture et les owners vivants jusqu'à sa clôture. `withField` ne constitue pas seul un certificat de source courante : il faut aussi la source autoritaire M4 et le packet renderer courant. Les copies sources fullCAP associées au F et au champ doivent être identiques bit à bit ; une même étiquette d'epoch ne suffit pas.

## 6. Support : trois statuts qui ne se confondent pas

Chaque nœud A/B GPU est comparé au même nœud f64 allalive : `abs(error) <= 2e-5*max(1,abs(reference))`, valeurs non finies refusées. L'oracle ignore l'index GPU et visite tous les vivants canoniques. A et B sont interpolés séparément avec les mêmes coefficients positifs avant division. Aucun clamp de c, plancher B modifié ou c du propriétaire ne répare une différence. Le ratio, lorsqu'il est admis, conserve la tolérance c `2e-6` du contrat M5 ; une amplification d'erreur près du seuil reste un résultat à examiner, pas un motif pour l'élargir.

- `mathematicalSupport` : enclosure outward du champ nodal indépendant f64, comme dans la tranche précédente.
- `storedTextureSupport` : enclosure f64 de l'interpolation des **huit valeurs f32 exactes lues**. Cela certifie la reconstruction mathématique de cette texture au point F, pas les arrondis d'un futur shader de consommation.
- `nativeSupport` : toujours non résolu dans ce scope.

Pour chaque modèle, support si lower≥f32(1e−4), manque si upper<ce seuil, sinon non résolu. Le cas constant complet garde un certificat algébrique constant, notamment B exactement au seuil inclusif ; ne pas laisser une somme d'intervalles créer une fausse indécision éternelle. Aucun raccourci constant avec des coins manquants ou masqués.

Un `confirmed-diagnostic-missing` exige un vrai F accepté/provenance comparée, huit nœuds identifiés et comparés, et un manque dans les deux modèles. Un désaccord de classification reste `unresolved-model-disagreement`, même si les tolérances nodales passent. Tous les manques et désaccords sont archivés et comptés ; l'acquisition peut être correcte tandis que le support h28 est insuffisant. Zéro manque sur cet échantillon ne qualifie pas toutes les surfaces.

Le profil de champ initial `solids=[]` est un **modèle sans occultation**, pas une certification de visibilité de la scène. Publier census bodies/rocks, ENV, guide, bac, robinet/assets ; leur présence ne disparaît pas du manifeste. Owner1 ne fournit pas un masque de visibilité A/B. Le label `visibilityCertified` du champ ne s'applique qu'aux solides déclarés. BVH, opaque/asset réel, fuites à travers parois et atténuation lumineuse ne sont pas qualifiés ici. Si des solides sont fournis au champ, son statut partiel/visibilité non certifiée est conservé ; aucun minimum de visibilité réelle ne peut être acquis.

## 7. Ledger simultané, admissions et fermeture

Plafonds inchangés : M4 8/16 Mio ; matière+M5+diagnostics 32/64 Mio. Le budget se calcule par ressources réellement coexistantes à chaque frontière, anciens owners et candidats compris. Le champ contient `8V + 4(H+C+64) + 32Ns + Ufield + 64` B, avec H nombre réel de cellules de l'index et V nombre de nœuds. Le proxy contient `80C+320+Uproxy` B. Les DI permanentes 64 B sont déjà dans ces résidents et ne doivent pas être comptées deux fois.

F-only possède la formule **résident `336Q+2U+20fwfh`, staging `320Q`**, Q≤48 ici (plafond absolu96). Queries16Q et records F80 320Q ; deux contrôles F, deux RGBA16F et une profondeur. Aucun `3QU` de contrôles de lecture R ni bridge natif/replay n'est alloué. `depth24plus`=4B/texel est une estimation logique, jamais mémoire pilote mesurée. Ajouter le staging nodal 131 072 B dès sa réservation, ainsi que chaque copie source GPU et son staging encore vivant, le staging proxy `256+80C` s'il n'est pas encore détruit et toute ressource de champ/candidat retirée. Le budget du field inclut proxy+F ; celui du proxy inclut field+F. Les callbacks ne retournent pas zéro pour les ressources détenues par un autre coordinateur.

Le harnais publie au minimum les pics des phases acquisition source, création/reconstruction champ, F, map nodale, destruction. Une ressource n'est retirée du ledger qu'après destruction effective. Les copies sources peuvent être libérées avant F ; leur preuve brute hôte reste comptée séparément. Les uniforms hôte 320 B restent explicitement hôte. Pipelines/groupes/layouts n'ont pas de taille GPU connue.

Avant effets : vérifier profil, validité/capacité/limites device, lease, source/guide/packet, budget maximal des ressources prévues, statut owners, tailles/offsets. Créer ressources/pipelines diagnostiques sous scopes validés et revalider après attente. Un résultat nodal rouge ou une faute GPU postsubmit ne devient pas un refus rétroactif avant frame. Tous les stages/maps, owners et réservations sont libérés en finally ; archive du cleanup avant assertion finale. Aucun succès livré après changement d'identité ou fermeture.

## 8. Oracles, rouges et sortie

Nouveaux fichiers seulement pour les extensions. Les anciens comparateurs restent appelés et intacts. Mixtures CPU exactes et cas calculables doivent discriminer : propriétaire1/2 inversé/priorité perdue ; mauvais côté inside ; near inférieur/égal/supérieur sans tolérance de classification ; lip actif/inactif et rayon22 ; clip réellement exercé avec q des deux côtés de1.08 ; point/phase/instance/slot croisés ; nœuds voisins permutés ; A/B inversés ; moyenne de c au lieu de ratio des sommes ; voisinage tronqué ; source identity/revision périmée ; budget513 et seuil B inférieur/égal/supérieur. Un rouge par mutation de la copie de preuve est étiqueté oracle, pas corruption matérielle du produit.

Les cas CPU sont dénombrés avant lancement. Parent seul : syntaxe/lint et CPU, puis campagne GPU séquentielle après gel commun. Rapport par observation/catégorie : déclarés, candidats admissibles, invocations, F comparés, unresolved, nœuds comparés, A positifs comparés, supports/manques, ressources et cleanup. Minimum nodal utile : ≥1 F accepté/comparé avec huit coins réellement lus dans chaque observation qui revendique ce sous-scope ; numérateur coloré revendiqué seulement avec ≥1 A GPU et f64 positif effectivement comparé. Ni entrée vide, ni tous-discard, ni tous-unresolved ne passent par vacuité.

Une session qui revendique l'utilité globale doit avoir au moins un F unique accepté/provenance comparée par phase, sur ses observations déclarées, et au moins un point F avec ses huit coins GPU courants comparés. Cette utilité ne remplace aucun minimum par catégorie. `boundaryCategories` est une matrice, `gpuNodesCompared` et `storedTextureSupport` des qualifications distinctes. La clôture de toute la matrice exige les minima de chaque ligne/couple annoncé ; un sous-ensemble peut être acquis avec les autres cases ouvertes. `nativeRayWinner`, `nativeSupport`, couverture99/99,9%, G, O et application restent faux. Garder les premiers rouges, SHA des inputs/WGSL réellement compilés, sorties et modifications éventuelles de préparation sans réattribuer les anciennes preuves.
