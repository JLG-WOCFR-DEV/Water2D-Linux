# Reconstruire le module 3D : choix d’architecture et écarts réels

Audit Astra du 30 septembre 2026, après les corrections ciblées R30. Lecture du code courant et recherche primaire complémentaire ; aucune modification applicative, démo externe, exécution CPU/GPU ou mesure de performance. Les corrections de caméra éventuellement réalisées en parallèle doivent être consignées par leur auteur : les observations ci-dessous décrivent le code au moment de cette lecture.

**Actualisation du 1er octobre :** les observations de caméra et d’intersection des §1/9 décrivent le diagnostic avant correction. Le [compte rendu final](camera-crossing-followup.md) établit leur correction, et le §10 consigne la revue finale favorable et ses limites. Le [prototype R31-a de géométrie monde](../2026-10-01-optical-world-geometry/README.md) est désormais livré et validé dans son périmètre isolé : champ nodal 33³/65³, plusieurs intervalles liquides, PBF réel, oracles CPU/GPU et diagnostics. Il n’est pas importé par les renderers du produit ; comparaison réelle SSFR/HF, population complète, verre, corps et temporalité restent à réaliser. Les 27 domaines ci-dessous restent un programme d’amélioration.

## Réponse directe

**En repartant de zéro, je ne reproduirais pas l’architecture actuelle à l’identique. Je ne choisirais pas non plus automatiquement un autre solveur.** Je garderais WebGPU, les particules et PBF comme première simulation de référence ; je séparerais dès le départ simulation, reconstruction de surface, définition des milieux, intersections de scène et transport lumineux. Pour un aquarium qu’on peut observer de côté et traverser, je testerais tôt une surface en espace monde, indépendante de la caméra, au lieu de demander au seul SSFR monocouche et à une nappe de hauteur de représenter toute la géométrie.

Dans le produit existant, cela plaide pour une migration vérifiable, pas pour supprimer le module. Le socle GPU, les contrôles, les scènes, les corps, les instruments et les preuves déjà obtenues ont de la valeur. Une réécriture totale simultanée de la physique et de l’optique ferait perdre les comparaisons causales sans garantir une meilleure image.

**La réserve visuelle de l’utilisateur est fondée.** Avoir PBF, Fresnel, anisotropie et caustiques dans une liste de fonctionnalités ne garantit pas que leurs géométries et leurs trajets soient cohérents. Nous avons effectivement reproduit des erreurs d’absorption, d’interface et de couverture. Les corrections du jour suppriment des défauts précis ; elles ne suffisent pas à revendiquer la qualité des meilleures démonstrations, ni une qualité homogène sous tous les angles.

Les références gagnent aussi par une composition plus concentrée : cadre, éclairage, fond, objets, gamme de couleurs et scène choisie. Leur périmètre souvent plus étroit n’invalide pas le jugement esthétique de l’utilisateur. Il explique seulement pourquoi reproduire un effet isolé ou remplacer PBF par MLS-MPM ne reproduirait pas automatiquement leur résultat.

## 1. Caméra : distinguer déplacement, orientation et image réfractée

Le code lu contient une cause concrète de retournement ressenti. `main3d.ts` appelle `aimUnderwaterSnell3D` au premier franchissement sous la nappe en nage ; il l’appelle également lors de l’entrée dans ce mode. Dans `navigation3d.ts`, cette fonction réécrit le yaw vers le centre du bassin et impose `pitch = 0.36`, sans déplacer l’œil. Le seuil utilise une marge de huit unités sous la hauteur fournie. La pose peut donc changer brusquement alors que l’utilisateur voulait seulement continuer son déplacement.

Le repère de `camBasis` dans `camera3d.ts` dépend du yaw et du pitch, sans condition d’immersion ; la saisie ordinaire borne le pitch entre −1,45 et 1,32 radian. Cette lecture ne démontre pas un franchissement de pôle ou un changement de signe de la matrice au contact de l’eau. **La réorientation automatique est un défaut d’interaction plausible et directement vérifiable ; l’attribution à tout symptôme d’image exige la reproduction.** Une réflexion de sous-face peut légitimement retourner une image, contrairement à une modification non demandée de la pose.

Contrat recommandé : franchir air/eau conserve œil, yaw, pitch, commandes et horizon. Le medium change le rendu, jamais la navigation. La visée « fenêtre de Snell » devient une action explicite de cadrage. Preuve minimale : trajet déterministe aller/retour, log de pose et mire asymétrique, modes nage/orbite, pression de touche maintenue, vagues et immersion sans mouvement de caméra. Le rendu optique se teste séparément en gelant entièrement la pose.

## 2. Ce que l’architecture actuelle représente réellement

| Couche | Fait observé dans le code ou les preuves | Conséquence architecturale |
| --- | --- | --- |
| Simulation | `sim3d.ts`, `shaders/3d/kernels.ts` : prédiction particulaire, contraintes de densité PBF, collisions, XSPH, vorticité/cohésion ; variantes Flex et IPBF expérimentales | Le solveur n’est pas un simple habillage. Il faut conserver ses oracles lors de tout remplacement |
| Nappe HF | `heightfieldSurface3d.ts` : onde 2D amortie par Laplacien, perturbations injectées, bord remis à zéro, hauteur bornée à ±32 | Ce champ représente une nappe à une hauteur par colonne, pas une extraction volumique générale du PBF ni un solveur de vagues déferlantes |
| SSFR | `ssfrPass.ts` : splats sphériques/anisotropes, profondeur et épaisseur écran ; filtrage puis normale reconstruite | Bon chemin rapide, mais une seule profondeur visible ne décrit pas toutes les entrées/sorties d’un rayon réfracté |
| Hybride | `shade.ts::resolveSurface` choisit HF/SSFR selon disponibilité, contexte et candidat ; le bulk sous HF intervient dans l’optique | L’hybride a un contrat borné utile ; il n’est pas une preuve de topologie ou de connectivité générale du fluide |
| Optique | `resolveWaterInterface`, parcours `sceneHitCol`, Beer et états de milieu corrigés le 30 septembre | Acquis réels à mutualiser ; limites de représentation toujours présentes pour cavités, nappes repliées et gouttes vues de l’intérieur |
| Verre SSFR | `applyGlass` mélange la couleur déjà composée avec environnement/teinte et Fresnel approché à deux faces | Ce n’est pas un parcours air→verre→eau à épaisseur finie avec intersection déplacée |
| Verre HF | `heightfieldRender3d.ts` possède un autre chemin, avec limites RGB immergées, modulation sinusoïdale et traitement propre de l’extérieur | Apparence artistiquement contrôlée, mais modèles divergents ; ne pas présenter les bornes de couleur comme du transport physique |
| Lumière volumique | `sunShafts` : dix échantillons et ombres disques ; `lampShafts` : deux lampes, cinq échantillons, occultation approchée | Ce sont des faisceaux bornés existants, pas encore une intégration volumique générale alimentée par la même lumière caustique |
| Ombres | `occluderShadow` utilise notamment des disques liés aux rayons des objets/rochers | Forme visible et occultation lumineuse ne sont pas garanties identiques |
| Matériau sous-marin | `termAbsorb` ajoute une couleur asymptotique ; `termRefractResolved` ajoute teinte, dispersion stylisée et anneau critique | Une part du résultat est artistique. La conformité de Snell ne prouve pas à elle seule la conservation radiométrique de tous ces termes |
| Qualité et physique | `sim3d.ts` désactive la passe de vorticité au-dessus de 80 000 particules | Changement de dynamique selon population, à documenter et auditer ; ne pas le confondre avec un simple LOD de rendu |

Les nouvelles preuves de [surface-fix-followup.md](surface-fix-followup.md) et [surface-contract-followup.md](surface-contract-followup.md) remplacent les défauts historiques corrigés : propriétaire de clip conservé, calottes internes rejetées, sortie HF retrouvée, Beer préservé et front inférieur raccordé dans les captures finales. La recherche HF a maintenant un intervalle et un résidu contrôlé ; **elle ne garantit toujours pas toutes les tangences ou racines multiples**. Les masques et normales suivent mieux la décision finale ; toutes les isolations de matériau ne représentent pas encore exactement les termes effectivement composés.

## 3. PBF, FLIP/APIC, MLS-MPM : quel choix pour la physique ?

Ces choix ne remplacent ni le matériau de verre ni la reconstruction. APIC est une méthode de transfert particules↔grille ; SDF et maillage sont des représentations de surface. Les mettre sur le même axe comme quatre « moteurs de rendu » serait trompeur.

| Choix | Pourquoi le considérer | Limite/coût à vérifier dans le navigateur | Décision proposée |
| --- | --- | --- | --- |
| PBF actuel | Interactions robustes, particules détachées, code et instrumentation existants ; itérations explicites | Erreur de densité, dissipation, déficit de voisinage aux solides, dépendance aux sous-pas et réglages ; parcours voisins coûteux | Conserver comme référence et première simulation du nouveau rendu |
| FLIP/PIC avec projection pression | Contrôle de divergence sur grille, masses d’eau et écoulements ; transfert FLIP moins dissipatif que PIC | Résolution pression, conditions de bord, grille 3D, bruit particulaire et choix de mélange ; petites structures sous-maille perdues | Candidat de comparaison si volume/dynamique du PBF échoue aux scènes physiques, pas remède à une frange blanche |
| APIC avec solveur de liquide sur grille | Transfert affine réduit la diffusion de PIC et porte davantage de mouvement local | Matrices par particule, transferts, pression et frontières restent à réaliser ; conservation du transfert ne garantit pas toute la simulation | Préférer une comparaison APIC/PIC/FLIP contrôlée à une migration marketing vers « FLIP » |
| MLS-MPM pour liquide | GPU/grille, grandes déformations, possibilité de plusieurs matériaux ; exemples WebGPU convaincants | Loi constitutive, compressibilité, sous-pas, transferts concurrents, collisions et couplage ; pas automatiquement incompressible | Prototype distinct seulement si un besoin physique justifie ce coût |
| Heightfield seul | Nappe calme, rides et caustiques économiques ; scène piscine limitée | Une seule hauteur par colonne : aucune nappe retournée, goutte libre ou cavité générale | Mode spécialisé valable, insuffisant comme unique moteur de l’aquarium demandé |

Sources primaires : [PBF, Macklin/Müller 2013](https://matthias-research.github.io/pages/publications/pbf_sig_preprint.pdf) explicite robustesse, dissipation et limites de voisinage aux solides ; [cours de Bridson](https://www.cs.ubc.ca/~rbridson/fluidsimulation/) pour la projection pression ; [APIC, Jiang et al.](https://arxiv.org/abs/1603.06188) pour les transferts affines ; [MLS-MPM/CPIC, Hu et al. 2018](https://yuanming.taichi.graphics/publication/2018-mlsmpm/) pour la formulation et le couplage. Les temps d’articles CUDA ou natifs ne sont pas extrapolés à WebGPU.

Le [README primaire de Splash](https://github.com/matsuoka-601/Splash/blob/main/README.md), relu aujourd’hui, est particulièrement instructif : il associe **MLS-MPM et SSFR narrow-range**. Son auteur dit avoir modifié la loi de pression pour augmenter la stabilité au prix de l’incompressibilité, compensée par une plus grande raideur. Il précise aussi ne pas avoir sérieusement chronométré le surcoût du filtre. C’est une démonstration de faisabilité et d’apparence, pas une preuve que MLS-MPM serait plus exact ou plus rapide dans notre scène.

## 4. Ce que je reconstruirais d’abord : la géométrie utilisée par l’optique

La cible serait une représentation déclarée du domaine liquide, consommée par tous les effets. Elle devrait répondre à quatre questions : « de quel côté suis-je ? », « où est la prochaine frontière ? », « quel milieu se trouve de chaque côté ? », « quelle longueur de ce segment traverse ce milieu ? ». Une approximation peut être assumée ; elle ne doit pas silencieusement changer selon le shader ou la position de la caméra.

**Prototype recommandé :** reconstruire à partir du PBF un champ implicite en espace monde, tenant compte des solides ; comparer une surface extraite sur GPU et une intersection bornée dans ce champ. Une somme de noyaux est un champ de densité/occupation, **pas automatiquement une distance signée** : ne pas lui appliquer un sphere tracing à pas « distance » sans garantie. L’extraction de maillage donne une géométrie partageable entre vue, ombres et caustiques, mais exige allocation/compaction de triangles et gestion des changements topologiques. Le parcours volumique évite ce maillage, mais coûte des échantillons par rayon et par rebond. Les deux perdent les détails plus fins que leur résolution ; ni l’un ni l’autre ne répare une simulation sous-résolue.

Le premier prototype n’a pas besoin d’une grille sparse sophistiquée. Un domaine dense borné, une scène figée et une comptabilité mémoire suffisent pour décider si le gain de cohérence justifie la suite. Une grille sparse/bande étroite devient pertinente seulement après ce résultat ; elle ajoute allocation, voisinage, frontières de briques et complexité. La reconstruction anisotrope [Yu–Turk](https://faculty.cc.gatech.edu/~turk/my_papers/sph_surfaces.pdf), déjà présente, est une entrée possible, pas une obligation de tout réécrire.

SSFR reste le chemin rapide tant que le domaine représentable est explicite. HF reste valable pour une nappe et ses petits détails. Dans le nouveau chemin volumique, un HF auxiliaire peut servir de résumé ou de guide de microdétails ; il ne doit pas inventer de l’eau dans une cavité contredite par la géométrie. Chaque région possède un propriétaire de surface : pas deux interfaces superposées pour une même eau.

Un champ en espace monde ne produit pas une précision miraculeuse. Les gouttes fines peuvent disparaître, les ponts se fermer et la surface changer de volume. Prévoir un traitement explicite des composants sous-maille, plutôt que gonfler arbitrairement le champ ou remplir tous les vides sous une hauteur.

## 5. Inventaire complet des chantiers et de leur niveau de preuve

« Établi » signifie visible dans le code ou reproduit par les preuves locales ; « à qualifier » ne signifie pas absent. Les propositions ne sont pas des fonctionnalités livrées.

| Domaine | État/lacune et niveau de preuve | Travail proposé et critère d’acceptation |
| --- | --- | --- |
| Caméra et commandes | Réorientation sous l’eau établie dans le code lu | Traversée conservant la pose ; log + mire et essai utilisateur |
| Géométrie de surface | Monocouche SSFR et guide HF différents, établi ; coins ciblés corrigés | Surface indépendante de la vue évaluée sur même snapshot ; silhouettes dessus/dessous/rasantes, trous et contact aux solides |
| Continuité temporelle | Captures fixes acceptées, pas qualification de toute une séquence | Mouvement caméra lent/rapide, eau agitée, disocclusions ; mesurer pops, scintillement et retard |
| Masse et incompressibilité | PBF existant ; qualification physique générale non acquise | Masse injectée/retenue/sortie, erreur de densité et volume au repos/impact ; critères fixés avant comparaison de solveurs |
| Conservation et turbulence | XSPH/vorticité/cohésion établis ; seuil 80k identifié | Bilan énergie/mouvement, convergence avec sous-pas/résolution ; aucun changement de physique caché par qualité de rendu |
| Jets, nappes et gouttes | Particules/anisotropie présentes ; continuité générale non prouvée | Buse définie par débit/section/vitesse, obstacle et arrêt/reprise ; ne pas fusionner visuellement à travers un solide |
| Collisions, mouillage et ménisque | Contacts existants ; ménisque rendu et voisinage ne constituent pas un angle de contact physique | Distinguer décoration, force de tension, adhésion et contact ; tasse/coin/paroi avec critères séparés |
| Flottaison et corps | Couplage et proxies existants ; accord géométrie visible/force à qualifier | Volume déplacé, couple, équilibre, objet partiellement émergé ; même forme de référence pour contact/rayons/ombre |
| Eau claire/colorée | Beer présent et oracles verts ciblés | Unités d’extinction explicites, trajectoires et exposition fixes ; séparer absorption et diffusion |
| Réfraction/Fresnel/TIR | Vingt interfaces vérifiées dans le lot précédent ; géométrie générale ouverte | Contrat de frontière commun ; mire émergée/immergée, regard extérieur sous la ligne, goutte et cavité |
| Verre/épaisseur | Deux chemins approximatifs différents, établi | Verre mince explicitement modélisé ou vraie double frontière ; air/verre/eau et eau/verre/air, vitre sèche/mouillée, angle critique et ordre des hits |
| Réflexions | Scène/environnement et chemins séparés existants | Inventaire commun des objets dans vue/reflet/transmission ; fallback hors écran documenté, absence d’objet derrière occultant |
| Éclairage direct | Soleil/lampes présents | Unités/énergie/exposition et matériaux communs ; lumière éteinte = contribution nulle, pas compensation cachée |
| Ombres | Proxies disques établis | Géométrie d’occultation cohérente, d’abord une lampe/objet ; coût et erreurs de silhouette mesurés |
| Caustiques au fond | Chemin HF existant ; couverture de toutes surfaces/rayons non démontrée | Réfraction depuis la même surface, énergie par aire, premier receveur, occultation avant/après eau ; fond et objet éclairés correctement |
| Caustiques multiples | Pas de qualification générale multi-lampes/verre | Budget photons partagé et contributions séparées ; ne pas multiplier sans borne résolution×lampes |
| Sous l’eau et faisceaux | Effets bornés et teintes artistiques établis | Extinction + diffusion simple avec visibilité réelle ; faisceaux alimentés par lumière cohérente, noir sans éclairage, phase et turbidité séparées |
| Mousse de surface | Secondaires/proxies présents ; courbure écran et écart raw/filtré ne prouvent pas aération | Émission liée à mouvement/impact, advection, âge, regroupement et dissipation ; couche proche/subpixel cohérente |
| Bulles immergées | Famille secondaire existante, pas modèle multiphase général | Milieu air dans eau, montée/traînée/éclairage ; distinguer bulles dispersées et poche d’air résolue |
| Spray | Effet particulaire existant | Gouttes éclairées et occultées avec mouvement/âge ; alpha borné conservé, silhouettes face/profil |
| Mousse : matériau | Alpha corrigé, pas qualité de mousse démontrée | Test blanc/noir/ombre/nuit ; lumière dépendant de couverture/épaisseur, sans ruban blanc permanent aux coupes |
| Assets et présentation | Qualité visuelle et géométries hétérogènes, audit détaillé restant | Quelques objets PBR cohérents, cadre moins dominant, fond donnant une échelle ; beau preset avant multiplication d’assets |
| Post-traitement | TAA/bloom/exposition existants selon chemins | Historique invalidé aux changements, aucune double correction gamma/tonemapping ; pas de bloom masquant un défaut géométrique |
| Diagnostics | Résolution commune améliorée ; termes de matériau parfois calculés puis remplacés | Isoler la contribution effectivement composée, état figé et radiance linéaire ; tests GPU indépendants du texte du shader |
| Cycle GPU et mémoire | Transactions/sérialisation acquises dans leur périmètre ; borne globale et OOM non qualifiés | Budget de chaque nouvelle ressource/pic ancien+candidat ; perte device et reprise, limites d’adapter, aucune allocation implicite illimitée |
| UX et réglages | Atelier riche ; API future non livrée | Contrôles seulement après moteur vérifié, distinction physique/matériau/qualité, presets réversibles et mêmes scènes de comparaison |
| Encre, sable, poissons, laser | Extensions possibles, non requises pour corriger l’eau | Rester après surface/optique/caustiques ; pas d’extension décorative présentée comme preuve de réalisme du fluide |

## 6. Ce que les références apportent réellement

Les dossiers [Simone](../../references/2026-09-25-simone-water/README.md), [Caustic Volume](../../references/2026-09-27-caustic-volume/README.md) et [état de l’art](etat-art.md) restent les inventaires détaillés. Ils ne sont pas rejoués.

- **Simone :** UI MLS-MPM, jets, velocity stretch, absorption et secondaires observés les 25–26 septembre. La lecture textuelle de la page échoue encore dans cette passe ; pas de nouvel essai ni de révision de performance. Les captures locales montrent aussi des limites de continuité et de granulation. Direction visuelle utile ; implémentation non auditée.
- **Caustic Volume :** le dossier local à révision figée montre surtout la cohérence surface–photons–fond–faisceaux, avec scène et matériaux travaillés. Adapter cette cohérence avant dispersion/encre/sable. Une nappe heightfield GLSL n’est pas directement la géométrie volumique PBF. Référence conservée : `d87351bff19831aa9d11c0679605fad6797b133f` ; ouverture web de l’arbre non concluante aujourd’hui, pas de mise à jour au HEAD.
- **PBRT :** référence des interfaces et du transport, pas proposition de path tracer interactif complet. Une vitre mince et une vitre d’épaisseur finie sont deux modèles distincts. [Chapitre primaire, 4e édition](https://www.pbr-book.org/4ed/Reflection_Models/Dielectric_BSDF).
- **Whitewater de production :** la documentation [SideFX](https://www.sidefx.com/docs/houdini/nodes/sop/whitewatersolver.html), relue, consomme vitesse, surface signée, émission et collisions. Ce contrat de données est instructif, sans promettre de porter Houdini dans un navigateur.
- **Travaux 2025 :** [BPSDF](https://wangningbei.github.io/2025/BPSDF_files/paper_bpsdf_compressed.pdf), PDF rouvert, enrichit le rendu de mousse via un modèle de diffusion et du Monte Carlo ; ce n’est pas un shader temps réel déjà validé ici. Le travail de bulles multi-échelles est déjà documenté dans l’état de l’art ; sa réouverture échoue aujourd’hui, aucune affirmation nouvelle de coût ou de disponibilité de code.

Cette actualisation ciblée n’établit ni un classement exhaustif de 2026 ni un nouveau standard universel. Les pages indexées récemment ne changent pas la date de publication des méthodes APIC/MLS-MPM. Les sources secondaires de recherche ne servent pas de preuve technique.

## 7. Coût navigateur : décider sans promettre des FPS

Les limites WebGPU sont des limites de ressources et de validation, pas une mesure de mémoire libre ni une garantie de temps de frame. Interroger les limites réelles, demander seulement celles nécessaires, et conserver un repli. [Spécification primaire WebGPU](https://gpuweb.github.io/gpuweb/).

Ordres de grandeur arithmétiques, **pas mesure** : un champ scalaire f32 dense vaut 8 Mio à 128³ et 64 Mio à 256³ ; quatre champs coûtent respectivement 32 et 256 Mio avant ping-pong, grilles de vitesse, triangles, particules et rendu. Doubler la résolution sur chaque axe multiplie les cellules par huit. Un maillage extrait ajoute un nombre variable de triangles et des pics d’allocation. Les transferts particules→grille exigent une stratégie de réduction compatible avec les capacités WGSL ciblées, pas l’hypothèse d’atomiques flottants universels.

Un shader raymarché peut être sobre en géométrie et coûteux en pixels×pas×rayons secondaires. Une simulation grille peut être rapide à transférer et dominée par la pression. Le nombre de particules affiché par une démo ne représente aucun de ces coûts à lui seul. Aucune architecture n’est retenue sur une comparaison de FPS issue de machines, résolutions ou scènes différentes.

Les plafonds AQ25 de cibles redimensionnables restent leur contrat précis, pas un budget global nouvellement acquis. Les allocations supplémentaires doivent rejoindre les transactions et une comptabilité incluant buffers fixes, volumes, extraction et transitions. Aucun p95/OOM ni autre GPU n’est qualifié par ce document ; leur report actuel demeure.

## 8. Ordre réaliste et décisions de passage

| Étape | Résultat à livrer | Condition pour passer à la suite |
| --- | --- | --- |
| 0 — interaction et référence | Caméra sans réorientation implicite ; scènes et snapshots de référence ; préserver les corrections R30 | Pose continue, mire et test utilisateur ; aucune régression des oracles surface/Beer/Snell |
| 1 — contrats et scène commune | Surface, milieux, segments, objets et matériau séparés derrière les chemins existants | Même frontière et premier hit entre vue/reflet/transmission ; diagnostics correspondent à la composition |
| 2 — expérience de reconstruction | PBF figé → champ en espace monde borné ; variante maillage ou parcours, comparée au SSFR | Gain observable sous l’eau, parois, jets et cavités ; volume/silhouette contrôlés ; mémoire/coût acceptables sur cible explicitée |
| Décision géométrie | Promouvoir le nouveau chemin, limiter son domaine, ou garder SSFR amélioré | Décision basée sur qualité et coût ensemble ; un prototype décevant ne justifie pas de migrer quand même |
| 3 — optique commune et verre | Modèle d’interfaces/épaisseur déclaré, absorption et diffusion séparées, suppression graduelle des compensations artistiques invalides | Mires analytiques, fenêtres de Snell, vitres sèches/mouillées, trajet double interface, nuits et contre-jours |
| 4 — une lumière cohérente | Ombre + caustique sur fond et objet avec la surface retenue ; preset convaincant | Variation causale lumière/surface/obstacle, comparaison à état identique et acceptation visuelle |
| 5 — corps et détail secondaire | Géométrie/couplage cohérents, puis mousse/bulles/spray séparés ; UI après API | Bilan forces, comportement/âge des secondaires, matériau éclairé dans quatre ambiances |
| 6 — décision physique | Comparaison PBF versus APIC/FLIP ou MLS-MPM uniquement si lacune physique restante identifiée | Erreurs volume/densité/énergie, collisions, coût et qualité de mouvement ; renderer commun pour isoler le solveur |
| 7 — élargissement | Multi-lampes, faisceaux enrichis, autres appareils, stabilité prolongée ; extensions ensuite | Budgets, séquences complètes, device lifecycle ; mesures isolées seulement après autorisation de réouverture |

Cet ordre prolonge le [PLAN-REFACTOR](PLAN-REFACTOR.md) et la priorité du 27 septembre. Le prototype géométrique ne remplace pas en douce le produit ; ses interfaces peuvent être préparées en amont des effets, sans commencer simultanément plusieurs campagnes lourdes. Astra définit/revoit les contrats, Sol réalise et valide ; Grok prend les parcours UI une fois les API livrées. CPU et GPU restent séquentiels sous Portly.

Un résultat acceptable doit réunir quatre preuves distinctes : **conformité géométrique/optique**, **qualité visuelle acceptée par l’utilisateur**, **stabilité en mouvement**, **coût et mémoire sur appareils nommés**. Une belle capture ne remplace pas ces preuves ; une suite de tests verte ne remplace pas une belle image. Aucune estimation calendaire fiable n’est proposée avant le prototype de reconstruction.

## 9. Complément demandé : image étrange juste avant de sortir de l’eau

Précision de l’utilisateur : la caméra **montait au lieu de descendre** ; l’apparence près de la sortie paraissait étrange et peu réaliste. La réorientation décrite au §1 change la composante verticale de `fwd` : avec une commande d’avance maintenue, un pitch réécrit vers le haut peut effectivement transformer une descente en montée. C’est une explication de code, distincte du traitement optique et de sa reproduction par l’agent chargé du correctif.

### Apparence physiquement attendue et portée des sources

Sous une surface plane eau–air, le ciel et le monde extérieur sont transmis dans le cône de Snell centré sur la normale vers l’air. Pour l’IOR du produit 1,33, le demi-angle critique vaut `asin(1/1,33) ≈ 48,75°` ; au-delà, l’interface idéale produit de la réflexion interne totale. En approchant le plan, ce cône reste défini par les directions : il ne doit pas se transformer en un zoom ou une rotation arbitraire de la caméra. Les vagues déforment la fenêtre selon leurs normales et intersections. Fresnel règle le partage réflexion/transmission ; une TIR n’autorise pas de transmission extérieure. Ces conclusions sont des applications géométriques de [Snell et Fresnel dans PBRT](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission), source primaire relue pour cette demande.

Au-dessus, les rayons atteignant l’eau se réfractent vers sa normale ; les rayons restant dans l’air ne doivent pas recevoir une absorption d’eau globale. Au-dessous, l’atténuation dépend des segments réellement parcourus dans le liquide. Sur un segment homogène de longueur tendant vers zéro, sa transmittance tend vers un ; cela ne signifie pas que le trajet réfléchi ou transmis suivant a une longueur nulle. [PBRT, Transmittance](https://www.pbr-book.org/4ed/Volume_Scattering/Transmittance).

Une caméra ponctuelle traversant une frontière mathématiquement infinitésimale peut voir certaines directions changer brusquement de chemin : exiger une continuité parfaite de chaque pixel de part et d’autre serait un mauvais oracle. Il faut exiger la justesse de chaque côté, la stabilité à pose fixe, une convention explicite exactement sur l’interface, et l’absence de sauts de pose ou de bandes artificielles. Un rendu « moitié au-dessus/moitié dessous » doit être défini par des rayons et une géométrie de caméra cohérents. Un dôme de caisson, une lentille mouillée ou un ménisque sur l’objectif nécessiteraient des surfaces et milieux supplémentaires ; le produit n’en simule pas actuellement. Aucun effet de lentille n’est proposé pour masquer les discontinuités.

### Causes candidates dans le code courant

| Point d’inspection | Observation exacte | Risque et oracle ciblé |
| --- | --- | --- |
| État immergé / fondu | `camUnderwater` utilise la hauteur HF locale, `cameraWaterBlend` le niveau moyen et une bande −6/+4 | Sous une vague, effets continus et état du medium peuvent se décaler ; comparer plan plat puis vague locale fixée, sans mouvement |
| Interface très proche | `resolveSurface` valide une sortie HF seulement si `sheet.w > 0.08` ; l’état immergé utilise un seuil strict sur la hauteur | Une sortie positive très proche peut être rejetée alors que la caméra est déjà classée dans l’eau. Lire validité, profondeur, chemin et radiance à h±0,001/0,01/0,1/1 |
| Sélection de modèle | L’immersion autorise une résolution HF et impose `simpleSheet` quand ce champ est choisi ; la composition diffère alors du SSFR | Changement de source ou de matériau au franchissement, malgré une pose continue ; figer PBF/HF et isoler propriétaire/normal/radiance de chaque branche |
| Longueur Beer | Les appels de `immersedPathLength` fournissent `waterLevelY` ; le helper partagé utilise une AABB dont le haut est horizontal | L’interface peut suivre une vague tandis que le segment absorbant suit le plan moyen. Comparer une nappe inclinée/vague analytique et le vrai intervalle indépendant |
| Tolérances et auto-intersection | Échantillon incident et départ transmis à 0,05 ; certains départs HF à 0,08 ; réflexion immergée à 0,4 | Des constantes peuvent sauter une petite interface ou changer de milieu. Identifier chaque rayon et l’erreur acceptable en unités monde avant de changer ces valeurs |
| Plan proche de projection | `perspectiveViewProjection3D` fixe near=5 ; le SSFR/HF raytracé utilise ses propres seuils | Risque de divergence entre géométrie rasterisée et interface raytracée près de l’œil. Ce n’est pas une preuve que near=5 cause le symptôme : comparer silhouette raster/rayon à distance contrôlée |
| Anneau et couleur | `termRefractResolved` interpole via `smoothstep(0,0.08,k)`, ajoute `tirRing`, une teinte et une séparation RGB stylisée | Un halo peut être une décision de matériau, pas une erreur de Snell. Mire gris neutre et radiance linéaire, retirer un terme à la fois dans une fixture |
| Verre et composition | `applyGlass` traite la couleur après composition eau ; le chemin HF possède ses propres clamps et immersion globale | La sortie près d’une paroi peut afficher un changement de modèle supplémentaire. Répéter sans verre puis avec vitre finie, milieu et premier hit déclarés |

Ces risques sont **établis comme choix de code**, pas encore attribués à la capture ou au trajet utilisateur. Les corrections R30 restent valides dans leurs scènes témoins ; elles n’ont pas qualifié cette limite caméra-interface. En particulier, ne pas rouvrir les défauts déjà corrigés d’alpha/Beer ni multiplier les clamps de couleur sur la base de ces hypothèses.

Pour l’auto-intersection, [PBRT, Managing Rounding Error](https://www.pbr-book.org/4ed/Shapes/Managing_Rounding_Error) explique pourquoi un epsilon constant universel est fragile et construit des décalages fondés sur les bornes d’erreur et le côté de la surface. Le transfert raisonnable est un contrat d’origine/tolérance cohérent avec notre représentation et ses unités ; pas la copie littérale de tout son intersector. Il faut conserver le premier hit physique, y compris s’il est très proche de l’œil.

### Séquence de qualification avant tout prototype lourd

1. Corriger et vérifier la commande de caméra ; enregistrer la pose afin que le rendu ne soit plus confondu avec sa réorientation.
2. Plan d’eau plat figé, mire asymétrique immergée/émergée, sans mousse, verre ni faisceaux ; traversée verticale avec orientation constante, puis vues à 0/40/48,75/50/80° de la normale. Tester chaque côté et le seuil exact avec convention déclarée.
3. Lire les vrais shaders GPU : source choisie, distance de hit, milieu incident, normale géométrique/finale, `k`, transmittance et radiance avant tonemapping. Oracle analytique distinct du code produit ; fixture de taille suffisante pour ne pas répéter le piège des dérivées de la cible 1×1.
4. Remettre une vague fixe, puis verre, objets et effets, un à un. Capturer une courte séquence à exposition fixe et un état identique pour attribuer le changement. L’utilisateur juge l’apparence finale séparément des assertions mathématiques.
5. Choisir ensuite entre correctif borné et changement de représentation. Ce diagnostic ne promet pas une refonte complète dans le tour courant.

La documentation officielle [Unity HDRP 17.6](https://docs.unity.cn/Packages/com.unity.render-pipelines.high-definition%4017.6/manual/water-capabilities-of-the-water-system.html), rouverte, limite explicitement les vues latérales de type aquarium. Elle confirme qu’un système d’eau commercial peut avoir un domaine plus restreint ; elle ne sert ni d’excuse à une caméra qui monte seule ni de preuve que notre sous-eau est correct. Aucune vidéo promotionnelle n’est utilisée comme preuve optique dans ce complément.

## 10. Contrat borné proposé à Sol : première interface HF près de l’œil

Ce contrat prépare un correctif du chemin SSFR/hybride utilisant `hfRayHit` et son consommateur `resolveSurface`. Il ne demande ni nouveau solveur, ni SDF, ni refonte du verre, ni extension de garantie aux tangences/racines multiples. Aucune exécution par Astra ; rouge/vert et captures restent à Sol/root.

### Frontière valide et convention de départ

- Pour un rayon primaire normalisé, `t` est une distance dans les unités monde du produit. Toute intersection **strictement positive, représentable et validée** dans le domaine HF, avant le premier opaque, peut être conservée, y compris `0 < t < 0.08`. Aucun plan proche de projection, rayon de particule ou offset de rayon secondaire ne doit la déplacer ou la supprimer.
- `0.08` était une coupure de recherche et de sélection, pas une épaisseur physique. `0.02` est une tolérance de résidu vertical historique, pas un intervalle sans eau autour de l’œil. Le near raster de cinq unités appartient à la projection des primitives : il ne définit pas le début du medium optique.
- Le plan exact appartient à l’air, comme le contrat existant. À une origine exactement sur la surface représentée, un rayon qui entre dans l’eau peut composer l’entrée à `t=0` avec un trajet incident nul et air→eau ; un rayon qui part vers l’air ou reste tangent ne doit pas fabriquer une sortie/TIR à zéro. Un hit positif ultérieur reste possible sur une nappe non plane. La convention et ses limites doivent être testées explicitement ; ne pas extrapoler un test d’égalité à une bande `abs(f)<0.02`.
- **Décision de revue du 1er octobre : conserver l’entrée directionnelle à `t=0`.** Une absence de hit universelle au zéro, d’abord envisagée comme convention bornée, peut produire une frame artificiellement sans interface quand la caméra regarde dans l’eau. Le signe de la dérivée directionnelle du guide local permet de distinguer entrée et sortie ; pas de seuil de proximité ajouté. Le comportement exactement sur l’interface ne vaut pas preuve de continuité pixel par pixel lors du franchissement.

### Certifier un hit proche sans créer une surface fantôme

Poser `f(t)=ro.y+rd.y*t−H(ro.xz+rd.xz*t)`. Une origine à moins de 0,02 du guide **n’est pas une intersection**. Démarrer à zéro puis garder l’ancien `if(abs(fa)<=0.02)` introduirait précisément ce défaut. Pour une origine non située exactement sur la surface, demander un intervalle qui encadre réellement un changement de côté ou un zéro exact positif, puis raffiner. Un rayon horizontal sous un plan, ou dirigé en sens opposé à une surface proche, doit rester sans hit.

Le résidu vertical seul ne borne pas la distance du hit, surtout en incidence rasante. Dans le voisinage initial, ne pas arrêter la recherche simplement parce que le résidu est inférieur à 0,02. Conserver la preuve d’encadrement et raffiner suffisamment pour distinguer le premier hit de l’origine ; réduire la tolérance locale avec la distance au guide ou contrôler également l’intervalle en `t`. Les bornes de boucle doivent rester explicites. Une incertitude numérique non résolue ne doit pas être convertie en hit arbitraire à 0,08.

La représentation bilinéaire du guide est connue ; une résolution locale analytique ou un raffinement encadré peuvent satisfaire ce contrat. Le choix est à Sol dans ce périmètre. Le budget historique de seize intervalles et huit raffinements ne constitue pas une obligation si le rouge démontre qu’il empêche le hit proche ; toute augmentation doit être bornée et justifiée, sans revendiquer un p95.

### Tolérances et unité de validation

Le produit n’établit pas ici une conversion universelle unité→mètre. Les témoins utilisent les unités existantes : bassin `(-100,0,-100)…(100,200,100)`, guide `H=100`, distances de caméra au guide `±0.001, ±0.01, ±0.05, ±0.079, ±0.081, ±0.1, ±1`. Les nombres injectés doivent être interprétés **après conversion f32**, afin de ne pas confondre quantification de l’entrée et erreur du shader.

Pour ces cas plans/affines bien conditionnés, proposition d’acceptation : erreur de distance `≤ max(0.00005, 0.0001*abs(tAttendu))`, position cohérente avec ce `t`, normale finie et du bon côté, pas de changement de medium incorrect. Cette borne est un oracle de fixture à cette échelle, pas un epsilon universel à copier dans le produit. Répéter à la hauteur nominale de l’app ; aux très grandes coordonnées et angles rasants, il faut expliciter l’incertitude due au f32 et au guide. Aucun seuil ne peut récupérer une distance que les entrées ont déjà arrondie à zéro.

### Témoins qui doivent échouer avant correction puis passer

| Témoin figé | Résultat attendu |
| --- | --- |
| Œil `(0,100−d,0)`, rayon `(0,1,0)`, `d>0` dans la série ci-dessus | Sortie positive `t=d` conservée ; eau→air, masque et normale présents, trajet incident `d` |
| Œil `(0,100+d,0)`, rayon `(0,−1,0)` | Entrée positive `t=d`, air→eau ; pas de TIR ; pas d’absorption incidente |
| Même origine sous le plan, rayon vers le bas ou horizontal | Aucune intersection du plan ; pas de hit de proximité dû au résidu |
| Même origine au-dessus, rayon vers le haut ou horizontal | Aucun hit fantôme ; fond de l’air préservé |
| Origine exactement sur plan, rayons haut/bas/tangent | Convention zéro explicite respectée ; aucune inversion caméra ou TIR vers l’air |
| Plan et rayons à 40/50/80° de la normale, des deux côtés | Distance analytique `d/abs(rd.y)` ; TIR à 50/80° seulement en sortie eau→air |
| Guide affine `H=100+0.2x` et origine proche connue | Racine indépendante `t=(100+0.2ro.x−ro.y)/(rd.y−0.2rd.x)` si positive et dans domaine ; miss si négative |
| Opaque avant le hit proche, puis opaque après | Le premier masque est occulté ; le second garde la surface ; Beer n’est pas annulé par le candidat occulté |
| Aucun guide / guide sec / hit hors domaine / jet aérien | Témoins R30 préexistants préservés ; pas de plan supplémentaire inventé |

Les lectures compute du vrai `hfRayHit` ne suffisent pas : exécuter aussi son consommateur fragment pour prouver que `sheetOk` ne rejette plus le résultat. Dans le fragment, vérifier la normale HF et le matériau choisi même quand les textures de candidats SSFR sont vides ou invalides. Fixture centrale 129×129, comme la sonde finale R30, pour conserver un voisinage valide pour les dérivées.

Conserver un oracle de radiance simple : sortie verticale de plan, lumière sortante connue, Fresnel normal et absorption du trajet incident `d`. L’atténuation tend vers un lorsque `d` tend vers zéro ; aucune grosse variation à 0,08 n’est attendue. Les offsets des rayons secondaires, l’anneau critique, les effets volumiques et le verre sont isolés dans cette preuve. Ils restent des pistes distinctes, pas des changements nécessaires à ce correctif sans témoin rouge propre.

### Revue du correctif réalisé — 1er octobre 2026

**Verdict Astra : favorable dans ce périmètre borné, après lecture du produit et des preuves ; aucun job exécuté par cet agent.** Shader revu : `371c7a06c7cd48bc8237432e0cf2b990e7fc602269b88fdafcd687fb2e22aafe`. Le rapport [surface-r30-proximity-edge-green.json](surface-r30-proximity-edge-green.json), Portly `tmp_b1c3d78a` code 0 communiqué par Sol, contient 261 témoins de proximité verts et aucune erreur WebGPU. [surface-r30-proximity-final2.json](surface-r30-proximity-final2.json), également relu, porte le même SHA et `passed: true`. Adapter Apple, non fallback ; cette preuve n’est pas une qualification des autres GPU.

Le rouge [surface-r30-proximity-red.json](surface-r30-proximity-red.json) avait confirmé le trou près de l’œil et les faux hits parallèles. Le nouveau `hfRayHit` commence à zéro, garde un encadrement de signe pour le raffinement et ne transforme plus une proximité verticale en intersection. Le nombre maximal d’évaluations demeure 25 : un point initial, seize points de recherche, huit raffinements. Le consommateur accepte le hit positif proche et l’entrée nulle certifiée ; les faux hits négatifs restent exclus.

Le résidu est développé comme polynôme dans la cellule bilinéaire choisie à chaque évaluation. Deux contre-exemples supplémentaires ont été traités pendant la revue :

- À une origine exacte sur une arête, la dérivée doit utiliser la cellule située dans le sens de départ du rayon. Le témoin guide `[0,0,0,10,10]`, œil `(0,100,0)`, rayon proportionnel à `(-1,-0.05,0)`, possède maintenant une entrée `t=0`.
- Le prélèvement incident historique derrière ce même œil pouvait tomber dans l’eau de la cellule opposée et réintroduire une TIR. `resolvePrimaryWaterInterface`, appelé par le fragment final, conserve explicitement air→eau pour cette entrée zéro certifiée. Les interfaces positives continuent d’utiliser le resolver générique et sa garde de sortie géométrique.

L’indépendance des oracles a été relue : racine de plan/affine calculée en JS à partir des entrées réellement converties en f32 ; deux cas bilinéaires avec terme quadratique non nul ; seize cas de grille 128, étendue 440, autour de frontières de cellules, calculés depuis les valeurs nodales f32 en double précision. Une lecture séparée du résidu avec l’ancien `hfHeightAt` contrôle aussi l’accord des représentations. Pour ces seize cas, la plus grande erreur de distance relevée est environ `5.49e-6`, sous le seuil de fixture `5e-5`. Il ne s’agit pas d’une équivalence bit à bit : division par le pas arrondi et normalisation par l’étendue n’effectuent pas les mêmes opérations flottantes.

Les sept témoins de Beer proche, de 0,001 à 1 unité, utilisent un oracle indépendant de composition Fresnel puis transmittance ; erreur RGB maximale relevée `7.40e-8`. Masque/final, normale, IOR et discriminant de Snell sont lus via les vrais chemins shader. La fixture fragment garde un voisinage de 129×129 pour les dérivées. Les anciens témoins R30 figurant dans ce rapport restent verts.

**Limites conservées :** `scale * 4.7683716e-7` est un plancher heuristique d’arrondi local, actif seulement après encadrement, pas une borne IEEE globale démontrée malgré le raccourci du commentaire source « bounds ». Les tests ne couvrent ni toute amplitude/grille/incidence, ni toutes les racines multiples ou tangences, ni la connectivité générale d’un volume PBF. Le contact écran des corps conserve ses seuils historiques de 0,4 dans ses consommateurs ; il n’est pas qualifié par les hits proches. Le mélange caméra au niveau moyen, les trajets Beer sous vagues, les rayons secondaires et le verre restent les dettes distinctes du §9. La qualité visuelle globale de la sortie d’eau, la stabilité temporelle et l’acceptation utilisateur ne se déduisent pas de ce seul vert numérique ; les captures et parcours réels sont à consigner par l’orchestrateur/Sol.
