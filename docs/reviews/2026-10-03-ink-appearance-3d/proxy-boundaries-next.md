# M5-P — plan exécutable fragment-boundaries

Préparation du 3 octobre 2026, checkpoint `7f17712a9a1d2b1c16a22ccece50181a76a7c575`. Lire [le contrat](proxy-boundaries-contract.md). **Aucune exécution de ce lot acquise.** Parent seul lance CPU puis GPU sous Portly, après revue et gel. Sol implémente de nouveaux harnais diagnostiques ; l'oracle indépendant ajoute de nouveaux fichiers ; aucun ancien input, API produit, shader ou test n'est modifié.

## Enveloppe arrêtée : 24 observations frontières au maximum

Pour chacun des quatre couples 600/12 000 × SSFR/hybride : trois sessions de base neuves, une observation chacune, puis une session d'émission neuve à trois checkpoints. Soit **16 sessions/devices et 24 observations frontières maximum**, pas des bundles de caméras cachés. Chaque observation a une seule pose, une seule publication réelle courante, **≤48 queries F-only** sous le plafond absolu96 et un cache commun ≤512 nœuds. Aucun R global/isolé, lattice, replay ni bridge half dans ce nouveau scope. Aucun retry dirigé par pixels/catégorie/B. Une nouvelle tentative modifiant les entrées est une nouvelle campagne après conservation du rouge/non-acquis.

La préparation privilégiée lit les buffers canoniques/smooth/G/draw/guide **sans frame préliminaire**, via des copies readonly déclarées. Elle n'appelle pas `H.observe` pour obtenir silencieusement une première frame puis en rendre une seconde à la pose choisie. Si une frame préparatoire s'avère indispensable à des paramètres d'API, elle doit être déclarée avant code/gel, comptée dans un total séparé de frames exécutées et attribuée « préparation, aucune qualification frontière » ; les24 ci-dessus ne seraient alors pas24 publications totales. Aucun nombre de préparations adaptatif selon les résultats.

| Profil | Préparation physique bornée | Entrées visuelles fixées | Cibles, sans promesse d'admission |
| --- | --- | --- | --- |
| `wall-15` | Population exacte cible ; trois pas initiaux DT=1/120 | ptR15 ; caméra hors d'une face choisie par règle d'inputs | owner1 front ; reach15 et isolation observés sur les candidats secondaires |
| `bulk-15` | Population exacte cible ; quarante pas au total DT=1/120, robinet off | ptR15 ; vrai guide64, waterLevel=.7*boxMax.y, dans SSFR comme hybride ; caméra supérieure oblique | owner2 front, sans priorité solidClip ; isolation dense ; guide réel explicitement déclaré |
| `reach-32` | Population exacte cible ; trois pas DT=1/120 | ptR32 ; caméra extérieure visant le candidat de reach maximal | vrais points périphériques, support éventuel manquant ; extrêmes d'isolation |
| `birth-inside-0` | 32 naissances réelles ; checkpoint immédiatement après le pas d'émission | ptR15 ; pose intérieure décalée décrite ci-dessous | front discard/back accepté ; nouvelle population complète, sans camouflage du near raster |
| `birth-near-12` | Douze pas supplémentaires fixes, robinet off | ptR15 ; pose near avec δ=.001 u | rejet/acceptation près de .002 si effectivement observés ; catégorie ouverte si un côté manque |
| `birth-lip-24` | Douze pas supplémentaires, soit24 depuis émission | ptR15 ; vue oblique du robinet/plafond | lip actif/inactif et clip-résidu, uniquement si le trajet exerce réellement ces décisions |

Le guide de `bulk-15` est une variante d'entrée explicite, pas un changement tacite d'un rendu SSFR sans guide. Le niveau, la résolution, les frontières et les pas du vrai guide sont archivés. L'objectif owner1 n'exige pas les cinq faces : il choisit une face parmi elles et ne qualifie que celle réellement rencontrée. Une preuve des cinq faces serait un scope supplémentaire.

### Émission à population finale exacte

Initialiser le vrai contexte à population **finale**600/12 000, CAP12 000 et boîte dimensionnée pour cette population, M4 sain. Puis appeler sous lease le vrai `resetPassiveInkWater((finalCount-32)/finalCount)` : nouvel epoch et census attendu568/11 968, sans changer ensuite la boîte pour la population réduite. Archiver ce reset et vérifier son census avant émission ; un arrondi ou résultat différent refuse la fixture sans correction de N. Avant émission : archiver source pleine CAP, IDs vivants, dt, débit/accumulateur et domaine réel. Configurer l'émetteur matière via sa vraie API ; `tap.acc=0` doit résulter de l'état initial/off, pas d'une réparation après sortie. Régler tap.on=true, rate=3840 ; exécuter **un pas DT=1/120**, puis tap.off. La source utilise l'accumulation et les naissances historiques ; ni N, ni alive, ni c, ni IDs, ni positions ne sont écrits par le harnais pour en imposer le résultat.

Aux checkpoints0/12/24, `syncTelemetry` et validation M4 précèdent l'acquisition. Exiger census GPU/snapshot plein exactement600/12 000 et exactement32 nouveaux IDs au checkpoint0. Une divergence est archivée et interdit la qualification correspondante ; aucun ajustement de débit, nombre de ticks ou quota. Le delta d'IDs, déterminé depuis l'entrée matière avant F, sert à repérer les nouveaux porteurs après réordonnancement ; jamais l'ancien slot présumé stable.

Il n'est pas garanti que les newborns restent dans la région de lèvre à un checkpoint donné. Les trois timings sont néanmoins conservés ; aucune recherche de « bon instant ». La scène est attribuée à cette fixture d'émission, pas au nominal de la tranche précédente.

## Règles de candidats, poses et pixels

Calculer les descripteurs attendus depuis les vrais buffers/plages d'inputs, sans lire le paquet GPU des descripteurs pour les sélectionner. Matrice effective M=G*sc. L'extent axial d'enveloppe est la norme de la ligne de M inverse ; le rayon **radial** dans une direction unité v vaut `1/||M v||`. Ces deux quantités ne sont pas interchangeables pour une pose inside.

Rangs déterministes, tie-break pi croissant :

1. wall : candidats d'ellipsoïdes réellement coupés par une face, rang par distance signée centre→face, puis ordre de face `xmin,xmax,ymin,zmin,zmax`, puis pi ;
2. bulk : prédicat historique complet vrai selon rawCenter/G/guide/ENV/selection, puis distance à la paroi, puis pi ;
3. reach : maximum des trois extents effectifs, décroissant puis pi ;
4. isolation : n minimal et maximal, puis pi ; conserver les classes n≤4,4<n<16,n≥16 distinctes ;
5. émission : chercher d'abord parmi les32 IDs réellement nés encore vivants, puis leurs pi effectifs. Pas de substitution par un ancien porteur si la catégorie « newborn » est absente.

Les six quotas sont exactement, dans cet ordre : **primaire du profil, reach maximal, isolation minimale, isolation maximale, lipInside, lipOutside**. Les deux dernières listes classent les candidats respectivement dans/hors le rayon XZ22 depuis les seules entrées, par proximité au rayon puis pi. Prendre uniquement le premier élément admissible de chaque liste, avec tie-break pi croissant ; dédupliquer les pi en gardant la première occurrence. Un quota vide ou dont le premier élément duplique un précédent reste vide : ne pas chercher le second pour remplir les six. Publier les listes, premiers choix, doublons et absences avant outputs. Une singularité/fallback est publiée comme non admissible, sans substitution tardive.

Poses de référence, sans toucher `_viewProj` (near5/far6000) :

- wall : eye=centre+normale extérieure de la face×max(120,2*reach+32), regard vers le centre ; face choisie une fois ;
- bulk : eye=centre+normalize([1,2,1])×max(120,2*reach+32), regard vers le centre. Ce choix vise un premier hit libre ; seul l'owner réellement observé décide ;
- reach : même direction oblique `[1,2,1]`, distance max(120,2*reach+32), regard centre ;
- inside : choisir l'axe monde de rayon radial maximal admissible, ordre X/Y/Z pour égalité ; eye=centre−.9*r_axis*axe, regard+axe. Exiger depuis les entrées q(eye)<1 avec borne admissible et profondeur du plan billboard `.9*r_axis>5`. Sinon ne pas créer un témoin inside ;
- near : même choix radial, eye=centre−(r_axis+.001)*axe, regard+axe, plan strictement>5 ; δ=.001 est un déplacement d'entrée, **pas une tolérance de loi**. Les endpoints réels peuvent déplacer la racine : aucune acceptation near présumée ;
- lip : viser le centre d'un candidat newborn choisi par proximité XZ au tap et par proximité de son intervalle vertical au plafond effectif, depuis la direction oblique `[1,2,1]` à la même distance extérieure. Si aucune entrée ne peut exercer l'extension, annoncer catégorie non admissible.

Les vecteurs sont convertis via les vrais yaw/pitch/flyEye du renderer ; les paramètres réellement uploadés font autorité. Un axe vertical caméra dégénéré exige une variante de yaw/pitch déterministe prévue avant résultats ou une non-admission, pas un remplacement post-sortie.

Déclaration **F-only** : pour les six instances au maximum, quatre cibles×front/back, soit48 F au maximum. Les quatre offsets caméra sont exactement **`[0,0]`, `[.35,0]`, `[0,.35]`, `[-.35,-.35]`**, appliqués au pad historique et à la base caméra, dans cet ordre. Aucune construction de section ellipse/face supplémentaire dans cette première tranche. Une éventuelle recette de sections ou de q ciblé de part et d'autre de1.08 relèvera d'un scope futur séparé ; near/lip/résidu peuvent rester non acquis ici. Aucune bbox seule n'est une admission.

Projection→pixel utilise la règle préexistante floor et **fw/fh effectifs du packet courant**, sans snap vers un fragment connu. La taille canvas/bw/bh ne permet de supposer ni fw640 ni fw320 ; la publication est l'autorité. Le manifeste signale derrière caméra/hors viewport et garde le dénominateur. La sélection peut employer la référence analytique des inputs pour viser des catégories ; elle ne peut lire ni F/R, ni A/B, ni c pour choisir.

## API et réutilisation bornée

Nouveau runner et module browser indépendants ; ne pas modifier le dispatcher acquis ni ses helpers. Imports readonly des exports historiques pour initialisation, scopes, instrumentation et **chaîne WGSL F80 acquise**. Pas d'allocation du bridge/load R. Aucun nouveau hook/raison de branche GPU dans ce lot. La classification s'appuie sur admission booléenne et tuple F80, référence indépendante et enclosures justifiées. **Trace128 reportée à un scope ultérieur** ; aucune extension de stride dans la première campagne boundaries.

API proposée, à maintenir cohérente entre les deux auteurs :

- `proxyBoundaryCases()` décrit les16 sessions et leurs24 observations maximales ; `runProxyBoundaries()` rapporte l'exécution et la matrice des qualifications, sans exécution à l'import ;
- `declareBoundaryCandidates(inputs, policy)` produit candidats, scores, pose et refus depuis les entrées ;
- `declareBoundaryQueries(candidates, publishedInputs)` fige les≤48 requêtes F sous plafond absolu96 ;
- `classifyBoundaryFragment(query, record, inputs)` appelle le comparateur historique intact et produit séparément catégorie de référence, éventuelle enclosure et statut ;
- `declareSupportNodes(queries, qualifiedF, fieldPlan, identity)` ne reçoit aucune donnée A/B et produit la sélection ordonnée de tous les coins ;
- `auditBoundarySupport(selection, rawNodeWords, fullSource, fieldIdentity)` compare les nœuds et rapporte les deux modèles de support sans qualifier le natif ;
- `boundaryOracleSelfReport()` expose les nouvelles mires pures ; nombre attendu donné explicitement au runner parent.

Les auteurs peuvent renommer les APIs dans leurs nouveaux fichiers avant gel, mais doivent publier la correspondance sans changer ces frontières ni qualifications.

## Orchestration champ + F + huit nœuds

1. Acquérir source pleine CAP et inputs producteur sous lease, par copies readonly sans frame cachée ; sélectionner profils/candidats depuis ces entrées et les paramètres host prévus pour l'option déclarée. Revalider publication après les préparations async. Les copies source/draw/G/guide sont des preuves d'entrée ; aucune map de pixels n'a eu lieu. Les paramètres prédits devront correspondre aux vrais uniforms f32 du packet, sinon refus de provenance : pas de recalcul des choix depuis les descripteurs GPU.
2. Définir le domaine Δ8 avant F : union du domaine physique+sortie réelle avec p±28 de tous les vivants et les enveloppes d'inputs de tous les proxies du draw exhaustif. Padding arrondi vers l'extérieur, h28 inchangé. Archiver dimensions, H/V et budget ; domaine excessif refusé avant création. Une enveloppe non résolue est publiée, un futur point hors domaine reste non acquis et n'est pas manque confirmé. Les bounds servent ici à dimensionner, jamais à certifier le raster.
3. Préparer le vrai field owner via `inkFieldResourcePlan3D`/`InkFieldGpu3D.create`, budgets incluant tous les autres propriétaires. Dans l'encoder de la vraie frame à la pose déclarée, callback synchrone sous borrow canonique : encoder le noyau acquis, proxy et preuve source associée ; submit par la frame avant retour du borrow. Valider DI et égalité des sources fullCAP utilisées par champ/proxy. Aucun nouvel encode field après lecture F.
4. Confronter les paramètres host utilisés pour les choix aux vrais uniforms de cette publication renderer, et archiver ces paramètres/queries avant F. Employer **seulement F80 diagnostique intact** pour ces requêtes ciblées, avec les mêmes bindings réels, records bruts et contrôles de provenance. La vraie frame fournit les inputs mais aucune répétition/lecture de ses cibles natives n'est revendiquée ici. Les opérations readback ne deviennent pas des frames produit.
5. Lire/map F sous lease ; avant getMappedRange vérifier source/M4, renderer/proxy/pipelines/guide et champ/revision. Conserver les résultats de tous les comparateurs, y compris rouges. La déclaration nodale n'admet que les vrais F acceptés, uniques et de provenance/loi comparées.
6. Archiver la sélection géométrique des coins avant A/B. À travers `withField`, encoder les copies 1³ à offsets256*k. Le staging maximal131072B est déjà réservé. Après map, mêmes gardes **avant lecture**, archive brute et coordonnées, puis audit f64 plein CAP.
7. Archiver bilan par catégorie, erreurs, modèles de support et ressources ; unmap/destroy en finally, owners et stages retirés du ledger à destruction réelle. Publier cleanup avant assertion finale.

La caméra/guide changent seulement après la clôture de l'observation précédente. Le field peut être réutilisé uniquement pour une source canonique inchangée et un domaine déjà admissible ; un nouveau field après pas/émission a une nouvelle identité/revision. Aucune composition de deux points portant des publications différentes n'est présentée comme une image simultanée.

## Mémoire à réserver avant encode

F-only F80 : résident `336Q+2U+20fwfh`, staging `320Q`, Q≤48. Aucun contrôle `3QU` de lecture R. **Exemple uniquement** Q48,U256,fw640,fh480 : résident6 160 640B, staging F15 360B. Ajouter staging nodal131 072B **même si la sélection finale utilise moins de512 coins**. Les dimensions réellement allouées suivent le packet ; cet exemple ne les impose pas. Le champ utilise sa vraie formule/domains et la DI64 incluse. M4/proxy sont vivants simultanément. Sans copie source encore vivante, pic de cette phase = R_M4+R_proxy+R_field+R_F+320Q+131 072 ; les sources/G/guide/draw copies et leurs stages doivent être ajoutés tant qu'ils existent. Pas de présomption de domaine nominal identique pour ptR32 ou émission.

Publier également le pic de la phase source et toute coexistence candidat/ancien. Le budget32/64Mio est commun ; ressources physiques/renderer déjà possédées sont distinguées des copies privées, pas recomp­tées comme nouveaux buffers M5. Aucune revendication de borne mémoire totale pilote. Les limites device/copy/texture/storage et scopes précèdent toute allocation ; les groupes/pipelines sont listés sans taille inventée.

## Gates et ordre de recette

Avant gel : revue source des nouveaux fichiers, API/strides/ledger cohérents, manifeste de24 observations et nombre de nouvelles mires. L'ancien F80 WGSL est hashé comparativement, le noyau field acquis également ; sources/tests historiques inchangés. Les anciens shaders load/R ne sont pas rejoués pour acquérir un statut natif.

Parent : (1) syntaxe/lint nouveaux MJS ; (2) CPU nouvelles mires avec nombre exact et hashes avant/après ; (3) GPU sessions séquentielles, éventuels sous-scopes base puis émission explicitement attribués ; (4) intégrité des bruts/metadata/chaînes compilées, revue finale. Aucun retry structurel, aucun délai d'assertion augmenté.

Une session qui revendique l'utilité globale doit avoir ≥1 F unique accepté/provenance comparée **par phase**, sur ses observations déclarées, ainsi qu'au moins un point F avec ses huit coins GPU de même identité comparés. Une observation inside peut avoir seulement un back accepté ; elle ne remplace pas le minimum front de la session. Publier les minima spécifiques du contrat par catégorie/couple indépendamment de cette utilité. Le statut du job, la fidélité des tuples, la comparaison nodale, les manques de support et l'acquisition des catégories sont des colonnes différentes. `ok` d'exécution ne se renomme pas « frontières acquises » si une catégorie manque.

Les contrôles rouges de copies de preuves sont conservés séparément des observations saines. Aucune assertion historique qui échoue ne se transforme en unresolved opportuniste. Seules les ambiguïtés mathématiques et admissions déclarées avant résultats portent ce statut. Les catégories absentes sont non acquises ; les témoins de manque h28, s'ils existent, constituent une conclusion utile et conservée, pas un motif pour changer le noyau.

Les futurs scopes rayon/gagnant natif, visibilité opaque/BVH, G/O et apparence attendent. Aucun résultat de ce plan n'est encore exécuté. **Contrat/plan prêts pour implémentation bornée ; GEL documentaire après les arbitrages finaux du parent du 3 octobre.**
