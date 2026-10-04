# Water2D — plan détaillé Codex / Grok

**Mise à jour du 12 septembre :** pour la prochaine exécution, suivre [le nouveau plan](PLAN-CODEX-GROK-2026-09-12.md) et [le handoff](HANDOFF-GROK-2026-09-12.md). G0–G14 conservent leurs preuves ; G16–G21 précèdent désormais G15, puis C8. Les propositions et gates initiaux ci-dessous sont conservés pour l’historique et les contrats, pas comme statut courant.

Proposition du 8 septembre 2026, demandée par Jérôme. Base inspectée : `244a5aa933420d02eefd81c445d649b9439fd1a3`, branche `main`, workspace propre avant création des documents d’audit. **Ce document prépare les travaux ; il ne prétend pas les avoir réalisés. Le premier handoff n’est pas encore prêt.**

Le [bilan et ses preuves](BILAN-2026-09-08.md) motivent les priorités. La [fiche de passation](HANDOFF-GROK-2026-09-08.md) contient les règles et le prompt à transmettre après validation du jalon H1. Les identifiants R renvoient à [ROADMAP.md](ROADMAP-2026-10-03.md), dont les acquis sont conservés. Les identifiants C/G ci-dessous constituent le découpage proposé pour la prochaine exécution ; ne pas mener deux files actives en parallèle. À son démarrage, reporter ce séquencement dans la roadmap sans effacer l’historique.

## 1. Décision produit

Faire de Water2D un **atelier aquatique immédiatement agréable à manipuler**, avec un laboratoire avancé disponible à la demande. Préserver le bac transparent, le canard, les assets actuels, les trois modes et la sobriété des dépendances. Le bassin 3D est la scène de référence ; la 2D reste une expérience propre à part entière.

Le moteur PBF reste la référence produit. Le rendu 3D demandé par défaut dans le code actuel est **hybride**, `src/flags3d.ts:105` ; il existe déjà. Le plan doit qualifier et améliorer cet état, pas « introduire l’hybride » une seconde fois. SSFR, heightfield et particules restent comparables sur les mêmes états. Une promotion ou un remplacement de renderer exige une décision documentée après mesure.

Ordre de valeur proposé : **fiabilité → continuité de l’eau et fluidité → simplicité des gestes → scènes conservables → expériences et ambiance → recherche solveur**. Le son R8b est maintenu, mais passe après les défauts et incertitudes observés dans ce bilan.

### Résultats attendus

- Un débutant lance une scène, agite l’eau, pose un objet et retrouve une vue connue sans comprendre PBF/SSFR. Objectif de test utilisateur : parcours réalisé sans aide en moins de 60 s par au moins 4 personnes sur 5 ; c’est une cible future, pas une mesure acquise.
- Une eau continue et lisible dans la scène de référence, vue de près, de loin, au ras et sous la surface ; gouttes, contact et déplacement ne produisent pas de rupture masquée par du flou.
- Une qualité d’image qui peut s’adapter sans changer silencieusement quantité d’eau, pas physique ou expérience.
- Des gestes cohérents souris, trackpad, tactile et clavier, sans déplacement involontaire d’objets depuis un champ.
- Une scène exportable et restaurable avec orientation, réglages et caméra, et une annulation des actions d’édition.
- Une qualification attachée à un commit/build et à un GPU explicites. Aucune promesse universelle de 60 fps fondée sur un compteur ponctuel.

## 2. Qui fait quoi et avec quels modèles

**Codex reste propriétaire des choix difficiles, de leur implémentation et de leur validation :** représentation eau/contact, optique, couplage physique, invariants numériques, synchronisation et ressources GPU, contrats de persistance et arbitrage de performance. Grok réalise le reste une fois les interfaces et les critères fixés. Une correction visuelle qui exige de changer une équation retourne à Codex.

| Responsable | Modèle exact recommandé | Effort | Emploi |
| --- | --- | --- | --- |
| Codex, travail courant de conception et validation complexe | `gpt-6-astra` | `high` | Diagnostic, contrats, revue des frontières entre simulation, GPU et produit |
| Codex, noyau réellement difficile | `gpt-6-astra` | `xhigh` | Contact multi-représentation, conservation, projection, modèle de flottabilité, replay expérimental |
| Grok, majorité des tickets | `grok-4.6` | `medium` | UI, responsive, intégration à contrat établi, scènes, capture, runners |
| Grok, état et interactions composées | `grok-4.6` | `high` | Persistance, migrations, undo/redo, accessibilité du parcours, récupération UI |
| Grok, tâches mécaniques | `grok-4.6` | `low` | Libellés déjà décidés, manifests, documentation, exécution de campagnes définies |

Ces choix sont des recommandations pour ce dépôt, pas un classement universel des modèles. Astra expose notamment `high` et `xhigh` ; Grok 4.6 expose `low`, `medium`, `high`, `xhigh`. Sources officielles consultées le 8 septembre 2026 : [Astra](https://developers.openai.com/api/docs/models/gpt-6-astra), [Grok 4.6](https://docs.x.ai/developers/models/grok-4.6), [efforts Grok](https://docs.x.ai/developers/model-capabilities/text/reasoning). Le réglage par défaut de Grok 4.6 est `high` : sélectionner explicitement `medium` pour les lots G ordinaires.

Vérifier le modèle réellement accessible dans l’outil Grok utilisé au handoff. Une option API documentée ne prouve pas qu’un sélecteur d’interface l’expose. Si l’effort n’est pas réglable, consigner « effort non exposé » ; ne pas inventer de paramètre ni prétendre l’avoir appliqué. Aucun appel xAI, transfert de code à xAI ni changement de modèle global n’a été effectué pendant ce bilan.

### Règles d’effort et d’escalade

1. Un ticket produit un résultat observable. Un seul ticket d’implémentation actif ; aucune campagne GPU concurrente.
2. Codex `high` au départ, `xhigh` quand une hypothèse numérique ou plusieurs représentations interagissent. Pas de `max` ou `ultra` par défaut.
3. Grok `low` uniquement quand la décision est entièrement écrite ; `medium` sinon ; `high` pour les contrats d’état sensibles.
4. Après deux tentatives sans nouvelle preuve, arrêter le ticket et revenir à Codex avec le reproducteur, les hypothèses éliminées et le diff. Monter l’effort ne remplace pas un GPU absent.
5. Ne pas lui transmettre l’intégralité des archives : ticket, interfaces, captures de référence, tests concernés, contrat et manifestes utiles suffisent.
6. Évaluer coût et temps par ticket accepté, reprises comprises. Ne pas promettre un budget monétaire en l’absence de télémétrie de consommation.

## 3. Séquencement et handoffs

| Étape | Tickets | Responsable | Sortie attendue |
| --- | --- | --- | --- |
| A — Référence fiable et contrats visuels | C0 → C1 → C2 → C3 | Codex | Build de référence, panne 2D caractérisée, image et budget qualifiés localement, contrat UI/qualité gelé |
| **H1** | Revue des sorties A | **Codex donne le signal** | Grok peut recevoir **G0–G6 uniquement** |
| B — Interface et parcours immédiat | G0 → G1 → G2 → G3 → G4 → G5 → G6 | Grok | UI claire, accessible dans ses contrôles, responsive, récupération lisible |
| C — Interactions et état durable | Revue B, puis C4 → C5 → C6 → C7 | Codex | Gestes communs, flottabilité, contrat de scène, picking/caméra fiables |
| **H2** | Revue des sorties C | **Codex donne le signal** | Grok peut recevoir **G7–G15**, dépendances respectées |
| D — Fonctionnalités d’atelier | G7 → G8 → G9 → G10 → G11 → G12 → G13 → G14 → G15 | Grok | Édition conservable, parcours guidés, ambiance, preuves de livraison |
| **H3** | Retour du lot D | Grok → Codex | Diff et preuves complets, aucun défaut caché |
| E — Qualification finale | C8 | Codex | Acceptation locale explicite ou liste des gates encore ouverts |
| F — Recherche facultative | X1, X2, X3 | Codex | Décisions go/no-go ; aucun de ces prototypes ne bloque le produit |

**Pourquoi deux handoffs ?** La première amélioration UI peut arriver après le bassin de référence sans attendre toute la recherche physique. La seconde reçoit des contrats d’état et de gestes déjà éprouvés ; Grok n’a pas à inventer les équations, l’ordre des ticks ou le format du replay.

### Gate H1 — le moment où faire la première passation

- C0 terminé : état reproductible, erreurs classées, build et tests nécessaires acceptés ; le cas 2D est corrigé ou précisément isolé à un environnement avec un parcours de repli testé.
- C1 terminé : modèle de réglages, hiérarchie des commandes, texte des libellés, périmètre Simple/Expert et écrans d’erreur écrits.
- C2 terminé : scène canonique et angles de référence acceptés ; aucune dette de contact connue de cette scène déguisée en validation générale.
- C3 : métriques distinctes et réglages de rendu indépendants du solveur livrés. **Exception explicitement autorisée par l’utilisateur le 8 septembre : la qualification isolée du profil 30/60 est reportée au-delà de H1**, plusieurs applications tournant sur le Mac. Les mesures restent archivées ; aucun seuil n’est abaissé ni résultat reclassé en réussite.
- Une référence Git reproductible identifie les sources, assets et bundle remis ; le checkout destiné à Grok est propre, ou son patch additionnel est joint et haché.
- Les captures « avant » et les contrats des tickets G0–G6 sont disponibles. Les fichiers partagés, notamment `main3d.ts`, ne sont pas simultanément édités.
- Codex écrit explicitement : **« H1 validé. Tu peux faire le handoff à Grok, modèle grok-4.6, effort medium, commence par G0. »**

**Exécution : H1 autorisé pour G0–G6 à la demande explicite de l’utilisateur le 8 septembre 2026.** C0/C1 livrés, grille C2 acceptée, contrat C3 et smoke fonctionnel livrés. Les campagnes de performance sur le Mac partagé sont non concluantes pour le budget propre de l’app ; leur qualification isolée est reportée et ne bloque plus le lot UI. Voir `HANDOFF-GROK-2026-09-08.md` et son manifeste.

## 4. Tickets Codex — les parties difficiles réservées

### C0 — Référence reproductible, tests et panne 2D

**P1 · Astra/high · dépendance : aucune · rattachement R0/R13b.**

Objectif : connaître exactement ce qui marche sur l’état livré, sans reprendre les anciens statuts comme preuve actuelle.

1. Consigner HEAD, statut Git, Node/npm, lockfile, OS, navigateur et adaptateur matériel. Distinguer aperçu Vite et bundle production.
2. Reproduire les timeouts de tests de ce bilan avec concurrence bornée. Mesurer séparément import GLB/BVH, assertions exhaustives, rasterisation de l’oracle et sous-processus. Vérifier aussi la différence Node 26 local / Node 22 en CI.
3. Préserver toutes les assertions utiles. Réduire le coût de la preuve si nécessaire : pré-calcul contrôlé, assertions regroupées avec localisation d’échec, fixtures représentatives plus contrôle exhaustif séparé. Une hausse ciblée de timeout n’est acceptable qu’après mesure du coût normal ; pas de hausse globale pour cacher une boucle lente.
4. Reproduire `Instance dropped error in getCompilationInfo` sur 2D seul, puis après 3D, en production, sur navigateur/GPU déclaré. Déterminer la frontière app / compilation / processus GPU ; ne pas transformer l’incident du navigateur intégré en « bug de tous les Mac ».
5. Valider la recréation du device et le nettoyage des candidats abandonnés. Séparer pause volontaire, chargement, fonctionnement, panne et arrêt ; préserver les erreurs précises pour diagnostic.
6. Exécuter lifecycle et navigation existants sur le bundle ; ne pas relancer tout le pack GPU long à ce stade.

Fichiers : `src/boot.ts`, `src/resourceScope.ts`, `src/renderSafety.ts`, `src/main.ts`, `src/main3d.ts`, tests GLB/contact et scripts lifecycle. Extraction ciblée des états de chargement si elle simplifie le correctif.

**Acceptation :** tests concernés verts avec commande stable ; build/lint verts ; 2D/3D/solides démarrent dans l’environnement de référence ; échec injecté mène à un état terminal explicite et une vraie relance ; rapports attachés au même bundle. Une limitation matériel restant ouverte est nommée, pas marquée « corrigée ».

### C1 — Contrat de produit, réglages et direction graphique

**P1 · Astra/high · dépendance : C0 · rattachement R2/R12.**

1. Définir trois contextes : **Jouer**, **Composer**, **Laboratoire**. Ne pas ajouter trois nouveaux modes de simulation : ce sont des niveaux d’exposition du même produit.
2. Écrire les parcours accueil → scène → premier geste → objet → retour à une vue connue ; conserver le choix explicite avant initialisation GPU.
3. Fixer les commandes communes : pause/reprise, réinitialisation de l’eau, recentrage, agitation, sélection et ajout. Préciser les raccourcis conservés, le focus et la portée de chaque reset.
4. Séparer les données : `ExperiencePreset`, `SimulationSettings`, `RenderSettings`, `QualityIntent`, `EffectiveQuality`, `ViewState`. Noms indicatifs à confirmer dans le contrat, pas des classes imposées.
5. Corriger conceptuellement l’ambiguïté actuelle : les presets de qualité modifient `o_pcount` et `o_sub`. Le futur choix « Fluidité / Équilibré / Détail » agit sur le rendu. Une quantité d’eau ou une résolution physique différente relève d’une expérience explicite.
6. Produire les contrats de composants pour Grok : barre principale, menu Ajouter, inspecteur, réglages, feedback, écran d’erreur, aide au clavier. Écrire les labels français définitifs.
7. Formaliser la direction conservée : scène dominante, panneau plus opaque et lisible, cyan pour la sélection, hiérarchie typographique discrète, contrastes mesurés. Utiliser les assets existants ; aucune nouvelle identité de marque requise.

Fichiers à prendre comme référence : `index.html`, `src/panel.ts`, `src/presets.ts`, `src/persist.ts`. Livrer un brief de surface et les correspondances ancien/nouveau contrôle ; documenter les migrations avant de déplacer les clés sauvegardées.

**Acceptation :** un tableau associe chaque contrôle actuel à son emplacement futur, son état propriétaire et son effet ; aucun réglage utile perdu ; contrats suffisants pour réaliser G0–G6 sans décision de physique ou d’optique.

### C2 — Eau, contact et immersion cohérents

**P1 · Astra/xhigh · dépendances : C0/C1 · rattachement R4b/R5a/R8a.**

Le plus gros chantier de rendu reste chez Codex. Le filtrage monde, l’isolation des gouttes, les caustiques et les trajets d’immersion déjà livrés restent la base.

1. Figer la scène : bac, robinet, canard et balle dans des cas distincts, population/seed/caméra/tick déterminés. Sauvegarder exactement le même état pour les comparaisons de renderer.
2. Compléter le gate de contact R4b : close, medium, grazing ; repos et mouvement ; SSFR et hybride. Préserver la preuve close heightfield acquise sans la généraliser.
3. Séparer référence géométrique du mesh visible, approximation physique, champ d’eau et masque de rendu. Le contact sur plan utilise l’oracle R4a ; une surface agitée demande un oracle adapté, pas un plan rebaptisé.
4. Mesurer rappel **et** précision, continuité et distance au contour sur chaque image. Garder le contrat existant à 95 % / 1,5 pixel là où il s’applique. Examiner les faux positifs dans tout le canvas.
5. Auditer la composition nappe/volume/gouttes : absence de double surface, halos, bords « découpés », perte de petites gouttes, écume collée à une silhouette erronée. La classification doit résister au déplacement de caméra et au changement de résolution interne.
6. Qualifier le temporel déjà existant : désocclusion du canard, rotation caméra, pause, resize et switch renderer. Invalider l’historique devenu incohérent ; pas d’ajout de TAA comme fonctionnalité supposée absente.
7. Vérifier couleur/épaisseur/Beer/Fresnel/Snell depuis les deux milieux, sans double absorption ni exposition destinée à masquer le défaut. Faire de la lecture de profondeur, du canard et du robinet les critères visuels centraux.
8. Produire trois séries A/B bornées : contact, mouvement, immersion. Choisir explicitement le rendu de référence à partir de qualité **et** coût ; conserver un fallback sûr.

Fichiers : `src/shaders/3d/shade.ts`, `src/shaders/3d/ssfrPass.ts`, `src/render3d.ts`, `src/heightfieldRender3d.ts`, `src/heightfieldSurface3d.ts`, `src/meshWaterline3d.ts`, `src/waterContact3d.ts`, `src/waterMedium3d.ts` ; oracles et runner `water-realism-audit`.

**Acceptation :** grille d’angles explicitement verte ou cas hors contrat nommés ; zéro NaN/erreur GPU ; aucune frame hors seuil dans le périmètre accepté ; inspection des séquences natives et des vues finales, en plus des masques. Un correctif qui embellit une image mais détériore le mouvement est rejeté.

### C3 — Budget GPU et qualité d’image prévisible

**P1 · Astra/high, xhigh seulement pour une frontière GPU bloquée · dépendance : C2 · rattachement R7b/R13b.**

1. Mesurer séparément cadence rAF, images effectivement terminées, temps des lots physiques, temps GPU par passe, temps CPU, allocation estimée et retards de l’horloge. `__prof.dt` mesure actuellement des intervalles rAF : ne pas les annoncer comme coût complet de rendu.
2. Jouer 3 acquisitions de 60 s après chauffe, même état et même GPU, sur la scène nominale ; distinguer premières compilations et régime établi. Pas de benchmarks concurrents.
3. Qualifier la régulation existante 30/60, hystérésis et remontée CF/blur. Mesurer oscillations, temps de récupération et netteté ; empêcher une « remontée » qui fait rechuter sans cesse.
4. Faire apparaître séparément qualité demandée et qualité effective. Le panneau doit pouvoir afficher « Équilibré — adapté automatiquement » sans écraser la préférence de l’utilisateur par une valeur transitoire.
5. Corriger le goulet prouvé : passes inactives, résolution SSFR/caustiques, coût BVH/reflets, uploads ou lecture CPU. Choisir un seul goulet par patch. Toute fusion de passes conserve ordre et lifetime.
6. Examiner les seuils 32 k / 80 k : LOD visuel, compaction et coût voisins. Le code coupe la vorticité au-delà de 80 000 ; documenter ou corriger cette variation physique au lieu de l’appeler simple baisse de qualité graphique.
7. Proposer une enveloppe mémoire avec estimation par texture/buffer et pic de transition. Respecter les limites d’adaptateur et conserver la seule frame en vol tant qu’aucune preuve ne justifie un autre contrat.

**Cibles à contractualiser :** profil 60, frame terminée p95 ≤16,7 ms ; profil 30, p95 ≤33,3 ms, sur environnement et scène nommés. Conserver le gate combiné ≤4 ms du heightfield dans son périmètre existant, sans l’assimiler au coût total de l’app. Si la cible 60 ne tient pas, afficher et qualifier 30 ; aucune baisse cachée du temps simulé.

**Acceptation :** rapport A/B sur trois répétitions ; auto-qualité réversible et stable ; même compte/état physique entre qualités de rendu ; absence de fuite lors de 20 transitions ciblées ; vue de debug distinguant cadence et coût. Cibles manquées = ticket ouvert ou enveloppe produit explicitement revue.

### C4 — Gestes communs et horloge 2D

**P1 · Astra/high · dépendances : revue B/C3 · rattachement R6a/R7a/R11.**

1. Conserver R7a 3D et `StirCommand3D` acquis ; jouer seulement la qualification GPU du geste encore ouverte.
2. Remplacer en 2D la vitesse calculée depuis chaque `pointermove / FRAME_DT` et l’amortissement par image par une commande horodatée consommée aux ticks physiques.
3. Définir unités, rayon monde, force, impulsion, durée et phase begin/move/end/cancel. Pointer events, trackpad et clavier alimentent cette même commande.
4. Rendre explicite la frontière agitation / caméra / sélection. Interdire l’agitation pendant le drag d’un objet ; traiter `pointercancel`, perte de capture, blur et onglet masqué.
5. Harmoniser l’accounting de l’horloge 2D avec le contrat 3D sans réécrire un scheduler déjà qualifié. Conserver rattrapage borné et indication de surcharge.
6. Définir une commande clavier bornée au point visé, un placement numérique et une navigation caméra ; laisser Grok réaliser les contrôles correspondants en G7.

**Acceptation :** même trajet aux cadences d’événements 30/60/120 Hz, impulsion à ±2 % selon le contrat existant ; aucun événement consommé deux fois ; pause/blur n’ajoutent aucune force résiduelle ; CPU/GPU 2D dans les tolérances gelées ; trajectoire physique comparable à cadence d’affichage variable.

### C5 — Flottabilité et bilan numérique utiles

**P1/P2 · Astra/xhigh · dépendances : C2/C4 · rattachement R6b.**

1. Séparer masse des particules, volume de référence et volume réellement occupé. `totalVolume = N × 16³` prouve essentiellement la conservation du compte ; ajouter un diagnostic indépendant pour la compression/occupation.
2. Mesurer densité intérieure post-projection, erreur signée et absolue, distribution/p95, déplacement de surface et énergie. Ne pas piloter l’adaptatif avec le maximum de toutes les particules, dominé par les surfaces libres.
3. Écrire les cas de flottabilité : balle/canard moins dense, objet neutre, objet dense, faible/nominale gravité, chute depuis l’air, redressement après roulis, réaction de l’eau et mouvement du rocher.
4. Définir volume déplacé, forces, couples et dissipation ; distinguer calcul physique et effet de sillage décoratif. Éviter de compter deux fois l’impulsion envoyée au PBF et au guide d’ondes.
5. Isoler viscosité/XSPH, vorticité, cohésion, pression artificielle et frottements. Traiter les anomalies identifiées par scène, pas par réglages globaux arbitraires.
6. Instrumenter les cellules dépassant `MAX_CELL_CANDIDATES = 64`, le nombre de voisins omis et la fréquence des clamps. La limite actuelle est un garde-fou de coût ; il faut rendre visible quand elle invalide la comparaison numérique.
7. Avant toute modification du gradient PBF, comparer lambda/correction à un petit oracle CPU et aux équations du papier, dimensions et normalisation incluses. Une lecture suspecte du shader ne suffit pas à déclarer une erreur de solveur.

**Acceptation :** conservation de compte en domaine fermé, zéro valeur non finie/sortie interdite, diagnostics de compression indépendants ; références 120 Hz comparées à 30/60 Hz avec tolérances fixées avant patch ; flottants se redressent, denses coulent, repos ne crée pas spontanément de l’énergie. Rendre les seuils absolus par scène explicites après baseline, sans valeur universelle inventée.

### C6 — Contrat de scène versionnée et édition atomique

**P1 · Astra/high · dépendances : C1/C4/C5 · rattachement R10a/R10b/R12.**

1. Définir un document de scène versionné avec unités, mode, IDs stables, assets référencés, dimensions du bac, objets et quaternions normalisés, lumières, caméra et paramètres de simulation.
2. Séparer préférences utilisateur, description d’expérience, scène éditable et snapshot dynamique. Écrire explicitement ce qu’un export restaure et ce qu’il ne restaure pas.
3. Spécifier migration des clés existantes, rotation manquante, valeurs non finies, versions futures, assets absents, taille du document et nombre maximal d’objets.
4. Importer de façon transactionnelle : parser/valider/préparer avant remplacement ; échec = scène active intacte. Réconcilier sélection et IDs après suppression/import.
5. Définir les commandes undoables : ajouter, supprimer, déplacer, tourner, dupliquer, modifier, importer. Un drag produit une transaction ; annuler un drag restaure le départ.
6. Préparer les décisions de déterminisme : seed explicite pour les scènes et gestes de test ; séparer les graines d’effets visuels du temps physique. Le spawn produit emploie encore `Math.random`, le simple JSON actuel n’est donc pas un replay.
7. Donner à Grok les types, exemples valides/invalides, migrations et oracles d’aller-retour. Garder l’exécution du snapshot GPU/replay hors du lot G.

**Acceptation :** documents de test et migration décrits avant intégration ; round-trip des quaternions et IDs sans perte ; import invalide sans effet sur l’état ; contrat d’historique borné, modèle d’erreur et distinction snapshot/replay sans ambiguïté.

### C7 — Picking et déplacement de caméra fiables

**P2 · Astra/high · dépendances : C2/C4/C6 · rattachement R1.**

1. Préserver le balayage caméra contre les cinq parois déjà présent dans `navigation3d.ts` ; compléter la qualification des coins, longues frames, resize et caméra restaurée dans une paroi.
2. Définir l’occlusion du picking : objet visible le plus proche, effets des vitres et de l’eau, tolérance écran à faible taille, solution pour les objets cachés via la liste.
3. Vérifier cohérence du mesh GLB, raycast, proxy de drag et sélection après changement d’orientation.
4. Décider la collision caméra avec les objets en mode Nager : préserver une trajectoire fluide sans rendre un canard infranchissable. Aucune collision d’objet ajoutée sans besoin observé.
5. Fournir commandes focus objet, recentrer et sortie de l’immersion pour intégration Grok.

**Acceptation :** cas avant/arrière occultés, canard tourné, petit objet, coins, focus depuis l’immersion ; aucun objet arrière sélectionné à travers un objet opaque avant ; aucun saut de caméra lors d’Orbite/Nager ; navigation clavier reproductible.

### C8 — Revue finale et décision de livraison

**P1 · Astra/high · dépendances : H3, sorties G14/G15.**

Vérifier seulement les risques ouverts ou touchés : contrats physiques inchangés, historique et import, erreurs, trois modes, captures de référence, p95 et ressources. Examiner les fichiers sensibles de chaque diff et les preuves négatives. Accepter une version locale avec périmètre GPU nommé ; une qualification NVIDIA ne vaut pas qualification Apple/AMD/Intel. Clore les tickets effectivement réussis et laisser les autres ouverts avec un responsable. Aucun merge, push ou déploiement impliqué par le présent plan.

## 5. Tickets Grok — travaux déléguables après contrat

Chaque ticket conserve son modèle exact `grok-4.6`. Les critères communs de la section 7 s’ajoutent aux critères spécifiques. Les charges de la section 8 incluent les vérifications utiles.

### G0 — Réparations UI évidentes

**P1/P2 · effort medium · après H1 · R2.** Préserver le bouton RàZ du rendu 3D en modifiant un nœud de titre dédié au lieu du `summary.textContent` global. Nommer Netteté, Activer le robinet, le canvas et chaque reset de section. Clarifier « Eau » en « Réinitialiser l’eau » selon le contrat C1 ; conserver les IDs utilisés par les smokes ou fournir la migration correspondante. Masquer `R3D_OK` et les traces de développement hors diagnostic.

Fichiers : `index.html`, `src/panel.ts`, partie UI ciblée de `src/main3d.ts`.

**Acceptation :** reset de rendu revient aux seules valeurs prévues, conserve les autres sections et ne disparaît plus lors d’un switch ; noms accessibles uniques ; pause/reprise et smokes de navigation inchangés. Pas de nouveau test de simple texte décoratif ; test comportemental du reset, qui couvre une vraie régression.

### G1 — Accueil orienté expérience

**P1 · effort medium · après G0 · R2/R9a.** Réécrire les trois cartes avec les libellés C1 ; recommander le bassin 3D, garder 2D et Eau + objets immédiatement accessibles. Employer des vignettes issues des scènes réelles, générées par le pipeline de capture une fois disponible, sans faire tourner le GPU avant le choix. Si elles ne sont pas prêtes, livrer d’abord l’accueil textuel propre. Placer les méthodes dans un détail secondaire. Gérer le focus au passage vers l’app ; choisir une page d’accueil ou un véritable dialogue conformément à C1.

**Acceptation :** parcours clavier complet ; lancement explicite conservé ; trois routes/aliases anciens valides ; aucun shader chargé avant choix ; carte utilisable à 360 px et 200 % de zoom ; absence de promesse technique fausse.

### G2 — Mode Simple et hiérarchie des actions

**P1 · effort medium · après G1 · R2.** Mettre au premier plan Agiter, Ajouter, Robinet, Pause et Recentrer. Regrouper les objets dans Ajouter avec labels visibles, afficher l’outil actif, limiter les paramètres du premier panneau à qualité visuelle, ambiance et commandes d’expérience. Déplacer particules/sous-pas/coefficients dans le Laboratoire. Remplacer le HUD encyclopédique par une aide contextuelle courte.

**Acceptation :** le parcours de première minute décrit en C1 est faisable sans ouvrir Expert ; aucune action essentielle cachée uniquement au survol ; listes d’objets et état pause restent accessibles ; aucun changement d’équation/seed/population causé par le simple changement de niveau UI.

### G3 — Laboratoire lisible et valeurs précises

**P2 · effort medium · après G2 · R2.** Sous-groupes Surface, Couleur/absorption, Reconstruction/stabilité, Éclairage, Physique. Sliders accompagnés d’une saisie numérique pour les paramètres utiles, unités et bornes cohérentes, reset du groupe et aide sur l’effet observable. Afficher qualité demandée/effective et diagnostics de C3 sans confondre leurs mesures.

**Acceptation :** valeurs précises au clavier ; entrées invalides gérées à la validation sans crash ; changements groupés à contrat fixe ; les seuils physiques ne sont ni élargis ni renommés de manière trompeuse ; pas de diagnostic annoncé disponible si l’adaptateur ne fournit pas les timestamps.

### G4 — Finition graphique du chrome

**P2 · effort medium · après G2/G3 · R2/R8a.** Extraire les tokens de couleurs, tailles, espaces et surfaces lors de la retouche effective. Préserver l’identité sombre/cyan, rendre les panneaux moins dépendants de l’image derrière, unifier selects et boutons natifs, porter les textes courants vers 13–14 px et réserver les petits textes aux informations secondaires. Harmoniser espacements, rayon et focus selon C1. Éviter d’aplatir tous les contrôles dans un long accordéon identique.

**Acceptation :** captures même scène/angle à 1280 et 1440 px ; contraste mesuré des textes/contrôles actifs, hover et disabled distingués ; le bassin reste le sujet ; aucune retouche shader pour compenser la lisibilité d’un panneau.

### G5 — Responsive et usage tactile

**P1/P2 · effort high · après G4 · R2.** En viewport étroit, un seul panneau secondaire ouvert à la fois, sous forme de tiroir adapté au contrat ; conserver la scène visible et les actions principales atteignables. Cibles tactiles visées à 44 × 44 px, safe areas, orientation paysage, scroll du panneau sans déplacer la caméra, fermeture/retour du focus. Ne pas traiter 44 px comme seuil universel WCAG AA : le critère minimum est 24 px avec exceptions ; 44 est ici une cible de confort.

**Acceptation :** 360×800, 390×844, 768×1024, 1280×720 et 1440×900 ; zoom 200 % ; pas de recouvrement Pause/toolbar, ni scroll capturé par le canvas sous le panneau. Vérifier sur appareil tactile réel avant de prétendre qualifier l’expérience tactile.

### G6 — États, erreurs et aide

**P1 · effort high · après G0/G2 et moteur C0 · R13b.** Brancher l’état C0 : chargement, pause, panne, relance, indisponibilité. Afficher un message français utile et des actions réelles ; conserver le détail technique replié/copier diagnostic, sans faire de « Reprendre » une fausse réparation. Ajouter une aide courte aux gestes et raccourcis, un retour du focus, des annonces live pour erreurs/changements importants. Afficher l’état de sauvegarde après G8.

**Acceptation :** timeout, asset absent, erreur GPU et annulation ont un parcours testé ; aucune animation de chargement infinie sans action de sortie ; lecture d’écran des erreurs vérifiée ; l’aide ne masque pas la scène pendant toute la session.

### G7 — Contrôles clavier et précision des objets

**P1 · effort high · après H2/C4/C7/G5.** Brancher la commande d’agitation clavier, placement au point visé, focus objet, translation/rotation numériques et raccourcis convenus. Distinguer le focus canvas du focus champ. Publier une description accessible concise de la scène ; ne pas annoncer chaque particule ou chaque frame.

**Acceptation :** lancer → agiter → ajouter → sélectionner → déplacer/tourner → supprimer → recentrer au clavier ; aucune commande globale pendant la saisie d’un nombre ; Escape annule le geste selon C4 ; contrôle VoiceOver/NVDA sur environnement nommé.

### G8 — Sauvegarde, export et import de scène

**P1 · effort high · après H2/C6 · R10a.** Implémenter le schéma et les migrations fournis, serializer indépendant du DOM, enregistrement local explicite/automatique conforme au contrat, boutons exporter/importer et messages d’état. Migrer les anciennes clés sans perdre la scène de départ ; sauvegarder les orientations et caméra. Limites de taille et validation transactionnelle avant remplacement.

**Acceptation :** sauvegarder/recharger un canard incliné conserve le quaternion ; round-trip des lumières et objets avec IDs ; document tronqué, version future, NaN et quota plein traités sans perte de la scène active ; export de scène clairement distinct d’une reprise exacte de simulation.

### G9 — Annuler, rétablir et dupliquer

**P1 · effort high · après G8/C6 · R10b.** Implémenter le journal de commandes borné, regroupement d’un drag en une action, suppression réversible, duplication avec nouvel ID et import transactionnel. Afficher Undo/Redo dans les contrôles et raccourcis convenus. Le temps physique qui passe n’ajoute pas des entrées dans l’historique d’édition.

**Acceptation :** 100 actions d’édition avec mémoire bornée selon le contrat ; annuler/rétablir un drag, une suppression et un import ; sélection cohérente ; aucune duplication d’ID ; annulation de geste sans entrée fantôme.

### G10 — Trois expériences guidées

**P2 · effort medium · après G7/G8 et C5 · R9a/R9b.** Commencer par Flotte ou coule : observer, modifier une densité, comparer, recommencer. Réutiliser les composants pour Barrage/écoulement et Vagues/obstacle après acceptation du premier. Chaque expérience fournit scène/seed/caméra, une phrase d’objectif et trois actions maximum, avec sortie libre vers l’atelier.

**Acceptation :** parcours joué de bout en bout, résultat physique validé par C5, retour à l’état initial reproductible ; aucun texte pédagogique qui promet une mesure scientifiquement exacte non démontrée.

### G11 — Deux scènes 2D et cohérence avec la 3D

**P2 · effort medium · après C0/C4/G2/G8 · R11.** Scène calme avec robinet et flotteurs ; scène barrage/écoulement adaptée à la 2D. Même vocabulaire de commandes, aide, reset et sauvegarde ; composition et palette propres à la 2D issues du brief, sans appliquer mécaniquement les paramètres visuels 3D.

**Acceptation :** captures réelles et parcours 2D sur le GPU qualifié ; geste C4 respecté ; particules lisibles, contrastes du fluide et de l’interface validés ; modifications GI/équations éventuelles renvoyées à Codex.

### G12 — Ambiances et son discret

**P2/P3 · effort medium · après G2/G8 et C3 · R8b.** Finaliser la présentation des ambiances midi/nuit déjà câblées. Ajouter son de robinet et événements d’eau sobres, désactivés par défaut, volume mémorisé, démarrage seulement après geste utilisateur. Relier intensité/durée à des événements agrégés, jamais à un son par particule. Prévoir fondu court et arrêt en pause/onglet masqué selon contrat.

**Acceptation :** aucun autoplay ; mute immédiat, absence de claquement et de multiplication des instances après relance ; pas de dépendance réseau pour un son indispensable ; licence de chaque asset ; coût mesuré avant/après. L’audio ne retarde pas le démarrage de la simulation.

### G13 — Bibliothèque locale et capture partageable

**P2 · effort medium · après G8/G9 · R10c partiel.** Bibliothèque locale de scènes nommées, duplication/renommage/suppression réversible, vignettes statiques. Capture PNG avec choix scène seule ou avec UI, dimensions connues et message d’export. Lire les pixels par une voie de capture WebGPU validée par Codex si nécessaire ; ne pas supposer que `canvas.toDataURL` couvre tous les cas.

**Acceptation :** une scène enregistrée se retrouve après rechargement ; export PNG non vide, conforme à l’image affichée ; absence de simulation supplémentaire pour générer une vignette ; quota géré. Ne pas ajouter replay/vidéo dans ce ticket.

### G14 — Campagnes GPU et compatibilité

**P1 · effort low pour exécution, medium pour runner déjà spécifié · après G13, selon le protocole C3 · R13b.** Jouer le pack existant sur les machines réellement accessibles, une famille à la fois ; journaliser GPU/driver/navigateur/commit/viewport/seed. Ajouter les captures de parcours UI et campagnes p95 prescrites par Codex. Renseigner les cases non jouées « non vérifié ».

**Acceptation :** manifestes, sorties brutes et codes de sortie archivés ; stress 20 min sur un même device pour les configurations candidates ; aucune case GPU remplie par inférence ; résultat rouge transmis à Codex, sans modifier seuils ou physique. Les campagnes se font sur le même candidat de livraison que les captures finales.

### G15 — Installation vierge, CI et documentation

**P1/P2 · effort medium ; rédaction finale low · après G14 · R13b/R12.** Rejouer un checkout vierge isolé avec lockfile, `npm ci`, checks et bundle. Compléter les workflows existants au lieu de recréer la CI ; conserver runner logiciel de smoke distinct de la qualification matérielle. Vérifier liens d’assets, licences, chemins de base et reprise après échec de chargement. Mettre à jour README/roadmap et matrice de fonctionnalités vérifiées.

**Acceptation :** reproduction depuis le commit donné ; archive/build/manifeste concordants ; nouvelle personne peut lancer la scène sans recopier un workspace caché ; commandes documentées testées ; aucune affirmation de qualification distante si le workflow n’a pas été exécuté.

## 6. Recherche solveur — uniquement après le produit

### X1 — PBF : convergence et coût des voisins

**Codex · Astra/xhigh · après C5/C8, déclencheur : compression ou coût persistant.** Comparer budgets fixes 2/3/4 déjà outillés, résidu intérieur, correction maximale et occupation. Prototype d’adaptativité fondé sur erreur mesurée plutôt que FPS ; vérifier interactions avec déterminisme, ordre des voisins et limites de cellule. Examiner une stratégie de cellules saturées avant de relever brutalement la borne 64. Définir référence et coût total à physique égale.

**Go :** amélioration mesurable du défaut ciblé sans échec des gates existants, bénéfice répété au-dessus du bruit de mesure. **No-go :** gain seulement sur une scène ou au prix de dissipation/compression cachée. Budget d’exploration proposé : 2–4 j-i avant décision.

### X2 — APIC 2D WebGPU comme expérience distincte

**Codex · Astra/xhigh · après X1 si le besoin reste établi.** Réutiliser l’oracle CPU Float64 existant ; prototyper une petite grille MAC, transferts P→G/G→P, projection et limites, puis comparer aux quatre scènes canoniques. Le portage apporte une autre famille de comportement ; il ne promet pas une accélération du PBF. Mesurer divergence, conservation affine, moment, dissipation, mémoire et temps total.

**Go :** cas utilisateur où APIC améliore un résultat visible et mesuré, coût acceptable, tests d’oracle réussis. **No-go :** seul bénéfice « un solveur de plus ». Prototype 3–5 j-i pour une décision technique, pas estimation d’un moteur produit complet. PIC/FLIP et APIC ne sont pas branchés par défaut aujourd’hui.

### X3 — Replay exact et autres méthodes

**Codex · Astra/xhigh · après C6/G13, besoin de reproduction ou capture démontré.** Le replay exige état dynamique des particules/solides, vitesses, horloge, graines, événements et version du solveur. Commencer par une courte reprise contrôlée avant d’annoncer déterminisme inter-GPU. L’IPBF signé reste rejeté dans le gate de traction historique ; le rouvrir seulement avec un contre-exemple résolu. XPBD/Flex unifié, MPM et path tracing nécessitent chacun un besoin, un prototype borné et un critère d’abandon. Aucun de ces sujets n’est envoyé à Grok comme ticket de finition.

## 7. Validation, artefacts et frontières de responsabilité

### Matrice minimale

| Famille | Cas | Preuve |
| --- | --- | --- |
| Lancement | 2D, 3D PBF, 3D solides ; direct URL et accueil | Première frame terminée, mode exact, pas d’erreur GPU/page/asset |
| Cycle de vie | Annulation, retry, resize, renderer, mode, pause | Aucun device/buffer abandonné utilisé, état et sélection cohérents |
| UI | Accueil, Simple, Expert, objet, sauvegarde, erreur | Captures + parcours réels, focus/clavier et petite largeur |
| Eau | Close/medium/grazing, objet repos/mouvement, immersion | Séquences natives ; masque et rendu final ; contrat de contact adapté |
| Physique | Repos, dam-break, rotation, impact, flottabilité | Densité intérieure, compte, occupation, énergie, voisins/clamps |
| Cadence | Gestes 30/60/120 Hz, affichage 30/60 Hz | Impulsion ±2 % là où le contrat le fixe, temps physique comptabilisé |
| Performance | Référence + stress après chauffe | 3×60 s, p50/p95, GPU par passe, images terminées, mémoire |
| Livraison | Checkout vierge et bundle production | Lockfile, hashes sources/assets/build, commandes et sorties |

### Commandes à réutiliser

Lire l’aide locale de chaque runner avant de composer la commande avec les chemins de l’environnement. Les scripts du dépôt utilisent souvent Chromium Linux ; un chemin `/usr/bin/chromium` n’est pas portable tel quel sur ce Mac.

```text
npm test
npm run lint
npm run build
npm run bench:production-smoke -- <url-preview> <chromium> <dossier>
npm run bench:production-lifecycle -- <url-preview> <dossier>
npm run bench:contact-oracle -- <dossier>
npm run bench:water-realism -- --preview --waterline-matrix --sequence-frames 64 --companion-views --profile --output-dir <dossier>
npm run bench:stir -- <url-preview> <dossier>
npm run bench:clock -- --help
npm run bench:solver-iterations -- --help
npm run bench:presets -- --help
npm run bench:gpu-stress -- --help
npm run bench:gpu-pack -- --help
```

Utiliser Portly pour les serveurs locaux sur cette machine. Réutiliser un serveur sain ; ne pas arrêter les autres projets. Après tests ciblés verts, élargir seulement si un risque nouveau le justifie. Les scans textuels WGSL ne prouvent ni compilation GPU ni justesse numérique ; ils complètent les oracles et exécutions réelles.

### Dossier de preuve par ticket

```text
docs/contracts/<ticket>.md
benchmarks/<date>-<ticket>/manifest.json
benchmarks/<date>-<ticket>/report.json
benchmarks/<date>-<ticket>/commands.txt
benchmarks/<date>-<ticket>/logs/
benchmarks/<date>-<ticket>/captures/
```

Le manifeste contient : ticket, modèle/effort **effectivement utilisés**, commit/patch, versions outils, OS/GPU/driver/navigateur, viewport/DPR, renderer/preset/seed, état initial, chauffe/durée, commandes exactes, résultats, tests non joués et raison. Pas de métrique de coût inventée si le client ne l’expose pas.

### Fichiers réservés à Codex au handoff

`src/sim*.ts`, `src/shaders/3d/*`, `src/wgsl*.ts`, `src/render3d.ts`, `src/heightfieldRender3d.ts`, `src/heightfieldSurface3d.ts`, `src/waterMedium3d.ts`, `src/meshWaterline3d.ts`, `src/fixedStepClock.ts`, `src/stirCommand3d.ts`, `src/gpuProfiler.ts`, `src/renderSafety.ts` et les oracles numériques.

`main.ts`, `main3d.ts`, `boot.ts`, `persist.ts`, `presets.ts`, `navigation3d.ts` sont partagés par nature : les portions permises sont listées pour chaque ticket. Grok peut brancher une API déjà décidée ; si son ticket demande de modifier son comportement, il renvoie le point à Codex. Une interdiction par fichier entier ne doit pas forcer une duplication de code.

### Critères de retour de Grok

Diff borné ; contrôles et captures avant/après ; résultats de tests exacts ; limites ; modèle/effort ; tickets réellement terminés ; prochain ticket. Aucun seuil assoupli, aucune panne cachée, aucun nouveau moteur ou service cloud dans un lot UI. Arrêt après le lot autorisé, pas poursuite automatique vers la recherche.

## 8. Charge et décision de périmètre

Ordres de grandeur en **jours-ingénieur concentrés**, avec validation. Ce ne sont ni des jours calendaires, ni des heures de génération IA. Confiance moyenne sur l’UI, faible sur le contact, les pilotes GPU et la physique. Réestimer après C0 puis C2 ; arrêter une exploration qui ne produit pas de nouvelle preuve.

| Étape | Charge indicative | Incertitude dominante |
| --- | ---: | --- |
| A — C0–C3, avant H1 | 6–12 j-i | Panne 2D, référence du contact, coût GPU |
| B — G0–G6 | 4–7 j-i | Responsive, intégration des contrôles et des états |
| C — C4–C7, avant H2 | 6–11 j-i | Flottabilité, migration d’état et picking |
| D — G7–G15 | 7–12 j-i | Undo, import, appareils/GPUs disponibles |
| E — C8 | 1–2 j-i | Régressions sur le candidat final |
| **Atelier complet, hors recherche** | **24–44 j-i** | Fourchette de planification, pas engagement |

Le premier palier utile A+B représente **10–19 j-i** : bassin fiable et UX nettement meilleure. On peut s’arrêter à ce palier avec une décision documentée. Le son, la bibliothèque et les trois expériences peuvent être différés sans dégrader la fiabilité du noyau. X1–X3 ont leurs budgets propres et ne sont pas inclus dans le total.

Le budget IA se pilote par ticket : démarrer Grok en medium, conserver l’effort élevé pour les tickets d’état, et réserver Astra aux décisions difficiles identifiées. Une seule révision visuelle groupée bureau/petite largeur puis une confirmation après corrections ; pas de boucle infinie de polishing.

## 9. Première action au prochain lancement

**Faire maintenant la passation H1 à Grok, modèle `grok-4.6`, effort `medium`, ticket G0.** Suivre ensuite G1–G4 avec `medium`, G5/G6 avec `high`, puis retour à Codex pour revue et C4–C7 avant H2. Utiliser la fiche de passation et le checkpoint haché. La qualification de performance sur machine disponible reste à Codex ; elle ne bloque pas ce premier lot UI, conformément à la décision utilisateur.
