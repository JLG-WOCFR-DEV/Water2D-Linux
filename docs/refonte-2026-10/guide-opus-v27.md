# Opus · démarrage, image et interactions de l'atelier

Base `ac9c443a` du 14 décembre 2026. [Ordre des lots](../../ROADMAP.md) · [Guide Neon](guide-neon-v27.md) · [Cadre des agents](agents/CADRE.md). Les chemins courts partent de `src/next/`. Les interfaces proposées sont à créer. Conserver les API déjà consommées par les tests et les bancs. Écrire les identifiants en anglais, les libellés en français et anglais dans `ui/copy/`. Les objectifs chiffrés servent à juger une expérience et peuvent échouer.

**Première livraison indépendante** — P1, une mesure du premier geste sur le paquet de production et une modification locale de l'ordre des attentes dans le rendu. P2 ne dépend d'aucune réécriture du solveur. P3 et P4 attendent les choix de l'utilisateur sur les effets de la [revue O1](revue/2026-12-10.html). P5 peut avancer pendant cette attente.

## P1 · Réduire l'attente avant le premier geste

### Identifier ce qui retient réellement l'atelier

Le contrôle local des 40 routes de la v27 a relevé environ 6,4 à 8,2 s dans `running()`. Son chronomètre commence à l'entrée de cette fonction. Utiliser [load-bench.mjs](../../scripts/load-bench.mjs) pour les durées depuis la navigation et [first-minute-check.mjs](../../scripts/first-minute-check.mjs) pour l'action. Le premier donne déjà les octets et les étapes de chargement, le second pilote le gros rocher.

1. Distinguer trois cas avec le même build et le même navigateur. A ouvre l'atelier en contexte neuf. B recharge le même document avec ses caches. C passe de l'atelier à une expérience puis revient via le tiroir sans recharger le document. Vérifier la continuité avec `performance.timeOrigin`. Un cache GPU de l'onglet n'aidera que C.
2. Enregistrer navigation, barre interactive, début et fin des compilations, première soumission de rendu et première réponse à un geste envoyé dès disponibilité. Tester un bac initialement immobile avec `opening=0`. Lancer une agitation reproductible dans le centre projeté de l'eau. Mesurer le premier tick accepté puis la première variation de hauteur au-dessus du bruit du témoin sans geste. Relever les données par le banc, sans lecture GPU permanente en production. Afficher « mesure indisponible » si l'indicateur n'est jamais franchi.
3. Scènes minimales pour l'ouverture et le changement de route : atelier, Tour de densité (huile), Canard sous le jet (formes et jet), Aquarium qui déborde (réserve). Faire cinq répétitions par cas, rapporter médiane et pire durée, appareil et échelle. Mesurer aussi la première ouverture de chaque outil dont une ressource a été différée.
4. Repères proposés sur GTX 1070 disponible : commencer par −20 % sur le délai médian à froid. Les 3 s au premier geste et 1 s entre scènes sont des ambitions à tester. Un chargement raccourci qui provoque ensuite un gel au premier ajout échoue au test.

### Retirer les attentes en série

Dans [WaterRenderer.create](../../src/next/render/core/WaterRenderer.ts), les quatre pipelines mousse/nuage sont attendus avant les six pipelines des jets, puis viennent les autres et les ressources. Dans [runtime.start](../../src/next/liquid/runtime.ts), le rendu et la création du simulateur sont déjà lancés ensemble. Dans `ApicSim3d`, les demandes principales de calcul sont déjà groupées. Commencer par le rendu.

- Créer les modules indépendants ensemble. Lire leurs diagnostics en parallèle, en gardant `waterShaderLocation` pour retrouver fichier et ligne. Former des promesses nommées pour mousse, jets, composition, post-traitement et ressources. Démarrer les groupes indépendants avant la première attente commune. Conserver les dépendances internes telles que décodage → conversion → mipmaps.
- Préserver les types des tuples et les associations par noms. Garantir qu'une erreur de groupe laisse tous les rejets observés. Distinguer échec d'une texture avec repli existant, erreur de compilation et scène refusée. Sur échec partiel, libérer les textures déjà créées et celles qui terminent tard. Tester un échec pendant que le second groupe est encore en vol.
- Pour chaque groupe coûteux, relever la durée et les fichiers demandés. Essayer de différer d'abord la capture d'image et les variantes dont la scène garantit l'absence. Une scène qui accepte un nouveau jet à chaud doit gérer explicitement son premier usage. Préparer sur ouverture du menu, attendre la disponibilité avant d'accepter l'action, puis vérifier que le moteur et l'image démarrent au même tick.
- Rejouer le test de la liaison de pression 57 et de la liaison huile 24. Ces deux compositions utilisent des layouts distincts. Ouvrir puis recharger les 40 routes, contrôler l'horloge, les erreurs de validation et les assets chargés à la demande. Si la parallélisation augmente la mémoire ou la contention, mesurer deux groupes à la fois et conserver l'ordonnancement gagnant.

## P2 · Réutiliser le GPU sans mélanger les scènes

### P2a · Durée de vie du périphérique

Le nettoyage de [LiquidWorkshop.ts](../../src/next/ui/LiquidWorkshop.ts) appelle `instance.dispose()` à chaque changement de scène ou nouvelle tentative. Le runtime détruit alors son périphérique. Commencer par partager le périphérique dans le document de l'atelier, avec une option de développement pour comparer au chemin courant. Conserver le fonctionnement autonome des bancs qui créent leur propre périphérique.

```ts
// Proposition dans liquid/deviceSession.ts
interface DeviceLease {
  readonly device: GPUDevice
  readonly generation: number
  readonly cache: ComputePipelineCache
  release(): void
}
```

1. Faire posséder la session par le niveau qui survit à la navigation entre scènes. La clé décrit la politique d'adaptateur, les limites et fonctionnalités demandées, notamment `timestamp-query` pour le profilage. Conserver les informations d'adaptateur ayant servi au choix du niveau. Le cache de pipelines est attaché à l'identité du périphérique. Le format du canvas entre dans la clé des pipelines de rendu.
2. Mémoriser la promesse de création dès la demande. Deux démarrages simultanés peuvent l'attendre. Chaque consommateur reçoit une libération idempotente et un numéro de génération. Une création rejetée retire uniquement sa propre promesse. Au dernier départ, garder une session réutilisable pendant une courte période mesurée, par exemple 15 s, puis détruire si elle est encore inoccupée. Annuler cette échéance à la reprise. Libérer à la fermeture définitive du document et gérer la restauration depuis le cache de navigation.
3. À chaque `await`, contrôler l'identité de la session et l'activation du runtime avant de configurer son canvas, publier sa progression ou démarrer une boucle. La scène A peut finir après B. Son nettoyage retire uniquement ses abonnements et ressources. Empêcher A de déconfigurer le canvas que B vient de reprendre. Enlever l'ancien `device.destroy()` des chemins d'annulation qui utilisent un prêt.
4. Centraliser `device.lost` et `uncapturederror` dans la session. Retirer les abonnements des runtimes libérés. Sur perte réelle, invalider génération, compilations et cache avant d'afficher Réessayer. Vérifier qu'un ancien callback ne ferme pas la nouvelle session. Un échec pendant la construction de scène doit aussi libérer le prêt. À l'arrêt, fermer les attentes sans attendre indéfiniment une file GPU perdue.
5. Les buffers de simulation et de rembobinage, les bind groups, le contexte du canvas, les textures de densité, le TAA, les embruns et les lectures en vol restent propres à la scène. Commencer avec des textures de décor propres à chaque renderer, car `WaterRenderer.dispose` les détruit aujourd'hui.

**Piège de suivi.** [trackCompilation](../../src/next/runtime/compileProgress.ts) remplace temporairement les deux méthodes de compilation du device puis les rétablit. Deux sessions de chargement sur le même device peuvent restaurer les mauvaises fonctions. Avant d'autoriser le chevauchement, remplacer cette interception par un compteur explicite des tâches de chaque runtime, ou sérialiser la section instrumentée avec une file libérée en `finally`. Dans le premier cas, compter les hits du cache comme du travail déjà prêt et distinguer demandes, compilations et succès. Garder la progression monotone pour les caches chauds et froids.

### P2b · Partager uniquement les compilations

Réutiliser [ComputePipelineCache](../../src/next/runtime/ComputePipelineCache.ts) pour une famille APIC pilote. Sa méthode `get` reçoit le texte WGSL, l'entrée, les constantes et le layout. Elle renvoie une promesse de `Result`. Préserver le traitement de refus du constructeur d'APIC et l'attente des requêtes déjà parties.

- Le chemin actuel partage un module entre de nombreuses entrées. Le cache existant crée un module pour chaque compilation manquante. Avant de le généraliser, dédupliquer également les modules par source exacte, sur ce device, et garder les diagnostics de la source. Vérifier le temps à froid et la mémoire des clés. Les variantes cavité, fantômes, piston, transfert trié et présence de solides ont des constantes différentes.
- Pour le rendu, commencer par une petite famille figée par version du shader et formats. Une clé complète doit distinguer modules, entrées vertex/fragment, constantes, layouts, formats et ordre des sorties, blend, masque d'écriture, profondeur, topologie, multisampling et format de capture. Avec `layout: 'auto'`, construire les groupes à partir du pipeline réellement obtenu. Toujours raccorder de nouveaux buffers d'instance.
- Scénario de validation : A → B → A, A → B → C en dixième de seconde, nouvelle tentative pendant compilation, perte imposée au chargement puis en simulation avec `scripts/liquid-gpu-faults.mjs`, vingt allers-retours entre deux scènes. Attendre une seule boucle vivante, aucune notification d'une route quittée, stabilité du nombre de ressources après échauffement, réutilisation mesurable au second A. Contrôler aussi les chemins d'erreur avec `tests/nextLiquidGpuFault.test.ts`.

## P3 · Lisibilité de l'eau au verre et dans les jets

### P3a · Un premier essai de ménisque optique

Sur le bac rectangulaire au repos, chercher un reflet fin qui épouse le contact avec la vitre. Premier prototype limité à l'orientation de la normale. Ce prototype ne déplace ni le point d'intersection, ni la ligne de niveau. Une courbure visible de profil demandera un second essai géométrique.

1. Dans [05-field.wgsl](../../src/next/render/core/water/05-field.wgsl), repérer l'iso-surface et sa normale. Dans [07-ripples.wgsl](../../src/next/render/core/water/07-ripples.wgsl), réutiliser le masque de proximité de `levelNormal` ou `rippleSlope`. Restreindre l'essai aux surfaces supérieures proches du niveau liquide valide, avec gravité verticale et parois rectangulaires fixes. Pour le premier essai, revenir à la normale existante si la carte de niveaux est indisponible. Écarter bocal, vue pression, films détachés et huile jusqu'à qualification.
2. Dans le repère du bac en mètres, calculer pour chaque vitre sa distance intérieure d et son vecteur horizontal unitaire u vers l'intérieur. Pour un profil artistique h(d) = a exp(−d/w), la contribution horizontale à la normale vaut +(a/w) exp(−d/w) u. Tester deux largeurs visuelles, par exemple 2 et 4 mm avec a/w = 0,15, comme hypothèses de rendu. Appliquer une extinction douce entre 2w et 3w. Additionner les quatre contributions, borner la norme dans les coins avant normalisation et atténuer ce qui est sous-pixel selon la projection.
3. Dans [06-shading.wgsl](../../src/next/render/core/water/06-shading.wgsl), traiter les deux chemins qui appellent `rippledNormal(p, waterNormal(p))`, avant d'inverser la normale selon le milieu traversé. Employer la même normale pour Fresnel, réflexion et réfraction. Commencer par le reflet visible. Contrôler la cohérence des caustiques séparément, leur passe amortit déjà les normales au mur. Sur les objets, employer plus tard la distance signée à la forme réelle en mètres. Une sphère englobante donnerait un contour faux sur le canard.
4. Tester à angle rasant, vue de face, caméra en mouvement et passage sous l'eau. Garder l'ouverture d'origine puis les ticks avant immersion et après stabilisation du rocher. Rejeter si l'anneau suit la caméra, si un double contour apparaît dans les coins ou si la graduation lue change. Mesurer à échelle fixe, TAA coupé puis actif. Demander un choix sur les paires avant d'étendre aux autres géométries.

**Si la silhouette doit monter.** Évaluer une perturbation locale de la surface rendue en échantillonnant la densité à y − h(d) uniquement dans la bande supérieure connectée au bassin. Étendre l'intervalle de recherche des rayons et toute borne d'exclusion grossière de la même hauteur. Recalculer la normale à partir du champ perturbé pour éviter de compter la pente deux fois. Comparer les niveaux au centre du bac, la lecture contre le verre et le volume physique du solveur dans trois colonnes séparées. Abandonner si les reflets en vue immergée ou la cohérence des mesures se dégradent.

### P3b · Séparer les filets et stabiliser les éclaboussures

Dans [11-jets.wgsl](../../src/next/render/core/water/11-jets.wgsl), `jetFilter` filtre la profondeur avec une plage de distance. L'épaisseur reçoit actuellement des contributions avant ce test. Vérifier d'abord que le pont entre deux filets éventuel existe dans l'épaisseur filtrée. Lire le masque, la profondeur et l'épaisseur avant et après X puis Y sur une zone de Torricelli et de Fontaines croisées.

- Essai A sur pixel occupé : réduire le poids d'épaisseur des voisins d'une autre surface avec une transition douce en profondeur, conserver les pixels vides dans la normalisation pour garder l'effilement. Essai B sur pixel vide : choisir une profondeur de référence depuis le voisin valide le plus proche à portée bornée, puis ne combiner que la même couche. En cas d'égalité, garder un ordre fixe. Traiter explicitement les sommes de poids nulles.
- Mesurer sur 30 instants simulés la largeur du jet sur trois sections, les interruptions, les ponts entre jets et les pixels qui traversent un objet opaque. Utiliser un passage caméra fixe pour isoler les sauts et un autre en mouvement pour la stabilité. Contrôler le raccord avec l'eau du réservoir et la persistance des gouttes isolées. Si le vide existe dans les positions des particules, fournir la section et le tick à Neon.
- Pour l'écume et les gouttes résiduelles, distinguer la carte de mouillage des objets de `13-wetness.wgsl` et les vitres. Commencer par une vitre plane avec une petite texture à deux états, dépôt au contact, drainage vertical selon le temps simulé et évaporation bornée. Échantillonner la texture au point de traversée du verre, perturber localement sa normale. Effacer l'historique à la reprise temporelle, geler à la pause et tester les quatre orientations de caméra avant de généraliser. Les bulles visibles restent un effet de rendu jusqu'à la validation du banc N3.3.

## P4 · Un décor de laboratoire complet avant les cinq ambiances

**Cadrage pilote.** Bac sur une paillasse mate gris clair, large bande lumineuse latérale qui se lit dans le verre, fond gris bleuté de valeur moyenne derrière les jets. Éloigner la ligne d'horizon et les montants de fenêtre de la surface au repos. Vérifier trois sujets différents, la mince lame de Faraday, la cloison de Torricelli et le granit immergé.

1. Préparer dans Blender un environnement original centré sur le bac, en mètres. Exporter le fond lointain en panorama équirectangulaire HDR linéaire, sans le bac, la table de premier plan ni un second soleil ponctuel. Prévoir albédo sRGB et carte de normale/rugosité linéaire au format du chargeur existant. Vérifier les canaux dans `sampleTable`. Les petits accessoires proches exigent une géométrie avec parallaxe et ombre, à traiter dans un essai ultérieur.
2. Ajouter un descripteur de décor distinct de la lumière jour/nuit. Il contient ID, URLs importées par Vite, exposition, rotation horizontale et activation des reflets de fenêtre. Partir de `loadEnvironment`, `loadTable` dans [WaterRenderer.ts](../../src/next/render/core/WaterRenderer.ts) et du décodeur [hdr.ts](../../src/next/render/core/environment/hdr.ts). Produire les mipmaps et les coefficients SH du même panorama. Appliquer la même rotation aux directions de réflexion et à l'évaluation de l'irradiance, une fois seulement. Vérifier la couture du panorama avec une rotation complète.
3. Le décor actuel ajoute des lumières procédurales. Accorder `roomReflections`, `glossyRadiance`, `diffuseLight`, le disque du soleil et la fenêtre dessinée sur la table dans `outside`. Le nouveau laboratoire doit pouvoir couper la croisée de fenêtre de l'atelier. Si un uniforme est ajouté, aligner la structure WGSL, l'écriture du tableau CPU et les deux composites eau/huile. Garder indépendants les néons immergés et le thème de l'interface.
4. Charger uniquement le décor demandé. Préparer la nouvelle paire HDR/table et ses coefficients avant de remplacer l'ensemble au début d'une image. Si une demande plus récente existe, détruire le résultat périmé. Sur erreur, conserver le décor courant et rétablir son choix dans le menu. Invalider le TAA. Éprouver le changement pendant un chargement de scène et une perte GPU.
5. Tester la sortie finalisée sous préfixe de chemin. [build-artifact.mjs](../../scripts/build-artifact.mjs) renomme les HDR en `.wasm` et réécrit leurs références. Vérifier aussi les imports différés et le décodage effectif du deuxième panorama. Livrer taille transférée, pic mémoire observé, coût par image et paires de comparaison. Décliner Galerie, Extérieur puis Nocturne seulement après validation du premier décor.

## P5 · Retrouver la composition et annuler un geste

### P5a · Une composition locale qui survit au rechargement

[share.ts](../../src/next/ui/share.ts) lit déjà deux versions de liens. Le format v2 transporte les objets, certaines forces et le soleil avec arrondis. Le menu Partager a été retiré. Commencer dans l'atelier libre par une commande explicite « Enregistrer la composition » et une entrée « Mes compositions » dans le tiroir. Tester la persistance dans l'origine réellement utilisée par l'artefact. Le premier enregistrement retrouve la disposition des objets et les réglages listés. L'eau repart de l'état initial de la scène.

```ts
// Proposition locale. Garder le lien public v1/v2 lisible indépendamment.
interface CompositionV1 {
  version: 1
  id: string
  revision: number
  name: string
  updatedAt: number
  route: string
  sceneId: string
  settings: SharedSettings
}
```

1. Partir de `bodyPlacements()` du runtime, qui contient les centres, contrairement à `BodyInfo`. Mapper `centerMetres` vers `position`. À l'enregistrement, attendre une lecture de corps postérieure à la dernière commande acceptée. Immédiatement après Ajouter, le dernier tableau publié peut encore être vide. Capturer l'époque et la révision des commandes au départ, rejeter une réponse périmée ou relire une fois. Refuser pendant une prise active. Conserver le centre en mètres et les champs que la représentation sait restituer. Expliciter les exclusions du premier format, notamment orientation, quantité d'eau versée, encre, éclairages LED et réglages expert.
2. Créer une validation stricte des données locales en réutilisant les limites et décodeurs d'objets. `decodeShare` est volontairement tolérant et peut abandonner un élément invalide. Pour un fichier local, vérifier version, scène autorisée, cohérence route/scène, huit objets maximum, nombres finis, limites de taille, matière et compatibilité des forces. Tester avec le même validateur avant écriture et avant restauration. Signaler chaque champ inexploitable en conservant l'original.
3. Employer IndexedDB avec une transaction lecture/écriture par enregistrement, clé id, index sur date. Comparer la révision attendue dans la transaction avant remplacement, puis signaler le succès à sa complétion. Si un autre onglet a déjà enregistré, proposer une copie. En cas de quota, stockage bloqué ou fermeture, préserver la version précédente. Prévoir export/import JSON local et tester le chemin d'échec. Les vignettes sont facultatives et peuvent être ajoutées plus tard.
4. Décoder une seule fois avant de créer le runtime. Factoriser le chemin de `sharedOnPage`, `startRuntime` et `sharedDone`. Les objets enregistrés remplacent la liste initiale, y compris si elle est vide. Passer aussi l'information de restauration à `openingFor` et à l'initialisation des forces qui lit actuellement `SHARE_PARAM` dans `ForcesMenu.ts`. À disponibilité, appliquer lumière, forces et `sharedBodyRequests` une seule fois. Prévalider avant de remplacer la scène. En cas de refus tardif, jeter le candidat incomplet et proposer de rouvrir la composition précédente conservée. Éviter les notifications de réussite partielle.
5. L'autosauvegarde vient ensuite, dans un brouillon distinct. Déclencher après un geste terminé avec temporisation, regrouper les écritures, attendre une lecture fraîche et invalider les tâches d'une scène quittée. Ne jamais écraser une sauvegarde nommée, ni écrire un brouillon vide pendant l'ouverture. Au retour, proposer « Reprendre » avec le nom et l'heure. Vérifier l'export depuis un contexte où le stockage est refusé.

**Tests de sortie.** Ajouter un gros rocher puis enregistrer immédiatement, rouvrir après actualisation, vérifier nom, taille, matière et position avec la précision du format. Essayer zéro objet, huit objets, deux onglets, ancien lien, lien mutilé et force hors capacité. Étendre [nextShare.test.ts](../../tests/nextShare.test.ts) et `first-minute-check.mjs`. Refaire le trajet avec écran 390 × 844 et clavier. Pour tout ajout de partage public, valider le lien dans le conteneur réel avant de proposer la commande.

### P5b · Actions et caméra

Brancher les commandes fournies en N4 sur [TimeBar.ts](../../src/next/ui/TimeBar.ts). Commencer par une paire de boutons Annuler et Rétablir et l'ajout d'objet. Encadrer l'appel qui place réellement l'objet par `beginGesture('add')` et `endGesture()` en `finally` si l'ouverture du groupe a réussi. Le plateau et le glisser-déposer passent par cette même fonction. Garder les restaurations de lien hors du groupe. Tester les deux ajouts en pause du guide Neon avant d'étendre à un glissement continu, dont le groupe reste ouvert entre capture et relâchement du pointeur.

Utiliser Ctrl/Cmd+Z, Ctrl+Y et Cmd/Ctrl+Maj+Z. Ignorer saisie, contenu éditable, composition de texte et répétition de touche. Empêcher le comportement du navigateur uniquement quand l'action est disponible et traitée. Après restauration, retirer toute sélection absente et rendre le focus à la commande ou au bac. Annoncer « Ajout annulé, pause à 3,2 s » avec la valeur du runtime.

Pour Dupliquer, reprendre les attributs de l'objet choisi. Chercher une place libre dans le plan horizontal, en testant plusieurs directions et distances croissantes. Prévisualiser le premier centre admissible, puis utiliser le même `addBody` que le plateau. Si le bac est plein, conserver la sélection et expliquer le refus. Pour les vues de face, dessus et profil, repartir du calcul de cadrage du runtime et de la zone disponible sous les panneaux. Éviter la singularité verticale de la caméra en vue de dessus. Après une vue explicite, marquer la caméra comme manipulée pour éviter son recadrage automatique à l'ouverture d'une fiche.

## P6 · Instruments et son

**Courbe de pression.** Utiliser les champs livrés en N1 dans un tampon circulaire de 600 mesures par sonde. À chaque notification, insérer uniquement un nouveau `sampleTick` pour la même révision. X en secondes simulées, Y en Pa. Rompre la ligne à sec, au déplacement de la sonde et après une lacune importante. Après retour arrière, supprimer les points situés après la cible et ouvrir un segment avec la nouvelle époque. Arrêter la collecte dès fermeture de l'instrument. Exporter en CSV les colonnes `epoch,tick,seconds,x_m,y_m,z_m,in_liquid,raw_pa,display_pa,hydrostatic_pa` avec valeurs manquantes vides. Afficher la valeur sous forme de texte lisible au clavier. Vérifier pause, pas manuel, ralenti et retour arrière avec des mesures factices.

**Mesure du rocher.** Commencer par un bouton « Prendre le niveau initial » dans le parcours. Comparer les mêmes colonnes éloignées des parois et de l'objet, sur deux fenêtres stables de même durée simulée. Afficher « eau en mouvement » si la dispersion dépasse la tolérance décidée au banc. Distinguer la hauteur mesurée et le calcul volume immergé / aire libre. Pour le bac rectangulaire, 0,0021 m³ / 0,24 m² donne 8,75 mm avec les valeurs arrondies. Reprendre les dimensions et volumes exacts du moteur pour le résultat affiché. Dans [JourneyCard.ts](../../src/next/ui/JourneyCard.ts), laisser prédire avant de dévoiler la valeur attendue. Invalider la référence après changement de géométrie, versement, débordement ou retour avant la prise de mesure.

**Son.** Le contrat `LiquidEvent` connaît déjà `bubble`, `impact` et `pour`. Le runtime publie actuellement les éclatements de bulles. Réutiliser [BubbleSound](../../src/next/ui/bubbleSound.ts) et son activation par geste. Commencer par un bruit filtré continu pour le débit servi, avec enveloppe d'attaque et d'extinction, au lieu de créer une voix par particule. Pour l'impact, demander à Neon un événement par entrée dans l'eau avec énergie et position, déclenché sur franchissement avec hystérésis. Utiliser une enveloppe et un gain bornés, regrouper les événements d'un même corps au même tick. Limiter les voix simultanées et arrêter toutes les sources à la pause, au changement de scène, au rembobinage et à la désactivation. Tester deux activations successives et le refus d'AudioContext.

## P7 · Éditeur de circuits en deux dimensions dans le bac 3D

Commencer par une coupe de face en pause. L'utilisateur place des rectangles qui couvrent la profondeur du bac, déplace une cloison et choisit la hauteur d'une ouverture. Le brouillon conserve des dimensions en mètres et une liste de pièces à ID stable. Afficher les faces recalées par le validateur N6, l'épaisseur en cellules et la raison d'un refus à côté de la pièce. Prévoir déplacement au clavier d'une maille et annulation locale du brouillon.

Au clic sur « Essayer », compiler le brouillon en `SceneDoc4`, le valider avec le registre actuel puis créer une simulation neuve. Conserver le brouillon pendant l'essai. Au retour à l'édition, rouvrir exactement les dimensions de départ. Sur export, utiliser `serializeSceneDoc4` du [codec](../../src/next/scene-v2/codec.ts) pour la scène construite et un format de brouillon versionné si les paramètres de l'éditeur doivent être conservés. Une scène importée repasse N6 au niveau de qualité choisi. Premier test complet avec deux niveaux d'eau différents, transfert observé, export, réouverture et reproduction du même niveau final sur le même profil.

## Exécution et passage de relais

Dans son propre worktree, lire [AGENTS.md](../../AGENTS.md), puis `portly status`. Réutiliser un serveur sain qui sert ce worktree. Reporter le bon port dans les bancs qui acceptent `--base`. Chaque commande bornée de ce tableau s'exécute séparément selon ce patron.

```bash
portly temp 'npm run verify' --path "$PWD" --timeout 30m
portly wait <id-du-job>
```

| Lot | Commandes à placer dans le job selon la modification |
| --- | --- |
| Tous | `npm run verify`, puis `npm run docs:check` pour les documents |
| Solveur | `npm run liquid:suite` avant/après, conserver les deux JSON sous des noms distincts. Si le port diffère, reprendre la commande de [package.json](../../package.json) avec `--base`. |
| P1–P2 | Après build, `node scripts/load-bench.mjs --dist dist --routes atelier,tour-densite,canard-jet,debordement --repeat 5 --gpu-idle` et `node scripts/liquid-gpu-faults.mjs --base http://127.0.0.1:4186 --out output/gpu-faults.json` avec le port effectif |
| Image ou interface | `npm run liquid:smoke`, `node scripts/a11y-check.mjs` pour l'interface, `node scripts/pace-table.mjs --mode scenes` pour la cadence, comparée au témoin du même appareil |
| Paquet local | `node scripts/build-artifact.mjs`, puis `node scripts/artifact-check.mjs`, puis `node scripts/first-minute-check.mjs --touch --width 390 --height 844` |

Sous Linux, contrôler avant chaque lancement que le chemin Playwright est effectivement sans fenêtre, avec le préchargement global actif, le shell fourni et les options Vulkan du projet. Certains anciens scripts contiennent encore des demandes de lancement visible. En leur absence de conversion automatique garantie, utiliser une entrée explicitement headless. Vérifier l'adaptateur réel, respecter le verrou GPU et les règles locales de lecture du canvas. Pour le verdict humain, préparer les comparaisons prévues par la revue. Conserver les mesures brutes dans `output/` et transmettre un bref bilan avec SHA, commande, appareil, cas d'échec et procédure de retour au témoin. La publication sur l'artefact est une opération distincte qui requiert la consigne de l'utilisateur.
