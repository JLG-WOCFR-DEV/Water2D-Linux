# C3 — qualité et mesures v1

État : contrat et comportement fonctionnel livrés pour H1. Propriétaire Codex, modèle recommandé `gpt-6-astra`, effort `high` ; `xhigh` pour une correction GPU difficile. **Le 8 septembre, l’utilisateur a autorisé la passation G0–G6 en reportant la qualification de performance isolée**, car plusieurs applications tournent sur le Mac. Les mesures sous cette charge ne déterminent pas le budget propre de l’app.

## Deux contrats séparés

`presets.ts` conserve exactement les expériences historiques `low/med/high/ultra`, appliquées à l'initialisation par URL `preset`. `pcount` explicite est appliqué ensuite. Les valeurs de l'URL dominent les préférences enregistrées sans effacer ces dernières.

Le changement interactif de `o_preset` lit désormais `visualQuality.ts`. Seuls résolution, plafond DPR, passes de reconstruction CF/blur et poids temporel peuvent changer. Aucun compte de particules, sous-pas, coefficient physique, émission secondaire, couleur ou éclairage. Les identifiants persistés restent compatibles ; aucun renommage de clé.

La résolution demandée et le facteur automatique sont distincts. En 3D, CF/blur demandés restent dans les contrôles et les préférences ; les valeurs effectives restent dans le renderer. Désactiver l'auto restaure résolution, CF et blur demandés. Changer explicitement de qualité remet le facteur automatique à 1 et réinitialise les compteurs d'hystérésis. Le rendu 2D redessine après une modification de résolution en pause, sans pas physique.

En première visite 3D, sans expérience URL explicite ni préférence enregistrée, le rendu démarre en Fluidité (50 % de résolution, CF 2, blur 1, TAA 0,48), PBF 6000 / 2 sous-pas, cible 30 images/s. L'hybride reste le renderer par défaut. `o_fps` choisit explicitement 30 ou 60 en 3D ; aucune mutation des buffers/du temps en pause. L'URL `fps` reste prioritaire. Le mode 2D conserve sa cadence existante ; son contrôle 30/60 attend C4.

Pendant une baisse automatique, le niveau de définition du champ SSFR demandé reste fixé : franchir le seuil de 500 000 pixels de sortie ne doit pas promouvoir le champ de demi-résolution à pleine résolution. Le test numérique exige une charge de champ monotone le long de la descente, et préserve l'option explicite `ssfrfull`. Les réglages manuels et les anciennes captures sans auto gardent leur politique historique. Les dimensions de champ réelles sont exposées dans `effective.fieldWidth/fieldHeight` lorsqu'elles existent.

`window.__quality()` expose un instantané en lecture seule : `mode`, `preset`, `automatic`, `automaticScale`, `pending`, `limited`, `targetFps`, `requested {scale,dprCap,blur,cf?,taa?}`, `effective {scale,dpr,blur,cf?,taa?,width,height}`. Le DPR et l'échelle effectifs sont calculés depuis les dimensions réellement allouées ; ils peuvent être bornés par l'adaptateur. `automaticScale` décrit le facteur de régulation commandé ; `pending` indique une réallocation non terminée. Ne pas annoncer la nouvelle résolution comme appliquée tant que `pending` vaut vrai. Grok peut présenter ce contrat sans lire des champs privés du renderer.

## Mesures et unités

`window.__frameMetrics(afterId=0)` retourne une copie d'un historique borné à 4096 images achevées et 4096 intervalles rAF. `lastId` permet une lecture incrémentale ; `firstRetainedId` permet de détecter un trou de collecte. Chaque image décrit début/fin monotones, `totalMs`, `physicsWallMs`, `cpuEncodeMs`, `telemetryWaitMs` et nombre de ticks physiques. Les images ratées ne sont pas comptées comme achevées.

- `rAF.ms` : intervalle entre callbacks navigateur, pas coût GPU.
- `totalMs` : durée entre le début d'un lot et la confirmation de fin de sa file GPU. Inclut attente de readback et ordonnancement. Une seule frame en vol reste le contrat.
- `physicsWallMs` : durée murale de l'avancement physique, incluant les attentes de télémétrie en 3D. En 2D, durée synchrone de calcul CPU ou d'encodage du solveur GPU.
- `cpuEncodeMs` : code synchrone de préparation/encodage de la physique et du rendu. En mode CPU 2D, inclut le calcul du solveur. Ce n'est pas un temps GPU.
- `telemetryWaitMs` : attente murale explicite des lectures physiques 3D, déjà comprise dans les deux durées murales ; **ne pas additionner**.
- Passes GPU : instrument `timestamp-query` séparé, optionnel. Les intervalles peuvent se recouvrir sur le backend Metal observé ; ne pas les sommer pour annoncer un coût de frame. Leur lecture chaque frame perturbe la cadence et est exclue des acquisitions de 60 s.
- L'horloge 3D publie temps actif, temps programmé, temps suspendu et surcharge abandonnée ; le rapport donne les deltas sur la même fenêtre. Aucun réglage visuel ne change la durée d'un tick.

## Protocole matériel

Production, Chromium headed, Apple/Metal, viewport 1280×720, DPR 1, PBF 6000 particules, un canard en [0,150,0], eau 100 %, seed `0x20260904`. Réinitialiser la fixture, avancer 120 ticks exacts, puis chauffer 10 s dans la boucle réelle. Trois acquisitions de 60 s par profil retenu. Comparer les profils explicites Équilibré/60 et Fluidité/30 ; aucun changement de physique entre A et B. Les trajectoires ne sont pas garanties bit-identiques entre fenêtres réelles, le protocole et l'état de départ sont fixés.

`scripts/quality-qualification.mjs` exige un serveur existant `--base`; il ne lance aucun processus annexe. Captures de rendu, empreintes des JS/GLB chargés, adaptateur, mesures brutes et résumés sont archivés. Les ressources de la machine partagées avec d'autres projets restent une limite d'isolement ; aucun processus extérieur au projet n'est arrêté. Aucun autre benchmark/build/test de ce travail pendant l'acquisition.

Seuils : profil 60, p95 lot achevé ≤16,7 ms ; profil 30, ≤33,3 ms. Publier aussi cadence réellement achevée et surcharge physique. Un petit coût par lot ne suffit pas à prouver la cadence. Trois répétitions requises pour qualifier un profil. Le gate heightfield ≤4 ms reste celui de son instrument propre et ne vaut jamais coût total de l'app.

## Ressources et grandes populations

Le smoke instrumente les descripteurs `createBuffer/createTexture` et les destructions. Estimation logique en octets, avec mipmaps, couches et échantillons ; profondeur 24+ estimée à 4 octets/texel. Driver, swapchain, objets de pipeline et destruction différée physique sont exclus. Les formats inconnus sont publiés sans inventer leur taille. Vingt transitions reviennent à la même qualité de départ ; nombres/tailles vivants doivent revenir à la référence. Les buffers de positions, vitesses, état vivant et corps sont hachés en pause avant/après chaque changement.

Le LOD de sélection de particules à forte population agit sur le rendu. La désactivation de vorticité au-delà de 80 000 agit sur la physique : elle reste une limitation explicite, hors promesse d'équivalence physique des grandes populations. Les acquisitions C3 nominales à 6000 ne qualifient pas 32k/80k/100k. Ne pas augmenter une capacité sans respecter `fitParticleCapacity3D`, les limites de stockage et le pic temporaire de migration.

## Historique d’expérimentation — essais retirés du candidat H1

**Les optimisations BVH et de régulation décrites ci-dessous ont été retirées après la décision utilisateur. Le candidat remis est `main3d-CHRzRRSd.js`, déjà vérifié fonctionnellement. Les observations chronologiques ne décrivent donc pas du code livré.** Les seuils de 33,3/16,7 ms demeurent des objectifs à vérifier dans un environnement disponible ; aucune conclusion intrinsèque de coût n’est tirée des essais partagés.

### Diagnostic après les acquisitions longues

Le premier candidat final, bundle `main3d-CHRzRRSd.js`, passe 644 tests et le smoke 2D/3D de qualité. Le profil Fluidité/30 échoue cependant sur ses trois acquisitions : p95 43,2 / 45,1 / 45,4 ms, cadence 24,33 / 25,16 / 24,50 images achevées/s. La surcharge abandonnée est de 0,093 / 0,190 / 0,176 seconde pour environ 64 secondes actives par acquisition. Le profil Équilibré/60 n'a qu'une acquisition exploitable, p95 116,2 ms, 14,54 images/s ; la capture après mesure a expiré. Cette série est incomplète et reste rouge.

Le diagnostic direct, sans ticks physiques pendant les 90 images mesurées, donne médiane 27,8 ms avec canard contre 13,2 ms sans corps, même qualité Fluidité/50 %. Ce n'est pas une mesure de cadence produit. La remise en place de la fixture suivante a reçu `AbortError: scène annulée` ; les variantes suivantes n'ont pas été jouées et aucune réussite globale du diagnostic n'est revendiquée.

Un candidat de coût ajoute un rejet par la boîte racine du BVH réel : toute intersection de mesh doit se trouver dans l'intervalle [near,far] calculé avec les mêmes transforms et le même prédicat de rayon parallèle que le parcours. Lorsque la profondeur d'eau est au-delà de far et que le gap central est positif, tous les gaps voisins possibles ont le même signe ; symétriquement avant near pour un gap central négatif. Une marge conservatrice de distance évite le voisinage des bornes. Ce rejet n'utilise ni normale ni plan tangent. Une couverture déjà égale à 1 termine la recherche puisque les contributions suivantes ne peuvent excéder 1. Ce candidat n'est accepté qu'après nouvelle preuve de contact et nouvelle mesure de coût.

### Essai retiré : décision de l’auto à partir du coût achevé

Les trois répétitions auto du premier candidat borné restent hors budget (37,7 / 42,8 / 38,6 ms p95). Les traces montrent des remontées de résolution alors que le coût n'offre pas de marge. Le compteur de cadence plafonné ne suffit pas à distinguer 20 ms de 32 ms de travail à cible 30.

Le candidat suivant utilise le p95 des 60 dernières images comportant des ticks physiques, après au moins 12 échantillons. Il dégrade après deux fenêtres si la cadence est sous 90 % de la cible **ou** si ce p95 dépasse 90 % du budget. Il ne restaure qu'après huit fenêtres de 500 ms réunissant cadence >95 % de la cible et p95 <65 % du budget. Les seuils d'acceptation produit restent 33,3 / 16,7 ms ; ces marges internes ne les changent pas. L'ancien repli fondé sur la seule cadence reste disponible avant assez d'échantillons, avec ses tests inchangés.

Les bornes de résolution, CF et blur et l'ordre de leurs leviers restent identiques. `FrameMetrics.recent(60)` évite de recopier tout l'historique pour le régulateur. Trois nouveaux tests vérifient un p95 trop cher malgré 30 fps, l'absence de remontée sans marge et la convergence sans cycle répété sur une charge stationnaire simulée. Ces tests ne remplacent pas la mesure GPU suivante.
