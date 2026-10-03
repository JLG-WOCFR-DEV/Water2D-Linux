# M5-P — plan oracle boundaries/support GPU, préparation non exécutée

Base : checkpoint poussé `7f17712a9a1d2b1c16a22ccece50181a76a7c575`, après les 31 mires CPU raster et R/F `tmp_84c4fa2d`. Aucun runtime, ancien oracle/harnais/preuve, source produit ou test modifié. Root assure seul les futurs jobs Portly. Ce plan suit l’arbitrage final **F-only/F80 acquis**, sans trace128 ni nouvelles raisons de branche GPU. Le nouveau contrat Astra et `proxy-boundaries-next.md` doivent être approuvés par root avant code.

## Résultat borné

Le nouveau scope observe <=48 requêtes F isolées front/back par observation, sous plafond contractuel96. Il réutilise exactement le programme diagnostique et le paquet80 mots acquis ; il ne répète pas R-native/replay. Les catégories sont celles de la référence indépendante f64, confrontées à l’admission/propriétaire/provenance F. Les raisons GPU de discard et les signes f32 proches des seuils ne sont pas prétendus observés ou certifiés.

La priorité est le support aux mêmes vrais points F : huit nœuds de la texture RG32F pleine population, sous la même identité, comparés au f64 allalive. Le natif/winner/rayon universel, la couverture99%/99,9%, G/O, Beer et l’application restent hors portée. Aucun changement h28/Δ8/Z/seuil/tolérance n’est admis.

## Trois déclarations et sélection d’inputs

1. Avant toute nouvelle sortie : scénario, population/CAP, vrais commandes/steps/dt, profils ptR15/32, guide, règles de rang/poses/offsets, catégories et minima.
2. À chaque pose : vraie publication Render3D, inputs canonical/smooth/G/index/draw/guide et uniforms f32 réellement uploadés ; descripteurs **de référence** puis queries avant sorties F. Les descripteurs GPU archivés ne sélectionnent pas les queries.
3. Après les F comparés et avant lecture A/B : union géométrique des huit coins de TOUS les points admissibles, sans filtre de B/A/c ou résultat prévu.

Le reach monde d’une matrice régulière M=G*sc est la norme de chaque ligne de M inverse ; sqrt(1.08) étend cette enveloppe pour q<=1.08. Ces scores ne certifient pas de fragment/support. Classer reach maximal, isolation min/max, contacts aux cinq faces fermées, lèvre et vrai bulkWall ; tie-break par pi croissant, quotas fixés, doublons/dénominateurs conservés. Singularité/fallback ou absence de candidat restent visibles, sans fabrication de source ni remplacement après pixels.

Un contact nécessite une ellipse effectivement coupée par la face, pas une bbox seulement proche. BulkWall nécessite le vrai volume wet/guide/ENV et sa règle de sélection, pas neighbors>20 seul. Les rays cibles peuvent être construits analytiquement depuis les inputs, avec offsets centraux/périphériques fixes et intersections ellipse/face ; ils ne sont jamais recherchés adaptativement sur les pixels GPU. Les poses/options distinctes restent nommées ; aucune option n’est adaptée rétroactivement à un rouge.

Le vrai renderer a near5/far6000. Eye=center donne un quad à w0, sans recette inside valable. Ne pas confondre reach d’enveloppe et rayon radial : pour direction unité v, r=1/||M v||. Une pose intérieure proposée par le nouveau plan doit garder le quad devant near5 et l’eye strictement intérieur d’après les inputs. Sinon inside/near restent non admissibles. Aucun changement VP/near pour forcer une invocation. Les profils ptR15/32 déclarés ne modifient ni h28 de composition ni les positions physiques.

La scène lèvre/naissances éventuelle est distincte, avec vrai reset/emit et checkpoints fixés par le nouveau contrat. Census/IDs proviennent des API et snapshots réels ; aucun overwrite de N/alive/matière/positions. Seules les observations de population finale exacte peuvent revendiquer leur colonne600/12k.

## Catégories, comparaisons et limites f32

Appeler les exports acquis `compareDiagnosticFragment`/`checkFragmentProvenance` pour chaque F unique. Ne pas appeler `auditProxyRaster`, qui exigerait les variantes natives et recréerait un contexte de support. Un écart à l’ancien comparateur reste rouge ; aucune traversée d’intervalle ne le masque. La tolérance t/propriétaire et les 31 mires restent intacts.

Le paquet F80 ne contient pas center/sc interpolés ou internals/raisons GPU. Une classification de référence peut utiliser les descriptors indépendants et le tuple endpoint/origin réel ; elle ne prouve pas la cause exacte du discard GPU ni tout signe f32 à une frontière. Les classes `near`, `lip` ou `q1.08` restent non acquises sans preuve suffisante, même si un score ou un contre-calcul les suggère. Aucun intervalle indécis satisfait un minimum.

Les minima doivent être déclarés par observation/catégorie avant sortie : owner1/owner2 front seulement, avec propriétaire exact concordant et préconditions d’inputs vérifiées ; inside exige front invoqué rejeté et back accepté du même couple, conformément à la loi ; reach/isolation nécessitent des vrais fragments comparés des classes annoncées. SolidClip a priorité sur bulkWall. Les catégories absentes sont publiées comme ouvertes/non acquises, pas succès global par le sous-ensemble restant.

Fragiles sans marge empirique : annulation de dot/disc, tangence, A ou dénominateur contenant zéro, normalize/sqrt/division hors domaine normal garanti, branche sign(rd+1e-9)/max(abs(rd),1e-6), roots près de .002, faces/coins du bac, limite XZ22 de lèvre, q près de1.08, seuils .01 d’owner, projection près de near5, singularité G et pluralité raster. L’ancienne tolérance de descripteur n’est pas un certificat de signe. Tout éventuel futur classifier portable doit encadrer VS/G/sc et l’interpolation des varyings, pas substituer une constante empirique.

## Champ et lecture sparse aux huit coins

Fixer domaine aligné8, h28 et Z392235/117649 AVANT F, depuis bac, vrais lieux de naissance, toutes les positions alive et les enveloppes d’inputs nécessaires. Padding du domaine ne signifie pas extension du noyau. Tous p±28 doivent tenir ; dépassement de budget/domaine reste un refus.

Créer/encoder/valider le vrai InkFieldGpu3D gelé, fullCAP/allalive, sous lease. Source canonique du champ et source archivée pour F doivent être bit identiques. DI : identité complète, fieldRevision, état, census et nœuds complets ; faultFlags0 seul ne suffit pas. Unsupported/faulted interdit les statuts support, sans réencodage qui effacerait un latch.

Les callbacks withInkRenderSource/withDescriptors/withField restent synchrones. Aucune injection, physique, publication dérivée, caméra ou guide entre F et nœuds. Vérifier source.isCurrent(true), les huit composantes d’identité, le packet/proxy/guide et le champ avant encode, après chaque await, avant getMappedRange et livraison. Une map réussie n’est pas preuve de fraîcheur. Stale/abort/faute/fermeture interdit tout vieux succès.

Tous les F uniques acceptés, loi/provenance comparées, produisent une cellule floor((point-origin)/8), avec seulement la frontière supérieure exacte affectée à la dernière cellule. Hors domaine reste outside, sans clamp. Coins ordonnés x+2*(y+2*z), puis dédup globale dans ordre query/xyz ; garder les huit références de chaque point. Cache f64/GPU partagé <=512, jamais libéré/réinitialisé entre points. Dépassement empêche de qualifier la comparaison complète, sans garder les premiers comme scope complet.

Texture rg32float COPY_SRC empruntée via withField ; copyTextureToBuffer1×1×1 à offset256*k, bytesPerRow256, deux f32 utiles8B. Réserver **131072B** avant F et premières allocations/copies ; archiver stage brut et coordonnées/offsets avant assertions. Aucun nouveau noyau de lecture/reconstruction, aucun readField complet. Détruire le stage et restituer la réserve seulement après map/unmap/cleanup.

Chaque A/B GPU est comparé au même nœud f64 fullalive : erreur<=2e-5*max(1,abs(ref)), nonfinite refusé. La même table512 sert au cache de référence et aux lectures GPU. Aucun index GPU, quota de voisins, c de propriétaire ou sélection des proxies ne remplace la source canonique.

## Deux supports, indépendants de la tolérance nodale

Former A et B avec les mêmes coefficients positifs avant division, sans clamp correctif :

- `mathematicalSupport` : champ mathématique indépendant, enceintes nodales fullalive f64 ;
- `storedTextureSupport` : interpolation mathématique des huit f32 EXACTS lus, encadrée vers l’extérieur ; ce n’est pas le futur interpolateur shader f32 ;
- `nativeSupport` : toujours non acquis.

Supported : lower>=f32(1e-4), missing : upper<seuil ; sinon unresolved. La base complète constante a un certificat algébrique direct, notamment B exactement au seuil ; aucun raccourci si coin absent/masqué. `confirmed-diagnostic-missing` exige vrai F admis/provenance saine, huit coins comparés et manque dans LES DEUX modèles. Statuts différents malgré tolérance nodale passent en unresolved-model-disagreement. Tous les manques restent archivés ; aucune augmentation h28 pour obtenir du vert.

Alternative exacte possible pour storedTextureSupport : point, origine grille admise et nœuds f32 sont des rationnels dyadiques. Calculer chaque u=(point−node)/8 puis les huit poids et sommes A/B en BigInt mantisse×2^exposant, compare B directement au seuil dyadique exact. Ce certificat évite l’indécision artificielle à l’égalité sans ajouter de tolérance. La division A/B devient un rationnel général : présentation f64 avec enclosure distincte, jamais arrondi utilisé pour décider B. L’option f64 outward+certificat constant demeure acceptable ; choix à arrêter avant code, aucune exécution ici.

Le modèle solids=[] est sans occultation : publier bac/ENV/guide/bodies/rocks/assets, ne pas l’assimiler à la visibilité réelle. Owner1 n’est pas un masque A/B. La présence de solides déclarés partiels ne devient pas certifiée dans cette tranche.

## Budget, API autonome et rouges

F-only : résident336Q+2U+20fwfh, stage320Q, plus131072B nodal réservé. Exemple historique Q48/U256/fw640/fh480 : résident6 160 640B et stage15 360B. Utiliser les dimensions effectivement observées, jamais celles supposées du canvas. Ajouter M4/proxy/champ, sources/stages/candidats/retirés réellement coexistants ; pas de double compte DI ni disparition de ressources avant destruction. Préflight commun/scopes et cleanup enfin ; copies hôte320B et tailles inconnues groupes/pipelines distinctes.

API proposée du NOUVEAU module, aucun changement aux anciens exports :

- `declareBoundaryCandidates({source,producerInputs,guide,profiles,policy})` : candidats/poses/classes/minima ;
- `declareBoundaryQueries({candidates,observedInputs,width,height}, {maxQueries:48})` : seules queries F ;
- `classifyBoundaryFragment({query,record,inputs,reference})` : comparateur acquis, catégories f64 et limites explicites, aucune raison GPU fabriquée ;
- `declareSupportNodes({queries,records,fieldPlan,sourceIdentity}, {maxNodes:512})` : union géométrique complète avant A/B ;
- `auditBoundarySupport({selection,nodeWords,source,fieldIdentity})` : bits GPU, référence fullalive, comparaisons nodales, deux modèles ;
- `boundaryOracleSelfReport()` : nouvelles mires indépendantes, import sans exécution.

Rouges annoncés sur COPIES de preuve : pi/slot/origine/point croisés malgré t correct ; owner1/2 inversés ou priorité perdue ; mauvais côté inside ; coin/canal A/B permuté, stale identity/fieldRevision/domaine, point accepté omis ; ratios c interpolés avant A/B sur variation discriminante ; voisins/sources de référence tronqués ; budget513 silencieux ; seuil B inférieur/égal/supérieur. Les catégories near/lip/q1.08 peuvent avoir mires pures calculables sans prétendre vrais fragments GPU. Chaque rouge doit avoir une donnée discriminante établie avant résultat, être archivé et rester une mutation de diagnostic nommée. Aucun attendu/tolérance changé après rouge.

Parent doit approuver contrat/next et APIs avant implémentation ; puis gel commun, syntaxe/lint, nouvelle CPU dénombrée avant outputs et GPU séquentiel. Dans cette passe, seul ce nouveau plan a été écrit ; aucun runtime ni module exécutable nouveau.
