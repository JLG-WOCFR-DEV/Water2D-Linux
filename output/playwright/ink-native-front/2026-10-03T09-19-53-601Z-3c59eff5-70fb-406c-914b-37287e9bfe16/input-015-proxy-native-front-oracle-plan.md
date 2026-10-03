# Oracle indépendant du point front natif observé — préparation

3 octobre 2026. Nouveau sous-lot M5-P/S, profil `native-observed-front-point-v1`. Ce plan n'exécute aucun produit, test ou navigateur. Le contrat est GEL ; les APIs et mires définitives attendent le GEL du producteur. Aucun ancien oracle, seuil, test ou résultat n'est modifié. Le noyau reste h28, S16, Δ8, Z=392235/117649 ; le support reste f32(1e−4) inclusif.

Le nouveau producteur expose le hit f32 réellement écrit par son fragment front gagnant dans un MRT entier. La preuve porte sur ce **nouveau pipeline opt-in**. Elle n'identifie pas un winner legacy et n'utilise ni t half, ni direction reconstruite, ni normalize, ni le point F diagnostique historique. Back MAX, segments, couverture 99 %/99,9 %, G et O restent ouverts.

## Entrées et frontière d'observation

L'oracle futur `proxy-native-front-oracle.mjs` sera browser-compatible, sans import de `src`, sans exécution à l'import et sans commande GPU. Le nouveau `run-cpu-native-front-oracle.mjs` appellera explicitement son self-report ; le parent seul l'exécutera sous Portly. La réutilisation des références indépendantes acquises de champ/descripteurs gardera leurs SHA et leur attribution ; aucun objet F synthétique ne sera fabriqué pour appeler `auditBoundarySupport`.

Le manifeste de pixels est scellé avant les sorties natives et A/B. Il vient des entrées géométriques full CAP, des paramètres réellement préparés et de la projection indépendante. Q≤8 est la limite contractuelle de cette tranche. La règle fixe huit quotas first/middle/last/reachMax/isolationMin/isolationMax/yMin/yMax, tie pi, puis dédup pi et pixel sans remplissage ; aucun remplacement après absence ou lecture B. Les dimensions fw/fh du packet réel sont l'autorité. Un pixel hors viewport reste dans le dénominateur comme non observable, sans clamp.

declaration.queries conserve tout le dénominateur ; declaration.captureQueries contient uniquement les pixels admissibles dans le même ordre, avant sorties. decode valide leur bijection avec result.queries et conserve les autres statuts non observés sans copie hors cible ni remplissage. Si captureQueries est vide, aucun owner ne crée artificiellement un pixel.

Une observation possède les données suivantes, avec copies owned de leurs bits :

- `queries`: ordre et pixels entiers uniques, phase front, profil et déclaration indépendante des outputs ;
- `tagWords`: quatre u32 par pixel, bitcast(hit.x/y/z), puis pi16 dans les bits hauts et slot16 dans les bits bas ;
- `target0HalfWords`: deux u32 packing quatre u16 issus de la copie native RGBA16F du même pixel et de la même passe ; l'alpha décide l'admission, jamais le tag nul ;
- `publication`: profil, source identity8, packet serial, identité renderer/options/caméra/guide, génération d'allocation du tag, formats, dimensions, sampleCount, pipeline/BG/attachments/depth effectivement utilisés et leurs plages ;
- `draw`, `index`, `descriptors`, `source`: draw réel et buffers de la même frontière, descripteurs exhaustifs indépendamment comparés, PV/alive/matière canoniques full CAP ;
- `fieldIdentity`: source identity8, fieldRevision et grille/domaine Δ8 exacts, arrêtés avant sorties ;
- `authority`: résultats des gardes autoritaires avant encode, après attente, avant getMappedRange et livraison. L'oracle pur contrôle les tokens archivés ; il ne remplace pas la garde runtime.

Les raw uint conservent -0 et les valeurs bitcast ; les tableaux JSON ne sont qu'une vue lisible. Les uniforms Sph64/ENV128/R128 restent les copies hôte bit exactes des uploads réels, sans prétendre un readback GPU. Le code WGSL effectivement compilé et la restauration byte-exacte des corps historiques sont archivés avant assertions.

## API pure proposée

| Fonction | Entrée et résultat |
| --- | --- |
| `declareNativeFrontQueries(inputs, policy)` | Entrées géométriques seulement ; retourne manifeste Q fixé, ordre/pixels/projection, non observables et absence de sélection B/c. |
| `decodeNativeFrontTags({queries, tagWords, target0HalfWords})` | Décode les quatre mots et alpha ; garde `hitBits` originaux, packed word, pi/slot et admission. Aucune décision de support. |
| `auditNativeFrontPixels({declaration, observation, source, descriptors, draw})` | Vérifie identité/pixel/phase/format/pipeline/pass et relation tag→pi→code→slot→alive. Retourne chaque query, refus/non-hit/point courant et compteurs ; un cas vide ne qualifie rien. |
| `declareNativeFrontNodes({pixels, fieldPlan, sourceIdentity, fieldRevision})` | Tous les points admis et qualifiés, dans l'ordre déclaré ; huit coins géométriques x-fastest, dédup partagé≤512 et offsets256. Aucun A/B fourni. |
| `auditNativeFrontSupport({selection, pixels, nodeWords, source, fieldIdentity})` | Vérifie census exact de TOUS les points, identité/grille/coins et champ ; modèle math fullalive séparé de l'interpolation exacte des texels f32 stockés. |
| `nativeFrontOracleSelfReport()` | Mires pures explicitement appelées, nombre arrêté et annoncé avant exécution ; `productExecuted:false`, `nativeCoverageQualified:false`, `G:false`, `O:false`. |

Ces signatures sont coordonnées avec root/Sol ; le module utilise decode({declaration,result}) et audit({declaration,result,source,expected,params,draw,index}). draw est le Uint32Array réel [6,n,0,firstInstance]. Publication.packet.identity contient source identity8 imbriquée et dimensions séparées. Aucun nom d'API produit instable n'est supposé dans ce document.

## Packing, admission et provenance

La capacité est entière, positive et ≤65536. Pi/slot sont ≤65535. Le décodeur utilise division entière/modulo ou masques u32 explicites, sans décalage signé de pi. Pi=65535/slot=65535 doit conserver 0xffffffff. Pi0/slot0 et hit `[+0,+0,+0]` sont valides si target0 est admis ; le tag zéro n'est donc pas un sentinel no-hit.

Alpha target0=half(1) signifie une sortie front admise, alpha=half(0) le clear non couvert dans cette passe. Une autre alpha, valeur non finie ou format croisé est invalid-observation. La présence de tags anciens sous alpha0 n'en fait jamais un point courant ; elle doit être publiée séparément comme incohérence de clear/génération si les règles du producteur la rendent impossible. Aucun point non fini, dont le sentinel qNaN de faute du producteur, n'est substitué par zéro ou eau claire.

Le pi est confronté au range réel `[firstInstance, firstInstance+instanceCount)`, au census/draw lu et au record de même pi. Pour index selection, le code brut lu à pi fournit slot=`code & 0x3fffffff` ; en stride direct, le code est calculé indépendamment depuis pi et stride. Les bits surface/weight ne deviennent pas des bits de slot. Chaque relation est vérifiée indépendamment du tag et recoupée au descripteur. Alive[slot] vaut exactement1 dans la source full CAP ; host N ne borne jamais cette lecture.

L'association MRT couleur/tag vient du même fragment après depth LESS/write du nouveau pipeline. L'oracle ne réélit pas le winner par proximité/t minimum. Une profondeur quantifiée ou une égalité RGBA16F n'établit aucune identité du pipeline legacy. Les gardes et l'archive de pipeline/pass constituent la provenance d'exécution ; les mires pures testent les relations de données sans se présenter comme une exécution du raster.

## Huit coins et deux modèles de support

La sélection prend TOUS les pixels admis/provenance courante, sans filtre de B/A/c/owner. Une copie de la sélection qui omet un point, réordonne son pixel ou change pi/slot/hitBits doit être refusée par le census `pixels` fourni à l'audit. Le dernier nœud inclusif du domaine se rattache à la dernière cellule ; le point hors domaine est non acquis, jamais clampé.

La sélection est figée avant lecture des texels : cellule Δ8, huit coins x-fastest, dédup dans un cache commun≤512. La réserve sparse maximale est131072 B. Exhaustion et nœud absent gardent tous les points dans le dénominateur comme unresolved ; aucun cache recréé ou point éliminé. Les sources full CAP et toutes les concentrations vivantes participent aux références nodales, sans quota40/64/128 ni borne N.

L'audit compare A/B nodaux à la référence f64 indépendante avec la tolérance de champ acquise, inchangée `2e−5*max(1,abs(ref))`. La concentration vient de l'interpolation A et B avant division ; une moyenne des ratios nodaux est un contrôle rouge. La référence mathématique h28 rationnelle/outward et sa visibilité ont leur attribution propre. L'interpolation des huit f32 GPU lus est une reconstruction mathématique exacte des texels stockés : arithmetic dyadique BigInt, point f32 et Δ8, seuil f32 inclusif. Elle ne certifie pas un futur shader de trilinear f32.

Un `missing-confirmed-observed-front-point` demande les huit nœuds comparés et upper(Bmath)<threshold ET BstoredExact<threshold. Une divergence des statuts malgré comparaison nodale tolérée reste unresolved-model-disagreement, sans hausse de h. Un support positif au point ne certifie aucun segment, enceinte, rayon ancestral ou couverture raster. `solids=[]` garde l'attribution modèle sans occultation ; la scène réelle n'en devient pas certifiée.

## Admission mémoire et limites : références primaires

Le calcul WebGPU aligne le total courant sur l'alignement de composante de chaque format, puis ajoute son coût. RGBA16F coût8/align2, RGBA32UINT coût16/align4 : ordre target0 puis tag donne0→8→24 B effectifs/sample, sans padding final à32. Il faut vérifier la limite du **device accordé**, pas celle de l'adapter, ainsi que≥2 attachments, formats/usages, sampleCount1 et dimensions. Aucune demande40 ni recréation de device n'est incluse. [Algorithme WebGPU](https://gpuweb.github.io/gpuweb/#abstract-opdef-calculating-color-attachment-bytes-per-sample), [formats](https://gpuweb.github.io/gpuweb/#plain-color-formats), [source officielle consultée](https://raw.githubusercontent.com/gpuweb/gpuweb/main/spec/index.bs).

Le tag ajoute16P B réels. Le plan producteur et le caller comptent séparément copies natives/legacy, allocations retirées, stages tags/target0 (offset256), stage sparse AB131072 B, snapshots/sourcecopies et owners M4/proxy/champ coexistants. Ils préflightent le pic AVANT première allocation/queue.write/encode/map, nettoient tout candidat partiel et revalident sous la même lease. Une qualification OFF exige zéro allocation/pipeline/passe propre, bindings et legacy intacts ; cette propriété est comportementale et se vérifie sur le vrai produit, pas par l'oracle de bits.

## Mires nouvelles à figer avant résultats

40 mires pures déclarées dans nativeFrontOracleSelfReport, non exécutées ; le parent doit préenregistrer --expected-cases=40 avant tout job. Aucune assertion n'est ajustée sur outputs.

- Packing exact0,32768,65535 et0xffffffff ; -0/subnormal finite conservés par bits ; NaN/Inf refusés ; CAP65536 admis et65537 refusé avant effets.
- Alpha0 avec tag ancien, alpha1 avec tag tout-zéro valide, alpha inconnue, target0 identique half avec deux points différents : aucun winner legacy inféré.
- Pixel/phase/order/publication/génération/source identity8 croisés, source stale avant map et avant livraison ; pi hors draw, mauvais firstInstance, slot différent du code/index/stride, slot mort ou vivant au-delà N/32768.
- TOUS points→huit coins, node permuté, doublon/incomplet, omission de point après sélection, limite domaine exacte/outside, budget511/512/513 sans remise à zéro.
- Constant B juste below/equal/above seuil f32 avec inclusion exacte ; ratio interpolé contre moyenne ratios ; champ clair A0 et coloré ; Bmath vs Bstored status distinct ; tail fullalive/permutation non tronqués.
- Refus limites24 vs23 B/sample, deux attachments manquants, format/blend/depth/sampleCount croisés et stade insuffisant ; les purs plans ne prétendent pas mesurer le driver.

Les contrôles runtime complémentaires restent au harnais/root : vrai renderer frame/draw, target0 full image native/legacy bit exact sur états acquis c0, actual pipeline/code, scopes candidates, budget avant effets, reset/rebind/resize/abort/close/loss avec vrai map retenu et aucun range/succès après invalidation. Chaque échec archive intentions, bruts et état disponible avant assertion. Aucun ancien lot n'est rejoué pour cette nouvelle question.
