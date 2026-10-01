# R31-b — comparaison produit et premier consommateur optique monde

Contrat Astra, 1er octobre 2026, après autorisation utilisateur de poursuivre. **À implémenter/valider.** R31-a conserve ses preuves et ses limites ; ce contrat ouvre les étapes 1–2 de [integration-next](../reviews/2026-10-01-optical-world-geometry/integration-next.md). Aucun changement de renderer par défaut, solveur, population physique ou interface utilisateur n'est requis.

## 1. Deux livrables distincts

**B1 : comparaison réellement rendue.** Exécuter `Render3D` en SSFR et hybride avec les mêmes snapshots figés que le champ monde, puis enregistrer les images et diagnostics. Une imitation CPU de SSFR ou une enveloppe de hauteur dessinée pour le comparatif ne remplit pas ce livrable.

**B2 : consommateur expérimental de transmission.** Chaque interface primaire et secondaire, normale géométrique, milieu et longueur d'eau provient du même champ R31-a figé. Une chaîne bornée de rayons traverse les interfaces par Snell, poursuit les réflexions totales et compose Beer le long des segments réellement parcourus. Sa sortie est une **composante transmise**, pas une promesse de radiance totale intégrant tous les reflets.

L'orchestration et les lois optiques peuvent être CPU dans ce lot ; toutes les intersections du chemin monde sont les requêtes GPU réelles de `OpticalWorldGeometry`. Rapporter explicitement cette répartition. Les images de diagnostic peuvent être composées sur Canvas CPU. Cette architecture sert les preuves, pas une mesure de débit interactif ni une nouvelle voie de rendu produit.

## 2. Snapshots et comparaison B1

Réutiliser les positions/alive et hashes de `gpu-result.json` R31-a pour le snapshot PBF réel (343 actifs), la cavité synthétique (316) et les deux amas (54). Ne pas refaire une simulation à chaque renderer. Les trois exécutent le même snapshot et la même transformation monde, avec au plus 512 actifs. Le format SSFR d'affichage peut nécessiter `vec4f` et un poids w ; documenter son adaptation et conserver xyz bit-identiques aux entrées du champ. Pas de LOD ni d'anisotropie dans cette première comparaison ; `aniso:false`, aucun `smoothBuf` différent caché.

API réelle proposée, lue dans le code courant :

```text
Render3D.create(canvas, device, {aniso:false, hybrid:false|true})
resize(width,height,1) ; setHeadless() ; attachParticles(snapshotBuffer)
attachHeightfield(HeightfieldSurface3D.renderSource()) si requis
yaw/pitch/flyEye/target ; temporalWeight=0 ; bloomAmt=0
frame(N, fixedTime, fixedEnv)
```

Utiliser la vraie surface `HeightfieldSurface3D` remise à zéro et figée, avec domaine déclaré. Le niveau initial peut être `estimateWaterLevel3(N,16,bmin,bmax)`, exactement enregistré ; cette estimation volumique du produit n'est pas déclarée surface de référence d'une cavité ou d'un amas aérien. Aucun changement du niveau selon la caméra. Ni une HF synthétique « correcte » ni un fit au champ monde ne doivent améliorer artificiellement le comparateur. Si une variante de niveau est utile, la publier comme expérience distincte.

Au minimum trois poses fixes par snapshot : dessus oblique, dessous/côté, rasante ; pour la cavité ajouter une pose depuis sa poche d'air si représentable dans la scène. Utiliser la même base caméra et le même FOV vertical de 50°, aspect, centres de pixels et dimensions. L'API `_camBasis` peut être lue par le harnais pour produire les rayons monde ; aucune réinterprétation implicite de pitch/FOV. Les pixels monde doivent être des rayons perspective correspondant à ces poses, pas les vues orthographiques obliques de R31-a.

Taille de départ 192² ou 256², plafond 320² pour les captures produit. Pour chaque pose : captures natives `SSFR_VIEW.waterMask`, `normals`, `final` ; profondeur brute/filtrée et Beer/réfraction pour un sous-ensemble utile. Ajouter les diagnostics monde masque, normale, milieu et longueur. Déclarer les conventions : la normale native peut être orientée vers la vue, la normale monde vers l'air ; les retourner vers le rayon pour une comparaison angulaire, en conservant aussi la normale extérieure originale. Une heatmap de profondeur native n'est pas une distance récupérable avec précision : ne pas en tirer un oracle numérique de t.

Même éclairage/exposition et environnement pour les deux instances produit ; mêmes poses, domaine et objets pour la comparaison géométrique avec le monde. Les matériaux, le tonemapping et l'approximation de transport ne sont pas identiques entre produit et diagnostic B2 : ne pas appeler leur différence RGB une erreur géométrique. Aucune modification de shader produit n'est nécessaire pour obtenir les vues publiques. Le dossier contient une planche réelle SSFR/hybride/monde, les paramètres natifs et une lecture factuelle des écarts de couverture, cavité, dessous et détachement.

L'absorption du produit possède une conversion supplémentaire (`opticalDepth`, facteur 0,18 pour trajet géométrique et branche logarithmique pour épaisseur additive). Enregistrer les valeurs de `wThick/wBeer/sigma*` et le coefficient monde effectif quand une comparaison Beer est présentée. Ne pas prétendre égaliser les modèles en recopiant seulement les trois sliders sigma.

## 3. Domaine optique B2 et conventions

Deux milieux non diffusants : air `n=1`, eau `n=4/3`, absorption homogène RGB dans l'eau et zéro dans l'air. Une variante `nAir=nWater=1` sert d'oracle d'absence de réfraction. Pas de verre, roughness, dispersion, diffusion volumique, émission du liquide, mousse ou caustique. Aucun normal mapping : utiliser la normale géométrique du champ réellement intersecté.

**Ne pas confondre ces paramètres avec les constantes natives :** `WATER_IOR_3D` dans `waterMedium3d.ts` vaut `1.33`, et le défaut `SSFR_DEFAULTS.ior` vaut `1.333`. Le `4/3` de B2 est un paramètre de mire explicite, pas un changement de ces valeurs produit. Les captures B1 déclarent l'IOR réellement écrit dans `ssfr.ior` ; une comparaison paramétrée à `4/3` est un override de l'instance de harnais seulement. La parité avec les helpers WGSL emploie exactement le même IOR des deux côtés pour chaque cas, et distingue les cas `1.33`, `1.333` et `4/3` si plusieurs sont exécutés. Aucun résultat d'angle critique ne doit mélanger leurs références.

Le rayon marche depuis la caméra vers un receveur. `d` est sa direction unitaire ; `nOut` pointe de l'eau vers l'air ; `N` est cette normale retournée si nécessaire pour `dot(N,-d)>=0`. `mediumBefore/mediumAfter` proviennent de l'événement certifié, jamais de HF, du niveau moyen ou d'un échantillon à recul fixe. Poser `eta=nBefore/nAfter`, `c=dot(N,-d)` et `k=1-eta²*(1-c²)`.

- Transmission si `k>0` : `dT=normalize(eta*d + (eta*c-sqrt(k))*N)`.
- Réflexion : `dR=d+2*c*N`.
- `k<=0` : convention de TIR du helper produit conservée ; ne pas créer de rayon transmis de poids nul. L'égalité critique est une limite tangentielle traitée du côté réfléchi dans ce prototype, explicitement enregistrée.
- Une tangence géométrique sans changement de milieu ne constitue pas une nouvelle réfraction. Continuer seulement si elle peut être dépassée avec le certificat du §4 ; sinon `unresolved`.

Réutiliser les expressions déjà qualifiées de `waterInterfaceForSide`, `F0FromIor`, `termFresnelSide` dans `src/shaders/3d/shade.ts`. Une traduction CPU est admise avec son lien de provenance, des tests de parité avec le véritable helper WGSL courant et un oracle mathématique indépendant ; ne pas extraire/refondre tout `shade.ts`. Aucune modification de ces lois de production dans ce lot.

Le Fresnel produit est **Schlick, plus transition vers 1 près de TIR** : ce n'est pas le Fresnel diélectrique exact. Pour la variante compatible, appliquer `F0=((nBefore-nAfter)/(nBefore+nAfter))²`, Schlick, puis le même `smoothstep(0,.08,k)` côté eau→air et F=1 en TIR. En cas d'IOR égaux, F=0 explicite, direction inchangée. Conserver `wFresnel=1` et ne pas appliquer de poids artistique au bilan. Comparer également F à la référence exacte pour rapporter son écart ; une différence due à Schlick n'est pas un défaut du champ. Une variante exacte optionnelle doit porter un nom différent, pas remplacer silencieusement le mode compatible.

Référence exacte non polarisée pour l'oracle, avec `ct=sqrt(k)` quand `k>0` : `Rs=((nBefore*c-nAfter*ct)/(nBefore*c+nAfter*ct))²`, `Rp=((nAfter*c-nBefore*ct)/(nAfter*c+nBefore*ct))²`, `Fexact=(Rs+Rp)/2` ; IOR égaux et TIR sont traités explicitement. Ces expressions n'utilisent pas la courbe Schlick testée.

## 4. Départ d'un rayon secondaire : extension minimale nécessaire

`trace()` R31-a seul ne suffit pas à réutiliser sans contexte un point situé sur une interface. Sa convention primaire « origine frontière = air et entrée à zéro » ne doit pas refracter une seconde fois le même événement, ni effacer un court trajet liquide après une réflexion interne.

Ajouter une opération de continuation, dans le module expérimental ou un adaptateur borné :

```text
continueFromBoundary(fieldGeneration, certifiedHit, newDirection,
                     expectedMedium, remainingDistance)
=> next segment/query or unresolved
```

Le hit source inclut au minimum génération du champ, point, normale extérieure, milieux et précision/bracket disponibles. Après transmission, le milieu de départ est `mediumAfter` ; après réflexion/TIR, `mediumBefore`. La direction choisie doit entrer dans ce milieu selon la normale locale. Un paramètre `startingMedium` ne peut pas remplacer arbitrairement un champ contradictoire : son autorité se limite à la frontière certifiée dont on vient de calculer le départ.

Le mécanisme peut être un token de frontière consommée dans le traceur ou un petit déplacement **le long du nouveau rayon**, à condition de certifier le préfixe et d'en conserver longueur/absorption. Ne pas introduire une constante mondiale `0.05/0.08`, une exclusion générique `tMin>0`, un déplacement normal hors du rayon, ou une suppression de tous les hits voisins. Seule la frontière source identifiée peut être consommée une fois. Une autre interface proche doit rester détectable ; si la précision ne permet pas de séparer source et seconde interface, retourner `unresolved`.

Préférer d'abord un wrapper qui relance la requête depuis le point inchangé, muni du contexte source, puis certifie l'isolement de la frontière consommée. Le certificat doit vérifier toute sa zone d'incertitude, pas seulement que le premier hit ressemble à la source : aucun autre événement possible dans cette zone, même normale/provenance locale compatible, côté de départ selon le gradient et continuité des `mediumBefore/mediumAfter` suivants. Une borne fondée sur `résidu / abs(gradient·direction)` n'est admissible que si sa variation locale est contrôlée ; près d'une dérivée nulle ou d'une arête non orientable, refuser. La proximité point/normale seule n'est pas une preuve d'identité. Une zone contenant plusieurs racines ou coupant une autre interface est non résolue ; le test de couche mince doit le vérifier.

Si un seed déplacé est utilisé, enregistrer son δ et vérifier le segment point→seed : au plus la frontière source, aucun autre changement de milieu, milieu du segment ouvert compatible avec la branche. Le seed est accepté seulement quand son côté est établi. Le préfixe est inclus dans la distance réellement parcourue et dans Beer ; il n'est ni eau perdue ni absorption ajoutée deux fois. La source ne doit pas être reconnue seulement par `distance<epsilon` sans concordance de géométrie, génération et côtés. En cas d'échec de ce certificat, pas de fond visible par défaut.

Pour une implémentation bornée, les ambiguïtés de continuation peuvent rester `unresolved` et être comptées ; les mires planes et les chemins résolus cavité/deux amas doivent toutefois démontrer plusieurs interfaces successives sans auto-hit. Les tests primaires R31-a restent verts dans leur périmètre ; il ne s'agit pas de rejouer le correctif HF R30.

## 5. Chemins, radiométrie et terminaison

Chaîne principale de transmission, au plus **8 événements optiques** (transmission ou TIR) par rayon ; pas d'arbre exponentiel de branches. À une interface non-TIR, poursuivre la branche transmise et comptabiliser la part Fresnel réfléchie exclue de ce composant. À TIR, poursuivre `dR` sans changer de milieu. Ne pas renormaliser les transmissions après avoir exclu les réflexions.

Borner également le travail hors événements : **32 requêtes géométriques au total par rayon**, certificats compris, et au plus quatre tentatives d'un même départ secondaire. Les tangences et certifications ne donnent pas droit à une boucle sans fin ; au-delà, statut explicite de limite/non-résolution.

L'état conserve `point`, `direction`, `currentMedium`, poids RGB, longueur d'eau cumulée, compteur, génération et journal des événements. Les coordonnées et données restent figées pendant le chemin. Un receveur plan émissif déterministe ou un fond connu termine le trajet ; calculer son hit sur chaque nouvelle direction et borner la requête à ce premier receveur/opaque. Un opaque avant l'interface ne doit jamais laisser voir le fond derrière. L'opaque R31-a appartient toujours au solide ; pas de Fresnel eau/air sur sa frontière.

**Absorption segmentaire.** Prendre dans chaque requête complète les intervalles d'eau limités au prochain événement réellement consommé ou au receveur. Ne pas appliquer `query.waterLength` de tout le rayon non dévié puis refracter au premier hit : cela compterait le trajet abandonné. Pour chaque segment suivi, `B=exp(-sigmaA*longueurEauDuSegment)` ; multiplier le poids une fois par B et additionner cette longueur une fois. Réutiliser `worldBeerTransmission` pour la composition CPU avec son test indépendant. Une poche d'air n'ajoute aucune longueur.

**Radiance.** La sortie linéaire de la composante transmise est `Lcomponent = throughput * Lreceiver`. À une transmission, multiplier le throughput par `(1-F)*(nBefore/nAfter)²`, en convention de transport de radiance depuis la caméra ; à une TIR, facteur 1. Rapporter aussi le produit énergétique scalaire des `(1-F)` sans facteur d'angle solide pour contrôler la partition, sans le confondre avec une radiance. Les facteurs d'IOR se compensent pour un trajet qui revient au milieu initial. Cette correction ne justifie pas de borner toute radiance à 1. Ni gamma ni ACES avant les mesures ; affichage commun séparé, exposition enregistrée.

Statuts du consommateur : `complete`, `unresolvedGeometry`, `unresolvedContinuation`, `pathLimit`, `invalidInput`. À la borne de huit événements ou de distance, ne pas traiter automatiquement l'extrémité comme un fond visible : `pathLimit`, sans radiance complète. Une extinction mathématiquement nulle ne masque pas un statut géométrique erroné. Afficher les pixels non résolus avec un masque de diagnostic distinct et compter les raisons ; ne pas les remplacer par du ciel ou par une transmission opaque noire déclarée complète.

Les termes exclus (réflexion non-TIR, caustiques, diffusion) restent explicitement exclus ; cette image n'est pas à comparer à un beauty render complet comme une vérité photométrique. Les directions réfractées, milieux et absorptions sont, eux, comparables à leurs oracles.

## 6. Oracles avant intégration

Conserver l'oracle CPU géométrique indépendant R31-a. Pour le transport, un oracle double marche sur les mêmes valeurs nodales GPU f32 et utilise ses propres intersections/polynômes ; ne pas appeler le consommateur testé pour produire ses valeurs attendues. Les mires planes ont en plus des attentes analytiques, indépendantes des deux traceurs.

| Mire | Attentes mesurées |
| --- | --- |
| Plan air→eau puis eau→air, 0/30/45° ; eau à 40/50/80° | Sens des milieux, direction Snell, discriminant, TIR ; normales retournées sans changer le milieu |
| Interface n/n, normale et oblique | Direction inchangée, F=0, aucune perte d'interface artificielle |
| Lame plane eau d'épaisseur d, incidence θ | Sortie parallèle à l'entrée, décalage latéral analytique, longueur eau `d/cos(thetaWater)`, facteur IOR global 1 |
| Départ dans l'eau et départ dans une cavité | Absorption avant la première sortie conservée, IOR incident correct sans utiliser la hauteur |
| Origine exactement sur interface puis secondaire transmis/réfléchi | Un seul événement consommé, pas d'auto-réfraction, TIR reste dans l'eau ; arête et deux directions incluses |
| Deux interfaces séparées à des distances autour de l'échelle de continuation | Pas de saut de la seconde ; résolution correcte ou `unresolved` explicite, jamais fond inventé |
| Cavité / deux amas R31-a | Plusieurs requêtes après directions changées, journal eau/air alterné ; somme Beer exclut le vide |
| Opaque avant/après interface et à `tMax` | Premier receveur, pas de transparence derrière ; absorption incidente seulement |
| Limite huit événements / géométrie ambiguë | `pathLimit` ou `unresolved*`, radiance complète absente |
| Sigma zéro / sigma connu / receveur noir | B=1, exponentielle analytique, sortie linéaire zéro pour receveur noir |

Fixer avant exécution des tolérances initiales : direction unitaire et composantes Snell à `2e-5`, erreur absolue F compatible à `2e-5`, géométrie et longueur selon R31-a, radiance linéaire à `max(1e-5,2e-4*abs(attendu))` dans les mires non critiques. Près de l'angle critique ou de racines ambiguës, définir une classe non résolue et garder les valeurs CPU attendues, sans élargir globalement les seuils. L'écart entre Fresnel approximé et exact est une mesure séparée.

Enregistrer pour chaque rayon testé tous les hits, milieux, normales, directions, F/k, distances, Beer et poids, pas seulement la couleur finale. Une paire de trajets de contrôle doit montrer que réutiliser la longueur du rayon primaire après réfraction échoue à l'oracle, alors que les segments re-tracés réussissent.

## 7. Ressources et exécution

Champ monde : conserver les plafonds R31-a 512 particules, 256 requêtes par batch, 16 Mio candidat/32 Mio transition. Le journal de chemin CPU est borné à 8 événements par rayon ; traiter l'image en batches et libérer ceux terminés. Les nouvelles ressources GPU du harnais, y compris readbacks/snapshots et rendu de comparaison, passent sous les scopes AQ25 applicables ; comptabiliser textures/buffers explicites et pics de coexistence.

Construire/détruire les renderers de comparaison successivement plutôt que garder SSFR+hybride+champ simultanément. Leurs cibles redimensionnables gardent les plafonds 384/768 Mio existants ; textures fixes IBL/PBR et ressources d'assets sont inventoriées séparément. Instrumenter le device isolé pour constater ce qui est réellement alloué, sans annoncer qu'un inventaire de buffers borne le pilote. Les buffers externes attachés restent possédés et détruits par le harnais ; ne pas supposer que `renderer.dispose` les détruit.

Pour B1, plafond propre au harnais de **64 Mio d'allocations GPU explicites simultanées**, avec arrêt avant toute création qui le dépasse ; ce n'est pas le plafond 16 Mio du champ. L'estimation initiale à 320² est d'environ 9,1 Mo de cibles redimensionnables, 22,4 Mo pour les deux atlas PBR, puis IBL/mesh/BVH/HF/readbacks à inventorier. Les ressources de l'asset de scène encore hors scopes internes sont couvertes par un scope extérieur de création du renderer dans le device de harnais ; éviter de modifier leur cycle de vie produit dans ce lot. Sur refus/abandon avant publication, détruire le device isolé si l'instance partiellement construite n'est pas accessible. Rapporter l'inventaire réel plutôt qu'utiliser cette estimation comme preuve.

Tous les jobs CPU/GPU restent séquentiels sous Portly, une seule campagne GPU ; serveur sain réutilisé. HMR neutralisé pour le harnais, aucune navigation/reset de la session utilisateur. Abandon ou device perdu empêche toute publication tardive ; les candidats/lectures sont nettoyés. Aucune mesure p95, OOM délibéré, extension du gather à toute la population ni changement du timestep n'est inclus.

## 8. Références primaires et critère de sortie

Sources consultées pour la convention de transport : [PBRT 4e, Dielectric BSDF](https://www.pbr-book.org/4ed/Reflection_Models/Dielectric_BSDF) sépare réflexion/transmission et explicite la correction de radiance liée à l'IOR ; [PBRT 4e, Transmittance](https://www.pbr-book.org/4ed/Volume_Scattering/Transmittance) définit l'atténuation sur le segment et sa composition. Ce sont des références d'équations, pas une proposition de porter le path tracer. Le choix borné à une chaîne de transmission est propre à ce prototype.

[PBRT 4e, Managing Rounding Error](https://www.pbr-book.org/4ed/Shapes/Managing_Rounding_Error) distingue erreur d'intersection et problème d'auto-intersection. Ses bornes pour les primitives décrites ne sont pas automatiquement celles de notre interpolant f32 : le certificat local R31-b et ses refus doivent être explicités et testés.

Le wrapper est l'option initiale privilégiée pour préserver l'API et les sources R31-a qualifiées. Si une extension du propriétaire/traceur est indispensable, elle est optionnelle par défaut, conserve les requêtes primaires inchangées et déclenche les régressions R31-a pertinentes sur les nouvelles sources hashées ; les anciens rapports restent des preuves historiques, pas des preuves du nouveau SHA.

R31-b est livré quand **B1 et B2** possèdent leurs captures/rapports réels, sources et snapshots hashés, oracles CPU distincts, géométrie GPU exécutée, erreurs nulles et statuts non résolus détaillés. Les différences de représentation SSFR/HF/monde sont décrites sans maquiller leur modèle. Les preuves distinguent comparaison de géométrie, transport du composant transmis et qualité visuelle du produit. Le branchement en renderer par défaut et la population réelle restent des décisions ultérieures après accélération/budgets et qualification de géométrie, pas une conséquence automatique du vert de ce harnais.
