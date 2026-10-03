# M5-P — acquisition diagnostique R/F, préparation du 3 octobre

Exécution désormais acquise dans sa portée bornée : `tmp_84c4fa2d`, code0, sources figées et zéro erreur GPU/page ; quatre sessions600/12k×SSFR/hybride,384 queries et182 F admises/provenance/loi comparées, dix discards concordants,192 comparaisons natives/rejeu sans différence. Support mathématique f64 positif sur ces182 points, sans support GPU/natif ni catégories de frontières qualifiées. [Consolidation](proxy-fragments-evidence.json), [état complet](README.md), [revue](proxy-fragments-review.md). Texte préparatoire exact conservé en `.history-1` ; les formulations préparatoires ci-dessous décrivent cette recette. Refus de nom d'archive conservé : seul libellé R-F→r-f changé, aucun programme/tolérance.

Cette tranche ajoute uniquement `browser-proxy-fragments.mjs` et utilise le nouvel oracle indépendant `proxy-raster-oracle.mjs`. Les sources produit, tests, shaders physiques, lois SSFR/hybride, helpers des campagnes acquises et preuves champ sont figés au checkpoint `29a1cc196aedc94380c71186481beff8897682f2`. Aucune exécution de ce protocole n’a été réalisée lors de sa préparation. Le parent assure seul les vérifications logicielles et les campagnes GPU séquentielles sous Portly.

## API et frontière

Le module exporte `proxyFragmentCases(): {name,run(device)}[]`, `runProxyFragments()`, `PROXY_FRAGMENT_RECORD_WORDS = 80`, `PROXY_NATIVE_LOAD_WGSL` et `PROXY_FRAGMENT_F32_WGSL`. Les quatre nouveaux cas sont 600/12 000 vrais vivants × SSFR/hybride, CAP réelle 12 000. `runProxyFragments` emploie l’enveloppe matérielle commune `withFreshProxyDevice` ; le dispatcher principal n’est pas modifié dans cette tranche.

Chaque cas prépare les vrais Sim3D/M4, leurs trois pas initiaux et le vrai renderer via les helpers acquis, puis une injection M4 réelle. Une nouvelle observation du producteur fournit les sources pleine CAP, le DRAW GPU, G, positions affichées, guide et copies hôte des uploads Sph64/ENV128/R128. Cette observation est la frontière d’entrée de R/F ; elle ne rejoue pas les anciens lots nominal, sélection, lifecycle, M4 ou champ. Aucun état attendu optique ou support n’est injecté.

Le packet retenu doit rester courant sous la même réservation commune. Avant allocation, après les scopes, avant soumission et après la map native, le harnais vérifie la source autoritaire, le packet, les références des vrais pipelines/BG et des textures natives. L’encodage R/F synchrone s’effectue dans un nouvel emprunt Sim. Aucun uniform du renderer, buffer source ou guide n’est écrit par ces diagnostics.

## Déclaration indépendante

`declareRasterQueries` reçoit uniquement les entrées figées et les descripteurs de référence reconstruits indépendamment, avec **fw/fh explicites**, pas bw/bh. Il fixe avant toute lecture des pixels :

- 24 pixels lattice 6×4, chacun front/back : 48 requêtes globales ;
- au plus 24 couples instance/pixel, issus de six instances déterministes et de quatre offsets caméra fixes, chacun front/back : au plus 48 requêtes isolées.

Les minima d’utilité, fixés avant les pixels, sont **au moins une F isolée unique acceptée **et comparée verte par l’oracle**, et une R isolée admise pour chacune des phases front/back**, par observation. Les compteurs accepted raw, accepted comparés verts et F non résolues sont publiés séparément. Un scope vide, entièrement non résolu ou ne respectant pas ces minima est refusé/non acquis, même si toutes ses comparaisons disponibles sont vacuement vraies. La limite totale est **96 requêtes** par observation. Les pixels hors viewport restent déclarés avec un résultat absent. Les instances, directions et pixels ne sont pas choisis après les résultats GPU ou B. Le support utilise un cache commun de **512 nœuds maximum**, chaque nœud visitant tous les porteurs vivants de la CAP source. Un épuisement demeure `unresolved-budget` ; aucune réduction silencieuse des voisins ou extension h28 n’est admise.

## R : passes et valeurs natives

R-native lit les vraies `fieldRaw`/`fieldBack` de la publication, avant les filtres. Leurs usages historiques n’ayant pas COPY_SRC, le bridge readonly emploie `textureLoad`, archive les quatre f32 retournés et `pack2x16float` des deux couples. Ce sont des **finite native half values re-encoded from textureLoad**, **pas les octets bruts de la texture**. Les payloads NaN, le comportement FTZ et la conservation de −0 ne sont pas garantis par cette provenance. Pour une distance admise non finie, négative ou subnormale/zero, le record marque `storageAmbiguous` et le support natif demeure non résolu.

R-replay redessine le DRAW complet réel sur deux cibles privées, avec les **objets** `packet.frontPipeline`/`backPipeline` et `bgSph` effectif. Il conserve rgba16float, clear zéro, depth24plus LESS/write=true pour le front et le MAX couleur/alpha historique pour le back. Il ne crée aucun shader de géométrie alternatif. Cette tranche R vérifie directement le **rejeu aux pixels prédéclarés** : admission et égalité sans marge des quatre valeurs half finies réencodées après textureLoad sur les 48 queries globales. Toute différence finie/admission est rouge. Les valeurs f32 textureLoad sont inspectées avant les packs : nonfinis et valeurs subnormales f32/half susceptibles de FTZ sont non résolues, même si le pack les a changées en zéro. Les nonfinis et half subnormaux/FTZ sont non résolus ; deux zeros de signes réencodés différents sont non résolus, et deux zeros réencodés égaux ne certifient jamais leur signe natif original. `replaySampleValidated=true` exige au moins un pixel global natif admis comparé **par phase**, minimum fixé avant outputs ; sinon ce sous-scope demeure non acquis avec son explication, sans ajouter de pixels. Cette gate ne qualifie ni fidélité générale des lois, winner, rayons, support ou couverture natifs. Cette répétition diagnostique n’identifie pas le gagnant de la texture native ; l’égalité des seules valeurs half réencodées n’est jamais un oracle du winner.

R-isolation dessine `draw(6,1,0,pi)` avec ces mêmes pipelines et bindings. Une passe par instance/phase couvre ses requêtes prédéclarées ; les cibles sont effacées entre instances. Les résultats sont explicitement `native-isolated`, jamais une couverture de l’image globale.

## F : fragments f32 distincts

F est une **compilation diagnostique distincte** de `ellipsoidProgram` entier. Six ancres uniques ajoutent seulement : un varying flat `instanceIndex`, son initialisation VS, un hook à l’entrée de fs/fsBack et un hook après leurs opérations acceptées. La suppression exacte de ces ajouts doit reconstituer la chaîne historique entière, byte pour byte. Les corps VS, fs et fsBack historiques, les ancres, le programme F attendu et la chaîne réellement envoyée à `createShaderModule` sont archivés/hachés.

F conserve les mêmes uniforms, buffers/plages et BG0, les vraies équations VS, les quadratic roots, le clip réservoir/lèvre et le seuil 1.08, le propriétaire et les opérations f32 du producteur. Il dessine une seule instance prédéclarée par pi/phase, multisample 1. Son front utilise depth24plus ALWAYS/write=false pour observer le corps sans sélectionner un winner de profondeur ; son back conserve la sortie rgba16float/MAX. Ces choix sont consignés et ne sont pas présentés comme la passe front native.

Le hook d’entrée compte les invocations et enregistre un tuple interpolé **avant** les discards historiques. Le hook de sortie compte les acceptations et enregistre séparément le tuple accepté. Un discard n’expose aucune catégorie GPU inventée : l’oracle compare seulement l’admission booléenne à partir du vrai endpoint/origin, puis t/propriétaire si accepté. Les queries sans invocation restent `unresolved-raster-absence` ; plusieurs invocations ou acceptations restent `unresolved-diagnostic-record`. Le premier tuple peut être archivé pour investigation, mais **n’est jamais retenu comme témoin lorsque `invocationCount != 1`**. Les tuples invoked et accepted ne sont pas mélangés. Pour un tuple unique, le harnais vérifie aussi le slot contre le descripteur indépendant de pi et les bits origin contre ceux de l’upload réel R.camPos. Une différence non nulle est rouge ; ±0 seulement est `unresolved-zero-sign`, sans qualification de point, conformément à la latitude de signe zéro WGSL. La cohérence direction/hit est encadrée indépendamment par le nouvel oracle avant l’attribution d’un supportpoint : intervalles normalize fondés sur les accuracies WGSL et ensemble exact des arrondis adjacents f32 des operands BigInt, multiplication/addition séparées ou FMA, FTZ permis. Aucune marge géométrique empirique n’est ajoutée. Les minima de comparaison F verte exigent aussi `supportPointQualified=true` ; une direction ou provenance non résolue n’y compte pas.

Les seuls points admissibles à l’audit F sont les vrais f32 `ro + rd * t` enregistrés par le fragment diagnostique unique. La direction de référence est recalculée en f64 depuis les inputs interpolés endpoint/origin observés, indépendamment du rd GPU. L’oracle compare les lois historiques avec leurs tolérances déjà figées, puis le support trilineaire nodal normalisé fullalive aux points F réellement acceptés.

## Aucune assimilation F → pixel natif

Une valeur half, son centre, une égalité de pack-half ou le premier fragment F ne fournissent pas une enclosure spatiale complète du gagnant natif. Le présent harnais ne produit **aucune enceinte certifiée** des opérations VS/interpolation raster pour le natif. Un pixel R admis reste donc `unresolved-native-provenance` pour son support, même si un fragment F isolé partage sa valeur half. L’oracle garde séparément la cellule binaire16 complète et les points F ; aucune revendication Snell, G, O, couverture 99 %, panache 99,9 %, application native ni image d’encre M5 n’en découle.

Un éventuel point F avec B sous seuil est conservé en `diagnosticMissing` avec ses huit nœuds et sa source exhaustive ; c’est un vrai témoin **F diagnostique**, pas une qualification du winner natif. Les résultats manquants restent visibles même si la gate d’acquisition et de fidélité des lois passe. `ok` signifie uniquement que les acquisitions/provenances/budgets/nettoyages et comparaisons des lois définies ont passé ; `qualification.nativeCoverageQualified`, G et O restent false.

## Paquet brut par requête

Un record contient **80 u32 / 320 B**, toujours archivé avant décodage/audit/assertions. Les f32 sont stockés par bitcast ; les compteurs sont des atomiques u32. Offsets en mots :

| Mots | Contenu |
| --- | --- |
| 0–5 | R-native : quatre textureLoad f32 + deux mots half réencodés |
| 6–11 | R-replay : même disposition |
| 12–17 | R-isolation : même disposition |
| 18 | acceptedCount F |
| 19–33 | réservés zéro, aucun agrégat global prétendu |
| 34 | invocationCount F |
| 35 | réservé zéro |
| 36 | phase 0 front / 1 back |
| 37 | compteur de sorties t/rd/point non finies |
| 38–51 | réservés zéro |
| 52–55 | premier point accepté xyz, t |
| 56–59 | premier rd accepté xyz, owner |
| 60–63 | premier pi/slot acceptés, depth, isolation |
| 64–66 | endpoint interpolé du premier accepté |
| 67 | réservé zéro |
| 68–70 | origin du premier accepté |
| 71 | réservé zéro |
| 72–75 | endpoint interpolé de la première invocation, pi |
| 76–79 | origin de la première invocation, slot |

Le décodeur produit pour l’oracle les variantes `native-global` (lattice), `native-replay` (annexe), `native-isolated` et `diagnostic-f32-fragment` (queries pi). Les records et la déclaration restent uniques par paire query/variant, avec phase/pixel/instance/source/provenance conservés.

## Ledger, scopes et nettoyage

Pour N requêtes et U = max(16, minUniformBufferOffsetAlignment) :

- queries storage : 16N B ; records storage : 320N B ; staging map : 320N B ;
- contrôles de lecture immuables : 3NU B ; contrôles F : 2U B ; aucun uniform réécrit entre passes d’un même encoder ;
- deux rgba16float privées : 16fwfh B ; une depth24plus : **4fwfh B estimés logiquement**, pas une mesure de mémoire driver ;
- résident privé : 336N + (3N+2)U + 20fwfh B ; stage simultané : 320N B.

Les limites device/bindings et le ledger commun sont vérifiés et réservés avant toute création : M4 ≤8/16 Mio, M4+M5+diagnostics ≤32/64 Mio. Les textures natives empruntées restent dans leur ledger renderer existant ; aucune copie privée supplémentaire n’est dissimulée. Pipeline/BG/layout n’ont pas de taille en octets connue et sont déclarés séparément. Les copies hôte Sph/ENV/R font 320 B, avec archive binaire conservant les signed zeros des uploads.

Tous les buffers, textures, groupes et pipelines diagnostics sont créés sous les scopes WebGPU existants, dont les résultats précèdent la publication. Après soumission sous lease, la vraie map du staging est terminée, l’identité revalidée avant `getMappedRange`, puis les bruts et métadonnées sauvegardés avant les assertions. Les ressources sont détruites et les réservations restituées en finally, y compris sur refus/erreur. Une archive du nettoyage précède l’assertion finale d’absence de fuite. Les défauts shaders, lois, provenance, seuil support et budgets restent rouges ou non résolus ; aucun attendu ni tolérance n’est adapté aux sorties.

## Gel / exécution

GEL explicite du module producteur et de ce protocole après revue statique Astra favorable bornée le 3 octobre. Le branchement minimal `fragments-support` du dispatcher est préparé par root ; le nouvel oracle achève sa revue/son gel séparément. Aucun résultat logiciel ou matériel de cette tranche n’est anticipé. Root pourra ensuite lancer le lint/manifest et les oracles CPU sous Portly, puis une campagne GPU séquentielle, après le gel commun. Pas de rejeu des lots acquis ; aucun agent ne lance de runtime.
