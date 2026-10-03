# Préflight de géométrie avant M5-G/O

3 octobre 2026. Analyse statique des sources reliées à `software-copy-proof.json`, après socle A/champ et avant sa première campagne GPU. Aucun runtime exécuté ici, aucune modification du [contrat M5](../../contracts/ink-appearance-m5-2026-10-03.md). Un champ nodal vert ne qualifie pas les points ci-dessous. La cible reste le vrai panache volumique SSFR/hybride ; ce document n’autorise pas à la réduire à une nappe ou une teinte au premier hit.

## 1. Descripteurs des producteurs réellement affichés

Ancres : `src/shaders/3d/ssfrPass.ts:359` (codes et poids), `:371` (adhérence), `:387` (G/inverse), `:419` (centre/rayon), `:460` et `:502` (front/back et clips) ; `src/render3d.ts:1216` (choix LOD et uniforme Sph), `:1010` (buffers du producteur). `src/inkProxyProducer3d.ts` extrait trois portions du shader, avec anchors contrôlés, et déclare `geometryReady=false` : c’est un inventaire, pas un extracteur GPU livré.

Le descripteur doit reprendre le slot décodé `code & 0x3fffffff`, les flags et le poids exacts, le centre `wallAdheredCenter(smooth[id],recR)`, `recR=max(ptR*lodScale(weight)*isolatedDropScale(neighborCount),1)` et la matrice effective `G*28/recR`. Le voisinage d’anisotropie et ses centres sont des dérivés visuels, jamais la source des concentrations. La bbox découle des normes des lignes de l’inverse effectif ; une sphère de rayon ptR ou une cellule centrée sur PV ne l’encadre pas nécessairement.

Le borrow actuel fournit smooth/G/index/indirect et leur disponibilité. Il ne fournit pas encore une publication complète des paramètres Sph réellement écrits par le renderer : ptR, stride ou mode surface, lip, domaine, position du robinet et wallAdhesion. Les publier ensemble, sous lease, avec identité de renderer/options et producteur ; utiliser l’argument de comptage/draw effectif, pas un nouveau calcul depuis N hôte. Le seuil de sélection du renderer est 32 000, distinct du seuil de scan mécanique 32 768.

Il faut reprendre les règles de sélection : les fragments front/back éliminent les codes non-surface en mode sélection. Les clips utilisent le bac, l’extension lip près du robinet (rayon XZ 22), la racine avant/arrière, et un résidu quadratique `<=1.08` au point clippé. Le propriétaire catégoriel vaut libre, clip solide ou support de paroi. Une union d’ellipsoïdes idéale ne certifie pas automatiquement cette coque de clip ni les profondeurs filtrées. Le quad raster a aussi son propre pad ; comparer le hit réellement affiché à l’intervalle proposé, sans déplacer ce hit selon c.

Sortie requise : descripteurs observés et oracle indépendant de leurs transformations/intersections, invariants à c ; comptages distincts slots vivants, instances visuelles, proxies admis et clips. Cas isolé, anisotropie allongée, adhérence, caméra intérieure, bord/lip, LOD et croissance au-delà de 32k. Aucun ajout de Snell à une frontière G supplémentaire ; le profil contractuel conserve les chemins et interfaces visibles historiques.

## 2. Support h28 : décision préalable à l’optique

Le bulk `B>=0.5` ne couvre pas une goutte isolée : son pic normalisé vaut environ `1/Z=0.30`. L’union des proxies est donc nécessaire, mais ne crée pas de concentration dans leurs franges. Un axe affiché de l’ordre de 33 u, ou un centre déplacé par smooth/adhérence, peut sortir du support h28 des positions canoniques. La garde h et l’extension du domaine au vrai robinet empêchent la troncature du champ ; elles n’augmentent pas le support du noyau.

Avant O, observer les vrais descripteurs aux populations 600/12 000, à la sortie du robinet et après croissance, puis chercher les témoins B absent et certifier les cellules couvertes avec l’oracle indépendant. Les sondes doivent inclure parois, gouttes et jets, et conserver leurs échecs dans les dénominateurs contractuels. Les 16 mires CPU de proxies déclarés ne remplissent pas ce gate.

Si h28 échoue aux seuils utiles, conserver le rouge et proposer l’extension versionnée hComposition prévue au contrat, avec son normalisateur, son canal de géométrie bulk distinct si nécessaire et son ledger. Aucune augmentation implicite selon l’image, aucun c du porteur propriétaire dans une frange, aucune réduction de population ou exclusion des gouttes du dénominateur. L’index de proxies doit couvrir leurs bboxes déplacées et tous leurs recouvrements, avec déduplication des intervalles.

## 3. Cadre et robinet : emprunter la vraie géométrie BVH

Ancres : `src/tapAsset3d.ts:47` (owner partagé), `:136` (transforms et flags), `:174` (layout), `:191` (traversée), `:215` et `:228` (robinet/cadre), `:240` (receiver commun) ; `src/render3d.ts:1165` (publication des transforms avant draw). Les buffers nodes/triangles sont privés et retenus par compteur de références : prévoir un borrow explicite, pas une copie par frame ni un accès à un buffer après release du renderer.

Réutiliser les mêmes triangles, plages, flags de présence et transforms. Le robinet a rotation et échelle uniformes ; le cadre a une échelle XYZ : transformer la direction sans la renormaliser préserve le paramètre t monde. La normale interpolée du matériau sert au shading, pas à décider le côté géométrique d’un triangle ou l’intérieur d’un opaque. Le canard partage l’atlas mais cela ne qualifie pas automatiquement ses poses/corps ; le profil initial doit refuser ses chemins tant que leur prédicat exact manque.

La traversée actuelle sait chercher le premier receiver ; elle n’est pas encore un certificat M5 de visibilité ou de domaine : det proche de zéro est ignoré, les hits à t<=1e−5 sont sautés, les sorties sont hit/miss et non complete/unresolved. Construire le prédicat segmentaire M5 sur la même géométrie, avec tMin/tMax, côté de receiver et budget explicites, bornes aux arêtes/tangences et diagnostic d’exhaustion/corruption. Les offsets historiques n’autorisent pas à sauter de l’encre ou une cloison. Distinguer visibilité bloquée par un triangle, appartenance à un solide fermé et verre transparent exclu du liquide. Un test de boîte pleine ne remplace aucun de ces prédicats.

Sortie requise : occultation par le vrai cadre/robinet, premier opaque avant/entre/après deux poches, trajets inversés, surfaces proches et tangences ; contrôle que la scène normale avec robinet n’est pas globalement refusée. Le core A retourne actuellement partial avec solides : il faut un statut géométrique certifié avant toute fermeture G.

## 4. Guide HF réel et propriété de l’interface

Ancres : `src/heightfieldSurface3d.ts:243` (renderSource), `:254` (domaine), `:260` (reset), `:282` (step) ; `src/main3d.ts:2769` (guide après physique) ; `src/shaders/3d/heightfieldGuide.ts:6` (bilinéaire), `shade.ts:148` (résidu local), `:177` (hit actuel), `:1094` (resolveSurface).

Emprunter stateBuffer, résolution, domaine XZ, niveau de base, mode actif et révision de publication effective après la dernière commande du guide. L’epoch ou le temps de Sim ne suffit pas : le guide est publié séparément, son niveau/domaine peuvent changer et reset remet son temps à zéro. Le champ A/B ne doit pas être reconstruit au seul mouvement caméra ; l’identité des chemins HF doit en revanche suivre ces données. `heightfieldRevision` existe dans le garde d’image mais son raccord à ces publications reste à implémenter.

`hfRayHit` cherche le premier changement de signe sur 16 intervalles puis raffine au plus 8 fois ; son commentaire exclut déjà traversées multiples et tangences. Ne pas l’utiliser comme inventaire de tous les segments. M5-G demande une traversée des cellules, les racines du résidu quadratique bilinéaire dans chaque intervalle de cellule, le côté de départ et les racines ambiguës explicitement non résolues. Reprendre les choix de `resolveSurface` : interface de nappe, airborne SSFR, contacts solides et rejet de cap interne. Une nappe sous laquelle on remplit tout le bac ne remplace pas les poches du champ/proxies. Même SSFR peut utiliser le guide sous eau ; ce raccord n’est pas uniquement un problème du mode hybride.

## 5. Bindings, mémoire et transactions communes

Ancres : `src/shaders/3d/shade.ts:52`, `src/render3d.ts:574` et `:1047`, `src/tapAsset3d.ts:179`. Le fragment utilise cinq storage dans le groupe 0 (bodies, rocks, lamps, solids, waveState) et deux BVH dans le groupe 1. Sous limite 8, il reste un seul storage : AB reste texture 3D non filtrée, paramètres uniformes, et les nouvelles données proxy/index/statuts doivent tenir dans un paquet unique ou dans un layout explicitement différent et admis. Ne pas ajouter un binding par sous-système. Le compute a son propre inventaire de bindings.

Les 64 B par proxy de l’inventaire actuel sont une proposition. Fixer offsets, matrice/centre, extents, provenance/flags et capacité avant allocation. Un index à listes de bboxes exige potentiellement plusieurs liens par proxy : `4*CAP` n’en est pas une borne. Prévoir une structure à cardinalité bornée démontrée, ou un count/scan avec capacité, préflight et refus explicite ; chaque scratch de construction compte. Les rayons arbitraires ne bénéficient pas gratuitement du cache de colonnes de M2.

Recalculer le commun M4+M5 32/64 Mio avec AB, paquet étendu, descripteurs, index, diagnostics, toute image/couleur/cache éventuelle, stages AB/PNG et tous owners retirés. M4 conserve 8/16 Mio ; les cibles AQ25 384/768 Mio ne financent pas M5. Maintenir le domaine aligné réel incluant robinet/pour et support : nominal 63×58×63, pas l’ancienne estimation du bac seul. Les copies hôte restent séparées.

La transaction doit réunir Sim/M4, champ, dérivés, guide/renderer et leurs groupes sous le gate partagé. Préparer candidats/scopes avant publication ; revalider après chaque attente ; invalider les lectures avant reset/switch sans détruire leur staging en vol. Aucun field-only readback par frame dans le produit. Capture après diagnostic puis texture fraîche, shade+copy avant await, ledger complet et dernière validation d’identité avant livraison.

## Ordre après la première GPU du champ

1. Acquérir et auditer les vrais descripteurs/provenances et leur support B ; décider explicitement du résultat h28 avant de coder O.
2. Fixer le layout commun et l’index exhaustif des proxies, puis les prédicats BVH/HF/solides avec leurs statuts et oracles.
3. Prouver l’union bulk/proxies et les segments des chemins hérités, poches/opaques/caméra intérieure inclus, sans modification des hits selon c.
4. Seulement alors brancher la table radiométrique du contrat : endpoints structurés de `ssrScene`/`sceneHitCol`, terme eau distribué, sources sous-marines et verre, avant gamma. Certifier les bornes f32/FTZ/FMA et la quadrature indépendamment du champ.
5. Qualifier les vraies images SSFR/hybride et leur couverture utile, leur neutralité c=0 et leur lifecycle. Des échecs de support ou un repli legacy ne ferment pas le jalon.

Aucune certification optique ou matérielle, aucune refonte physique et aucune qualification FPS/p95 ne découle de cette analyse.
