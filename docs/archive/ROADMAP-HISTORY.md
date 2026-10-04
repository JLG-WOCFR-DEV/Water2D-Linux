> **Archive figée lors de la revue du 5 septembre 2026.**
> L’ordre actif, les statuts et les modèles/efforts sont dans [ROADMAP.md](ROADMAP-2026-10-03.md).
> Le texte ci-dessous conserve intégralement les 1 076 lignes de l’ancienne roadmap ; ses consignes de reprise sont historiques.

# Roadmap technique — Water2D

> **Reprise par Grok — 5 septembre 2026 :** commencer par
> [GROK-HANDOFF.md](GROK-HANDOFF.md) : état réel, roadmap R0–R13, sous-tickets,
> effort IA, critères et message de lancement. Le
> [bilan global](AUDIT-2026-09-05.md) conserve l’audit et l’état de l’art.
> Dernière vérification : **482/482 tests**, typecheck et lint verts ; build/GPU
> après extraction caméra à rejouer. R0 partiel, contrôleur R1 testé mais non
> intégré, oracle de contact inachevé. Implémentation suspendue pour passation.
> Les sections V/F ci-dessous sont historiques ; leur ordre ne remplace pas R0–R13.

Cette feuille de route met d'abord la qualité de mesure et la portabilité avant
l'augmentation du nombre de particules. Les efforts sont exprimés en jours-ingénieur
(j-i) et n'incluent pas la revue de produit. La revue de code, le debug, la
concurrence et les pistes à risque (MPM, XPBD, path tracing, textures,
underwater) vivent dans [`FUTURE.md`](FUTURE.md).

## Avancement au 5 septembre 2026

### V28 — cohérence des flotteurs, des reflets et du milieu

- **Reflet du canard corrigé** : le SSFR utilisait encore une sphère pour le
  reflet alors que l'objet direct était déjà un SDF orienté. Corps, tête, bec,
  ailes, queue et yeux passent maintenant par la même intersection locale,
  le même quaternion et le même albédo dans les deux trajets. Le matériau
  réfléchi évalue sa direction de vue depuis le rayon réfléchi, pas depuis
  la caméra directe. Les termes de contact écran et les caustiques SSFR ne
  sont toutefois pas encore intégralement reproduits dans le reflet.
- **Détails réellement visibles** : les yeux étaient entièrement enfouis dans
  la tête (distance du centre + rayon ≈ 0,81 rayon de tête). Ils affleurent
  désormais sa surface, avec des constantes communes aux tests et au WGSL.
  La bande de la balle est définie uniquement dans son repère matériel ; le
  déphasage lié à la vitesse angulaire SSFR, indépendant du quaternion, a
  été supprimé. Aucun changement de masse ou de poussée dans ce lot.
- **Reflets d'objets ajoutés au heightfield** : il ne réfléchit plus uniquement
  l'environnement. Une intersection au plus proche trace les mêmes flotteurs
  orientés, au-dessus comme au-dessous de la surface. La vue debug 21 est
  commune et s'appelle **reflets de scène** ; l'URL historique `ssr` reste
  compatible. Il s'agit de rayons analytiques/SDF, pas d'un SSR écran complet.
- **Objets immergés heightfield** : l'inspection du rendu mobile révélait une
  balle rouge trop saturée sous l'eau. La voie directe applique maintenant
  l'extinction spectrale sur la portion immergée caméra/objet. La réflexion
  intègre séparément objet ou fond → surface, puis surface → caméra, dans
  l'espace linéaire avant tonemapping. Le niveau local est approximé par un
  plan ; les occlusions du bassin et les rayons sortants sur une surface
  agitée demandent encore un transport plus complet.
- **Preuves conservées** : le défaut de reflet sphérique est visible dans
  `benchmarks/water-realism-audit-2026-09-04-reflection-before/` (2/2 exécutions
  valides, pas deux images qualifiées réalistes). Le diagnostic corrigé et
  ses rendus compagnons passent 4/4 dans `reflection-after/`, avec le même
  préfixe daté. La matrice `reflection-motion-final/` conserve les huit vues
  des deux flotteurs après 30 pas de déplacement, avant la dernière correction
  d'extinction heightfield. Ces instantanés ne prouvent pas encore la stabilité
  temporelle de leurs reflets.
- **Build final vérifié sur GPU** :
  `benchmarks/water-realism-audit-2026-09-05-reflection-verified/`, bundle
  `main3d-CFqF6_xk.js`, Chromium 151/NVIDIA Pascal : **8/8 captures et états
  runtime valides**, deux flotteurs après 30 pas, quatre angles × deux moteurs.
  La comparaison immergée montre que la balle et son reflet traversent enfin
  le même milieu ; le cadrage trop proche du ventre du canard reste visible.
  Ce lot ne rejoue pas la matrice temporelle de contact de 1 536 images.
- **Coût à surveiller, sans requalification abusive du budget** : sur les
  120 échantillons du self-test final, `render.shade` SSFR proche est à
  **7,64 ms p50 / 7,94 ms p95** (campagne mobile précédente : p95 8,75 ms).
  La passe finale heightfield proche est à **1,32 ms p95**, hors sa capture
  de scène et ses caustiques. Les p95 par passe ne s'additionnent pas en un
  p95 de frame ; le budget historique de 8 ms pour tout le rendu SSFR n'est
  donc pas requalifié. Le surcoût observé du reflet SDF dans le diagnostic
  proche était d'environ 0,42 ms p95 de shading, sans A/B bit à bit garanti.
- **Vérification logicielle** : **460 tests / 57 fichiers**, build TypeScript/
  Vite et contrôle du diff verts. Trois nouveaux cas d'oracle CPU vérifient
  que la caméra miroir et le rayon réfléchi retrouvent le même point SDF pour
  trois orientations du canard sur eau plane. Cela valide la géométrie de
  réflexion, **pas le contour attendu de contact** : cet oracle-là reste à
  construire, et les 55 images hors seuil de la matrice précédente restent
  rouges. Les ombres approximatives ne sont pas corrigées par ce lot.

**V28 reste ouvert.** Prochaine priorité : contour attendu indépendant et
occlusion, puis stabilité temporelle des reflets et coût du gros plan SSFR.
La frange claire eau/verre, les raccords sous-marins, le cadrage très proche
des flotteurs immergés et le décor simplifié empêchent toujours de qualifier
le preset moyen de premium. Les validations AMD/Intel/Apple restent ouvertes.

## Avancement au 4 septembre 2026

### Tranche réalisme multi-distance — V26 / V29 / F-8

- **Audit visuel rejoué à 1 280×720** sur quatre situations qui manquaient au
  protocole : face, extérieur du bac, vrai gros plan et caméra immergée. Les
  preuves avant/après sont dans `benchmarks/audit-v26-{before,after}/` et la
  planche comparative dans
  `benchmarks/audit-v26-after/comparison-before-after.jpg`.
- **Cause des « particules géantes » trouvée et corrigée** : le contrôle 2D
  `o_ptR=27` écrasait le rayon SSFR 3D prévu à 15, tandis que l'anisotropie
  autorisait un allongement ×4. Le rayon 3D est désormais indépendant (15 par
  défaut), l'allongement borné à ×2,2, et le renderer lit enfin les centres
  lissés Yu–Turk (`smoothBuf`, avec `w` conservé) plutôt que les positions
  brutes. Le gros plan ne se transforme plus en aplats/stries de noyaux.
- **Immersion dédiée** : tous les renderers 3D entretiennent maintenant un
  heightfield 256² basse fréquence synchronisé au niveau d'eau. En SSFR il sert
  de guide optique (normale calme, waterline et surface de sortie sous l'eau),
  sans remplacer les particules pour les impacts et projections. La caméra
  immergée ne tente plus d'interpréter la depth-map « front faces » depuis
  l'intérieur des ellipsoïdes ; elle applique Snell/TIR, Beer-Lambert,
  in-scattering et une poussière volumique ponctuelle non pixellisée.
- **Masque/composition V26** : profondeur brute ré-ancrée lorsque le filtre
  diverge à la frontière du verre, ménisque limité à la vraie ligne d'eau,
  écume au repos supprimée autour des corps, composantes d'écume réunies par
  union bornée. La vue `wallSheet` est quasi noire au repos ; la frange claire
  résiduelle vient surtout de l'interface eau/verre et non de l'écume.
- **Caméras reproductibles** : `front`, `oblique`, `close`, `far`, `outside` et
  `underwater` ne sont plus écrasées par la vue locale persistée. Elles forment
  désormais la matrice minimale de contrôle visuel.
- **Vérification de la tranche** : 429 tests sur 429 passent, le build de
  production passe, et les shaders WebGPU ont compilé à l'exécution dans les
  vues de contrôle SSFR et heightfield (`front`, `outside`, `close`,
  `underwater`, `far`), sans erreur console.
- **F-4 livré — épaisseur géométrique** : une passe analytique conserve la
  profondeur arrière maximale des sphères ou ellipsoïdes. Le shader emploie
  désormais `backDepth - frontDepth` pour Beer–Lambert dans le volume continu,
  avec l'épaisseur additive uniquement comme garde-fou pour les gouttes
  disjointes. La vue debug `backDepth` rend ce contrat inspectable.
- **F-4 livré — interfaces du bassin** : le verre distingue air/verre
  (`F0≈4 %`) et eau/verre (`F0≈0,36 %`) au lieu d'un overlay pouvant atteindre
  64 % d'opacité. La vitre reste perceptible aux angles rasants sans fabriquer
  une paroi laiteuse devant l'eau.
- **F-9.2 livré + décor préfiltré** : accumulation temporelle à huit phases
  subpixel, reprojection par la matrice caméra précédente, clamp du voisinage et
  rejet par profondeur reprojetée. Les mouvements normaux de caméra gardent
  l'historique ; seuls les sauts, sorties d'écran et changements de surface le
  rejettent. Le carrelage dispose d'une chaîne de mipmaps albédo / normales
  renormalisées avec LOD explicite, ce qui réduit le moiré réfracté.
- **F-1.1 / F-3.1 livrés — réflexion et assise du décor** : l'environnement
  HDR commun possède cinq niveaux préfiltrés GGX. Le SSFR choisit la rugosité
  selon l'écume et le heightfield selon sa courbure ; le verre utilise aussi
  une réflexion microfacette au lieu du mip miroir. Les petits niveaux sont
  empaquetés sur 256 octets par ligne pour rester portables WebGPU. Le
  carrelage n'emploie plus de hash indépendant par texel : ses variations sont
  continues, ses normales plus sobres, et une AO analytique ancre le bassin au
  sol.
- **F-1.2 / F-3.2 livrés — atmosphère et studio PBR** : le bruit directionnel
  de l'ancien ciel est remplacé par une atmosphère continue Rayleigh/Mie avec
  horizon, soleil HDR et hémisphère sol. Métal, cadre, enduit, plage, rochers et
  flotteurs partagent désormais une réponse PBR (irradiance, réflexion GGX
  préfiltrée, rugosité et soleil direct) ; le décor extérieur reçoit un voile
  atmosphérique avec la distance. La diffusion sous-marine a été réduite pour
  conserver du contraste plutôt que fabriquer un aplat cyan.
- **F-7.1 / F-7.2 livrés — flotteurs cohérents dans les deux renderers** : la balle
  tourne réellement avec son quaternion et sa bande suit la matière ; canard,
  balle et rochers emploient la ligne d'eau réelle et un matériau mouillé. Le
  canard visible n'est plus l'empilement de ses proxies : SSFR et heightfield
  partagent une union SDF lissée orientée (corps, cou, tête, bec, ailes et
  queue), bornée par une sphère avant raymarch. Les yeux restent des détails
  analytiques et la balle conserve sa sphère, géométriquement juste. Les masses
  par défaut sont calibrées sur le volume visuel du canard et sur une balle
  creuse : le dos et la tête émergent, y compris à faible gravité. Mouillage et
  ligne de contact utilisent maintenant les mêmes fonctions dimensionnées par
  le rayon et la même hauteur locale dans les deux voies. Le contour côté eau
  est évalué sur la SDF visible, pas sur la sphère de flottabilité. Le sillage
  est un V orienté par la vitesse horizontale, ondulé et borné à la peau de
  surface ; son facteur de mouvement est nul au repos. La voie heightfield
  privilégie une variation de rugosité discrète afin d'éviter deux traits blancs.
- **F-9.3 livré — mouvement des objets et historique TAA** : la passe temporelle
  conserve désormais les poses courante et précédente des huit corps. Un masque
  réactif, calculé autour des deux empreintes et sensible au déplacement comme
  au quaternion, annule localement l'historique sur apparition, disparition,
  translation ou rotation. L'eau et le décor gardent leur accumulation ; le
  canard/la balle ne laissent plus de silhouette fantôme. Cette solution évite
  une coûteuse motion-vector texture dédiée tant que le rejet local suffit.
- **Réfraction heightfield et couplage stabilisé** : une prépasse capture le
  bassin, le décor et les objets ; la surface réfracte cette scène au lieu du
  seul carrelage, de sorte que les parties immergées restent visibles. Un
  flotteur ne nourrit plus une bosse périodique : seule son entrée dans l'eau
  crée une impulsion signée, puis l'onde s'amortit au repos.
- **Scènes de contrôle reproductibles** : `renderer`, `preset` et vue fournis
  dans l'URL ne sont plus écrasés par les réglages locaux ; une scène explicite
  `duck`/`ball`/`rock` n'est plus remplacée par une sauvegarde vide. Les audits
  peuvent donc comparer exactement le même moteur, la même caméra et les mêmes
  objets après rechargement.
- **Transition air/eau + vitrage immergé livrés** : les termes Beer–Lambert,
  diffusion, rais lumineux, poussières et indice de réfraction entrent maintenant
  sur un fondu de 10 unités autour de la surface au lieu de basculer sur une
  couture binaire. SSFR et heightfield composent les deux faces du vitrage selon
  le milieu réel (air/verre, eau/verre puis verre/air ou verre/eau), avec TIR et
  trajet absorbant depuis l'eau. Le heightfield transmet un studio analytique
  au travers de la paroi ; sa caméra immergée réserve davantage du cadre au fond
  et à la surface. Les vues `underwater`, `close` et `outside` compilent à
  l'exécution dans les deux voies sans erreur GPU/console.
- **Audit eau multi-distance reproductible** :
  `npm run bench:water-realism` capture en 1 280×720 les vues `close`, `far`,
  `outside` et `underwater` dans SSFR et heightfield, mesure luminance, contraste
  local, écrêtement et risque d'aplat central, et peut ajouter `duck`, `ball` ou
  les deux. Le passage matériel NVIDIA Pascal est vert 8/8 ; les preuves sont
  dans `benchmarks/water-realism-audit-2026-09-04-final-f72/` et les captures
  avec flotteur dans `benchmarks/water-realism-audit-2026-09-04-f72-duck/`.
  L'outil accepte aussi `--object-speed` et `--ssfr-view` pour exercer un vrai
  déplacement d'une frame et inspecter un masque. La matrice après F-7.2/F-9.3
  passe 8/8 dans `benchmarks/water-realism-audit-2026-09-04-roadmap-final/` ;
  le sillage mobile calibré est dans
  `benchmarks/water-realism-audit-2026-09-04-f72-moving-calibrated/` et sa vue
  `foamWake` dans `benchmarks/water-realism-audit-2026-09-04-f72-wake-mask-final/`.
- **Gate de ligne d'eau projetée livré — Astra, 4 septembre** : la vue
  `bodyContact` (25) isole dans SSFR et heightfield les termes de contact
  corps/eau réellement visibles, avec occlusion. L'audit mesure le masque à
  sa résolution native 1 280×720 et exige **95 % de couverture des colonnes et
  95 % des pixels dans une même composante connexe** (voisinage à huit) ; un
  masque absent ou trop petit échoue aussi. Un seul flotteur est mesuré par run pour ne pas compter l'espace
  entre deux objets comme un trou. Commande :
  `npm run bench:water-realism -- --angle close --objects duck --ssfr-view bodyContact`
  puis le même appel avec `--objects ball` et un autre `--output-dir`.
  Sur Chromium 151/NVIDIA Pascal : canard et balle × deux moteurs, **4/4 à
  100 % de couverture projetée** ; composante connexe principale entre
  99,78 % et 100 %. Preuves :
  `benchmarks/water-realism-audit-2026-09-04-waterline-duck-measured/` et
  `benchmarks/water-realism-audit-2026-09-04-waterline-ball-measured/`.
- **Niveau commun raccordé au fluide simulé** : le gate a d'abord détecté une
  balle sans ligne d'eau (0 % dans les deux moteurs). Son sommet GPU était
  vers 116,5, sous le guide volumique 126,94, alors que le SSFR la montrait
  émergée. La passe `renderPack` réduit maintenant la hauteur des particules
  sur 16×16 colonnes ; la médiane spatiale, augmentée d'un demi-espacement et
  lissée à la télémétrie 15 Hz, fournit le niveau commun aux matériaux SSFR et
  au heightfield. Le repli volumique subsiste si moins de la moitié du bassin
  est échantillonnée. Dans ces scènes, le niveau mesuré est **102,2–102,5**.
  La correction porte sur le guide de rendu ; masses, poses et forces gardent
  leur modèle existant. Les rapports rouges précédents sont conservés dans
  `benchmarks/water-realism-audit-2026-09-04-waterline-ball-diagnostic/`.
  La matrice finale passe **8/8** dans
  `benchmarks/water-realism-audit-2026-09-04-waterline-level-final/` ; les rendus
  finaux avec flotteurs passent **4/4** dans les dossiers
  `water-realism-audit-2026-09-04-waterline-level-ball-final/` et
  `water-realism-audit-2026-09-04-waterline-level-duck-final/` de `benchmarks/`.
  Vérification : **55 fichiers / 435 tests**, build TypeScript/Vite et contrôle
  du diff verts, captures et compilation WGSL matérielle inspectées.
- **Proxy physique composé du canard — Astra, 4 septembre** : six ellipsoïdes
  (ventre, tête, cou, deux ailes, queue), indépendants du SDF visuel lissé,
  remplacent la sphère pour l'exclusion des particules et les appuis aux parois.
  Le volume immergé de leur union est intégré sans double comptage sur
  446 points : **0,56012** fois le volume sphérique de référence, contre
  **0,56500** pour une intégration indépendante plus fine (écart **−0,86 %**).
  La masse historique 0,34 est conservée ; la densité effective est donc
  environ 0,61. Le canard repose désormais près de **y=99–100** pour une eau
  proche de 102, au lieu de flotter haut vers 118. Ni la forme visible ni les
  équations de poussée sphérique de la balle ne sont remplacées.
  L'hydrostatique utilise le plan de niveau mesuré ; la traînée particulaire,
  l'inertie et le rappel d'orientation historiques subsistent. Les contacts
  entre corps utilisent leurs appuis directionnels, pas un solveur SAT complet.
  Ce lot ne constitue donc pas encore un couplage rigide/fluide unifié.
  **Long-run GPU canard : 2/2**, 3 600 frames (60 s), 60 checkpoints par moteur :
  6 000 particules conservées, finies et dans le domaine ; centre vertical
  98,88–100,02, garde au fond minimale 79,81, vitesse finale 0,007/0,014.
  Les deux masques finaux ont couverture et composante principale à **100 %**.
  Preuve : `benchmarks/water-realism-audit-2026-09-04-duck-proxy-longrun-final/`.
  Le contrôle balle passe également **2/2 sur 60 s** : 6 000 particules finies
  et dans le bassin à tous les checkpoints, garde au fond ≥63,97, quaternion
  unitaire ; couverture finale 100 %, composante principale 99,94 %/100 %.
  La balle conserve son oscillation bornée (y85,97–98,84), sans prétendre à un
  équilibre parfaitement amorti. Preuve :
  `benchmarks/water-realism-audit-2026-09-04-ball-proxy-longrun-final/`.
- **Matrice stricte multi-angle/mouvement : qualification encore ouverte**.
  `npm run bench:water-realism -- --preview --waterline-matrix` (après build)
  capture canard/balle × SSFR/heightfield × close/far/outside × repos/vitesse X
  initiale 80 suivie de 30 vraies frames. Le build figé évite les rechargements
  HMR pendant un audit. La caméra immergée est exclue de ce gate, puisque le
  contour recherché peut être occulté ; elle reste dans la matrice de rendu.
  Rapport retenu : `benchmarks/water-realism-audit-2026-09-04-duck-proxy-matrix-final/`,
  **21/24**, dont heightfield **12/12** et les vues au repos **12/12**.
  Trois échecs mobiles SSFR restent rouges : canard close **94,95 % / 98,42 %**,
  balle far **97,14 % / 75,86 %**, balle outside **18,00 % / 41,67 %**
  (couverture / composante principale). Le cas balle far illustre pourquoi
  une projection presque complète ne suffit pas à qualifier la continuité.
  Les passes précédentes varient dans les cas rouges (22/24 avant proxy,
  21/24 au premier passage composé) : ces mesures ne prouvent ni une
  reproductibilité image par image ni l'absence de régression transitoire.
  Deux essais de contact local SSFR non concluants ont été retirés ; les
  rapports `mobile-contact-local/` et `mobile-contact-sdf/`, préfixés
  `water-realism-audit-2026-09-04-`, restent conservés. **V28 n'est pas fermé**.
  Vérification finale du code retenu : **56 fichiers / 443 tests**, build
  TypeScript/Vite, audit WGSL matériel et `git diff --check` verts. La matrice
  de rendu canonique passe **8/8** dans
  `benchmarks/water-realism-audit-2026-09-04-duck-proxy-canonical-final/` ; les
  vues finales close/far/outside passent **12/12** dans les dossiers
  `water-realism-audit-2026-09-04-duck-proxy-beauty-final/` et
  `water-realism-audit-2026-09-04-ball-proxy-beauty-final/` de `benchmarks/`.
  L'inspection confirme le ventre immergé et les deux flotteurs lisibles en
  vue proche ; le montant du bassin masque encore une partie du canard dans
  la vue SSFR extérieure. Ces passes techniques ne qualifient pas le preset
  « premium » ni le contour complet occulté.
- **Contact SSFR reconstruit depuis les profondeurs visibles — Astra** : le
  readback a mesuré, sur deux pixels voisins de la balle, un saut du décalage
  eau/corps de **+39 à −21 unités**, sans échantillon près de zéro. Un simple
  seuil de distance ne pouvait donc pas produire la ligne. Le shader détecte
  désormais les franchissements sur huit rayons voisins et confirme les
  candidats par intersection avec la géométrie visible. Corps opaque et eau
  composent le même terme. Côté eau, le point SDF proche est reprojeté et testé
  contre la première surface du corps : les bandes fondées uniquement sur le
  plan médian ne se prolongent plus derrière une aile cachée. Le traitement
  sous-marin conserve son guide de niveau, faute de profondeur SSFR arrière
  exploitable depuis l'intérieur. La caméra `outside` passe à yaw 0,40 /
  pitch −0,33 pour dégager le flotteur du montant, sans retirer le cadre.
- **Convergence du SDF visible renforcée, sans modifier le proxy physique** :
  le plafond de 40 pas abandonnait des intersections près des ellipsoïdes fins.
  Sur une région proche de 235×145 pixels, une référence CPU obtient
  12 602 intersections avec 40 pas, 12 867 avec 128 et 12 868 avec 512.
  Le budget commun SSFR/heightfield passe à **128**, avec les mêmes sorties
  anticipées et tolérance de surface. Il rétablit 265 intersections de cette
  région, sans prétendre éliminer toute erreur à incidence rasante.
  Le premier contrôle proche passe **64/64** dans
  `benchmarks/water-realism-audit-2026-09-04-contact-trace128-sequence/` ;
  cette réussite isolée n'est **pas** une qualification temporelle globale.
- **Audit temporel et diagnostic renforcés** : `--sequence-frames 64` mesure
  chaque image native, `--companion-views` conserve final/profondeurs et masque
  `bodyContactSources` (26 : rouge objet, vert eau) sur le même état physique,
  au départ puis au premier échec. `--profile` relève les passes GPU du
  self-test initial. Le temps matériau d'un audit dépend des pas simulés,
  pas du temps passé à enregistrer les PNG. Le contrôle runtime lit maintenant
  `__gpuHealth` : la fiche de profil effaçait `R3D_OK` du HUD limité à
  4 000 caractères et provoquait de faux échecs. Le rapport historique
  `benchmarks/water-realism-audit-2026-09-04-contact-temporal-matrix/` reste
  inchangé : ses 24 self-tests GPU étaient verts mais son statut global
  dépendait de ce journal tronqué ; **90/1 536 images** échouaient réellement
  au gate de contact. Les runs conservent désormais les noms des bundles
  chargés et un `progress.json` intermédiaire distinct du rapport final.
- **Qualification retenue après corrections** :
  `benchmarks/water-realism-audit-2026-09-04-contact-verified-matrix/`,
  Chromium 151/NVIDIA Pascal, bundle `main3d-DBBRvM2q.js` : **24/24 self-tests
  et états GPU valides**, **19/24 séquences de contact** et **1 481/1 536
  images** dans les seuils. Les 12 cas balle passent tous leurs 64 images.
  Les cinq cas canard encore rouges sont SSFR close repos (17 images),
  SSFR close mobile (8), SSFR far repos (23), heightfield close mobile (2)
  et heightfield outside mobile (5). Les deux cas canard extérieur SSFR
  passent 64/64. Les 55 images hors seuil restent des échecs, sans modifier
  les seuils ni les gommer par une moyenne ; les variations de trajectoire PBF
  entre campagnes empêchent de présenter ces comptes comme un A/B bit à bit.
  Le gate ancien 21/24 ne capturait qu'une seule image par cas : il n'est pas
  directement comparable à ce protocole plus exigeant.
  **454 tests / 57 fichiers**, build TypeScript/Vite et contrôle du diff verts.
  La matrice finale d'eau sans objet passe **8/8** (close/far/outside/underwater)
  dans `benchmarks/water-realism-audit-2026-09-04-contact-canonical-final/`.
  Le canard est aussi exercé sous l'eau dans les deux moteurs : **2/2** dans
  `benchmarks/water-realism-audit-2026-09-04-contact-underwater-duck-final/`.
  Cela valide l'exécution et les captures, **pas un rendu premium** : la frange
  claire au bassin et la simplicité/platitude sous-marine restent à améliorer.
- **Heightfield vu de l'extérieur corrigé** : la paroi n'écrit plus un aplat
  opaque devant la surface. La passe compose désormais décor/objets, eau puis
  verre alpha-Fresnel ; l'eau claire laisse davantage lire le fond et trois
  micro-ondes optiques cassent le rectangle uniforme sans toucher à la physique.
- **Heightfield immergé requalifié** : le sol, les parois et leurs réflexions
  traversent maintenant la même extinction spectrale. Le damier réfléchi sur la
  sous-face est préfiltré à incidence rasante au lieu de former des courbes
  topographiques ; la réflexion du vitrage est bornée après Fresnel et ses bords
  rendent le panneau lisible comme du verre. La caméra nommée `underwater` est
  recentrée et légèrement ascendante. Face à l'ancienne capture, le p95 de
  luminance heightfield passe de 0,750 à 0,602, le contraste local parasite de
  0,0186 à 0,0087 et la chroma moyenne de 0,232 à 0,411. Comparaison finale :
  `benchmarks/water-realism-audit-2026-09-04-underwater-reframed/`.
- **Encore ouvert avant de qualifier le preset moyen de premium** : le SSFR
  immergé conserve une zone centrale un peu uniforme ; le studio analytique du
  heightfield reste géométriquement simple malgré l'amélioration du milieu et
  du vitrage. Le canard SDF n'a pas encore d'UV/asset dédié. Son volume composé
  et son immersion sont validés localement, pas sur plusieurs GPU ni toutes
  les interactions. Le gate de projection horizontale ne qualifie pas tout le périmètre
  2D du contour immergé, ni tous les angles et instants ; le guide médian ne
  remplace pas non plus la reconstruction locale d'une surface agitée.
  La composante unique est un détecteur strict de fragments, pas une preuve
  indépendante de leur cause : sur le canard non convexe, il faut aussi
  distinguer une rupture de rendu d'une portion de ligne occultée par le corps.
  **Prochain sous-lot V28** : construire un contour attendu indépendant sur
  eau plane contrôlée, projeter son occlusion, puis comparer chaque portion
  visible aux masques temporels. Conserver les seuils actuels et les rapports
  rouges tant que cette distinction n'est pas prouvée ; ne pas épaissir ou
  effacer une ligne physique uniquement pour faire passer la métrique.
  Le TAA rejette maintenant l'historique des objets mobiles mais ne
  reprojette pas encore chaque point via une motion-vector texture. Ordre retenu :
  **résolution des échecs de contact aux angles/mouvements → qualification
  multi-GPU → éventuel asset/UV canard**.

- **Review code + UX/UI** livrée dans [`REVIEW.md`](REVIEW.md) : diagnostic,
  bugs (B1–B12), dettes (A1–A8), constats UX (U1–U10) et roadmap par axe
  (B UX, C eau 2D, D lumière 2D, E physique 3D, F rendu 3D, G solides,
  H heightfield, I perf) avec lots L1–L9 et efforts. Captures avant/après dans
  `benchmarks/review-2026-09-04/`.
- **Décision inversée** : la 2D n'est plus « stylisée, sans refonte ». L'axe D
  (SDF de scène, ombres douces, réfraction des faisceaux, radiance cascades,
  ciel HDR) devient P0 au même rang que V31/V26.
- **Corrigé pendant la review** — 2D : GI échantillonné à l'envers (V-flip),
  absorption par profondeur sous la surface (`surfDepth`, réglage
  « Absorption en profondeur »), écume éclairée au lieu d'émissive, anneaux de
  repos autour des rochers, plafond 30 fps → 60 avec rattrapage 2 pas/frame
  et auto-résolution relative. 3D : sommeil/amortissement/frottement exprimés
  en fonction de `dt` (`settleVelocity`, un seul amortissement par sous-pas ;
  4/4 scènes long-run vertes, repos strictement à 0), nappe hybride
  bilinéaire + normales centrées, couture d'immersion supprimée, test
  « caméra immergée » sur le niveau d'eau, pas de filtre SSFR borné en vol.
- **Corrigé après les audits (même journée)** — 2D : **Δp divisé deux fois
  par r** dans `sim.ts`/`wgslComp.ts` (colonne comprimée de 27 %, densité
  intérieure +25 % → +1,5 %, niveau d'eau +60 px, fluide « mou » disparu) ;
  cadence rAF sans tolérance (une image sur deux sautée, physique à ~0,67× du
  temps réel → 60 fps stables, 2D et 3D) ; noyau de cohésion d'Akinci
  discontinu et 14× trop fort pour les voisins directs (2D et 3D) ; lampe
  fantôme du select « Type » ; « Seule source » sans lampe = scène noire.
  3D : `LAMBDA_EPS3` 0,008 → 0,001 (surdensité post-projection 0,21 → 0,09,
  4/4 scènes long-run vertes), η de vorticité (différence des normes).
  UX : outil par défaut « Agiter » (glisser dans l'eau ne faisait rien en 2D
  ni en 3D), clic sur un objet = sélection + saisie.
- **Ouvert** : ≈ +8 % de surdensité intérieure 3D (ρ₀ réseau cubique, B1),
  s_corr/XSPH 3D à recalibrer (B20), parois attractives (λ non borné, B19),
  échelle physique lente en 2D et 3D, soleil 2D jamais occulté (B13), aucun
  fondu de transition au franchissement de la surface. Détail : `REVIEW.md`
  §1.3 (B1–B22). La paire profondeur avant/arrière SSFR est désormais livrée
  dans F-4 ci-dessus.

## Avancement au 3 septembre 2026

- **Q1/Q3** : `wgsl3d.ts` n'est plus qu'un assembleur (~38 lignes). Les sources
  sont `src/shaders/3d/{head,kernels,ssfrPass,shade}.ts` — Tint / DevTools
  pointent un fichier. Le bissecteur `?bisect` vit dans `src/bisect3d.ts`.
- **FUTURE T1–T3 (tranche code+optique, pas encore recalibrée visuellement)** :
  Env3 typé (`src/envUniform3d.ts`, plus de `env[12]`), flags 3D (`src/flags3d.ts`),
  labels WebGPU `ssfr.shade` / `sim3d.*`, audit CI des entry points (swizzle `.z`
  et appel d'un `@vertex`). Nappes : adhérence 0,45, LOD hash LCG, punch-through
  des nappes verticales. Underwater : fog spectral, 10 godrays, motes, caustiques
  renforcées. WW classé énergie+air, foam 0,4 s⁻¹ (~0,5–2 s). SSR robinet/objets
  (vues debug 21–23), ménisque/wet plus lisibles, HUD `[` `]` + `?debug`.
  Hybride **pas** défaut (nappe encore ~19 %). Recalage PNG v26 à faire sur Pascal.

## Avancement au 2 septembre 2026

- **Luna/Terra — V25 réalisme temporel livré sur Pascal** : cinq scènes SSFR à
  6 000 particules, deux angles et trois runs produisent 30/30 calibrations puis
  30/30 vérifications indépendantes dans Chromium 151 visible sur GTX 1070.
  Chaque run synchronise 64 frames, moyenne huit prélèvements de quatre masques
  et conserve onze vues debug. Le point zéro mesuré vaut en moyenne 33,90 % de
  nappe verticale, 7,11 % d'écume surexposée, 26,24 % d'eau derrière opaque et
  0,238 % de pinholes; les pixels temporels modifiés p95 valent 1,79 % en moyenne.
  Les planchers de répétabilité sont versionnés, les ratios bruts restent
  disponibles pour juger V26 et le preset moyen n'a pas été modifié.
- **Audit réalisme du rendu par défaut** : le rendu 2D conserve une direction
  stylisée cohérente et ne demande pas de refonte. V26/V31–V32 sont **mesurés
  sur Pascal** (Chromium 151 headed, GTX 1070) : SSFR 9/9 puis 9/9 (repos,
  impact, PBF + solides), heightfield 6/6 + 6/6 et gate 256² à 0,125 ms p95
  combiné, réalisme 30/30 + 30/30. Nappe 33,90 % → 19,31 %, écume 7,11 % → 0 %,
  overlap opaque 26,24 % → 5,48 %, pinholes 0,238 % → 0,007 %. La cible nappe
  −80 % n'est pas close (reste ~19 %). Le 100 k SSFR reste hors baseline :
  RMSE 0,090 / SSIM 0,811 hors limites 0,08 / 0,85 à cause du LOD surface.

- **Luna — runners physiques V24 portables** : le workflow n'interpole plus
  famille et chemins dans la commande du shell par défaut. Quatre variables
  d'environnement sont lues directement par Node, ce qui conserve comme un seul
  argument les chemins Chrome, Jean et artefacts avec espaces sous PowerShell ou
  macOS. Les plans Linux/Windows/macOS gardent 29 étapes et Chromium système
  headed; le manifeste publie désormais plateforme, architecture et version
  Node. Le timeout auto-hébergé passe de 90 à 180 minutes pour les iGPU plus
  lents. Le premier jalon du pack est rejoué sur Pascal dans le vrai Chromium
  151 visible : impact 2D GPU, PBF 3D et PBF + solides passent 3/3 après 120
  frames de chauffe, sans erreur page/console.
- **Luna/Sol — fusion multi-GPU V23 durcie** : le statut d'une fiche importée
  est maintenant recalculé depuis les douze portes au lieu d'être cru. La famille
  déclarée est recoupée avec l'adaptateur de la fiche, la sonde, le gate matériel
  et tous les environnements agrégés; une fiche NVIDIA réétiquetée AMD devient
  rouge. La fusion hors ligne `--no-probe --record` n'injecte plus de preuves
  locales par défaut et conserve le record importé. Une nouvelle sonde dans le
  vrai `/usr/bin/chromium` 151 headed qualifie Pascal 12/12 sous le schéma 6.
- **Luna — fermeture P0 presets V22 sur Pascal** : les valeurs 2D/3D vivent
  désormais dans un contrat unique et `?preset=low|med|high|ultra` les applique
  avant le self-test; `?pcount=N` est aussi réellement honoré en 2D. Un smoke
  Playwright lance les 4 presets dans les 3 modes, soit 12/12 runs dans le vrai
  `/usr/bin/chromium` 151 headed. Il a découvert puis corrigé deux courses de
  resize : capture 2D d'une texture offscreen recréée après la dernière frame,
  puis texture SSFR 3D recréée sans `TEXTURE_BINDING`, ce qui invalidait le bloom
  du preset bas. Le pack V24 compte 29 étapes et NVIDIA Pascal passe 12/12 portes.
- **Luna — heightfield V21 livré localement sur Pascal** : un état d'onde GPU
  persistant 256², séparé de `Sim3D` et des renderers, propage une équation
  d'onde amortie et reçoit des impulsions scriptées, pointeur et corps PBF. Le
  troisième renderer reconstruit un maillage procédural, réflexion du ciel,
  réfraction du fond, absorption et caustiques dérivées de la courbure. Le gate
  dans le vrai `/usr/bin/chromium` 151 headed sur GTX 1070 atteste état fini,
  vagues, deux impacts d'objet, même buffer d'onde et deux captures. Un second
  scénario bascule SSFR → heightfield en gardant le même `Sim3D`, le même buffer
  de positions et 6 000/6 000 particules. La propagation
  vaut 0,011/0,012 ms p50/p95, le rendu 0,073/0,076 ms; le p95 combiné de
  0,0885 ms laisse 3,911 ms de marge sur le seuil de 4 ms. Cette voie complète
  SSFR pour l'eau calme; PBF reste utilisé pour jets, éclaboussures et volumes.
- **Luna — renderer modulaire V20 livré sur Pascal** : `Sim3D` est désormais
  indépendant d'un contrat `FluidRenderer3D`; SSFR reste le défaut et un renderer
  direct par billboards partage les buffers de positions, la caméra et le LOD.
  Le scénario Playwright `renderer-switch-3d-pbf` bascule SSFR → billboards à
  chaud dans `/usr/bin/chromium` 151 headed et prouve même instance de simulation,
  même `GPUBuffer`, 6 000 → 6 000 particules et volume exact. La passe billboards
  vaut 0,177/0,200 ms p50/p95 sur GTX 1070. La régression visuelle ajoute quatre
  scènes × trois calibrations puis quatre × trois vérifications indépendantes,
  soit 24/24 captures valides. À 100 k, le gate est un snapshot initial d'un pas
  et dessine les 100 000 particules : après 60 pas, l'ordre atomique devient trop
  visible en billboards pour satisfaire honnêtement les seuils SSFR.
- **Luna — tranche livrée** : le self-test valide désormais explicitement le
  contrat GPU, couvre PBF 2D, PBF 3D et le prototype Flex, et retourne un code
  non nul sur timeout, perte de device, erreur de readback ou rendu noir. Les
  codes 0/1/2 sont vérifiés au niveau processus et un workflow CI exécute les
  trois modes sous SwiftShader. Le smoke a découvert puis corrigé le readback
  des corps 2D (tampon 128 au lieu de 256 octets et vue lue après `unmap`). La
  matrice CI sur GPU physiques reste à construire. Le nom visible est désormais
  « PBF + solides »; V22 prouve dans Chromium que les 12 combinaisons de presets
  correspondent au contrat et démarrent sans erreur.
- **Luna — régression visuelle SSFR V9 livrée** : quatre scènes canoniques
  (repos, impact, PBF + solides et 100 k) possèdent désormais une baseline PNG
  versionnée, choisie comme médoïde de trois captures et liée par SHA-256 à son
  manifeste. Une calibration 12/12 puis une campagne indépendante 12/12 passent
  dans le vrai `/usr/bin/chromium` 151 headed sur GTX 1070. Le comparateur combine
  RMSE, erreur absolue, pixels modifiés, SSIM global et histogrammes, avec des
  plafonds durs; le canvas est isolé avant capture pour exclure toute interface.
  Les portes runtime interdisent aussi un faux vert : nombre de particules,
  trois itérations legacy, mode LOD et populations rendues doivent rester dans
  l'enveloppe. La scène 100 k conserve exactement 100 000 particules et le LOD
  surface; son pire candidat vaut RMSE 0,0582 et SSIM 0,9314.
- **Luna/Sol — matrice de compatibilité GPU V23 livrée, NVIDIA qualifiée** : un
  contrat unique distingue désormais `qualified`, `partial`, `failed` et
  `unavailable` pour NVIDIA, AMD, Intel et Apple. Les sept portes V17 agrègent la sonde
  matérielle, la cohérence Chromium, les trois modes produit, les 12 captures
  visuelles V9, le jalon 100 k, les quatre long-runs PBF et un stress continu.
  V19 a ajouté la matrice Sol 2/3/4 comme huitième porte; V20 ajoute la continuité
  SSFR→billboards et la régression visuelle billboards comme neuvième et dixième
  portes. V21 ajoute le heightfield 256² comme onzième porte; V22 ajoute comme
  douzième porte le smoke des quatre presets dans les trois modes et exige une recommandation
  convergente entre les quatre familles; une fiche omettant un gate récent devient `partial`.
  Dans le vrai `/usr/bin/chromium` 151 visible, la GTX 1070 maintient un même
  `GPUDevice` et 12 000 particules pendant 1 200 117,978 ms : 47 509 frames,
  39,587 FPS moyens, 21 checkpoints, zéro perte de device et zéro erreur
  runtime. Le gate heightfield inclut désormais 2×3 calibrations et 2×3
  vérifications indépendantes, toutes vertes. NVIDIA Pascal passe donc 12/12 avec `keep-fixed-3`; AMD, Intel et Apple restent
  `unavailable`, non en échec. Le gate global reste rouge à 1/4 et les fiches
  sont fusionnables sans qu'une ancienne preuve verte puisse masquer une
  régression récente. V23 revalide en plus chaque record importé et sa provenance
  constructeur. Le pack V24 et le workflow manuel auto-hébergé produisent
  maintenant les 29 étapes canoniques, verrouillent Jean à `9daf3ae2`, imposent
  Chromium système headed et téléversent les preuves même en cas d'échec.
- **Terra — tranche P0 mesurée sur NVIDIA** : calculs p50/p95 et dérive physique
  testables, scènes à graine fixe, états initial/final, rapport JSON multi-runs
  et coefficient de variation automatique. La campagne GTX 1070 passe 270/270
  runs : 6/9 scènes respectent initialement CV ≤ 5 % sur p50 et p95. Une reprise
  ciblée 90/90 avec 20 frames de chauffe stabilise l'impact CPU et le repos GPU,
  puis 30/30 avec 120 frames stabilise le repos CPU. La couverture combinée est
  donc 9/9 scènes à CV ≤ 5 % sur 390/390 runs valides. Le CLI applique désormais
  120 frames de chauffe par défaut; le dernier CV p95 frame vaut 1,93 % et celui
  du solveur CPU 0,91 %.
- **Terra — référence physique longue** : repos, dam-break, rotation et impact
  passent chacun 10 000 pas CPU à 384 particules. Aucun NaN; compte et volume
  exacts dans les trois domaines fermés. L'impact ouvert perd 1/384 particule
  (0,26 %); l'erreur de densité relative p95 va de 0,018 % à 2,55 %.
- **Terra — référence GPU canonique livrée** : les mêmes quatre familles de
  scènes passent chacune 10 000 pas à 6 000 particules en PBF 3D dans le vrai
  `/usr/bin/chromium` 151 headed sur GTX 1070. Les 40 000 pas conservent
  exactement 24 576 000 unités de volume et 6 000/6 000 particules, sans NaN,
  corps non fini ni sortie du domaine fermé. Des checkpoints aux pas
  1/10/50/100/250 empêchent un faux vert statique : mouvement observé dans les
  trois scènes dynamiques, vitesse du corps d'impact jusqu'à 747,5. Une passe
  dédiée reconstruit la grille sur les positions corrigées : le résidu moyen
  absolu post-projection vaut 19,86–20,06 % p95 sur toutes les particules et
  21,98–22,28 % dans le cœur (≥18 voisins). Le résidu signé stationnaire du cœur
  est positif (~+22 %) : c'est une surcompression, pas un artefact de surface.
  Un A/B `rhoScale=1,24` la réduit de 15,72 % en moyenne (9,20–19,65 % selon la
  scène) mais ajoute 6,97 % de runtime; l'option reste expérimentale car elle ne
  satisfait pas le seuil de 20 % sur les quatre scènes.
- **Terra — protocole croisé Jean Timex, niveau navigateur livré** : le nouveau
  runner démarre les deux `HEAD` locaux sans modifier le clone de Jean, puis les
  pilote dans le même `/usr/bin/chromium` 151 headed, le même contexte, le même
  viewport 1280×720@1 et sur le même adaptateur Pascal. Water2D est réglé sur les
  2 860 particules réellement produites par le générateur de la démo SPH 2D de
  Jean. Les 6/6 runs passent après 120 frames de chauffe et 300 intervalles de
  présentation : 16,7 ms p50/p95 des deux côtés, 0 erreur page/GPU, 0 device lost
  et captures non uniformes. Cette égalité est le plafond vsync, pas une égalité
  de coût solveur : le rapport impose `speedRatio:null` tant que SPH et PBF ne
  partagent pas équations, scène, `dt` et métriques physiques.
- **Terra — readback Jean sans fork livré** : `--physics-readback` transforme
  seulement les réponses Vite de deux modules (exposition de l'instance et
  `COPY_SRC` sur les positions); le clone reste propre. Après 120 frames de
  chauffe puis 300 mesurées, 3/3 runs Jean conservent 2 860 particules, zéro
  sortie et zéro valeur non finie. Son erreur de densité SPH brute finale vaut
  14,60–15,13 % p95 et le biais signé moyen +6,64–7,04 %; l'énergie baisse de
  89,96–92,18 %. Water2D conserve en parallèle compte et volume et dissipe
  94,31–97,35 % de son énergie. `physicsRatio` reste `null` : ces invariants sont
  audités séparément, pas comparés entre unités, noyaux et scènes différents.
- **Terra — scène croisée V3 homologuée** : `--homologated` injecte le même
  dam-break Float32 65×44 dans Water2D et Jean, puis impose 2 860 particules,
  le même bac ouvert, la même gravité, `h=26/70`, `dt=1/120`, 60 pas de chauffe
  et 240 pas mesurés hors rendu. L'état initial relu est identique à 1e−5 sur
  6/6 runs; compte exact, zéro valeur non finie, zéro sortie parois/fond et zéro
  erreur page/GPU/device lost. Le noyau spikyPow2 commun donne en médiane 29,21 %
  contre 21,26 % d'erreur p95 au cœur et 20,66 % contre 35,02 % à la surface
  pour Water2D/Jean. Water2D éjecte 52 particules au-dessus de l'ouverture,
  Jean 89. Les temps solveur isolés valent 118,1 et 502,1 ms pour 240 pas, mais
  aucun ratio n'est calculé : PBF/Jacobi et SPH explicite ne réalisent pas le
  même travail. Le CV Water2D de 9,13 % garde la stabilisation du timing ouverte.
- **Terra — régime établi V4 livré** : `--solver-windows 30` rejoue sur le même
  device 30 réinitialisations déterministes, chacune avec 60 pas de chauffe et
  240 pas mesurés. Dans Chromium 151 fenêtré sur GTX 1070, Water2D atteint
  111,1/118,105 ms p50/p95 et un CV de 4,09 %; Jean 487,25/499,935 ms et 1,87 %.
  Les deux respectent donc le seuil de 5 %. `timestamp-query` échantillonne le
  dernier pas de chaque fenêtre sans instrumenter les 239 précédents : total GPU
  0,625/0,685 ms pour Water2D et 2,007/2,120 ms pour Jean. Water est dominé par
  `vccCalc`, projection `deltaCalc/lambda` et `curl`; Jean par
  `spatialHash.scatter` puis `spatialHash.offsets`. Le clone Jean reste propre et
  les trois ratios PBF↔SPH restent explicitement nuls.
- **Terra — scheduling conditionnel V6 livré** : la 2D omet désormais `curl`
  lorsque vorticité, whitewater et vue debug sont inactives, emploie un noyau
  XSPH spécialisé sans cohésion/vorticité, et ne soumet plus whitewater ou
  couplage corps lorsque leurs états sont vides. Deux fenêtres complètes sont
  écartées avant l'A/B 30 fenêtres. Face au mode `?legacy2dpasses`, le nombre de
  passes tombe de 27 à 21; le temps solveur p50/p95 de 111,45/113,555 à
  95,35/99,06 ms (−14,45/−12,76 %) et le débit p50 gagne 16,89 %. Le GPU p50
  baisse de 14,74 %; son p95, contaminé par deux pointes conservées dans le JSON,
  n'est pas utilisé pour conclure. La parité d'un pas donne 0 écart de position
  et 5×10⁻⁵ sur la vitesse, identique au repeat legacy↔legacy Float32. Le smoke
  produit `rest-2d-gpu` conserve les passes actives et passe à 4,905 ms p95 frame.
- **Terra — budget de projection V7 qualifié, candidat rejeté** : le runner
  verrouille maintenant 1/2/3 itérations et relit la qualité après chacune des
  30 fenêtres, hors chronométrage. Passer de trois à deux itérations réduit les
  passes 21→18 et les temps p50/p95 de 95,3/97,655 à 78,4/82,25 ms
  (−17,73/−15,77 %); Jean reste à 486,6/486,9 ms p50. Le gain franchit le seuil,
  mais l'erreur densité p95 inter-fenêtres se dégrade de **+38,69 points au
  cœur** et **+8,61 points en surface**, loin du plafond +2. Les quatre
  long-runs 3D de 10 000 pas restent finis et conservatifs à deux itérations et
  gagnent 17,33–18,62 %, mais leur erreur moyenne intérieure p95 augmente de
  8,71–8,85 points. Le gate automatisé recommande `keep-fixed-3`; l'adaptation
  descendante est donc désactivée par défaut en 2D/3D. Un smoke sans override
  confirme trois itérations fixes, 2/2 scènes valides dans Chromium réel.
- **Terra — ping-pong Jacobi V8 qualifié, candidat rejeté** : les trois couples
  `lambda/deltaCalc` sont conservés, `qq` et le tampon alternent et les trois
  dispatches `deltaApply` disparaissent. La parité legacy↔ping-pong reste dans
  la répétabilité Float32 (0 position, 5×10⁻⁵ vitesse). Sur 30 fenêtres, les
  passes tombent 21→18, mais le gain p50/p95 mur n'est que de 1,84/1,60 % et le
  GPU p50 de 2,24 %, sous le gate p95 de 8 %. Jean reste stable à +0,15 ms p50.
  Les densités cœur/surface ne se dégradent pas et les huit long-runs 3D
  legacy/candidat de 10 000 pas sont finis et conservatifs; leurs temps varient
  seulement de −0,16 à +0,45 %. Le gate recommande `keep-legacy-delta-apply` :
  le produit reste legacy, `?pingpongjacobi` conserve le candidat de recherche.
- **Terra — matrice APIC/PIC/FLIP 2D V12 livrée et qualifiée** : un solveur CPU
  Float64 isolé implémente grille MAC, transferts APIC/PIC/FLIP, projection de
  pression, séparation particulaire et bac ouvert, sans modifier le chemin
  produit PBF. Quatre scènes déterministes sont disponibles; le gate canonique
  rejoue le dam-break V3 pour les trois transferts dans le même vrai Chromium
  151 visible et le même contexte que le PBF WebGPU : 9/9 runs et 270/270
  fenêtres candidates passent 24/24 portes. Les erreurs maximales de moment
  linéaire sont `1,87e-13` APIC, `2,31e-12` PIC et `9,01e-12` FLIP; APIC
  conserve exactement moment angulaire et énergie, PIC perd 0,340 % d'énergie
  et FLIP hybride 0,017 %. Les CV valent 0,62/0,88/0,90 %; les sorties
  latérales/basses et dépassements bruts valent zéro. Les ratios restent `null`.
  Verdict : `keep-apic-oracle-and-pic-flip-experimental`. Repos, rotation et
  impact passent un preview APIC réel, mais pas encore la matrice 3×30.
- **Terra — borne terminale des parois 2D V12** : la nouvelle métrique de
  dépassement brut a détecté une rare traversée Float32 après l'accumulation
  Jacobi. `kFinalize` clampe désormais côtés et fond en dernier recours, annule
  seulement la composante de vitesse sortante et conserve le haut ouvert. Le
  contrôle Chromium puis les 270 fenêtres candidates mesurent zéro dépassement.
- **Terra — matrice de repos APIC/PIC/FLIP V13 qualifiée** : les gates ne sont
  plus codés en dur sur le dam-break mais liés à quatre contrats de scène. Le
  repos impose zéro éjection au PBF et aux trois transferts; 9/9 runs, 270/270
  fenêtres et 24/24 portes passent dans Chromium 151 visible sur GTX 1070. Les
  CV APIC/PIC/FLIP valent 0,54/1,77/1,41 %, les vitesses maximales
  0,295/0,177/0,636 et les erreurs cœur p95 4,12/3,42/4,03 %. Un arrêt Chromium
  intermittent, sans core/OOM/reset GPU, a conduit à rendre les reprises
  atomiques et traçables : run entier rejoué, événements publiés et relance du
  navigateur avec revérification du GPU. La campagne retenue n'utilise aucune
  reprise.
- **Terra — matrice de rotation APIC/PIC/FLIP V14 qualifiée** : le bloc 65×44 à
  `ω=0,08`, sans gravité, passe 9/9 runs, 270/270 fenêtres et 24/24 portes dans
  Chromium 151 visible sur GTX 1070. Chaque transfert utilise un seul lancement
  Chromium, sans reprise, éjection ni dépassement. Les CV APIC/PIC/FLIP valent
  0,39/1,16/0,54 %; les vitesses finales 0,557/0,272/0,547 rendent visible la
  dissipation PIC face à APIC/FLIP. Les divergences maximales restent entre
  `3e-6` et `8e-6`.
- **Terra — impact et suite quatre scènes APIC/PIC/FLIP V15 qualifiés** : le slug
  vertical passe 9/9 runs, 270/270 fenêtres et 24/24 portes dans Chromium 151
  visible sur GTX 1070, sans reprise, éjection ni dépassement. Les vitesses
  APIC/PIC/FLIP 10,005/2,372/8,802 rendent la dissipation PIC visible; les CV
  restent 0,63/0,67/0,67 %. Un gate global verrouille les quatre contrats, le
  même environnement matériel et le commit Jean propre : 36 runs candidats,
  1 080 fenêtres candidates, 36 audits et 96/96 portes de matrice. Verdict :
  `keep-apic-oracle-and-pic-flip-experimental-across-four-scenes`.
- **Terra — horizons continus et décision APIC/PIC/FLIP V16 livrés** : les
  12 couples scène/transfert avancent chacun 10 000 pas sans réinitialisation,
  soit 120 000 pas, 492 checkpoints et 12 captures dans le vrai Chromium 151
  visible sur GTX 1070. Les 16/16 portes passent : masse/finitude, parois,
  ouverture, énergie mécanique sans croissance, divergence, vitesse, vorticité,
  bruit FLIP, captures et statut hors produit. Le preview a révélé que le bloc
  de rotation ouvert sort géométriquement à long terme; le contrat long-run
  `rigid-rotation-closed-top-v2` ajoute donc un plafond sans modifier la scène
  courte. PIC dissipe presque toute l'énergie de rotation (ratio final
  `9e-6`), APIC en garde 20,99 % et FLIP 1,39 %; le bruit FLIP culmine à 33,36 %.
  Décision : `defer-webgpu-port-keep-apic-oracle`.
- **Correction 2D révélée par V3** : les configurations CPU et GPU partagent
  désormais le même objet `TUNE`; auparavant les contrôles de gravité, cohésion
  et vorticité pouvaient ne modifier que le CPU. Les projections CPU/GPU clampent
  aussi toute correction au-delà des parois : l'ancienne bande de 4 px laissait
  une grosse correction PBF traverser le mur.
- **Sol — IPBF implicite V2 livré et mesuré** : `?ipbf` active en 3D une voie
  séparée du PBF et de son momentum historique. Elle calcule
  `1/2 Σ max(ρ/ρ₀−1,0)²`, les gradient/Hessienne analytiques du poly6, la
  diagonale positive de Diaz et al., une inversion symétrique 3×3 et le Jacobi
  relaxé à 1/2. Les quatre scènes de 10 000 pas passent dans Chromium réel avec
  compte/volume exacts et aucune valeur non finie. À budget identique, l'erreur
  intérieure p95 baisse de 72,27–87,91 % (76,48 % en moyenne) et le runtime
  cumulé monte de 1,79 %. Une solution alternative `alpha*=1/1000` applique le
  damping des équations 16–18 : résidu signé final −1,6…−1,8 %, énergie finale
  1,7–4,6 % du pic. Le run non amorti échoue désormais le seuil de repos à 10 %.
  La variante cœur signé atteint −84,87 % mais coûte +16,24 %; la V10
  ci-dessous tranche son statut produit.
- **Sol — gate de traction IPBF V10 livré** : une scène libre 16³ impose 20 %
  d'étirement pendant 240 pas, sans gravité, cohésion, vorticité ni vitesse
  initiale. Les neuf runs PBF/IPBF clampé/cœur signé sont mesurés dans le vrai
  Chromium 151 visible sur GTX 1070. Le clamp reste immobile 3/3; le cœur signé
  n'est valide que 1/3, agrège jusqu'à 49,72 %, injecte 4,06× l'énergie PBF et
  atteint 8,40× sa vitesse malgré −82,93 % d'erreur de densité finale. Le gate
  rejette le candidat et recommande `keep-density-clamp`, conformément à
  l'article qui clampe la pression négative pour éviter l'agrégation.
- **Sol — matrice d'itérations V18 livrée sur Pascal** : le chemin expérimental
  accepte quatre corrections sans modifier le défaut trois. Quinze rapports
  Chromium matériel couvrent pour chaque budget 2/3/4 la scène homologuée Jean,
  quatre long-runs de 10 000 pas, la traction PBF, le contrôle clampé et 100 k.
  Deux itérations gagnent 15,77 % p95 et tiennent 17,8 ms à 100 k, mais perdent
  +38,69/+8,61 points de densité cœur/surface et +8,71…+8,85 points sur les
  long-runs. Quatre itérations gagnent
  4,03…10,50 points de densité pour +20,38 % p95, mais échoue la traction
  (vitesse p95 ×8,82; CV 18,81 %) et 100 k (22,2 ms > 20 ms). Jean varie de
  0,82 % seulement; le gate recommande `keep-fixed-3`.
- **Smoke final matériel** : après durcissement du contrat et correction du
  readback, PBF 2D, PBF 3D et PBF + solides passent 3/3 dans `/usr/bin/chromium`
  151 headed sur GTX 1070 avec le warmup120 par défaut.
- **Sol — jalon P1 livré** : scan exclusif hiérarchique par blocs de 512,
  allocation de capacité au démarrage selon les limites GPU, grille construite
  sur les positions prédites et réordonnancement physique de `pv`, `vel`, `qq`,
  `qv` et `alive`. Trois runs à 100 000 particules passent dans Chromium réel;
  la somme conservatrice des p95 simulation est de 10,70 à 11,07 ms sur GTX 1070.
  Le redimensionnement à chaud reste un confort produit, pas un verrou du jalon.
- **Baseline Chromium réel** : 12/12 runs de repos et 3/3 runs d'impact passent
  dans Chromium 151 sur GTX 1070. Avant optimisation SSFR, les p95 mesurés
  étaient 4,8 ms (2D GPU), 16,9 ms (PBF 3D) et 29,26 ms (PBF + solides 3D).
  Le readback partiel WebGPU a été corrigé en demandant à `getMappedRange`
  exactement la plage mappée.
- **Instrumentation P1 active** : `timestamp-query` est demandé seulement quand
  disponible et chaque passe compute publie p50/p95 avec repli sur le temps frame.
  À 6 000 particules, le voisinage (`lambda`, `deltaCalc`, `curl`, `vccCalc`)
  domine le compute ; le scan hiérarchique reste sous 0,01 ms p95 par passe.
- **Première tranche SSFR livrée** : les boucles du shader sont maintenant
  bornées par les nombres actifs plutôt que par la capacité préallouée (8 corps,
  24 rochers, 8 lampes, 96 points solides). Sur trois runs PBF 3D à 6 000
  particules, `shade` passe de 7,87 à 1,41–1,70 ms p95 et le rendu cumulé de
  12,21 à 5,79–6,98 ms p95. La frame tombe de 16,9 à 11,7 ms p95; les captures
  Chromium des scènes vide et chargée conservent eau et objets.
- **Résolution SSFR adaptative livrée** : les champs profondeur/épaisseur passent
  à demi-résolution au-delà de 500 kpx, tandis que le shade et l'interface restent
  en pleine résolution. Sur la scène couplée, `depth` baisse de 6,84 à 1,76–1,78
  ms p95 et le rendu cumulé à 5,59–5,66 ms. Les captures A/B déterministes dans
  Chromium conservent silhouette, objets, réfraction et surface; `?ssfrfull`
  permet de forcer la référence pleine résolution.
- **Réordonnancement validé dans Chromium réel** : sur 11 492 particules, les
  p95 moyens de `lambda`, `deltaCalc`, `curl` et `vccCalc` baissent respectivement
  de 16,5 %, 16,4 %, 12,6 % et 12,3 %. La frame passe de 14,6/15,86 ms à
  13,7/14,86 ms (p50/p95), avec compte et volume exactement conservés sur 3/3
  runs. Impact et couplage passent aussi 4/4 runs; les deux gathers ajoutés
  coûtent ensemble environ 0,014 ms p95 à 6 000 particules.
- **Passage à l'échelle validé** : `scale-100k-3d-pbf` alloue 100 000 slots,
  agrandit le domaine à espacement physique constant, puis conserve exactement
  compte et volume sur 3/3 runs de 60 frames. La frame complète reste à
  91,3/94,5 ms (p50/p95), car le rendu cumulé est 76,11–80,60 ms p95; ce résultat
  sépare désormais proprement le budget Sol (simulation tenue) du budget Luna.
- **100 k après Luna** : la demi-résolution réduit la frame 100 k de 91,3/94,5
  à 39,1/42,62 ms (p50/p95). `depth` tombe à ~15,74 ms et l'épaisseur à ~3,07
  ms; la simulation reste à 10,04–10,57 ms p95 cumulé. Le mode 100 k devient
  interactif (~24–26 fps), mais le 60 fps demande encore un LOD de billboards.
- **LOD billboards 100 k livré** : la simulation conserve 100 000 particules,
  mais le SSFR automatique en rend 25 000 (stride 4). Sur 3/3 runs matériels,
  la frame tombe à 27,5/30,61 ms (p50/p95), `depth` à 5,39–5,40 ms et le rendu
  cumulé à ~9,5 ms, contre 39,45/42,4 ms et 22,63 ms en stride 1. Le volume et
  le compte restent exacts. Les captures Chromium référence/×4 conservent le
  volume, la réfraction et la surface générale, avec des flancs plus grossiers;
  ×8 est plus rapide (28,6 ms p95) mais visiblement plus dentelé, donc non retenu.
  Les scènes produit à 6 000 particules restent en stride 1 et passent 6/6 runs
  de non-régression : 7,36 ms p95 au repos et 11,5 ms pour PBF + solides.
- **LOD de surface GPU et budget 100 k livrés** : le nombre de voisins déjà
  produit par Yu–Turk classe la surface libre; une peau de paroi échantillonnée
  1/4 et l'intérieur 1/32 complètent une liste d'indices GPU avec indirect draw.
  En Chromium 151 headed, 100 000 particules simulées deviennent 9 881–10 007
  billboards (7 306–7 421 de surface) sur 3/3 runs. `textureGather` mutualise
  l'upsample bilatéral, les caustiques passent de 5×5 à 3×3 sous LOD et les
  dispatches 100 k sont regroupés en trois lots. Enfin, au-delà de 80 k, XSPH
  et cohésion restent actifs mais le confinement de vorticité additionnel est
  désactivé. La frame finale passe de 27,5/30,61 à 18,7/19,305 ms (p50/p95),
  soit −32,0 %/−36,9 %; `depth`, `thickness` et `shade` restent respectivement
  à 1,90–1,93, 0,396–0,400 et 1,84–1,86 ms p95. Compte et volume sont exacts;
  CV p95 1,10 %. La capture conserve surface libre, réfraction et peau aux
  parois. Les readbacks CPU de télémétrie sont limités à 15 Hz et la préparation
  anisotropique est omise sur les sous-pas intermédiaires.
- **Compaction `alive` hiérarchique livrée** : au-delà de 32 768 particules,
  le masque actif est converti en drapeaux puis scanné par la hiérarchie
  multi-workgroup déjà utilisée par la grille; le chemin monogroupe reste le
  repli des scènes produit. Tous les buffers et tableaux d'orchestration sont
  dimensionnés une fois à la capacité. Sur 3/3 runs 100 k dans Chromium réel,
  la frame reste exacte à 100 000 et passe de 18,7/19,305 à 18,7/19,0 ms
  (p50/p95); le p95 moyen du lot `solveCompact` baisse de 6,456 à 6,272 ms.
  CV p95 0,25 %. Une vidange dédiée passe de 100 000 à 137 particules tout en
  réémettant 534 slots, sans erreur ni perte de device; 152 sous-pas utilisent
  la hiérarchie avant le retour automatique au repli léger.
- **Variante subgroup livrée, opt-in** : comme Jean Timex, Water2D demande la
  feature `subgroups` au device et utilise `subgroupExclusiveAdd`/`subgroupAdd`
  dans chaque bloc de 512. Sur GTX 1070 (subgroup 32), à 80 k non batché,
  `aliveScan0` gagne 18,2 %, le premier scan de grille 7,7 % et le second 4,5 %;
  la frame passe seulement de 18,9/19,3 à 18,8/19,2 ms. À 100 k batché, le p95
  frame est 19,0 ms portable contre 19,1 ms subgroup et `solveCompact` ne gagne
  que 0,05 %. Le portable reste donc le défaut; `?subgroups`/`--subgroups`
  permettent la qualification des autres familles sans leur imposer ce choix.
- **Croissance de capacité à chaud livrée** : tous les buffers dépendants de
  `CAP` partagent désormais le même allocateur au démarrage et au resize. La
  transition est sérialisée hors frame, conserve `pv`/`vel`/`alive`, rebinde la
  simulation et le SSFR, puis détruit l'ancien jeu. Sur 3/3 runs Chromium réels,
  12 000 particules et leur volume sont strictement identiques avant/après la
  croissance vers 100 000; les transitions complètes prennent 25,7–26,6 ms.
  Après remplissage, 100 000 particules et le volume restent exacts, avec
  18,6/19,0 ms p50/p95 et CV p95 0,26 %. Un test Playwright du curseur produit
  confirme `CAP=N=aliveN=100000`, un seul resize et aucune erreur GPU.

Les états ci-dessous distinguent la tranche de code déjà intégrée du critère de
sortie complet du chantier : **partiel** signifie que l'infrastructure existe,
mais que le jalon quantitatif n'est pas encore atteint.

## Repères par rapport aux travaux de Jean Timex

Comparaison auditée au commit, encore égal au `HEAD` distant vérifié le
1er septembre 2026,
[`9daf3ae`](https://github.com/jeantimex/fluid/tree/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f)
de `jeantimex/fluid` :

- Les deux pipelines 3D suivent maintenant la même architecture de localité :
  hash des positions prédites → histogramme → scan hiérarchique → scatter →
  gather physique → copie vers les buffers canoniques. Water2D réordonne en plus
  les canaux d'émission/compaction (`qv`, `alive`) et remplace ensuite `sidx` par
  l'identité; Jean Timex réordonne positions, vitesses et prédictions.
- Jean Timex garde un chemin de scan spécialisé quand les subgroups sont
  disponibles et des voies SPH/PIC/FLIP plus larges. Water2D possède désormais
  la même primitive subgroup en option, mais l'A/B Pascal montre que l'activer
  automatiquement n'est pas justifié pour notre charge. Water2D a aussi une
  preuve reproductible à 100 k pour son PBF. Le protocole croisé V3 aligne
  désormais navigateur, GPU, viewport, population, état initial, unités, bac,
  gravité, rayon de noyau, `dt` et densité de mesure. Les équations PBF/SPH et
  leurs budgets restent distincts; aucune supériorité de vitesse n'en est déduite.
- Son APIC 2D au commit audité fournit la référence structurelle directe : grille
  MAC, état affine par particule, P→G, projection, G→P, séparation et correction
  de dérive, avec 60 itérations de pression, 3 séparations et SOR 1,7 par défaut.
  Water2D V16 reproduit ce contrat dans un oracle Float64 indépendant et ajoute
  invariants par transfert, quatre scènes, quatre matrices 9×30, captures, un
  gate global 96/96 et 12 trajectoires continues de 10 000 pas. Jean ne publie
  pas de gate homologue de bruit, énergie ou vorticité au commit audité.
  La démo Jean n'est pas encore instrumentée sur cet état APIC homologue : la
  comparaison est donc algorithmique, jamais un ratio de vitesse inter-projets.
- La démo SPH 3D `webgpu_particles` de Jean n'a pas été utilisée comme témoin
  commun : son défaut crée 432 000 particules réelles (`60³` dans deux régions),
  alors que son GUI en annonce 411 600 à partir de `volume × spawnDensity`.
  L'écart vient des plafonds appliqués séparément aux trois axes. Le runner choisit
  donc la démo SPH 2D à 2 860, population que Water2D peut reproduire exactement.
- Le dashboard 3D de Jean fournit bien un registre Particles / Marching Cubes /
  Raymarch / Screen Space. Au commit audité, chaque adaptateur possède toutefois
  son propre solveur; `switchAdapter()` détruit l'adaptateur actif, en initialise
  un autre et appelle explicitement `reset()` pour Particles. V20 reprend donc
  le bon découpage de registre, mais renforce le contrat de continuité : seul le
  renderer change, tandis que `Sim3D` et son buffer de positions restent identiques.
- Le LOD ajouté ici concerne uniquement la reconstruction SSFR de Water2D : il
  n'accélère ni ne dégrade les 100 000 particules simulées et n'a donc pas de
  chiffre directement comparable au solveur de Jean Timex. Le comparatif V3
  porte sur la scène 2D et ses readbacks, pas sur ce LOD 3D.
- La sélection de surface réutilise la densité de voisinage calculée pour les
  ellipsoïdes Yu–Turk, compacte une liste d'indices dédiée et pondère seulement
  les échantillons de paroi/intérieur. C'est une optimisation de reconstruction
  screen-space propre à Water2D, pas l'équivalent du tri/scan solveur de
  `jeantimex/fluid`; aucune comparaison de débit solveur n'en est tirée.
- Water2D garde une avance d'observabilité produit : benchmark déterministe,
  métriques physiques avant/après, profil GPU compute+rendu, self-tests des trois
  modes, émission/compaction, objets couplés et SSFR inspectable. Les performances
  ne sont pas déclarées supérieures ou inférieures sans scène, viewport, GPU et
  solveur identiques.
- Cette observabilité couvre maintenant 4×10 000 pas GPU à taille produit avec
  positions, vitesses et corps audités. Le dépôt Jean Timex expose une checklist
  manuelle mais aucun script `test` ou `bench` dans son `package.json`; ce constat
  porte sur le commit audité, pas sur une impossibilité de mesurer son application.
- [`jeantimex/webgpu-water`](https://github.com/jeantimex/webgpu-water) et
  [`jeantimex/threejs-water`](https://github.com/jeantimex/threejs-water) montrent
  l'intérêt d'une voie heightfield pour l'eau calme. Water2D conserve en parallèle
  son avantage SSFR et ses interactions particulaires pour les jets, impacts et
  corps immergés.
- Water2D garde comme différenciateurs son produit intégré, ses vues debug, ses
  garde-fous et ses tests. La roadmap cherche donc à combler les écarts d'algorithmes
  et d'échelle sans sacrifier cette observabilité.

### État de l'art par axe Terra / Luna / Sol

| Axe | Référence Jean Timex / pratique actuelle | Water2D au 1er septembre 2026 | Écart prioritaire |
| --- | --- | --- | --- |
| **Terra — preuve physique** | Jean couvre SPH, PIC/FLIP, APIC et FLIP hybride, avec densité lisible et checklist manuelle. L'état de l'art d'ingénierie exige scènes déterministes, invariants et métriques comparables plutôt qu'une seule démo visuelle. | V16 qualifie 4 matrices courtes APIC/PIC/FLIP (36 runs, 1 080 fenêtres, 96/96 portes), puis 12 trajectoires continues de 10 k (120 k pas, 492 checkpoints, 16/16 portes). APIC affine reste exact; énergie, bruit et vorticité sont bornés. PIC dissipe la rotation, FLIP porte jusqu'à 33,36 % de bruit résiduel. PBF reste le produit, ratios croisés nuls et portage APIC différé. | Maintenir l'oracle; ne rouvrir le portage qu'avec un besoin produit et un candidat GPU multi-matériel passant les mêmes gates. |
| **Luna — reconstruction et produit** | Jean propose quatre renderers 3D spécialisés (billboards, marching cubes, raymarch, screen-space), mais ses adaptateurs possèdent leur solveur; le switch recrée l'adaptateur et reset Particles. Ses dépôts `webgpu-water` et `threejs-water`, distincts de `fluid`, illustrent la voie heightfield pour l'eau calme. | V21 conserve SSFR et billboards derrière `FluidRenderer3D`, puis ajoute un heightfield GPU 256² persistant avec impacts, réflexion/réfraction/caustiques. V22 centralise et lance réellement les 12 combinaisons de presets; V23 revalide statut et provenance de chaque fiche multi-machine. Le gate heightfield Pascal passe à 0,0885 ms p95 combiné et la régression visuelle 2×3 + 2×3 passe 12/12; SSFR/Yu–Turk/whitewater restent la voie des volumes particulaires. La matrice V23 qualifie NVIDIA Pascal 12/12 après 47 509 frames/20 min. | Rejouer V23 sur AMD/Intel/Apple, puis arbitrer raymarch/marching cubes selon le besoin produit. |
| **Sol — architecture solveur** | Jean possède SPH explicite, PIC/FLIP 3D, APIC/FLIP 2D, variantes shared-memory et scan subgroup hiérarchique 512 éléments; le commit audité n'implémente pas l'IPBF énergie/Hessienne ni de gate de traction homologue. Son SPH emploie une EOS signée; ses corrections de densité FLIP sont compression-only. | PBF 2D/3D, clusters, scan/réordonnancement/compaction hiérarchiques, subgroup opt-in, croissance conservatrice jusqu'à 100 k et IPBF 3D énergie/Hessienne+damping validé 4×10 k. V10 rejette le cœur signé; V18 qualifie 2/3/4 et conserve trois, car deux perd la densité et quatre échoue traction/100 k. | Rejouer V18 sur AMD/Intel/Apple; ne rouvrir la traction signée qu'avec un modèle passant V10; ensuite contraintes unifiées XPBD. |

## Roadmap de correction du réalisme — V25 à V35

L'audit visuel (Jean Timex `fluid` / `webgpu-water` / `threejs-water`, Wallace,
Splash, et le code SSFR/heightfield) vit dans [`VISUAL.md`](VISUAL.md). V25–V30
corrigent la reconstruction SSFR; **V31–V34 corrigent le décor**, qui est la
raison principale pour laquelle les deux modes 3D paraissent faiblards.

### Décision de direction

- **2D** : conserver le rendu stylisé et ses options moyennes. La correction de
  flottabilité et d'orientation doit rester visible, mais il n'y a pas de raison
  de lui appliquer le photoréalisme du pipeline 3D.
- **3D** : ne pas augmenter mécaniquement le preset. À 6 000 particules, le défaut
  principal n'est plus seulement la reconstruction : c'est **l'environnement**
  (IBL 8-bit 128×64, trois soleils, heightfield sans murs ni cubemap, studio
  plâtre + cutaway). Voir [`VISUAL.md`](VISUAL.md) §1 et §5.
- **Architecture cible** : garder PBF + SSFR pour les jets, les impacts, les
  volumes et les corps immergés; employer le heightfield pour la nappe calme et
  les ondes longues; **partager un seul module d'environnement HDR**, plus
  réfraction, Fresnel, Beer-Lambert, caustiques d'aire et passage de profondeur.
  Le défaut visuel vise Wallace / Jean `webgpu-water` pour le décor, pas le
  damier SebLague de `jeantimex/fluid`.
- **Principe de comparaison** : reprendre les idées qui améliorent la cohérence
  d'image, jamais un ratio de performance entre solveurs, scènes ou matériels
  différents.

### Ce que les meilleures références apportent

| Référence | Point fort observé | Transfert recommandé dans Water2D | À ne pas copier tel quel |
| --- | --- | --- | --- |
| [Jean Timex — WebGPU Water](https://github.com/jeantimex/webgpu-water) et [Evan Wallace — WebGL Water](https://github.com/evanw/webgl-water) | Une surface 256² cohérente, réflexion/réfraction raytracées, Fresnel et caustiques dérivées des rayons réfractés. | Réutiliser cette continuité optique pour l'eau calme et unifier le shader de caustiques des voies heightfield/SSFR. | Remplacer toute la simulation volumique par un heightfield : les jets, retournements et immersions seraient perdus. |
| [Jean Timex — Three.js Water](https://github.com/jeantimex/threejs-water) | Géométrie visible GLTF séparée de l'approximation de déplacement, formes de bassin personnalisées et intersections SDF. | Découpler le maillage visible des canards/balles de leurs proxies de poussée et adopter un domaine de bassin explicite dans le rendu. | Faire croire que le proxy composé de sphères est la géométrie finale de l'objet. |
| [Macklin & Müller — Position Based Fluids](https://mmacklin.com/pbf_sig_preprint.pdf) et [Yu & Turk — anisotropic kernels](https://faculty.cc.gatech.edu/~turk/my_papers/sph_surfaces.pdf) | Distribution particulaire stabilisée, vorticité restaurée et reconstruction anisotrope qui garde nappes, bords et filets fins. | Conserver l'anisotropie déjà présente, mais valider ses centres lissés et son comportement sur les éclaboussures fines. | Chercher la qualité uniquement avec plus d'itérations PBF : cela ne corrige ni les fuites d'écran ni l'écume. |
| [Truong & Yuksel — Narrow-Range Filter](https://www.cemyuksel.com/research/papers/narrowrangefilter.pdf) | Filtrage 1D puis nettoyage qui préserve mieux les discontinuités que le curvature flow seul. | Ajouter le nettoyage et surtout un masque de domaine paroi/eau; réduire le curvature flow aux agrégats qui en ont besoin. | Lisser uniformément silhouettes, filets, splashes et pixels proches des parois. |
| [Imai et al. — Complex Refractions for Screen-Space Fluid Rendering](https://kanamori.cs.tsukuba.ac.jp/projects/screen_space_liquids/) | Séparation des agrégats et des éclaboussures, profondeur avant/arrière et plusieurs traversées de réfraction. | Garder la profondeur brute pour les splashes, lisser les agrégats, puis calculer une épaisseur et une réfraction bornées par la scène. | Appliquer d'emblée quatre couches à tout le framebuffer; le coût doit être réservé aux pixels liquides ambigus. |

### Jalons ordonnés

| Jalon | Priorité | Livraison | Modifications principales | Effort | Critère de sortie |
| --- | --- | --- | --- | ---: | --- |
| **V25 — mesurer les artefacts** | P0 livré sur Pascal | Baseline temporelle et masques de diagnostic, sans retuning du défaut. | `scripts/visual-regression.mjs` couvre cinq scènes déterministes × frontal/oblique. Chaque run capture 64 frames, huit prélèvements de masque et onze vues debug dans `src/ssfr.ts`/`src/wgsl3d.ts`; les métriques publient nappe verticale, écume surexposée, pinholes, chevauchement opaque et variation temporelle. | 2–3 j-i réalisés | Atteint : calibration 30/30 puis vérification 30/30, hashes/runtime valides et variation normalisée ≤ 5 % avec valeurs brutes conservées. |
| **V26 — fermer les artefacts SSFR** | P0 | Une surface sans nappes blanches de paroi ni halo d'écume systématique. | Dans `src/render3d.ts`/`src/wgsl3d.ts`, ajouter un stencil de domaine eau/bassin et interdire aux filtres NR/CF de traverser paroi, plan de coupe ou profondeur opaque. Classer agrégats/splashes pour garder les projections fines brutes. Séparer silhouette, crête, sillage, ménisque, coupe et robinet; les composer par union bornée/énergie au lieu d'une somme libre. Comparer `range` 24/32/40/50, CF 0/1/2/3 et `wFoam` 0,30/0,40/0,50/0,70 avant de modifier le défaut. | 5–8 j-i | Aire des nappes verticales −80 % et pixels d'écume surexposés −50 % face à V25; trous de silhouette +0,5 point maximum; rendu moyen p95 ≤ 8 ms à 6 000 particules sur GTX 1070. |
| **V27 — rendre l'optique cohérente** | P1 | Réfraction, épaisseur, Fresnel et caustiques décrivent le même volume. | Ajouter profondeur arrière/épaisseur pour les agrégats, conserver le chemin léger des splashes, rejeter toute réfraction devant la profondeur opaque et borner les traversées. Partager IOR 1,333, Beer-Lambert et bilan Fresnel entre SSFR et heightfield. Remplacer les caustiques décoratives par un terme dérivé des normales/rayons réfractés, avec réception sur fond, parois et corps immergés. | 6–10 j-i | 0 fuite de réfraction sur les pixels marqués opaques; énergie réfléchie + transmise bornée; caustiques corrélées au mouvement des normales sur 3 scènes; surcoût p95 ≤ 1,5 ms au preset moyen. |
| **V28 — objets, ligne d'eau et caméra** | P1 | Des canards/balles lisibles, naturellement orientés et intégrés à l'eau. | Séparer proxy de flottabilité/collision et géométrie visible comme dans `threejs-water`; remplacer l'empilement visuel de sphères par maillage/SDF lissé. Utiliser la même pose quaternion pour simulation, sélection et rendu; produire mouillage, ménisque et sillage depuis immersion et vitesse réelles. Revoir les caméras 3D par défaut et le plan de coupe pour éviter le montant central et les angles trop tangents. | 5–8 j-i | Écart pose simulation/rendu ≤ 0,5°; aucune bosse de proxy visible; ligne d'eau continue sur 95 % du contour immergé; le cadre masque < 10 % du sujet principal dans les cinq scènes. |
| **V29 — composer surface calme et volume** | P2 | Un renderer hybride continu au lieu d'un choix exclusif SSFR/heightfield. | Le heightfield fournit la nappe basse fréquence; PBF fournit déformations locales, agrégats, jets et gouttes. Composer profondeur/normales avec masque de vitesse, courbure et écart à la surface, plus hystérésis temporelle. Conserver la même `Sim3D`, les mêmes corps et le même volume lors de la transition. | 8–14 j-i | Aucun reset, saut de volume ou couture visible; transition sans popping sur 64 frames; silhouettes des impacts conservées; rendu moyen p95 ≤ 8 ms à 6 000 particules. |
| **V30 — stabiliser et promouvoir les défauts** | P2 | Un nouveau preset moyen qualifié, puis décliné sur les quatre familles GPU. | Ajouter une stabilisation temporelle avec rejet profondeur/normale uniquement si V29 scintille encore. Promouvoir les valeurs issues de l'A/B dans `src/presets.ts`, sans changer le compte 6 000 ni les deux sous-pas sans preuve physique. Rejouer les gates V24 sur NVIDIA, AMD, Intel et Apple. | 5–8 j-i + accès matériel | Scintillement p95 −50 % sans traînée > 2 frames; 5 scènes × 2 angles vertes; même choix de preset sur 4 familles; aucune perte de device sur 20 min. |
| **V31 — environnement unique HDR** | P0 | SSFR, heightfield et billboards partagent ciel, soleil et exposition. | Remplacer le bake IBL `rgba8unorm` 128×64 de `src/ibl.ts` par un latlong/cubemap `rgba16float`; extraire `src/env3d.ts` + include WGSL; un seul `sunDir` dans `wgsl3d.ts` et `heightfieldRender3d.ts`. | 4–6 j-i | Même horizon aux deux renderers; soleil linéaire > 4 avant ACES; 0 saut de teinte au switch; baselines V9/V21 recalibrées. |
| **V32 — heightfield Wallace** | P0 | L'eau calme a un bac, un cubemap, des caustiques d'aire et de l'AO. | Dans `src/heightfieldRender3d.ts` : parois du domaine PBF, ray-bassin, passe caustiques 512² (`dA/dA'`), AO analytique. Réutiliser IOR/Beer V31. | 6–10 j-i | Parois visibles; caustiques corrélées à l'azimut; p95 rendu+caustiques ≤ 2 ms; gate V21 vert. |
| **V33 — plateau produit** | P1 | Le défaut 3D est un bassin fermé; le cutaway devient `?cutaway`. | `cutaway` / `studioHit` / `applyGlass` dans `src/wgsl3d.ts`; caméra défaut. Le studio plâtre cède la place au cubemap. | 3–5 j-i | Défaut = bac fermé; cadre < 10 % du sujet; pas de mur studio qui pop. |
| **V34 — foam énergétique** | P2 | Moins de blanc écran; s'appuyer sur le whitewater déjà simulé. | `termFoam*` dans `src/wgsl3d.ts`; composite borné; spawn whitewater. | 3–5 j-i | Écume surexposée −50 % sans perdre les crêtes d'impact. |

Effort reconstruction V25–V30 : **31–51 j-i** (V25 livré).  
Effort décor V31–V34 : **16–26 j-i**, parallélisable avec V26.

Le premier lot visible devient **V31 + V26** (ciel HDR et nappes), pas
seulement V26 : un meilleur ciel se reflète aujourd'hui dans une nappe
blanche, mais un SSFR propre dans un IBL 8-bit reste boueux.

### Règles de promotion du rendu par défaut

1. Ne pas passer simplement de `med` à `high` ou `ultra` : davantage de flou et
   de curvature flow accentuerait certaines nappes et silhouettes déjà observées.
2. Garder temporairement `6 000 particules / 2 sous-pas / 100 %` et choisir le
   nouveau couple NR/CF/écume par la matrice V26.
3. Promouvoir V26 seulement si la baseline 2D reste inchangée et si le p95 3D
   tient 8 ms sur la GTX 1070 de référence.
4. N'activer le rendu hybride par défaut qu'après V29; avant cela, heightfield et
   SSFR restent des voies explicites afin qu'une transition ne masque pas une
   régression.
5. Une capture fixe ne suffit plus : toute décision de rendu doit passer les
   séquences caméra/objet de 64 frames et les métriques spatiales et temporelles.

## Backlog technique consolidé

| Priorité | Chantier | Pilote | Effort | État | Dépendances | Critère de sortie quantitatif |
| --- | --- | --- | ---: | --- | --- | --- |
| P0 | Fiabiliser le self-test WebGPU : `ok:false`, exceptions et timeout doivent échouer; inclure les trois modes. | Luna | 1–2 j-i | Livré : codes processus testés, 3 modes smoke, workflow CI versionné | Navigateurs de référence | 0 faux positif sur les scénarios d'échec injectés; exit code non nul vérifié en CI. |
| P0 | Benchmarks déterministes : p50/p95 des passes, compte, volume, densité et énergie avant/après. | Terra | 2–3 j-i | Livré sur GTX 1070 : 390/390 runs, couverture combinée 9/9 scènes à CV ≤ 5 % | GPU de référence | Rapport JSON stable; variation inter-runs ≤ 5 % sur 30 exécutions d'une même machine. |
| P0 | Mettre le README, les presets et le nommage au niveau de l'implémentation. Le mode actuel devient « PBF + solides à clusters » plutôt que Flex. | Luna | 1 j-i | Livré | Audit des presets | Tous les presets documentés se lancent, sans valeur obsolète. |
| P1 | Scan préfixe hiérarchique multi-workgroup, réordonnancement physique, compaction `alive` et croissance de capacité à chaud. | Sol | 8–12 j-i | Livré sur GTX 1070 : 100 k exact; compaction dynamique et resize 12 k → 100 k conservatif | P0 benchmarks; limites adaptateur | Atteint : aucun plafond à 16 383 cellules, simulation sous budget, émission/vidange et resize hors frame sans perte d'état. |
| P1 | Instrumentation GPU : timestamp queries quand disponibles, repli CPU et profil par passe. | Terra | 3–5 j-i | Livré : compute + rendu Water2D, plus instrumentation Vite éphémère Jean V4 | P0 benchmarks, support WebGPU | Atteint : temps mur et GPU séparés; 30 échantillons, p50/p95 par passe des deux solveurs. |
| P1 | Scheduling conditionnel du solveur 2D : supprimer les passes sans consommateur sans changer XSPH ni l'état physique. | Terra | 1–3 j-i | Livré V6 : 27→21 passes, −14,45 % p50 et −12,76 % p95 mur; parité dans le bruit Float32 | Profil V4, mode legacy A/B | Atteint : invariants conservés, contrôle Jean stable et anomalies de timestamps publiées sans sélection. |
| P1 | Qualifier le budget 2/3/4 itérations sans masquer la qualité derrière le timing. | Terra / Sol | 2–4 j-i | V18 livrée sur Pascal : 2 rejeté sur densité; 4 rejeté sur traction et 100 k; défaut fixé à 3 | Scène homologuée, 4×10 k, traction 3×240, 100 k 3 runs | Décision prouvée : 15 preuves sur le même Chromium; contrôle Jean à 0,82 %; `keep-fixed-3`. |
| P1 | Supprimer les trois `deltaApply` sans réduire les trois corrections PBF. | Terra | 2–4 j-i | A/B V8 livré, candidat ping-pong rejeté : 21→18 passes, parité stricte et 8×10 k valides, mais seulement −1,60 % p95 pour un seuil de −8 % | Scène homologuée, profils GPU, repli legacy | Décision prouvée : toutes les portes qualité/conservation passent; défaut legacy conservé, candidat opt-in. |
| P1 | Réduire le coût SSFR mesuré : shade, résolution adaptative et élimination des travaux invisibles. | Luna | 4–7 j-i | Livré : demi-résolution >500 kpx; repos 2,46–2,98 ms p95 rendu | Timestamp queries, captures de référence | Rendu 3D p95 ≤ 8 ms sur GTX 1070 à 6 000 particules, sans régression visuelle majeure sur les scènes canoniques. |
| P1 | Réduire la passe `depth` de la scène PBF + solides et séparer les coûts eau/objets. | Luna | 3–5 j-i | Livré : `depth` 1,76–1,78 ms; rendu 5,59–5,66 ms p95 | Compteurs actifs, réordonnancement GPU | Rendu couplé p95 ≤ 8 ms à 6 000 particules + 2 corps + 6 rochers; capture identique à tolérance fixée. |
| P1 | LOD SSFR pour la scène 100 k sans réduire la simulation. | Luna | 3–5 j-i | Livré : sélection surface/parois/intérieur GPU + LOD vorticité; 30,61 → 19,305 ms p95, 3/3 et capture | Réordonnancement, timestamps, capture canvas | Atteint : frame 100 k p95 ≤ 20 ms; compte/volume exacts et silhouette inspectée. |
| P1 | Versionner une régression visuelle SSFR avec comparaison métrique et contrat runtime. | Luna | 3–5 j-i | Livré V9 sur GTX 1070 : 4 scènes × 3 calibrations puis 4 × 3 vérifications, 24/24 captures valides | Scènes déterministes, Chromium système, captures canvas | Atteint sur Pascal : hash des références, RMSE/MAE/pixels/SSIM/histogramme bornés, 100 k exact et LOD surface contrôlé. |
| P1 | Qualifier les GPU NVIDIA, AMD, Intel et Apple avec budgets et dégradation explicite. | Luna / Sol | 4–6 j-i | V24 : NVIDIA Pascal 12/12; imports/provenance V23 revalidés; pack 29 étapes portable Linux/Windows/macOS et workflow sans interpolation shell; AMD/Intel/Apple indisponibles | Runners GPU auto-hébergés avec session graphique | 4 familles validées; 12 presets, même recommandation Sol, switch renderer continu, heightfield ≤4 ms et aucune perte de device sur 20 min. |
| P1 | PBF de référence : convergence, voisinage, volume et scènes canoniques (dam break, repos, rotation, impact). | Terra | 5–7 j-i | Livré sur GTX 1070 : CPU 4×10 k à 384 et GPU 4×10 k à 6 000; volume/compte fermés exacts, 0 NaN, mouvement et densité instrumentés | P0 métriques | Atteint : dérive 0 % en domaine fermé, erreur moyenne documentée et absence de NaN sur 10 000 pas. |
| P1 | Protocole navigateur commun Water2D / Jean Timex : même Chromium, GPU, viewport, population, erreurs et captures. | Terra | 1–2 j-i | Livré : 6/6 runs à 2 860, 1 800 intervalles mesurés, `speedRatio:null` | Clone Jean au commit audité, Playwright, GPU cible | Atteint : deux applications vivantes, même adaptateur/population, 0 erreur/perte de device; aucune extrapolation solveur. |
| P1 | Étendre le protocole croisé à une vraie scène homologuée : état initial, unités, `dt`, noyau de mesure, densité cœur/surface et solveur hors rendu. | Terra | 2–4 j-i | Livré V3/V4 sur GTX 1070 : 6/6 runs V3 puis 30/30 fenêtres par solveur V4, état initial identique, 0 sortie parois/fond, CV ≤5 % | Runner croisé V2 | Atteint : même problème et mêmes métriques; régime établi et passes GPU publiés; équations distinctes et ratios interdits. |
| P2 | IPBF réel, séparé du mode PBF : optimisation implicite d'énergie/Hessien et solveur itératif, sans appeler le momentum heavy-ball « IPBF ». | Sol | 15–25 j-i | V2 livrée sur GTX 1070; V10 ajoute le gate traction et rejette le cœur signé : 1/3 valide, énergie 4,06× PBF, vitesse 8,40× | P1 scènes et mesures, recherche numérique | Atteint localement : densité, conservation, repos et décision traction prouvés; défaut clampé conservé, à étendre aux autres GPU. |
| P2 | APIC/FLIP 2D expérimental, comparable au PBF sur les mêmes scènes. | Terra | 12–18 j-i | Livré V16 comme oracle isolé : 4 matrices 9×30, suite 96/96 et 12×10 k continus, gate 16/16; portage WebGPU explicitement différé. | P1 grille, projection de pression | Atteint : couverture courte et longue, bruit/énergie/vorticité bornés, décision produit explicite et ratios nuls. |
| P2 | Rendu 3D modulaire : conserver SSFR, puis ajouter renderer billboards ou raymarch derrière une interface commune. | Luna | 8–12 j-i | Livré V20 sur GTX 1070 : interface SSFR/billboards, switch sans reset et gate visuel 24/24 | P1 profiling, buffers réordonnés, régression V9 | Atteint localement : même `Sim3D`/buffer/N pendant le switch; régression automatisée sur repos, impact, couplage et snapshot 100 k. |
| P2 | Heightfield pour eau calme : ondes, objets déplaçant l'eau, réflexion/réfraction et caustiques. Il complète les particules, il ne remplace pas les jets PBF. | Luna | 10–15 j-i | Livré V21 localement sur GTX 1070 : grille GPU persistante, interaction pointeur/corps, gate vert à 0,0885 ms p95 combiné et régression visuelle 12/12 | Rendu modulaire, passage de profondeur | Atteint sur Pascal : 256², état fini, vagues et deux impacts d'objet; réflexion/réfraction/caustiques inspectées sur deux scènes, p95 ≤ 4 ms. |
| P3 | Remplacer le prototype Flex par un solveur unifié : particules à phase/masse inverse, XPBD, contacts et friction, réactions bidirectionnelles. | Sol | 20–35 j-i | À faire | P1 infrastructure GPU, P2 validation PBF | Réaction solide-fluide conservant les impulsions dans une tolérance de 2 % sur scénario fermé. |
| P3 | Déformables : volume échantillonné, clusters chevauchants, compliance indépendante du pas et skinning/mesh dérivé. | Sol | 15–25 j-i | À faire | Solveur unifié P3 | Aucun effondrement sur 60 s; erreur de volume du solide ≤ 2 % sur les scènes de test. |

## Découpage par agent

### Prochain incrément recommandé

| Ordre | Agent | Livraison suivante | Effort restant estimé | Preuve de sortie |
| ---: | --- | --- | ---: | --- |
| 1 | Luna | Livrer **V31** (ciel HDR partagé) en parallèle de **V26** (nappes/écume). | 9–14 j-i | Horizon identique SSFR/heightfield; soleil > 4 linéaire; nappes −80 % et écume −50 % vs V25; p95 ≤ 8 ms. |
| 2 | Luna | Livrer **V32** : heightfield type Wallace (bac, cubemap, caustiques d'aire). | 6–10 j-i | Parois + caustiques liées à l'azimut; p95 ≤ 2 ms; V21 vert. |
| 3 | Luna | Livrer V33 puis V27/V27′ et V28 : bac fermé défaut, caustiques communes, meshes et cadrages. | 14–23 j-i | `?cutaway` opt-in; 0 fuite opaque; pose ≤ 0,5°; cadre < 10 % du sujet. |
| 4 | Luna / Sol | Livrer V34 puis V29 : foam énergétique et composition heightfield/PBF. | 11–19 j-i | Écume −50 %; aucune couture sur 64 frames; p95 ≤ 8 ms. |
| 5 | Luna / Sol | Fermer V30 et V24 sur AMD, Intel et Apple. | 8–13 j-i + accès matériel | Nouveau défaut stable sur 4 familles, gates V24 12/12 et 20 min sans perte de device. |
| 6 | Terra | Maintenir l'oracle V16 et définir un besoin produit avant toute voie APIC WebGPU. | 1–2 j-i si besoin produit | Candidat rouvert uniquement avec cible UX/performance, parité oracle et matrice multi-GPU explicites. |

V25 est fermé sur Pascal. Le prochain lot visible n'est plus V26 seul :
[`VISUAL.md`](VISUAL.md) montre que le heightfield et l'IBL 8-bit expliquent
autant le « rendu faiblard » que les nappes SSFR. V31/V32 passent donc
devant la qualification distante, avec la GTX 1070 déjà disponible. V30
absorbe ensuite AMD/Intel/Apple. Les trois P0 historiques ont leur code et leurs
preuves locales; l'exécution du workflow sur
les runners distants et la matrice GPU physique restent des validations externes.
Terra a fermé le verrou local V8 puis livré en V16 les quatre matrices,
leur suite globale et les horizons continus APIC/PIC/FLIP, sans les promouvoir
dans le produit. Le portage WebGPU est explicitement différé jusqu'à l'existence
d'un besoin produit et d'une cible multi-GPU. Luna ferme avec V17 toute la
preuve Pascal, y compris 20 minutes continues; sa suite multi-GPU dépend
désormais uniquement des machines AMD/Intel/Apple; le pack et le workflow sont
prêts à les exploiter. V20 relie la preuve Luna au gate Sol et ferme en plus le
renderer modulaire local avec une seconde voie réellement rendue et testée. V21
ajoute la troisième voie heightfield, son interaction objet et son gate Pascal;
V22 ferme la preuve P0 des presets et durcit la matrice à douze portes. V23
recalcule les statuts importés et verrouille leur provenance constructeur. V24
rend le lancement du pack indépendant du shell Linux/Windows/macOS. Leur
qualification multi-GPU reste ouverte. Sol ferme avec V10 le verrou
traction local puis V18 le budget 2/3/4 Pascal : cœur signé rejeté, clamp et
trois itérations conservés. Luna et Sol restent tributaires
de GPU AMD/Intel/Apple pour fermer leurs critères multi-matériel. Les comparaisons
de qualité sont homologues, pas les équations PBF/SPH/APIC elles-mêmes.

### Luna — produit, rendu et compatibilité

- P0 : rendre les échecs GPU visibles et aligner l'interface et la documentation sur les capacités réelles.
- P1 : organiser la matrice de compatibilité et les seuils de dégradation.
- P2 : isoler la reconstruction SSFR puis livrer le renderer alternatif et le mode heightfield.

Luna ne modifie pas les équations PBF ni le futur solveur unifié. Sa responsabilité
est que les différences de rendu restent comparables et observables.

### Terra — mesure, validation et solveurs de référence

- P0 : fournir le format de rapport et les scènes déterministes.
- P1 : fixer les budgets de qualité PBF à partir de métriques plutôt que d'impressions visuelles.
- P1 : maintenir le runner croisé et interdire les ratios quand les équations ou
  métriques ne sont pas homologues.
- P2 : prototyper APIC/FLIP 2D et garantir des comparaisons honnêtes avec PBF.

Terra maintient les tests de non-régression physique. Le heavy-ball existant est
désormais nommé momentum Jacobi et reste une variante PBF accélérée; l'IPBF
implicite possède ses propres kernels, métriques et rapports.

### Sol — architecture GPU et solveurs avancés

- P1 : lever les limites de scan et de localité mémoire avant toute montée d'échelle.
- P2 : faire mûrir l'IPBF V2 amorti déjà validé contre PBF : V18 fixe le budget
  local à trois; la matrice GPU multi-matériel et l'éventuelle promotion produit
  restent ouvertes. La traction V10 conserve le clamp et interdit le cœur signé.
- P3 : livrer le solveur unifié qui justifiera l'appellation Flex.

Le Flex actuel est un prototype « PBF + shape matching de clusters ». Le futur
mode unifié devra partager le même solveur de contraintes pour fluides, rigides et
déformables; une poussée appliquée après coup ne satisfait pas ce critère.

## Ordre et jalons

`P0 mesurer` → `P1 lever les verrous GPU et qualifier` → `P2 améliorer chaque
famille de simulation/rendu` → `P3 unifier les matériaux`. Chaque phase n'est
ouverte qu'après validation des critères de sortie de la précédente. Les extensions
P2 peuvent avancer en parallèle après P1, mais IPBF réel et Flex unifié restent des
voies distinctes : le premier améliore la contrainte de densité d'un fluide, le
second introduit un modèle de matériaux et de contacts commun.
