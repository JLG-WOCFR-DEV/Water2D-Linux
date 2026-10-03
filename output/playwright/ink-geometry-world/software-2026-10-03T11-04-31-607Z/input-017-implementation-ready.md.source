# M5-G1 — plan de réalisation

3 octobre 2026. **Plan GEL, prêt pour implémentation après accord root ; aucune campagne autorisée sans revue des sources et protocoles.** [Contrat](contract.md). Aucun runtime par les agents ; root seul exécute les jobs après gel.

## Interfaces et ordre des diffs

1. Sol ajoute `inkGeometry3d.ts` (types, plan, identité, rôles/statuts), `inkGeometryGpu3d.ts` (owner) et un module WGSL produit partagé build/query. Aucun import du prototype R31, aucun changement d’équations Sim3D, de h28, des shaders front/back ou de shade historique.
2. Ajouter un emprunt synchrone de publication géométrique et le hook opt-in immédiatement après l’extraction proxy du vrai Render3D. La préparation fait les scopes/bindgroups hors frame ; le préflight refuse avant tout upload. Proxy et G partagent lease/encoder/submit ; G lit les diagnostics GPU courants sans map par frame.
3. Paquet unique `320+80CAP+32(2nextPow2CAP−1)` ; copie80CAP GPU, feuilles/bornes puis niveaux ordonnés. Contrôle GPU des flags/census/identité avant publication. `isCurrent` couvre source et publication/guide/options, pas seulement le buffer.
4. Requêtes en segment p0/p1, λ∈[0,1], fonctions `queryBegin/queryNext` en flux, variant batch≤64 appelant les mêmes fonctions. Root expose un pont de développement qui emprunte l’owner réel et livre statut/identité/compteurs ; pas de reconstruction CPU parallèle ni consumer diagnostic à importer ensuite.
5. Union transitive exhaustive avec refus numérique/budget ; conserver roles des extrémités. `componentStatus` peut être complete alors que `liquidStatus` et `visibilityStatus` restent explicitement non qualifiés. Aucun branchement radiométrique dans ce diff.

## Choix à ne pas rouvrir dans le code

Le modèle est q≤1 intersecté au clip réel de chaque proxy valide. Les caps raster q≤1,08 ne deviennent pas une coquille. Owner1 ne fournit pas une exclusion solide et owner2 ne fournit pas une surface libre. Le composant suit le vrai draw/LOD et conserve les absences ; la concentration reste fullalive hors de ce module. Pas de nouvelle acquisition back : l’union n’utilise aucun MAX écran.

Le BVH implicite dans l’ordre pi est choisi pour un premier index GPU exhaustif, sans scratch de tri caché. Sa qualité de regroupement ne sert pas à prouver la justesse ; les compteurs rendent son coût vérifiable. Toute future optimisation topologique conserve le modèle et doit reprendre son ledger. Les visites sont bornées par un budget déclaré et son épuisement refuse, jamais par un quota silencieux de voisins.

Entrées p0/p1 évitent le faux contrat d’une direction f32 exactement normalisée. L’autorité est le produit réel exact des G/sc f32 publiés. Les racines et slabs renvoient des bornes ; l’oracle valide l’enclosure, pas une seule tolérance au point. Largeur maximale `max(1e−3u,1e−5*longueurSegment)` du contrat M5 §9,48raffinements/root ; topologie overlap/gap ou tangence ambiguë unresolved. Les égalités symboliques de plans/proxies évitent de refuser un contact algébriquement prouvé. Un témoin extrême non unique reste distinct d’une topologie non résolue. La règle d’arrondi effective doit être revue dans les helpers avant gel source.

Le budget d’incertitude des frontières est livré au consommateur : O doit ajouter sa contribution `sigmaMax*boundaryUncertaintyWorld` aux autres bornes de transmission et respecter5e−4. Le plafond G n’est donc pas une admission Beer. La valeur1e−4u demeure une convention de visibilité, sans confusion avec la précision atteignable des roots f32. Si un chemin demande davantage, une méthode plus précise constitue un diff explicite, pas une relaxation après résultats.

Les coefficients sont construits après reparamétrisation locale par l’AABB/slab feuille, `λ=λc+s*v` avec s puissance2, conformément au contrat. Le recentrage garde ses erreurs outward ; le raffinement local q/Bernstein ne prétend pas réduire l’incertitude d’un ancien polynôme global. Les bboxes utilisent l’inverse borné et la norme1 de ses lignes, sans sqrt ni fallback inverse historique. Ce sont des choix préalables à la réalisation, pas des corrections déclenchées par des résultats.

## Responsabilités et première revue

- **Astra** : contrat, revue du calcul borné, exhaustivité/index/union, rôles et lifecycle. Aucun runtime.
- **Sol** : owner GPU, index/requêtes, hook produit et tests de seams. Remonter avant code toute allocation supplémentaire ou limite algébrique différente du contrat.
- **Oracle** : référence f64 full draw + sweep indépendant, cas et rouges discriminants, protocole fini avant sorties. Aucun pipeline produit copié comme oracle.
- **Root** : intégration/bridge, inventaire des ressources coexistantes, lanceurs et exécution séquentielle après avis. Garder les qualifications composant/monde/optique séparées dans les rapports.

La première revue doit lire les shaders historiques `ssfrPass.ts` (centres/G/sc/sélection/lip, q1 vs cap1,08), le paquet et guards `inkProxyGpu3d.ts`, le hook réel `render3d.ts`, et `tapAsset3d.ts`/`shade.ts` pour l’inventaire encore non raccordé. Les extents historiques ne sont pas réutilisés comme bbox certifiée sans enclosure.

## Validation nouvelle, sans replay historique

Logiciel : plans exacts C12k/36 096/100k admissible ou refusé, zéro création OFF, prepare/refus avant writes, header faux/old positive, flags durables, fermeture/map/scope candidat, pile/exhaustion, callback réentrant. Tests significatifs, pas assertions miroir de texte shader.

Références pures : intersections et union sur cas contractuels, y compris overlap transitif et deux poches/gap, inside, parallèle, clips/lip, tangence/roots indistinguables et q1,08 non rempli. Tolérances et seuils figés avant premier GPU ; pas d’adaptation après outputs.

GPU sous root, après logiciel : petits cas analytiques + quatre sessions vraies600/12k×SSFR/hybride, Q≤64 depuis les seules entrées. Puis un complément croissance36 096 avec source actuelle et tail, sans rejouer600pasM4. Les catégories goutte/airborne/guide réellement présentes sont attestées par leurs inputs et résultats ; celles absentes restent non acquises. Compteurs node/leaf/sweep/root/output et nominal/doublé publiés. Zéro mutation du rendu ou des porteurs pour réussir.

Les bruts facultatifs doivent être réservés avant création : paquet G, proxy, queries, source nécessaire et DI/stages. Les copies de recettes et ownersN1/AB éventuellement coexistants sont ajoutés au32/64Mio ; aucun ancien dispositif diagnostic n’est supposé gratuit. Un repli conserve l’ancien ensemble entier ; une faute GPU ne livre pas des segments partiels sous statut complete.

## Dépendance suivante vers le consommateur

Après G1 utile, ouvrir directement l’emprunt des vraies géométries opaques et le raccord bulk/HF dans la même API monde : BVH assets cadre/robinet et corps/transforms réels, roches/primitives exactes, verre séparé, sourcevisibility. L’absence de publication de scène autoritaire est une dépendance réelle ; une acquisition supplémentaire du back MAX n’en est pas une.

Puis seulement : décider le modèle de composition couvrant les portions liquides certifiées (h28 demeure incomplet), raccorder les endpoints/chemins du shader O et la quadrature/Beer selon contrat M5. G1 ne doit pas conduire à une succession indéfinie de pages de diagnostic : son paquet et son code de requête sont le socle directement conservé par ces deux prochains diffs produit.
