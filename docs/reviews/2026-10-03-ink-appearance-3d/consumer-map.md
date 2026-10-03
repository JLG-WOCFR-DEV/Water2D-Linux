# M5 — carte des consommateurs optiques 3D

Origine : lecture seule du moteur après M4, le 3 octobre 2026, checkpoint `4a0beb1`. Cette carte conserve ce point de départ ; son état ci-dessous tient compte du socle M5-A/champ préparé ensuite. Aucune apparence d’encre 3D, qualification GPU M5, performance ou convergence n’est établie ici.

Références : [M4 final](../2026-10-03-passive-ink-3d/README.md), [contrat M4](../../contracts/passive-ink-m4-2026-10-03.md), [M2](../../contracts/ink-appearance-m2-2026-10-02.md), [R31-b isolé](../../contracts/optical-world-integration-r31b.md). La baseline documentaire M5 fournie par root constate 148 sources produit inchangées depuis M4 ; elle ne constitue pas une campagne M5.

## État après le socle A/champ, 3 octobre

`withInkRenderSource` et les identités de publication sont désormais implémentés dans Sim3D/M4. Le propriétaire optionnel `InkFieldGpu3D` reconstruit A/B à partir de la source canonique pleine CAP, avec index privé, recensement, sommation pairwise à 17 bins et diagnostic persistant. Son plan ne finance ni proxy/index de proxies, ni image, ni transport optique. Aucun consommateur final n'est branché ; le chemin produit par défaut ne crée aucun propriétaire/pipeline/passe M5.

La validation logicielle centralisée `tmp_f211f7c2` a terminé avec code 0 : lint/build et **1 154 tests / 154 fichiers**, dont les 16 tests software A/champ. Le rouge de build précédent est conservé ; seule la position d'une garde TypeScript a été corrigée. Ce résultat ne valide pas les valeurs A/B sur GPU. Première sonde field-only en préparation séparée, aucune campagne GPU M5 exécutée à cet état. Avec des solides, le noyau conserve explicitement `partial` et `visibilityCertified=false` : les prédicats f32 ne constituent pas encore un certificat de contacts.

Le prochain travail des descripteurs réels est détaillé dans [descriptor-next.md](descriptor-next.md). Les bornes et la radiométrie du contrat restent à satisfaire avant toute image M5.

## 1. Deux familles de consommateurs réellement distinctes

`src/fluidRenderer3d.ts` expose quatre kinds : `ssfr`, `hybrid`, `heightfield`, `billboard`. **SSFR et hybride utilisent le même Render3D et le même shader `src/shaders/3d/shade.ts`** ; hybride ajoute le guide heightfield et ses hits à la résolution de surface. Heightfield pur possède un autre shader dans `src/heightfieldRender3d.ts`. Billboard possède encore un autre consommateur. « Deux renderers » SSFR/hybride ne signifie donc pas que le heightfield pur est couvert.

Les bindings historiques de particules viennent de `smoothBuf ?? outBuf`, `gBuf`, `renderIndexBuf` et des dispatchs indirects. Ils décrivent la reconstruction/sélection visuelle, pas une source de concentration exhaustive. La sélection de surface s’active au-delà de 32 000 ; LOD et rayon de reconstruction peuvent changer indépendamment de la matière.

Le périmètre le plus direct est une variante M5 de Render3D, commune SSFR/hybride, avec champ monde exhaustif et raccord des gouttes. Heightfield pur exige un travail radiométrique supplémentaire décrit plus bas ; billboard doit être admis ou refusé explicitement. Une bascule automatique ou un réglage éteint pour rendre M5 admissible n’est pas un fallback.

## 2. Source M4 et frontière de publication

Sim3D possède les buffers autoritaires suivants :

| Source | Layout | Rôle |
|---|---|---|
| `pvBuf` | vec4f[CAP], 16 B/slot | position et w physiques |
| `velBuf` | vec4f[CAP], 16 B/slot | vitesse physique |
| `aliveBuf` | u32[CAP], 4 B/slot | masque final autoritaire |
| `statsBuf` | 16 mots u32 | vivant final `[0]`, survivants pré-naissance `[5]` |
| `ink.current` privé | 16 B/slot : id:u32, mat:u32, c:f32, réservé:u32 | attribut canonique publié |
| état M4 privé | 64 B | faute et identité GPU du matériel publié |

**`withInkRenderSource(lease, use)` est désormais implémentée**, en complément de `getMaterialSnapshot`, `validateMaterialState`, `materialState` et des opérations sous lease. Il ne faut ni exporter `.ink`, ni effectuer le snapshot 48CAP par frame, ni prendre `N/aliveN` hôte pour recenser les vivants. Un index `sidx` du tri physique n’est plus un index de la publication après compaction.

Ordre réel : injections → événement transport → physique/prédiction → gridReorderA → gather/certification matière → gridReorderB → copies physiques/matière → contraintes → aliveScan → gather/certification compactée → compactB/compactVelB → publication matière/bilan → anisotropie/renderPack/renderSelect. Le futur champ M5 doit être encodé **après cette publication finale**, puis consommé dans l’ordre de queue, sous la même réservation. Une injection en pause doit pouvoir reconstruire et rendre sans pas mécanique.

M4 dispose d’un `GpuExclusive3D` partagé optionnel ; main transmet une lease explicite à step, capture, croissance, regrid et opérations matière. `materialState` expose epoch, revision acceptée, submittedRevision, executedRevision, CAP, profil, résident et faute. Les trois révisions ne sont pas interchangeables. `materialSeconds` est le temps matière simulé, indépendant du temps visuel ENV ; le snapshot évalue son callback sous réservation. Le borrow fournit maintenant les jetons de publication physique, géométrique et du producteur de rendu, ainsi que la génération session/owner, epoch, révision matière soumise et CAP. La révision géométrique Sim ne couvre pas le guide heightfield, qui avance séparément ; son identité doit être ajoutée à celle de l’image/transport.

API actuelle du socle A :

```ts
withInkRenderSource<T>(lease: GpuLease3D,
  use: (source: Readonly<InkRenderSource3D>) => T): T
```

Le callback synchrone reçoit PV/alive/matière courants pleine CAP, counters/état GPU, profil, epoch/submittedRevision, ownerGeneration, temps simulé et domaine. Les révisions changent lors des publications physiques/seed, géométriques/regrid et des dérivés effectivement préparés, avec contrôle de cohérence avant/après callback. Le callback vérifie la lease/session, refuse un owner fermé/faute connue/candidat en cours et la réentrée des mutations/lectures sous la même lease avant leurs effets ; il n’applique aucune dose et ne fait pas de map. Aucun handle emprunté ne quitte ce callback ou n’apparaît dans l’API développement. La faute GPU est bindée au nouveau chemin pour neutraliser une publication invalide avant tout effet M5, sans map obligatoire par frame.

Le borrow fournit aussi un ensemble readonly smooth/G/index/indirect avec `ready` distinct. Un reset suivi d’un simple sync outBuf ne certifie pas les anciens smooth/G ; leur vraie préparation anisotrope reste nécessaire. Les paramètres du renderer/ENV/guide devront compléter cet ensemble pour le raccord des gouttes. Il demeure distinct de la source canonique de concentration. La source M4 ne doit pas exiger que le renderer consomme la sélection visuelle pour recenser la matière.

## 3. Carte des trajets SSFR/hybride

Les lignes ci-dessous décrivent les fonctions actuelles ; les noms de nouvelles fonctions sont des propositions.

| Producteur actuel | Segment/endpoints disponibles | Difficulté M5 |
|---|---|---|
| `resolveSurface`, `hfRayHit` | caméra → point surface résolu ; HF produit point/normal | profondeur écran filtrée et proxies ne certifient pas tous les intervalles monde |
| `immersedPathLength` commun | origine et hit sont arguments, mais résultat scalaire | clip AABB sous **plan plat** waterY, pas plusieurs poches ni gouttes ni masque solides complet |
| `sceneHitCol` | origine, direction et premier opaque `best` internes | renvoie une couleur après `waterRadianceLinear`, perd endpoint/statut à la sortie |
| `interiorHitCol` | alias scène, utilisé pour entrée et TIR | même perte d’identité du segment |
| `termRefractResolved` | direction réfractée/réfléchie, Snell/Fresnel/TIR | rayons secondaires historiques, offsets .05/.4 ; absence de continuation monde certifiée |
| `ssrScene` | réflexion écran avec borne ≤240 | couleur réfléchie sans endpoint/certificat complet du receiver |
| branche scène sans surface | caméra → opaque `hitP` | point disponible avant application Beer historique |
| `applyGlass` | intersections pane dans le shader | contribution vitre propre et transmission composite ; trajet M5 à définir ou refus explicite |

`hfRayHit` actuel recherche le premier changement de signe sur16 sous-intervalles puis8 raffinements : tangences et plusieurs traversées dans un sous-intervalle ne sont pas certifiées. Un consommateur M5 ne doit pas rebaptiser ce résultat certificat monde complet.

`waterMedium3d.ts` fait un seul intervalle AABB borné par waterY, puis `waterRadianceLinear`: atténuation spectrale historique et terme diffus ajouté. Cette eau historique doit rester identique lorsque l’intégrale d’encre est nulle. Le profil `absorptionPerUnitAtReference` de M4 est une autre grandeur que `S.sigma`, `wBeer`, `wThick` ou le temps ENV.

Le Beer principal `termBeer` combine épaisseur avant/arrière et accumulation écran avec facteurs artistiques (.18, logarithme, poids). Les extrêmes avant/arrière peuvent réunir des poches séparées par de l’air. **Épaisseur écran × concentration au hit n’est pas une intégrale volumique M5.**

Dans `sceneHitCol`, bodies, rocks, fond/parois du bac et asset BVH sont comparés ; `best` donne le premier opaque. C’est le point d’insertion minimal pour intégrer le champ sur le trajet secondaire réellement choisi avant retour. Le cas sans opaque garde `best=1e7` et une couleur background : il doit obtenir une terminaison explicite au domaine/aux intervalles monde, sans prétendre que 1e7 est un receiver physique. Même besoin pour les contributions SSR qui n’offrent qu’une couleur.

La composition principale n’a pas la partition La/Ld simple de M2 : refraction + Beer + couleur absorb + through near-opaque + HDR artistique, Fresnel/SSR, specular global/local, crest, mousse, ombres/contact. `simpleSheet` remplace cette composition par un autre mélange réfraction/réflexion. Ensuite le trajet caméra est appliqué une seule fois à la couleur résultante, avant les ajouts volume/sunshafts/lampshafts/motes ; enfin glass, puis `filmicOut`. Pour M5, définir par lobe : transmission secondaire absorbée sur son segment, réflexion hors eau inchangée, réflexion/TIR sous eau absorbée sur son propre trajet, puis trajet caméra commun une seule fois. Le contrat doit fixer le traitement des radiances ajoutées/scattering/artistic volume, pas multiplier aveuglément tout le L0 final.

Snell, normales, couverture et hits du producteur peuvent rester inchangés. Les intervalles supplémentaires du champ G utilisés pour l’absorption **ne créent alors pas de nouvelles interfaces Snell**. Cette approximation doit être déclarée ; un endpoint manquant ou une continuation non résolue ne devient pas une transmission complète.

Render3D écrit le shade déjà `filmicOut` dans `viewScene`, puis whitewater, bloom et temporalResolve vers swapchain/hors écran. Malgré le format intermédiaire flottant, la couleur finale du shade est déjà tonemappée/gamma. Le M5 linéaire doit donc intervenir dans shade **avant filmicOut**, et jamais dans le post composite. Whitewater se superpose après et demande un périmètre distinct. L’historique temporel actuel ne connaît ni révision matière ni owner M5 ; son invalidation et la preuve de neutralité c=0 doivent être coordonnées.

## 4. Gouttes, panache et raccord géométrique

Le candidat de contrat G utilise h=28, lattice repos S=16, Δ=8, A=Σk·c/Z, B=Σk/Z, Biso=.5 et Bsupport=1e−4. Interpoler A/B séparément avant division et préserver exactement les champs constants (le rouge M2 au seuil interdit de réintroduire une somme instable). Le masque liquide dépend de B/proxies, jamais de c.

Le normalisateur centré du noyau positif est environ 3.336. Une seule particule atteint donc B≈.30 **au maximum**, en dessous de .5 ; aucune augmentation de résolution ne répare ce fait. Abaisser arbitrairement Biso déplace le bulk et ne raccorde pas la géométrie réellement affichée.

Le raccord proposé est l’union des intervalles G avec les intervalles des gouttes/airborne réellement produites, indépendante de c. Le producteur anisotrope `ssfrPass.ts` calcule : centre `wallAdheredCenter(smooth[id], recR)`, matrice effective G·28/recR, `recR=max(ptR*lodScale(weight)*isolatedDropScale(n),1)`, intersection quadratique et clip du bac/extension du robinet. Le rayon isolé vaut .42 du rayon reconstruit, avec transition par nombre de voisins ; c n’intervient pas. Le back shader fournit le far ellipsoïdal, pas une liste de poches.

Le shade actuel reçoit profondeur/isolation/owner ; **aucun ID** du porteur ne lui est transmis. Ajouter une provenance exploitable ou un index privé exhaustif des bounds de proxies est nécessaire. Un seul ellipsoïde avant/arrière ne suffit pas pour une chaîne de gouttes ou un rayon secondaire différent. Le hash canonique h28 n’est pas automatiquement cet index : centre déplacé, rayon ptR autorisé jusqu’à80, anisotropie, LOD et adhérence changent les bounds. L’index doit couvrir leurs vrais extents, avec toute ressource et croissance comptées. La concentration reste calculée à partir des PV/M4 canoniques exhaustifs ; une zone de proxy sans support A/B doit être non résolue explicitement, pas teinte nearest-ID ou c(surface).

Les mêmes raccords sont nécessaires au hybride pour les airborne conservés à côté du guide. Les gates de couverture utile envisagés par Astra (≥99% des composants liquides/poids radiométriques et ≥99.9% du panache) doivent mesurer les sorties qualifiées et leurs poids, et non seulement le nombre de pixels auxquels le legacy fallback cache un manque. Un profil G bulk seul est une étape incomplète pour un panache émis.

## 5. Heightfield pur : obstacle spécifique

`HeightfieldRenderer3D.frame` produit une prépasse scène (sky/tap/bottom/body), puis la nappe et les parois. La prépasse transmet déjà `heightfieldWaterRadiance` et `envFilmic` dans `sceneColorTexture`. Au-dessus de la nappe, `fsWater` échantillonne cette texture avec une distorsion écran ; il mélange `refraction` déjà gamma avec `envFilmic(reflection)` et des speculars. Le sample ne donne pas le point receiver réfracté réel. Les shaders bottom/body/tap utilisent chacun un chord caméra plan avant leur tonemapping.

Une multiplication Beer après ce sample est une absorption après gamma. Une variante correcte nécessite receiver/radiance linéaire + endpoints/provenance du trajet réellement produit (ou un ray receiver explicite), composition linéaire puis gamma en dernier ; elle doit conserver une branche legacy entière exactement lorsque c=0. Le shader sous eau possède une direction Snell/TIR et des distances internes plus exploitables, mais ne clôt pas la branche au-dessus. Le heightfield pur n’affiche pas les gouttes physiques en tant que géométrie de nappe : aucune promesse de panache airborne sans consommateur additionnel. Le profil doit le refuser effectivement tant que ces deux problèmes restent ouverts.

## 6. Bindings, tailles et ownership proposés

Shade Render3D : **5 storage fragment** dans groupe0 (bodies, rocks, lamps, solids, waveState) + **2** dans groupe1 sceneAsset (BVH nodes/triangles) = **7**. Heightfield pur : 4+2=6. Une limite demandée de8 n’autorise que **1 nouveau storage** sur SSFR/hybride. Proposition : AB en texture3D `rg32float` avec `textureLoad` et trilinear explicite, paramètres uniformes, diagnostic atomique storage unique. Solides existants doivent être réutilisés lorsqu’ils ont la sémantique exacte requise ; sinon texture/format packé ou limite device supérieure explicitement admise, jamais un layout silencieusement hors limite. Le pipeline compute de reconstruction possède son propre compte de bindings, à vérifier indépendamment.

Owner optionnel session/renderer `InkField3D` : index privé fullCAP, AB, paramètres, diagnostics, éventuellement index/proxies et caches de trajets. Aucun owner, buffer, passe ni shader variante compilé par défaut. Les pipelines variantes et bindgroups sont préparés sous scopes AQ25 avant publication ; le legacy entier reste disponible. La matière M4 conserve ses plafonds8/16Mio ; le commun M4+M5 envisagé par Astra est32/64Mio, indépendant des384/768Mio des cibles renderer.

Plan **courant du champ seul**, issu des formules de `inkFieldResourcePlan3D`, sans solide et avec alignement uniforme U=256 B :

- Nœuds par axe : `(hi−lo)/8+1`, bornes alignées sur 8 ; V est leur produit.
- Cellules par axe : `floor((hi−lo)/28)+1` ; H est leur produit. L'index direct n'est pas une capacité locale de voisins.
- AB = 8V B ; heads = 4H B ; links = 4CAP B. Package = 256+4H+4CAP+32Ns B, uniforme U et stage diagnostic résident 64 B.
- Résident champ = `8V+4H+4CAP+32Ns+320+U`. Chaque vivant doit vérifier `p−h>=lo` et `p+h<=hi`, sinon diagnostic unsupported ; un centre seul dans le domaine ne suffit pas.

| Exemple domaine monde déclaré | Nœuds / V | H / heads | AB | links | Résident champ | M4 + champ résident |
|---|---:|---:|---:|---:|---:|---:|
| Nominal CAP12 000, min(−248,−32,−248), max(248,424,248) | 63×58×63 / 230 202 | 5 508 / 22 032 B | 1 841 616 B | 48 000 B | 1 912 224 B | 2 580 576 B |
| Scale2,2 CAP36 096, min(−512,−32,−512), max(512,792,512) | 129×104×129 / 1 730 664 | 41 070 / 164 280 B | 13 845 312 B | 144 384 B | 14 154 552 B | 16 081 912 B |

M4 vaut respectivement 668 352 B et 1 927 360 B dans cette table. Ce sont des calculs de plans, sans mesure d'allocation ni qualification du champ. Le stage temporaire de lecture AB, pitch `alignUp(8nx,256)×ny×nz`, ajoute respectivement 1 870 848 B ou 17 172 480 B au simultané ; aucun readField/map n'est requis par frame.

Le vrai robinet suit `emitCenter3.y=boxMax.y+7×scale+83.64` : naissance nominale à390,64, naissance scale2,2 à759,04. `inkDomainForSource3D` enveloppe bac, sortie et h puis aligne les deux bornes. Les anciens exemples63×57×63 et129×103×129 omettaient le nœud imposé par l'origine y alignée à−32 ; ils sont remplacés par les valeurs ci-dessus. Une source `pour` peut imposer une autre extension déclarée/refusée, sans changer sa commande physique. Les coordonnées admises par le plan sont explicitement bornées à±2²⁰ afin de préserver Δ8 en f32 ; les solides sont canonisés f32 avant upload et les formes aplaties sont refusées.

Ces exemples couvrent le domaine nominal et le scale maximal exposé sous leurs hypothèses, **pas un monde illimité**. Tout vivant hors domaine déclaré est un refus de support explicite ; un rayon air hors champ n’est pas forcément un refus global. La taille augmente avec le monde, pas avec zoom/DPR. CAP100k est une borne API/ledger M4 ; sa qualification matérielle reste limitée aux populations600/12k et à la croissanceCAP36096 avec >32768 vivants. Ne pas étendre ces preuves à M5 ou100k.

Ajouter au ledger réel : tous les owners retirés, ancien/candidat, buffers proxy/index, readbacks diagnostic/query, snapshot M4 maximal48CAP+32832, staging PNG alignUp(4w,256)×h et tout cache optical screen. Les copies hôte sont séparées. Désactiver M5 n’annule pas les octets encore retenus par une map/lease. Aucun cache écran de trajets n’est implicitement financé par le renderer ; le préfixe vertical M2 ne généralise pas aux rayons Snell/TIR arbitraires. Un trace par fragment coûte potentiellement beaucoup : aucun gain FPS n’est revendiqué.

## 7. Transactions, temps, capture et état

Le point main minimal est après physique/M4/guide, juste avant `ren.frame`, sous `activeFrameLease`. Le champ se reconstruit sur publication matière/physique/géométrie pertinente, pas sur simple mouvement caméra ; les queries/proxies view-dependent ont un autre jeton. Le guide HF avance dans un callback séparé après les ticks physiques : cette géométrie a une identité propre. En pause, ENV peut être figé tandis qu’une injection change c ; ne pas utiliser ENV.time comme clef de cache matière.

Croissance/regrid/switch : préparer les ressources M5 et leurs groupes dans la transaction existante avant le commit conjoint Sim/M4/renderer. Les copies fulloldCAP et les dérivés actuellement préservés en pause ne doivent pas être remplacés par un champ/candidate nul après adoption. Échec garde l’ancien rendu complet si ses dimensions/identités correspondent encore ; sinon rendu legacy entier avec cause visible. Aucun ancien cache utilisable sur une nouvelle largeur/domaine.

État proposé : requested/effective/pending + reason et identité owner/epoch/fieldRevision. Une nouvelle publication est pending, pas active avant validation identifiée. Défauts support/unresolved connus persistent pour l’owner ; un diagnostic ancien positif ne réarme pas le nouveau frame. Les diagnostics GPU globaux M4/M5 doivent bloquer **toutes** les branches optiques M5, y compris les shortcuts opaques/diagnostic. Une faute fragment tardive exige un second rendu legacy complet avant livraison capture/API.

Capture actuelle M4 valide64B puis dessine et copie la swapchain sans await intermédiaire. M5 peut avoir besoin d’un settle après son premier rendu : il faut alors acquérir une texture fraîche et redessiner le composite final identifié, puis shade/copy dans la même pile JS/encoder sous lease. Ne pas garder une ancienne swapchain après await, ni ajouter une texture RGBA permanente hors ledger. Révisions, génération, dimensions, pipeline/bindgroups et status doivent être revalidés après map ; reset/disable/grow/mode/device loss invalident l’ancienne livraison avant toute nouvelle lecture de source fermée.

Neutralité : branche exacte legacy quand toute intégrale d’encre est nulle, même σ/c nuls, mêmes reflets/spec/mousse/couverture/hits. Le calcul de G ne dépend jamais de c. Tester avant gamma et pixels natifs avec historique temporel identifié ; réinitialiser l’histoire pour tous les cas peut lui-même casser une comparaison c=0 si les références ne sont pas identiques.

## 8. Limites de réemploi R31 et répartition du prochain diff

R31 est un prototype isolé :512 porteurs/batch,256 rayons/batch,33³/65³, upload/snapshot et lecture champ côté hôte ; transport asynchrone, pas une fonction fragment native. Les certificats de racines/continuations et budgets sont une référence de méthode. Ils ne prouvent ni fullCAP12k/36096, ni concentration AB, ni performances, ni intégration aux lobes historiques. Ne pas importer son owner/readback par frame ou reprendre ses caps cachées.

Diff suivant le socle A/champ déjà implémenté : descripteurs/index privés de proxies puis transport M5 ; compléter le borrow readonly M4 et ses identités avec les paramètres du producteur et le guide ; variante shader SSFR/hybride avec intégrales aux points radiométriques identifiés, sans shader mécanique modifié ; transactions et diagnostic/fallback dans Render3D/fluidRenderer3d ; orchestration/budget/capture/API développement dans main3d/globals. Root conserve ce dernier périmètre ; Sol implémente modules/moteur convenus ; Astra fixe profils, radiométrie, refus et gates ; oracle indépendant reste hors code produit.

Points restant à satisfaire avant intégration de l’apparence : définition exacte raccord gouttes/union et index, radiances source/scattering/SSR/glass admises, continuation sans receiver, quadrature trilinear ratio et budgets/doublement, statuts par composante/poids agrégés, degré de support des corps/assets/solides, et admission effective du heightfield pur/billboard. Aucun de ces points n’est rendu vert par cette carte.
