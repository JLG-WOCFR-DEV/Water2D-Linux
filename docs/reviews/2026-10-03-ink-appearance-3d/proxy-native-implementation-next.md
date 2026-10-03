# Front natif observé N1 — plan au checkpoint RT3 d8b9a77

3 octobre 2026 — Sol. Plan après arbitrage parent : `native-observed-front-point-v1`. Le contrat Astra a été gelé et le nouveau module `inkNativeFrontGpu3d.ts`, le hook borné Render3D et 12 tests d’ownership logiciels sont maintenant préparés. Aucun shader historique, harnais acquis ou ancien oracle modifié, aucun runtime exécuté par Sol. M5 reste incomplet : aucune apparence volumique, optique O, provenance back ou identité du winner historique acquise.

## Front réellement produit

La passe `depth` de Render3D utilise `ellipsoidProgram.vs/fs`, le vrai BG0, ses plages et DRAW direct/indirect, target0 rgba16float et depth24plus avec LESS et depthWriteEnabled. Le fragment calcule `hit=ro+rd*tHit`, puis `clip=R.vp*vec4(hit,1)` et sa profondeur. Le winner est celui qui passe cette profondeur, pas un argMIN reconstitué depuis t_half. Un write storage dans fs ne prouve pas le passage du depth test.

`fieldA` possède COPY_SRC ; `fieldRaw` ne possède que TEXTURE_BINDING|COPY_DST. Le hook de copie doit lire fieldA juste après cette passe, avant les filtres qui réutilisent fieldA. Aucun usage de texture legacy n'est changé. Les anciennes preuves fieldRaw textureLoad/réencodage restent historiques.

Le back n'a pas de depth attachment. MAX compose séparément les quatre canaux de fsBack. ID non blendé, last-writer, atomicMax suivi d'un ID ou égalité half ne peuvent établir un winner structuré unique. Ce profil laisse le back explicitement non acquis ; son futur protocole exigera un ensemble exhaustif des contributeurs possibles, avec ties/multiplicité déclarés et budget full CAP avant effets.

## Profil retenu : un MRT uint

La nouvelle compilation instrumentée est distincte de la compilation legacy. Le shader export historique `ellipsoidProgram` reste byte-identique. Une transformation par ancres uniques ajoute seulement un varying flat pi et une sortie à FSOut ; retirer ces ajouts doit restaurer la chaîne historique byte-exact. Les expressions, conditions, clips, profondeur et target0 existants sont conservés. Aucune lecture de concentration ne participe à la géométrie.

La vraie passe front opt-in utilise deux attachments, même dimensions, viewport, multisample1, BG0 et DRAW :

| Attachment | Valeur |
| --- | --- |
| target0 rgba16float historique | o.dist historique, sans blending |
| target1 rgba32uint nouveau | bitcast(hit.x), bitcast(hit.y), bitcast(hit.z), `(pi<<16)|slot` |

CAP est admise dans [1,65536] avant création et avant frame. Pi et slot sont chacun <=65535 ; aucune troncature de population ou compression de f32. Toute source/DRAW GPU invalide reste un défaut explicite, jamais un packing alias accepté comme identité. Pour pi/slot hors CAP ou >65535, seul le tag émet un sentinel qNaN (hit.x) ; target0, depth et toutes les conditions/discards historiques restent inchangés. Le résultat complet est refusé après submission. Les gardes hôte prévisibles ne prétendent pas valider un contenu indirect GPU. Le clear du tag vaut zéro ; l'absence est établie depuis l'alpha target0, pas depuis un tag zéro qui pourrait correspondre au slot0/pi0/point0.

Le tuple est celui du fragment qui écrit réellement les deux targets dans **cette nouvelle passe native instrumentée**. Les ties de profondeur n'impliquent aucun minimum géométrique unique ; l'identité observable est celle de l'écriture effective de cette passe. Aucun replay ne réattribue ce tuple au pipeline legacy. Le hit f32 exporté sert directement à l'audit nodal A/B ; endpoint, rd, t f32, loi de normalize, rayon, interpolation, Snell et filtres finaux demeurent non acquis.

La validation de bytes par sample suit l'alignement des composantes : rgba16float coût8/align2, puis rgba32uint coût16/align4, total24B. Garde effective device `maxColorAttachmentBytesPerSample>=24` et `maxColorAttachments>=2`, sans nouvelle limite demandée au device. Les usages RENDER_ATTACHMENT|TEXTURE_BINDING|COPY_SRC et les sorties vec4u sont validés sous scopes. [Algorithme WebGPU](https://gpuweb.github.io/gpuweb/#abstract-opdef-calculating-color-attachment-bytes-per-sample), [formats et alignements](https://gpuweb.github.io/gpuweb/#plain-color-formats).

## Neutralité : comparaison entière du front

Après la vraie passe MRT et sa copie, un replay front utilise **le pipeline legacy existant**, le BG0/plages et DRAW exacts, les mêmes uploads Sph/ENV/R et la même source figée, sans nouvel upload ni pas physique. Il rend dans une texture rgba16float privée et un depth24plus privé avec les mêmes clear/LESS/write. Ce replay est une référence de valeurs ; il n'expose aucun ID historique.

Copier target0 native fieldA et la cible legacy privée dans deux buffers COPY_DST|COPY_SRC|STORAGE, avec le même pitch aligné256. Un compute de comparaison lit tous les pixels utiles et compare leurs mots u32 contenant les deux demi-valeurs ; le padding de ligne n'est pas comparé. Le header256B conserve les compteurs lus par un stage64B : total/admis/différents et défauts. Le résultat expose séparément status d’acquisition et neutrality equal/different ; complete ne certifie pas la parité. Aucune tolérance de pixels n'est ajoutée. Nonfinite/FTZ/zéro-signe dont la provenance n'est pas portable restent explicitement typés ; ils ne deviennent pas un point qualifié par hasard.

Les gates c=0 et injection sous physique/guide/caméra/options identiques portent sur tous les pixels front et la géométrie des tags. La parité target0 ne prouve jamais le winner legacy. Le back inchangé reste hors de la qualification de provenance N1. Toute observation doit avoir un minimum utile prédéclaré, sinon non acquise ; aucun choix de query après les outputs.

## Ledger front exact avant création

P=fw*fh, S=alignUp(8*fw,256)*fh, U=alignUp(64,device.minUniformBufferOffsetAlignment), Q<=8 queries prédéclarées. Dimensions du vrai packet faisant autorité, pas de division écran supposée. Aucun pipeline/bindgroup n'a de taille portable en octets ; ils restent sous scopes.

| Ressource propre N1 | Résident octets |
| --- | --- |
| Tag rgba32uint full image | 16P |
| Texture replay legacy front rgba16float + depth24plus | 12P ; depth4P est estimation logique, pas mesure driver |
| Deux buffers de copies full target0 pour comparaison | 2S |
| Header et compteurs persistants | 256 |
| Uniforme contrôle comparaison | U |
| Stage diagnostic comparaison permanent | 64 |
| Stage sparse : tag16B à256q + target0 natif8B à256q+16, copies1x1 avant filtres | 256Q |

Résident N1 = **28P+2S+320+U+256Q**. À640x480,Q8,U256 : **13 519 424B**. Le stage de comparaison et le stage tags sont déjà inclus, même lorsqu'ils ne sont pas mappés. Le bloc sparse par query contient six mots utiles : tags[0..3], puis deux u32 portant les quatre canaux half natifs. Les offsets des copies sont divisibles par leurs tailles de blocs texel ; bytesPerRow256, une seule ligne. Les bytes restants ne sont pas interprétés. Aucun buffer GPU de queries n'est nécessaire : les coordonnées host privées sont le manifeste et servent aux copies. Aucun miroir GPU Sph/ENV/R n'est ajouté.

Options diagnostiques explicitement réservées avant leur premier travail : archive entière des deux target0 = stage2S ; archive tags complète = stage alignUp(16fw,256)*fh ; copies sources pleine CAP selon les layouts M4 demandés par le harnais ; coins A/B = stage131072B maximum512 copies1x1x1 offset256. Si ces stages coexistent, leurs bytes s'ajoutent tous. Les copies host owned sont séparées du ledger GPU.

Les coordonnées hors viewport restent dans le manifeste : aucun remplacement, copies omises, stage préalablement vidé et statut out-of-viewport. Ajouter le résident/simultané réel M4 (ses limites8/16Mio restent), proxy, champ AB, stages déjà actifs et owners retirés. Admission commune <=32Mio résident et <=64Mio simultané, candidat+ancien compris. Aucun stage optionnel après résultat non budgété, aucun map par frame imposé. Un resize/rebind prépare et valide entièrement le candidat avant publication ; un refus garde l'image précédente complète. Le format/bytes logiques des ressources renderer legacy restent dans leur ledger existant, pas déplacés pour faire entrer N1.

## API et branchement bornés

Nouveau module produit proposé `src/inkNativeFrontGpu3d.ts` : transformation source exacte, types/plan/owner opt-in. Adaptation de `src/render3d.ts` seule pour le choix local du pipeline front et attachment supplémentaire, puis le hook de copie/replay/compare avant filtres. Aucun shader physique, M4, champ, F80, R31 ou export ellipsoid historique modifié. Aucun coût OFF : ni owner, texture, buffer, stage, pipeline variante, replay ou compute nouveau.

API présente : `inkNativeFrontResourcePlan3D(capacity,fw,fh,maxQueries=8,alignment=256)` ; `InkNativeFrontGpu3D.create(device,gate,lease,plan,budget,signal?)` ; `prepare(inputs,legacyPipeline,legacyBG,signal?)` hors callback source/guide et hors frame ; `frameRequest([{pixel:[x,y],label?},...])`, passé comme sixième argument de `Render3D.frame(...,proxyRequest,nativeRequest)` ; `readDiagnostics(lease,signal?)` et `readQueries(lease,signal?)` ; `withCopies(lease,(actualBuffer,legacyBuffer,publication)=>...)` synchrone pour archives financées par le caller ; `invalidateSource()` et `destroy()`. Aucun staging complet ne s’alloue dans withCopies.

ReadQueries retourne publication, rawWords stride256B, queries avec tagWords4u32 + target0HalfWords2u32 + statut sampled/out-of-viewport et diagnostics. Ces copies sont owned. Diagnostic header : [0] marqueur, [1] faute sticky, [2] serial, [3] owner M4, [4] epoch, [5] materialRevision, [6..7] fw/fh, [8] pixels comparés, [9] admis, [10] différents, [11] tags invalides. L’absence d’erreur native ne remplace pas la validation du draw/index/alive/descripteurs et du proxy courant par l’audit indépendant.

Le renderer **ne remplace pas pipeSph public**. La passe choisit localement le pipeline instrumenté ; la publication N1 indique actualFrontPipeline, BG, targets0/1/depth réels, générations d'allocation du renderer et des tags, packet source8/serial/guide/options/caméra et coordonnées queries immutables. Sa closure isCurrent revalide ce producteur effectivement utilisé ; isSubmitted distingue l’encodage de la submission réellement effectuée et interdit une livraison jamais soumise ; un packet disant frontPipeline legacy n'est pas l'autorité suffisante du nouveau profil.

Prepare crée variantes/groupes sous scopes et lease explicite, revalide toutes identités/références après await. Preflight refuse busy/fault/stale/budget/CAP/layout/dimensions avant toute write de frame. Encodage dans la vraie frame, même lease/source borrow, jamais await dans callback. Livraisons gardées avant getMappedRange et après copies ; reset/rebind/resize/fermeture/device loss invalident immédiatement les identités. Ressources mappées retirées attendent leur libération ; lectures exclusives pendant toute l'opération.

Les huit queries sont choisies depuis les inputs avant tags/A/B. Le draw complet reste celui du producteur, même si seuls huit pixels sont lus. Pi/slot sont recoupés avec les codes/descripteurs capturés et le DRAW/census GPU. Aucun résultat accepté lorsque les flags source/proxy courants sont invalides. La méthode concrète de validation GPU avant livraison doit être scellée sans readback obligé par frame et sans alias sur données indirectes corrompues.

Archives brutes/intentions/source réellement compilée et SHA avant assertions ; rouges conservés, nettoyage effectif vérifié. Support nodal sélectionne tous les huit coins des points natifs admis et qualifiés, même source/domaine/fieldRevision, cache512 partagé avant A/B. Aucun filtrage par B/c, aucune largeur h28 changée. Les witnesses F acquis restent leur compilation distincte.

## Composition future reste séparée

Une enveloppe indépendante caméra/LOD devra examiner full CAP smooth/G, même les porteurs absents du draw courant. RecR affecte sc et la translation wallAdheredCenter ; appliquer1.15 aux seuls extents observés ne suffit pas. Unionner les centres/échelles admissibles selon tous les poids/options scellés, clips/lip/résidu1.08 et refuser les singularités non certifiées. Aucun h dérivé de B mesuré, aucun c(owner). h28/Bgeom.5, le point F manquant conservé et les preuves acquises ne sont pas requalifiés par N1.

Les signatures sont présentes et les 12 tests couvrent seulement ressources/scopes, préflight pur, spécialisation CAP, parité explicitement différente, queries hors viewport, stale avant accès mapped, faute persistante et retrait après fermeture/perte. Ils ne simulent aucun kernel/raster/point. Parent seul exécute logiciel puis GPU séquentiels sous Portly après gel commun source/harnais/oracle ; aucun résultat anticipé ici.
