# R31-a — première géométrie optique en espace monde

Contrat Astra du 1er octobre 2026. **Prototype isolé à réaliser ; aucun renderer produit remplacé, aucune preuve GPU acquise par ce document.** Suite du §4 de [RECONSTRUIRE-3D](../reviews/2026-09-30-water-audit/RECONSTRUIRE-3D.md), après les correctifs caméra/HF clos dans [camera-crossing-followup](../reviews/2026-09-30-water-audit/camera-crossing-followup.md). Ne pas rejouer ces correctifs.

## 1. Décision et sortie attendue

Réaliser un **champ scalaire dense, nodal et fixé dans le monde**, reconstruit sur GPU depuis un snapshot de particules, puis intersecter son interpolant trilinéaire. Le premier résultat est un rapport de géométrie et des vues de diagnostic depuis plusieurs directions, pas un nouveau mode utilisateur. Conserver PBF, SSFR, HF, leurs contrôles, leurs filtres et leurs budgets existants.

La preuve minimale est une cavité d'air fermée dans un volume de particules et une goutte détachée résolue : le même rayon traverse plusieurs segments d'eau séparés par de l'air. Une vue du dessous et des rayons lancés depuis l'eau/la cavité doivent utiliser exactement le même champ que la vue du dessus. Une seule profondeur écran ou une seule hauteur par colonne ne suffit pas à cette représentation.

Différer extraction de maillage, compaction de triangles, sparse bricks, anisotropie, animation et raccords sous-maille. Ces travaux ne sont pas nécessaires pour établir cette preuve et ajoutent des inconnues de mémoire. Le choix implicite ici n'est pas une décision définitive contre le maillage.

## 2. Entrées du code actuel et snapshot

- `Sim3D.pvBuf` : positions physiques corrigées, `vec4f` par slot ; `aliveBuf` décide de la présence, et `N` borne les slots. Le quatrième scalaire de position **n'est pas un rayon physique**. Lire les positions finales, pas un ping-pong temporaire de prédiction.
- `S3 = 16`, `HRAD3 = 28`, dans `src/shaders/3d/head.ts`, donnent l'échelle initiale du modèle. Le prototype déclare ses propres paramètres de reconstruction ; il ne modifie pas la densité cible du solveur.
- `outBuf` contient le paquet de rendu avec positions physiques et un quatrième scalaire borné par `renderPack`. `smoothBuf`, `gBuf`, `renderIndexBuf` et le sous-échantillonnage de rendu ne sont pas les entrées de référence de R31-a.
- `Render3D.ptR = 15` et les facteurs LOD sont des paramètres d'apparence. Ne pas les convertir silencieusement en masse, support ou seuil de densité du nouveau champ.

Le harnais commence par des fixtures déterministes au même format (positions f32, alive, unités monde) ; elles testent la reconstruction depuis des particules, sans revendiquer une dynamique PBF validée. **La première livraison comprend aussi un petit snapshot réellement produit par Sim3D en PBF**, dans une instance isolée à petite population (au plus 512 actifs), puis arrêté/copied sans toucher à la session utilisateur. Consigner les pas exécutés, paramètres et buffers lus ; cette provenance reste distincte des scènes synthétiques cavité/goutte. Un snapshot a un identifiant/hash, le nombre actif, la boîte monde, le pas, le support, le seuil et les solides. Il est immuable pendant toutes les vues.

Pour une connexion ultérieure à Sim3D, copier une génération complète sous réservation GPU AQ25 ; ne pas lire la simulation qui avance en parallèle. Aucun readback par frame n'est requis. Cette connexion produit n'appartient pas à R31-a.

## 3. Champ déclaré

Pour ce premier modèle isotrope, chaque particule vivante a le même poids :

```text
K(p, x) = max(1 - dot(x-p, x-p)/h², 0)³
C(s,h)  = somme K(s*k, 0), k dans Z³, ||s*k|| < h
D(x)    = somme K(p_i,x) * V(p_i,x) / C(s,h)
F(x)    = D(x) - tau
s = 16 ; h = 28 ; tau = 0,5
```

`C` est calculé une fois en double sur le réseau entier **centré en zéro**, puis enregistré avec les paramètres f32 GPU. Ne pas reprendre une constante du solveur par simple proximité de nom. `V` vaut 1 sans solide ; sa convention bornée est définie au §5. Le champ n'est ni une SDF ni une garantie de conservation du volume physique. Un rayon ne doit jamais avancer de `abs(F)` unités comme si cette valeur était une distance.

Évaluer `D` aux nœuds par gather : une invocation par nœud, somme des particules actives dans un ordre fixé. Pas d'atomique flottante, pas de race, pas de grille de voisinage du solveur réutilisée avec des positions périmées. Le coût initial O(nœuds × particules) est délibérément borné et n'est pas une proposition de chemin interactif à 100 000 particules.

La géométrie intersectée est **F trilinéaire à partir des valeurs f32 stockées**, pas le noyau continu évalué à nouveau pendant le rayon. Le gradient analytique du même interpolant fournit la normale ; pas de gradient écran, de HF ni de normale d'une autre résolution. `F > 0` signifie eau, `F < 0` air, sous priorité solide. Normale extérieure eau→air : `-normalize(gradient F)` ; gradient trop faible = normale indéterminée, pas normale inventée.

Grille initiale 33³ nœuds ; variante de convergence 65³, même boîte et même snapshot. Au plus 512 particules et 256 rayons par batch dans R31-a ; tout élargissement du coût constitue une extension distincte. Le support des fixtures doit rester intérieur au domaine avec une couche de nœuds d'air vérifiée autour. Pas de fermeture liquide artificielle par la boîte de grille. Détailler les trois pas monde si les dimensions ne sont pas isotropes.

Une particule isolée peut ne pas atteindre `tau` après normalisation ; c'est une limite déclarée. La goutte témoin est un petit groupe résolu de particules, pas une promesse de conserver chaque particule du spray. Ne pas abaisser le seuil après coup pour sauver une capture ; toute variante de seuil constitue une expérience séparée.

## 4. Intersections, milieux et extinction

Entrée : origine monde, direction normalisée, intervalle `[0,tMax]` fini. Rejeter entrées non finies et direction nulle. Sortie minimale :

```text
status = complete | unresolved | overflow | invalidInput
originMedium = air | water | solid | boundary
firstBoundary = {t, point, outwardNormal, kind, mediumBefore, mediumAfter}
kind = airWater | solid | tangent
waterIntervals = liste ordonnée de [tEnter,tExit]
waterLength = somme des longueurs (seulement si status == complete)
diagnostics = nombre de cellules/racines, résidu, borne épuisée éventuelle
```

Le milieu initial est obtenu du champ local, jamais du niveau moyen d'eau ou de la caméra. Pour une origine exactement sur `F=0`, annoncer `boundary`, examiner le premier intervalle non nul dans le sens du rayon et appliquer une convention explicite : départ vers l'eau = entrée à zéro ; départ vers l'air ou tangence = pas d'entrée à zéro. Déterminer le milieu incident de cette entrée par ce certificat, pas par un petit recul arbitraire dans une autre cellule. Une bande positive exclue près de zéro est interdite.

Parcours recommandé : intersection AABB du domaine, puis DDA des cellules en ordre de t. Les arêtes/corners avancent tous les axes concernés ; choix de cellule de départ selon le sens du rayon, traitement explicite des composantes nulles. Hors domaine, air seulement parce que la couche d'air du §3 a été validée ; sinon résultat `unresolved`.

Dans chaque cellule, restreindre l'interpolant trilinéaire au rayon : c'est un polynôme de degré au plus trois sur l'intervalle local. **Tester seulement les signes des deux extrémités ne suffit pas.** Découper aux racines réelles de sa dérivée, obtenues par solveur quadratique/linéaire avec gestion des degrés dégénérés, puis raffiner les traversées sur chaque intervalle monotone par bisection bornée. Les extrema à résidu nul sont des tangences possibles, pas des bascules automatiques de milieu. Un intervalle identiquement nul et un gradient dégénéré doivent rester explicitement non résolus si une interface optique ne peut être orientée.

Les racines partagées entre cellules se dédupliquent ; le milieu de chaque intervalle ouvert entre racines décide de la traversée. Ne pas permuter les milieux seulement en comptant les racines : une racine double ne change pas le milieu. Un budget initial de 192 cellules pour la grille 65³, 24 raffinements par racine et 16 traversées stockées suffit aux fixtures proposées ; si une borne est dépassée, retourner `overflow/unresolved`, jamais une réussite avec trajet tronqué. La tolérance en t et le résidu sont déclarés en fonction du pas et des valeurs f32 ; une petite valeur de F seule ne certifie pas une racine.

La première interface est le premier événement certifié dans l'ordre du rayon, avant un opaque. Snell/Fresnel pourra ensuite consommer ses milieux et sa normale ; R31-a n'ajoute aucun rebond optique de production. Vérifier au minimum le sens air→eau/eau→air et une normale cohérente avant toute intégration.

Pour un segment droit témoin, Beer vaut `T = exp(-sigmaA * waterLength)` par canal, avec `sigmaA` en inverse des unités monde et enregistré. Une poche d'air n'ajoute aucune longueur d'eau ; un départ dans l'eau conserve son segment `[0,sortie]`. Arrêter le segment à `tMax` ou au premier opaque. Cette preuve ne donne pas la longueur d'un rayon réfracté : après réfraction, une nouvelle requête sur le nouveau rayon est nécessaire. Pas de longueur issue d'une épaisseur écran ni de remplissage sous HF.

## 5. Frontières solides bornées

Premier solide : une boîte analytique opaque, immuable, sans verre ni corps articulé. Sa géométrie exacte a priorité pour classifier `solid` et pour calculer le premier opaque ; l'intérieur du solide ne devient jamais eau ou air par le champ seul.

Pour la fixture de paroi séparatrice, `V(p,x)=0` si p ou x est strictement à l'intérieur de la boîte, ou si le segment ouvert p→x traverse son intérieur ; sinon 1. L'intersection segment/boîte est analytique. Ainsi une particule ne contribue pas au travers de cette paroi. Cette convention est un modèle de reconstruction tronquée, pas un angle de contact ni une correction de densité physique aux parois ; documenter les dépressions de densité qu'elle peut créer.

Le rayon s'arrête à l'entrée exacte de l'opaque. L'événement appartient au solide, avec milieu incident évalué juste avant dans l'intervalle ouvert. Aucune interface Fresnel eau/air n'est inventée à la découpe du solide ; si un zéro du champ et un hit solide coïncident dans la tolérance, le solide possède l'événement. Le test symétrique depuis l'autre côté vérifie l'absence de contribution traversante. Ne pas déclarer acquis les contacts avec tous les assets, murs mobiles ou objets sous-maille.

## 6. Oracles et scènes nécessaires

Deux validations indépendantes, à ne pas confondre :

1. **Construction du champ** : somme CPU double directe avec entrées f32 identiques ; comparaison des nœuds GPU lus, des valeurs de normalisation et de la visibilité solide. Cela détecte mauvais alive, mauvais buffer, indexation, masse et accumulation. Relever erreur absolue/relative, séparément de l'erreur de discrétisation.
2. **Intersection de la géométrie stockée** : l'oracle reçoit les nœuds f32 lus GPU. Il énumère les cellules coupées par les slabs en double, sans copier le DDA GPU ; reconstruit le polynôme par quatre évaluations indépendantes de l'interpolant, puis emploie un solveur CPU générique de racines polynomial/subdivision. Comparer ordre et nombre des traversées, milieux, t, normale et longueur. L'oracle ne réévalue pas le noyau continu pour prétendre que c'est la même géométrie.

Des fixtures de champ injecté séparent les défauts de traceur des défauts de reconstruction : plan affine analytique, trilinéaire avec deux/trois racines dans une cellule, tangence, départ exactement à zéro, arête, coin, direction parallèle et rayon partant de l'eau. Pour les cas non dégénérés, fixer avant exécution des seuils initiaux `|delta t| <= 1e-4 * max(1,pasMax)`, `dot(nGPU,nCPU) >= 0,999` et `|delta longueur| <= 5e-4 * max(1,pasMax)` ; si le conditionnement justifie un autre seuil, isoler le cas et expliquer la borne, sans relâchement global.

Scènes particulaires obligatoires :

| Scène | Preuve attendue |
| --- | --- |
| Réservoir compact, dessus/côté/dessous | Même champ et mêmes intersections monde, normale extérieure ; absence de dépendance aux paramètres caméra |
| Coque de particules entourant une poche d'air résolue | Rayon air→eau→air→eau→air ; rayon depuis la cavité ; longueur Beer exclut la poche |
| Deux amas séparés dont petite goutte résolue | Deux intervalles disjoints, espace vide conservé ; ne pas remplir jusqu'à une hauteur |
| Paroi opaque séparant deux amas | Premier hit solide, absorption incidente conservée ; aucune influence du noyau au travers de la boîte |
| Limites intentionnelles | Overflow, grille sans bord air, gradient nul et entrée invalide retournent un statut explicite |

Les dimensions des amas et des vides sont choisies avant le vert GPU pour dépasser plusieurs pas/supports ; confirmer par l'oracle qu'ils sont effectivement résolus au seuil déclaré. La géométrie des centres de particules n'est pas à elle seule une preuve que le champ garde une cavité.

Comparer aux chemins SSFR/HF courants sur **les mêmes positions figées**, même boîte, même caméra et exposition pour les images. Conserver les paramètres d'apparence propres à chaque modèle dans le rapport. Une silhouette différente n'est pas automatiquement une régression : le contrat géométrique est différent. Le constat minimal quantitatif est que les rayons de cavité/goutte produisent plusieurs intervalles dans le champ monde ; HF reste une hauteur, et une profondeur SSFR ne suffit pas pour attribuer seule ces milieux successifs. Une comparaison avec une HF synthétique « enveloppe supérieure » doit être nommée approximation, pas exécution du renderer HF produit.

Captures diagnostiques recommandées : normale monde, milieu/identité de frontière et longueur d'eau, plus coupe du champ montrant cavité/goutte. Enregistrer les images réelles des renderers SSFR/hybride si le harnais permet d'injecter ce snapshot sans mutation applicative. À défaut, séparer la preuve géométrique réalisée de la comparaison produit encore ouverte ; ne pas fabriquer cette dernière avec une projection CPU simplifiée.

## 7. Ressources et cycle AQ25

Implémentation autonome importable par le harnais, jamais importée par `main3d.ts` dans ce premier lot. Suggestion : module de paramètres/validation, WGSL construction/intersection, helper d'allocation et page/sonde de revue. Un changement de production exige une décision ultérieure après les preuves. Séparer l'interface `buildField(snapshot, domain, reconstructionParams)` de `queryRays(field, rays, solids)` ; le résultat de requête du §4 sera consommable par l'optique future. Prévoir un estimateur de ressources et une description du backend de construction (`denseGather` aujourd'hui) pour accueillir plus tard binning/listes compactes sans changer la géométrie ni les résultats de requête ; ne pas implémenter cette accélération dans R31-a.

Chaque buffer, readback et pipeline nouveau passe par `checkedRenderTargetAllocation3D`, y compris ceux de diagnostic. Construire les candidats localement, publier après les deux scopes résolus et après vérification d'abandon ; détruire tous les candidats à l'échec. Vérifier `maxBufferSize`, `maxStorageBufferBindingSize`, nombre de bindings et limites de dispatch réelles. Les 384/768 Mio existants sont des plafonds de cibles redimensionnables ; ils ne couvrent pas magiquement ces nouveaux buffers.

Fixer un plafond propre au module champ/requête avant création : **16 Mio de ressources explicites candidates et 32 Mio ancien+candidat**, somme des tailles réellement demandées. Le champ f32 vaut exactement 143 748 octets à 33³ et 1 098 500 à 65³. Compter aussi snapshot, alive, rayons, résultats, intervalles, uniforms, staging et éventuelles textures de diagnostic ; pas de tableau de triangles. Taille de pipeline/surcoût pilote inconnus, rapportés comme tels. Limiter le nombre de rayons par batch ; capturer les vues par batches si nécessaire, sans déborder le plafond.

L'instance Sim3D servant à produire le snapshot a des allocations fixes supplémentaires : les inventorier et rapporter leur pic séparément, ainsi que toute coexistence avec le module. Ne pas les faire passer pour incluses dans les 16 Mio. Préférer finir la production/readback puis détruire son device isolé avant de créer le module de requête ; absence de `destroy` général sur Sim3D ne dispense pas du nettoyage. Ce plafond ne constitue pas une borne mémoire globale de l'application ni du pilote.

Le harnais possède son device ou une réservation exclusive dédiée ; une seule campagne GPU active. À la fin, unmap/destroy et fermeture du contexte, y compris après erreur. CPU et GPU séquentiels, jobs via Portly, pas de p95, pas d'OOM matériel délibéré. Le serveur utilisateur et sa simulation restent intacts.

## 8. Critère de sortie et suite

R31-a est acquis lorsque la construction GPU réelle, les requêtes de milieux/intervalles et les cas complexes ci-dessus passent leurs oracles sur un adapter identifié, **avec le snapshot PBF réel requis au §2**, shader/snapshot hashés, ressources chiffrées, diagnostics et captures accessibles. La validité CPU seule ou une belle coupe ne suffit pas. Consigner séparément ce qui n'a pas été exécuté, notamment comparaison produit, autres GPU et temporalité.

Ensuite seulement : décider si le champ est suffisamment cohérent pour alimenter un chemin optique expérimental ; ajouter actualisation du snapshot PBF live et propriétaire commun de surface, puis étudier coût, accélération spatiale et maillage. Aucune promesse de FPS, de conservation exacte de volume, de support du spray sous-maille, de caustiques correctes ou de remplacement SSFR/HF n'est attachée au premier vert.

Réserve principale : le gather borné prouve une géométrie partagée, pas une reconstruction interactive rentable. Les contacts solides et l'isovaleur restent un modèle déclaré à évaluer. La grille peut fermer une poche ou supprimer une goutte : la comparaison 33³/65³ doit montrer cette limite, pas la masquer par une modification du seuil.
