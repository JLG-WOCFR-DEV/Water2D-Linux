# R31-b — revue indépendante après campagne GPU

2 octobre 2026. **Avis favorable dans le périmètre B1/B2 du prototype isolé.** Les comparaisons natives existent, les chemins de transport contrôlés satisfont leurs oracles et le défaut DDA révélé par un secondaire PBF a été corrigé avec régressions primaires. Les 123 limites de trajet et 22 refus de continuation des images sont conservés comme limites du résultat. Cet avis ne qualifie ni un renderer produit nouveau, ni toute la population, ni tous les GPU.

Cette revue complète [l’avis pré-GPU](astra-review.md), qu’elle ne remplace pas. Lecture des sources, rapports et captures seulement ; aucun job/serveur relancé, aucun source ni oracle édité par le relecteur. Les identifiants Portly ci-dessous sont ceux transmis par la coordination ; les verdicts numériques proviennent des rapports sauvegardés, pas du seul code de sortie du superviseur.

## Sources et preuves retenues

| Élément | Référence |
| --- | --- |
| Campagne finale B1/B2 | `tmp_628198f8`, [gpu-result.json](gpu-result.json), `ok: true`, `sourcesUnchanged: true` |
| Régressions primaires après correction DDA | `tmp_520d28f6`, [geometry-regression-result.json](geometry-regression-result.json), 77 cas sans erreur, `ok: true`, sources inchangées pendant le job |
| Défaut de continuation sur face | [continuation-diagnostic-result.json](continuation-diagnostic-result.json) |
| Défaut DDA sur secondaire PBF | [pbf-exit-diagnostic-result.json](pbf-exit-diagnostic-result.json) |
| Échecs conservés | [gpu-result-red-1.json](gpu-result-red-1.json), [gpu-result-red-2.json](gpu-result-red-2.json), avec leurs captures suffixées |
| Régression oracle CPU source | [oracle-regression.mjs](oracle-regression.mjs), six chemins et refus d’une seconde racine annoncés verts par la coordination (`tmp_a01596c7`) |

SHA-256 du rapport final, confirmés par lecture des fichiers courants au moment de cette revue :

| Source | SHA-256 |
| --- | --- |
| `src/opticalWorldGeometryWgsl.ts` | `f17d8e10e49e60c369494c21bef5edc18380616f9f9581231f8d8b1c142ed7d9` |
| `src/opticalWorldTransport.ts` | `336ec6e2fb8b2569435ca518a33bd6767258a43c195bfeab3517caa733c9e593` |
| Oracle de transport R31-b | `ffa17ce8ce5f3491504f929e7d1c5cf2dfa3b89514f9cab58fd43a9672aadd78` |
| Oracle géométrique R31-a, conservé | `717959656f78ec839e67097f5efc86308c0dc3c40ab4b380cef528dbdf0e94bf` |

Le harnais navigateur conserve son SHA `1b83a8b808ca0336b3c00c061e5b261c28394007f14de497703b63d42719e9f9`. Le lanceur final a le SHA `36418b433e677a05ad8f83d919fe5131e46ba91242f3e82e5a1eb7e12e1f6f8d`. Le rapport R31-a figé demeure `112b86c9afebf9b0237c6f3283aebb731459e81c5fca23a512474b222965ad68` : ses snapshots et oracles n’ont pas été réécrits pour obtenir le vert.

**Distinction historique :** le WGSL R31-a initial `bcb4b7f2…` a bien changé. Les preuves anciennes restent attachées à cet ancien SHA ; les 77 régressions et B1/B2 ci-dessus portent sur `f17d8e10…`. Il serait incorrect de dire que tous les sources R31-a sont inchangés ou que le seul ancien rapport qualifie ce nouveau shader. Les régressions reprennent les états physiques figés et les cas primaires pertinents ; elles ne refont pas les 12 pas du solveur PBF ni une nouvelle campagne physique générale.

## Corrections examinées

### 1. Occurrences numériques d’une même source

Le diagnostic de lame à 45° montre une traversée suivie d’une tangence aval, séparées d’environ `3e-11` dans la première tentative. Les signes aux extrémités et la dérivée directionnelle strictement positive sur le tube démontrent un seul zéro physique. Exiger mécaniquement une seule entrée du tableau GPU refusait ce chemin pourtant isolable.

Le consommateur accepte désormais ces occurrences supplémentaires uniquement comme tangences du côté sortant, avec normales compatibles, proximité et bracket source existants. Il conserve le certificat de tout le tube, ses marges et les bornes de travail. Une autre traversée, tangence incidente, normale contradictoire ou racine distincte reste refusée. `sourceOccurrences` expose ce traitement : le cas final `layer-45` rapporte une occurrence à l’entrée, deux à la sortie. Ce n’est pas une exclusion générique des hits proches ni un relèvement de tolérance.

Les tests ciblés lisibles dans `tests/opticalWorldTransport.test.ts` vérifient Beer une seule fois et les cinq refus discriminants. Ils isolent l’orchestration par double GPU ; la lame matérielle apporte la preuve distincte de l’intersection réelle.

### 2. Compatibilité numérique du préfixe dans l’oracle CPU

Le préfixe f64 initial pouvait avoir une amplitude totale inférieure au plancher `1e-10` des coefficients de l’oracle Cardano R31-a. Un signe positif strict ne rendait donc pas le seed exploitable par cet oracle historique ; de minuscules traversées de faces pouvaient rester `unresolved`.

L’oracle R31-b isole la source par bornes de pente issues des arêtes nodales et bisection scalaire, avec une marge explicite `16 × 1e-10` pour le seed. Le segment complet reste strictement monotone, signé, limité à moins de 1 % d’une cellule, compatible avec la normale source ; sa longueur liquide est comptée. Aucun snapping de coordonnée, déplacement normal ou suppression aveugle de racines. Cardano/slabs R31-a reste intact pour le reste du trajet, distinct du DDA GPU. La marge est une compatibilité numérique du test, pas un élargissement de l’écart CPU/GPU accepté.

### 3. Mauvaise cellule DDA au départ d’un secondaire

Le défaut PBF n’était pas une erreur démontrée de Cardano. Le diagnostic matériel relève le seed normalisé `z = 15.999999046325684`, donc cellule 15. L’ancienne règle `floor(start)` puis décrément si proche d’un entier et direction négative choisissait **14** : elle décrémentait une seconde fois un seed déjà sous la face. La restriction polynomiale était extrapolée depuis le mauvais voxel.

Le hit de sortie GPU fautif avait un vrai résidu nodal `−0.0258553546` ; l’oracle CPU et une bisection indépendante concordaient. Sa continuation retrouvait la source environ `0.4288` avant le hit déjà utilisé pour Snell/Beer. Ce diagnostic justifie une correction géométrique, sans réécriture de l’oracle pour suivre le mauvais résultat GPU.

Le changement WGSL est minimal : pour un axe de direction négative, la cellule initiale est `ceil(start)-1`. Il implémente l’appartenance demi-ouverte : entier exact → cellule inférieure ; valeur déjà sous l’entier → sa cellule courante. Le seuil de proximité `1e-5` disparaît de cette décision. Les axes de direction positive gardent `floor`.

Un garde supplémentaire du consommateur évalue maintenant le **vrai champ nodal possédé** au hit avant Beer/Snell. Il refuse un résidu incompatible avec une borne de déplacement fondée sur la tolérance géométrique, l’arrondi f32 et un majorant global du gradient. Le résidu du polynôme DDA annoncé par le producteur ne suffit plus. Le test d’un faux hit hors interface vérifie zéro événement, zéro absorption et radiance absente après refus.

Cette vérification de résidu est nécessaire et protège le défaut observé ; seule, elle ne prouve pas la bonne racine dans tous les champs quasi tangents. Les certificats de continuation, les refus et le domaine borné restent nécessaires. La revue ne transforme pas ce garde en preuve universelle de localisation.

## Résultats matériels et numériques

Adapter final : **Apple / Metal 3**. Aucune erreur WebGPU non capturée ni erreur de page dans les deux rapports finaux ; invariance des sources pendant chaque campagne. La finitude des résultats complets est contrôlée par le consommateur et le harnais.

| Preuve | Résultat lu |
| --- | --- |
| Régressions géométriques 33³/65³ et mires injectées | 77 cas sans erreur : 69 `complete`, 6 `unresolved`, 1 `invalidInput`, 1 `overflow`, conformément aux attentes |
| Mires de transport | 19 gates satisfaites, comprenant les refus explicitement attendus ; ce n’est pas 19 trajets tous complets |
| Parité helpers optiques produits | 18 cas satisfaits, IOR 1.33 / 1.333 / 4/3 distingués |
| Oracle CPU indépendant de transport | 10 chemins complets comparés ; cavité et deux amas avec quatre interfaces, PBF avec deux |
| Erreur maximale de longueur sur ces dix chemins | `1.3101753e-5` unité monde, sous la tolérance préétablie |
| Images B1 natives | 20 cas, vrais SSFR/hybride, 192² |
| Images B1 monde | 10 vues, 368 640 rayons primaires au total, tous `complete` |
| Images B2 composante transmise | 4 vues 96², 36 864 rayons au total ; détail ci-dessous |

Le rayon PBF discriminant sort désormais à `x = 58.2926991072` contre `58.2927035306` CPU, au lieu de `58.7197111384`. Longueur d’eau finale `116.4877076272` contre `116.4877107619` CPU. Sa continuation aval a `delta ≈ 0.0003673` et un résidu de source en t d’environ `7.81e-7`, sans le déplacement macroscopique de la version rouge. Les directions, radiances et facteurs d’IOR de ce chemin passent également leurs comparaisons.

| Image B2 | Complets | Limite 8 événements | Continuation non certifiée |
| --- | ---: | ---: | ---: |
| Cavité, dessus | 9 151 | 55 | 10 |
| Cavité, intérieur | 9 216 | 0 | 0 |
| Deux amas, dessus | 9 196 | 18 | 2 |
| PBF343, dessus | 9 156 | 50 | 10 |
| **Total** | **36 719** | **123** | **22** |

Les 145 pixels non complets conservent une radiance absente et un masque de diagnostic coloré. Les refus de continuation donnent « bilateral source isolation or prefix signs not certified » ; les limites donnent « optical event bound ». Aucune inférence d’opacité physique depuis ces couleurs. Le maximum observé est 29 requêtes, sous la borne 32 ; les huit événements sont effectivement atteints dans les cas limités. La mire d’angle critique f32 reste `unresolvedContinuation`, les tangences intérieures/racines trop proches restent `unresolvedGeometry`.

## Captures examinées et interprétation

Inspection directe des planches [masques](comparison-mask.png), [rendus et longueurs](comparison-final.png), [transmission/statuts](transmission.png), et de captures individuelles de cavité, deux amas et PBF. Les fichiers sont de véritables sorties de la campagne ; aucune image générée ou retouchée utilisée comme preuve.

- La cavité montre un masque extérieur plein dans le champ monde et une moindre longueur d’eau au centre dans le diagnostic. Le comparateur hybride remet à zéro une vraie HF à un niveau déclaré ; ses coupes/plans dans les vues dessous et rasantes ne décrivent pas une cavité volumique. Depuis la poche d’air, le masque SSFR et le premier hit monde couvrent l’image, tandis que le masque hybride comporte une large bande absente. Ce constat ne signifie pas que le SSFR modélise déjà tous les trajets internes correctement.
- Les deux amas demeurent deux volumes détachés dans les vues monde dessus/dessous. Le rendu hybride ajoute un plan visible lié à la représentation HF, alors que SSFR montre les volumes de particules ; ces représentations ne sont pas interchangeables pour ce snapshot.
- Les vues natives conservent les occlusions de la structure d’aquarium, visibles comme bandes dans les masques. Le diagnostic monde n’a pas ce même ensemble complet d’assets. Les IoU ne sont donc pas une mesure pure de l’erreur de surface : par exemple cavité intérieure SSFR = 1 contre hybride ≈ 0.396, deux amas dessus ≈ 0.497/0.228. Ce sont des différences documentées, pas des seuils d’acceptation ajustés après coup.
- Les images transmises montrent un damier fortement réfracté et des pixels de statut explicitement colorés. À 96², sans réflexion non-TIR ni traitement temporel, elles ne constituent pas une amélioration visuelle prête à activer pour l’utilisateur. La colonne orange des planches B1 est une longueur diagnostique, pas un rendu photométrique comparable au cyan produit.

Les Beer ne sont pas numériquement la même loi de parcours : le produit conserve notamment le facteur géométrique 0.18 et un `viewBeer` distinct, tous enregistrés dans `laws`. La sortie B2 est une composante transmise en radiance avec η², pas la somme totale des branches réfléchies. Aucun verdict « meilleur rendu physique global » ne découle de la différence RGB des planches.

## Ressources et validité du périmètre

Pics demandés explicitement : **32 656 208 B** pour chaque instance native, **584 552 B** pour champ/comparaison ou transport 33³. Les dispositifs sont successifs ; le rapport indique zéro octet de ressource instrumentée restant avant destruction de chacun. Plafond du harnais 64 Mio respecté. Les régressions en 65³ atteignent **2 494 056 B** pour le module monde, sous ses plafonds propres. Pipelines, swapchains et surcoûts pilote ne sont pas une mémoire matérielle bornée par ce bilan.

Le cas PBF utilise 343 particules actives issues du snapshot figé ; cavité 316, deux amas 54. Aucun nouveau pas solveur, nouvelle qualification pleine CAP ou démonstration de débit interactif n’est fourni par B1/B2. Les limites 512 particules, 256 requêtes par batch, huit événements, 32 requêtes et quatre reprises restent celles du prototype. Le produit ne consomme pas ce diagnostic par défaut.

Un rapport rouge a été observé avec un statut de superviseur incohérent selon la coordination. Le code initial `process.exitCode = report.ok ? 0 : 1` ne permettait pas à lui seul d’en attribuer la cause à Node ou Portly. Le lanceur final sauvegarde le rapport puis **lève une erreur si `report.ok` est faux**. La preuve d’acceptation reste le JSON détaillé et les oracles ; un code 0 isolé ne suffit jamais. La cause externe de l’incohérence antérieure n’est pas prétendue établie ici.

## Conclusion de portée

Les raisons de l’avis favorable sont concrètes : erreur rouge reproduite matériellement, correction minimale de la mauvaise cellule, garde avant transport, oracles conservés et indépendants, régressions primaires vertes sur nouveau SHA, comparaisons natives/captures produites et limites explicitement mesurées. Aucun seuil de comparaison n’a été élargi pour faire disparaître l’écart PBF.

R31-b peut être consigné comme **comparaison B1 et consommateur B2 isolé validés sur Apple Metal dans ce domaine**. Restent ouverts l’intégration renderer produit, l’ensemble verre/assets/corps, la population complète et l’accélération, les champs quasi dégénérés au-delà des refus déclarés, la stabilité temporelle, les autres GPU, p95 et OOM matériel. Les changements matière M1 ultérieurs ne sont couverts ni par ces hashes optiques ni par cette campagne ; leur validation CPU/GPU sera distincte. L’avis favorable R31-b n’est pas une livraison d’encre ni une clôture générale de B25/AQ25.
