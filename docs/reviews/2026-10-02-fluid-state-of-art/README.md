# Applications de fluides 2D et 3D et progression de Water2D

Veille vérifiée le **2 octobre 2026**. Ce bilan compare les démonstrations web, les outils de production et les méthodes utiles pour améliorer l’apparence, la régularité du mouvement et la réactivité de Water2D. Il prépare aussi les mélanges eau–encre, eau–huile et un futur matériau de sang destiné au rendu interactif.

**Checkpoint G1 du 3 octobre :** [composantes de l'union des proxies monde](../2026-10-03-ink-geometry-world/README.md),1228tests et trois scopes Apple Metal nouveaux ; géométrie neutre à l'injection, croissance et index tail acquis dans leur périmètre. À12k/rayon32 aucune requête n'est complète : le panache volumique et la fluidité restent à traiter. Pause demandée après ce checkpoint. Aucun nouveau relevé GitHub ni mélange mécanique huile/sang n'est déduit de cette brique ; la veille ci-dessous reste datée du2octobre.

**Complément R/F du 3 octobre :** [revue des fragments réellement exécutés](../2026-10-03-ink-appearance-3d/proxy-fragments-review.md), [preuves](../2026-10-03-ink-appearance-3d/README.md). CPU31 et quatre cas Apple Metal600/12k×SSFR/hybride passent :182 fragments diagnostiques acceptés, dix rejets concordants et32 admissions natives/rejeu sans écart. Le support mathématique h28 est positif sur ces182 points, avec des témoins colorés dans chaque cas. Cela prépare le raccord du panache aux surfaces affichées ; support GPU aux mêmes points, contacts solides/lèvre, provenance native et optique restent à réaliser. Aucun nouveau relevé GitHub, gain de fluidité ou mélange mécanique huile/sang n'est déduit de cette campagne. Les paragraphes ci-dessous conservent leurs checkpoints historiques.

**Acquisition 3D du 3 octobre :** les [descripteurs nominaux réellement dessinés](../2026-10-03-ink-appearance-3d/proxy-nominal-review.md), puis la [sélection et le lifecycle](../2026-10-03-ink-appearance-3d/proxy-selection-lifecycle-review.md), sont qualifiés sur Apple Metal. Nominal600/12k×SSFR/hybride : huit observations,50 400 descripteurs et géométrie bit exacte à l'injection. Scope distinct32770/CAP36096 : trois draws, croissance et refus de l'ancien paquet ; seize scénarios de sécurité GPU, dont dix lectures terminées puis retenues, passent. Oracle12/12 ; lint/build et1 179 tests ;96bruts vérifiés. Cette étape prépare le raccord entre champ d'encre et surfaces affichées. Fragments, support spatial, absorption volumique et apparence native restent ouverts ; aucun gain de fluidité ni huile/sang à propriétés mécaniques différentes n'est déduit de ces preuves. Les scopes suivants se préparent séparément, sans rejouer les campagnes acquises.

**Suite du 3 octobre :** [M4 transporte maintenant la concentration passive dans le vrai Sim3D](../2026-10-03-passive-ink-3d/README.md), sous activation de développement, PBF3D anisotropique et D=0. Identités, tris/compactions, bilan, croissance et snapshots qualifiés dans le périmètre Apple Metal déclaré ; deux parcours app et captures d'eau existante. Le [socle M5 source/champ](../2026-10-03-ink-appearance-3d/README.md) passe maintenant l'oracle f64 16/16, lint/build/1 154 tests et une campagne Apple Metal bornée aux vrais600/12k, dense129, tail32770, fautes et lifecycle. Un complément12k contrôle27nœuds colorés par état, après une lacune de sélection conservée ; 71bruts vérifiés, comparaisons f64 sur nœuds prédéclarés seulement. Géométrie complète, radiométrie et apparence native d'encre restent à réaliser. Les phases mécaniques différentes et les gains de fluidité restent distincts de ce socle de transport ; aucun nouveau relevé GitHub ou benchmark n'est déduit de cette livraison.

**Recommandation : conserver le socle WebGPU/PBF comme référence, terminer la qualification de la géométrie et de l’optique communes, puis renforcer la stabilité temporelle et le coût des passes.** Notre produit possède déjà plusieurs techniques des références : anisotropie, filtre narrow-range, whitewater, profilage et auto-qualité. Le mélange doit ensuite progresser du colorant dilué vers les liquides de propriétés différentes, puis vers les interfaces entre liquides non miscibles. Cette recommandation est une déduction pour notre projet, pas un résultat de benchmark.

Le [relevé GitHub](github-snapshot.json) fixe les SHA, branches, dates et liens de **15 dépôts déjà cités dans le projet**, plus quatre candidats complémentaires. Trois anciennes révisions sont connues précisément et restent identiques : Jean Timex fluid, TSL et Caustic Volume. Les autres lignes donnent l’activité vérifiée sans inventer de comparaison avec un ancien SHA absent. La [nouvelle vérification du 2 octobre à 20 h 01 UTC](github-recheck.json) relit les branches par défaut des **19 dépôts : 19 SHA identiques au relevé, zéro échec**. SPlisHSPlasH reste en version publique 2.18.1. Exécution supervisée par Portly, `tmp_16d01b3b`, code 0.

**Suite réalisée après cette veille, le 2 octobre :** [campagne R31-b et captures réelles](../2026-10-01-optical-world-integration/gpu-followup.md) favorables dans le périmètre isolé après corrections, puis [transport de colorant passif 2D M1](../2026-10-02-passive-ink/README.md) qualifié sur les vrais Sim CPU/GPU, avec 600 pas aux deux populations et recette app. L'[apparence intérieure passive M2](../2026-10-02-ink-appearance/README.md) est ensuite livrée en opt-in de développement : profil lumineux/géométrique limité et absorption réelle mais discrète. La [diffusion conservative M3](../2026-10-02-ink-diffusion/README.md) complète ce chemin en 2D : conservation/bornes, solides opaques, D configurable ; 1 095 tests, campagnes CPU/Apple Metal et quatre parcours applicatifs aux populations 3 200/12 000, captures et revue bornée. Le [contrat de matière](../../contracts/fluid-material-ink-2026-10-02.md) distingue ces paliers des extensions 3D M4/M5 et des phases mécaniques différentes. Parité de diffusion sur graphes figés seulement ; trajectoires physiques GPU libres ouvertes. Le corps du bilan décrit la passe documentaire, avec ces statuts actualisés ; les preuves sont consignées dans les dossiers séparés. Aucune amélioration FPS n'est déduite de la veille ou des images figées.

## Références à privilégier pour Water2D

Ce classement exprime leur pertinence pour notre projet ; il ne classe pas leurs performances.

| Besoin | Références prioritaires | Action proposée |
| --- | --- | --- |
| Réponse au geste et volutes 2D | [Pavel Dobryakov](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation), [Jeroen WJB](https://github.com/jeroenwjb/webgpu-fluid-sim) | Comparer latence des gestes, étirement du colorant et diagnostics de pression ; conserver la différence avec un bac à surface libre |
| Eau 3D et objets interactifs | [Particles4All](https://github.com/matsuoka-601/Particles4All), [Linzhou Li](https://github.com/LinzhouLi/WebGPU-Fluid-Simulation), [Jean Timex](https://github.com/jeantimex/fluid) | Examiner les contacts, la reconstruction et les coûts par passe dans des scènes comparables ; garder notre PBF comme référence |
| Qualité de présentation et itération | [Splash](https://github.com/matsuoka-601/Splash), [LiquiGen](https://jangafx.com/software/liquigen), [Houdini](https://www.sidefx.com/docs/houdini/fluid/flipviscosity.html) | Étudier silhouettes, matériaux, diagnostics et réglages ; séparer qualité d’image et temps de calcul |
| Fluides de propriétés différentes | [TiSPH multiphase](https://github.com/sakamotoyan/TiSPH_multiphase), [Vellum](https://www.sidefx.com/docs/houdini/vellum/fluidtips.html), [FLIP Fluids](https://github.com/rlguy/Blender-FLIP-Fluids/wiki/Fluid-Object-Settings) | Construire des cas de conservation, viscosité, séparation et mouillage avant de choisir une formulation active |

Pour notre progression, trois résultats doivent rester distincts : une surface plus cohérente, des frames plus régulières, et un liquide plus convaincant en mouvement. Une optimisation du rendu peut améliorer les deux premiers sans modifier la mécanique. Un futur changement de solveur doit répondre à un défaut physique démontré ; la veille n’établit pas ce besoin.

## Ce que nous comparons

Il faut séparer quatre questions : la dynamique du liquide, sa surface reconstruite, le transport de lumière, et le temps de réponse de l’application. Un liquide peut être rapide à calculer mais trop dissipatif ; une surface peut être jolie sur une image et scintiller en mouvement ; un compteur à 60 FPS peut masquer une interaction tardive ou des frames irrégulières.

Les volutes colorées sur une grille 2D, une piscine décrite par une hauteur, un volume de particules et un rendu précalculé sont donc des références complémentaires. Leur population ou leurs FPS ne constituent pas une comparaison directe. Cette passe est documentaire : code et sources primaires examinés, sans nouveau parcours des démos, capture native ou campagne matérielle.

## Applications et démonstrations 2D

| Référence et méthode publiée | Intérêt pour Water2D | Limite de la comparaison |
| --- | --- | --- |
| [Pavel Dobryakov WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) : fluide coloré interactif sur GPU | Référence de réponse au geste et de composition des volutes | Un champ coloré ne démontre pas le remplissage d’un bac, une surface libre gravitaire ou le mélange eau–huile |
| [Jean Timex fluid](https://github.com/jeantimex/fluid/tree/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f) : SPH 2D, PIC/FLIP et FLIP hybride ; ce dernier documente RK2, extrapolation et spray/foam/bubbles | Comparer repos, jets, conservation et secondaires avec des données explicites | Plusieurs solveurs ; aucune supériorité de débit déduite de leur apparence |
| [Ten Minute Physics FLIP](https://github.com/matthias-research/pages/blob/b5239f60d0a3d0b9b57db0db25a85374ccc84aee/tenMinutePhysics/18-flip.html) | Excellent témoin pédagogique pour pression, volume et transfert grille–particules | Tutoriel, pas renderer d’aquarium ni moteur WebGPU qualifié |
| [Jeroen WJB WebGPU Fluid Sim](https://github.com/jeroenwjb/webgpu-fluid-sim) : Stable Fluids, trois solveurs de pression, vues divergence/pression/curl | Nouveau candidat de veille pour comparer coût et résidu de pression ; visualisations utiles à un atelier d’encre | Grille pleine de fluide et colorant. Ses mesures RTX 4070 ne qualifient pas notre PBF ; son benchmark saturant le GPU mesure un débit, pas la latence d’une interaction |

Pour les panaches de colorant, une grille porte commodément vitesse et concentration. Pour les jets, les gouttes et les objets flottants dans un bac, les particules ou un schéma grille–particules représentent la surface libre. Le [chapitre GPU Gems de Mark Harris](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu) expose la première famille ; la projection du champ de vitesse ne fournit pas à elle seule un modèle de surface libre ou de phases immiscibles.

**Choix proposé :** utiliser la 2D pour éprouver les futurs transferts de matière et les interfaces entre liquides, avec des invariants communs à la 3D. Un petit prototype de mélange sera plus facile à diagnostiquer qu’un aquarium complet. Cela ne remplace pas les oracles APIC/PIC/FLIP déjà acquis.

## Applications et démonstrations 3D

| Référence et méthode publiée | Apport proposé | Limite à conserver |
| --- | --- | --- |
| [Jean Timex fluid](https://github.com/jeantimex/fluid/blob/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f/README.md) : SPH/PIC/FLIP ; particules, marching cubes, raymarch et SSFR | Catalogue pour comparer les représentations sur une scène commune | Les adaptateurs ont leurs propres simulations ; le code de bascule détruit/recrée l’adaptateur et réinitialise Particles |
| [Particles4All](https://github.com/matsuoka-601/Particles4All/blob/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0/README.md) : PBF, fluide et corps dans une boucle commune ; anisotropie, narrow-range, tension de surface | Référence web particulièrement proche pour eau–objets et qualité de reconstruction | La flottabilité dans des particules solides ne qualifie pas nos corps/meshes arbitraires ; pas de modèle de mélange annoncé dans ce README |
| [Splash](https://github.com/matsuoka-601/Splash/blob/3df5d621e6f153d7269037cbd8606bd83796f3fd/README.md) : MLS-MPM et SSFR narrow-range | Comparer les reflets, le lissage et la silhouette ; distinguer profondeur et densité volumique | L’auteur décrit un compromis de stabilité contre incompressibilité et dit ne pas avoir sérieusement chronométré le filtre. Réduire les sous-pas ne serait pas un gain équivalent pour notre physique |
| [Linzhou Li WebGPU Fluid Simulation](https://github.com/LinzhouLi/WebGPU-Fluid-Simulation/blob/32105334f03705cd8d34ed0400be420052f32ece/README.md) : PBF, frontières Volume Maps, tension de surface/XSPH, hash/scan, narrow-range | Nouveau témoin proche pour les conditions de bord | README et architecture examinés ; efficacité et contacts non éprouvés dans notre scène |
| [TSL de Shuya Tamaru](https://github.com/shuya-tamaru/fluid-simulation-tsl/tree/b43acd6bd698e79e1f5321e56ca9f0d4f9015939) | Modes particules/normales, piston et poussée immédiate déjà inventoriés dans notre [audit](../2026-09-13-water-ux-audit/reference-tsl.md) | Aucun nouvel apport depuis le SHA audité ; Three.js/TSL n’impose pas une migration de notre moteur |
| [WebGPU Water](https://github.com/jeantimex/webgpu-water), [Three.js Water](https://github.com/jeantimex/threejs-water) et [Evan Wallace](https://www.madebyevan.com/webgl-water/) | Bassin calme, cohérence surface–fond–objet–caustiques, habillage de scène | Une hauteur par colonne n’exprime pas les surplombs, les cavités ni une goutte d’huile dans l’eau |
| [Caustic Volume](https://github.com/ScottieFox/caustic-volume/tree/d87351bff19831aa9d11c0679605fad6797b133f) | Cohérence des caustiques et faisceaux ; panache d’encre comme référence d’apparence | Audit du [27 septembre](../../references/2026-09-27-caustic-volume/README.md) conservé. Son effet d’encre ne prouve pas un solveur général de plusieurs liquides |
| [SPlisHSPlasH](https://github.com/InteractiveComputerGraphics/SPlisHSPlasH/blob/f3f677140761db7637b5443beb54f19f1f835ed4/README.md) : WCSPH, PCISPH, PBF, IISPH, DFSPH, PF, viscosité/tension/vorticité | Bibliothèque de recherche pour comparer des formulations et construire des cas physiques | Native ; plusieurs solveurs disponibles ne constituent ni un portage WebGPU ni une preuve que l’un résout notre coût de rendu |

Le [code de bascule Jean Timex](https://github.com/jeantimex/fluid/blob/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f/src/sph/3d/webgpu_fluid/main.ts) ne justifie donc pas une comparaison strictement à état identique par simple changement d’onglet. Son [composite SSFR](https://github.com/jeantimex/fluid/blob/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f/src/sph/3d/webgpu_screen_space/screen_space/shaders/composite_final.wgsl) utilise notamment un décalage d’UV pour la réfraction. C’est une référence de présentation, pas notre cible de parcours optique monde.

La démo [Simone](https://lab.simone-dev.com/water-simulation) reste une référence de jets et de matériau dans le [relevé du 25 septembre](../../references/2026-09-25-simone-water/README.md). Son ouverture textuelle échoue dans cette passe ; aucune mise à jour, filiation de code ou évolution de performance n’est affirmée.

## Outils de production et moteurs de jeux

| Outil | Capacités vérifiées dans la source citée | Ce que nous pouvons en apprendre |
| --- | --- | --- |
| [Houdini FLIP](https://www.sidefx.com/docs/houdini/fluid/flipviscosity.html) | Viscosité uniforme ou champ piloté par attribut de particule, solveur visqueux, accélération OpenCL optionnelle | Transporter les propriétés avec la matière ; distinguer mouvement, surface et matériau. Référence de production, coût interactif à vérifier séparément |
| [Houdini Vellum](https://www.sidefx.com/docs/houdini/vellum/fluidtips.html) | Phases, viscosité et tension différentes ; interactions fluide/grains/tissu. La documentation signale des instabilités avec de grands écarts de densité | La séparation entre liquides requiert des règles de phase, pas seulement une couleur ; ne pas importer ses nombres de sous-pas dans notre PBF |
| [LiquiGen](https://jangafx.com/roadmap/liquigen) | Viscosité et adhérence par émetteur/particule, matériaux, meshing anisotrope, diagnostics et exports VAT/épaisseur ; nouveau nœud de meshing annoncé comme livré | Référence d’itération interactive et de diagnostics. La page distingue fonctions livrées et futures : couleur/densité par particule et attributs dynamiques y restent planifiés ; aucune capacité complète eau–huile n’en est déduite |
| [Blender avec FLIP Fluids](https://github.com/rlguy/Blender-FLIP-Fluids/wiki/Fluid-Object-Settings) | Attributs de couleur, viscosité et densité par source, fluides qui flottent ou coulent | Scènes de validation pour propriétés variables ; distinguer le moteur physique, les attributs de surface et la manière dont le rendu utilise le volume |
| [Niagara Fluids Unreal](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-fluids-reference-in-unreal-engine) | Modèles 2D/3D et shallow water ; Epic explicite le surcoût GPU/mémoire des volumes 3D et la possibilité de flipbooks | Budgets par effet et par domaine. Un flipbook précalculé n’est pas une interaction nouvelle avec notre eau |
| [Unity HDRP Water 17.0](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.0/manual/water-capabilities-of-the-water-system.html) | Piscine/rivière/océan, matériau, mousse et caustiques ; limitations documentées pour vues latérales d’aquarium, déferlement et transparents imbriqués | Référence d’habillage et de réglages, partielle pour notre géométrie. Cette version décrit aussi du ghosting TAA en absence de vecteurs de mouvement adaptés |

Les pages détaillées Blender/Mantaflow n’ont pas pu être relues aujourd’hui. Le bilan ne leur attribue donc pas la capacité de mélanger plusieurs viscosités à partir de la seule présence de presets « eau/huile/miel ». Les capacités citées ci-dessus sont celles de l’extension FLIP Fluids vérifiée, et non une promesse sur le moteur natif de Blender.

## Méthodes à départager selon notre besoin

| Famille | Point fort | Risque ou coût | Position proposée |
| --- | --- | --- | --- |
| PBF et SPH incompressible | Particules, surfaces libres, voisinage local ; notre base existante | Dissipation, conditions de bord et propriétés variables à qualifier | Garder le produit de référence ; [PBF 2013](https://matthias-research.github.io/pages/publications/pbf_sig_preprint.pdf) motive robustesse et détails mais ne livre pas notre modèle multiphase |
| PIC/FLIP/APIC | Projection de pression sur grille ; APIC conserve de l’information affine lors des transferts | Projection 3D, cellules solides/air, bruit FLIP et structures sous-maille | Comparaison si un défaut de dynamique l’exige ; conserver l’oracle existant. [APIC](https://arxiv.org/abs/1603.06188) traite notamment les transferts et le moment angulaire |
| MLS-MPM | Grille–particules et lois de matériaux extensibles | Coût P2G/G2P et choix de loi de pression ; le nom ne garantit pas incompressibilité ou miscibilité | Candidat de recherche, pas remplacement motivé par une capture de Splash |
| Heightfield ou shallow water | Coût limité à un domaine 2D ; bassin/river lisibles | Représentation limitée des interfaces et de la profondeur | Conserver notre voie hybride dans son domaine ; elle ne porte pas seule le mélange volumique |
| Modèle de mélange multiphase SPH | Fractions et mouvements relatifs de composants | Transport conservatif, pression/viscosité couplées et mémoire supplémentaires | Référence pour la future matière active, après prototype dilué |

Pour la reconstruction, **SSFR** évite un maillage complet mais perd des interfaces cachées ; **marching cubes** donne une surface monde au prix du champ, des triangles et de leur capacité ; **parcours de champ monde** fournit les intersections et longueurs optiques mais paie la reconstruction, les requêtes et le transport. Aucune de ces voies n’accélère automatiquement la simulation. Notre comparaison R31 doit séparer ces coûts.

## État actuel de Water2D

Les corrections du 30 septembre et du 1er octobre restent acquises. Notre [inventaire des consommateurs](../2026-10-01-optical-world-geometry/consumer-map.md) montre cependant des représentations encore différentes pour surface visible, absorption, immersion, verre et caustiques. La disparition d’une frange dans une capture ne clôt pas cette géométrie générale.

Le [prototype R31-a](../2026-10-01-optical-world-geometry/README.md) a une preuve GPU Apple Metal bornée sur un champ nodal monde, avec cavités/intervalles. Le checkpoint R31-b du début du 2 octobre préparait le transport et le comparatif natif sans campagne matérielle. La [campagne réalisée ensuite](../2026-10-01-optical-world-integration/gpu-followup.md) passe les oracles et fournit les captures après corrections ; sa revue est favorable dans ce périmètre isolé. R31 reste isolé du renderer produit ; ni la population complète, ni le verre/corps général, ni la temporalité ne sont qualifiés par ce prototype.

Deux contraintes de code déterminent le futur mélange :

- La [densité cible 3D](../../../src/shaders/3d/head.ts) reste globale et les [noyaux](../../../src/shaders/3d/kernels.ts) réordonnent physiquement positions, prédictions, vitesses et état vivant. Une masse, une phase ou une concentration future doit subir exactement la même permutation et les mêmes opérations d’émission, compaction et croissance de capacité.
- Les types [WorldMedium](../../../src/opticalWorldGeometry.ts) et le [transport R31-b](../../../src/opticalWorldTransport.ts) distinguent air/eau/solide et une interface air–eau. Une union de liquide détecte l’enveloppe externe ; elle ne détecte pas à elle seule l’interface eau–huile interne.

Ajouter une teinte à l’eau actuelle serait donc un premier effet. Livrer plusieurs liquides exige un contrat physique et une géométrie de phases supplémentaires.

## Améliorer la qualité et la fluidité

Les actions ci-dessous sont des propositions, pas des optimisations déjà mesurées. Elles prolongent les lots ouverts de [ROADMAP](../../archive/ROADMAP-2026-10-03.md) et respectent leur ordre.

1. **Surface et optique cohérentes.** R31-b possède désormais une qualification isolée à snapshots égaux. Choisir le périmètre d’intégration dans le renderer produit, puis qualifier son comportement à la population réelle et en mouvement. Même interface pour normale, côté incident et trajet atténué ; surfaces fines, contacts et replis explicitement définis. Le verre et les interfaces cachées doivent être évalués dans leurs cas propres.
2. **Stabilité dans le temps.** Comparer une eau au repos et en mouvement lors d’un lent travelling, d’un jet et d’un franchissement de surface. Contrôler les variations de couverture/normales, le scintillement et les traces laissées par TAA. Réutiliser l’historique existant avec rejet aux disocclusions et aux changements de milieu ; ne pas masquer une frontière erronée en augmentant le flou.
3. **Régularité des frames et réaction au geste.** Utiliser notre profiler pour attribuer le coût à physique, reconstruction, lumière, secondaires et composition. Examiner aussi latence d’entrée et interruptions dues aux transitions/readbacks. Une simulation à pas fixes et une présentation interpolée peuvent être étudiées séparément, sans changer le temps physique pour tenir les FPS.
4. **Coûts de rendu réglables.** Étendre l’auto-qualité existante : résolution de reconstruction, lumière/caustiques, nombre d’échantillons volumétriques, secondaires visibles. Mutualiser les données et éviter les passes des effets désactivés. Garder les paramètres demandés ; ne pas modifier masse, population, timestep, solveur ou objets selon les FPS.
5. **Détails liés au mouvement.** Mousse, bulles, spray, contacts et jets suivent émission, vitesse et milieu. L’éclairage et les matières des objets doivent soutenir la lisibilité du liquide ; multiplier les particules décoratives ne répare pas une silhouette ou un trajet optique faux.

Les plafonds AQ25, transactions et sérialisation restent le socle. Diviser chaque dimension écran par deux divise le nombre de pixels par quatre, mais pas tous les coûts ni le temps de frame. Doubler les trois dimensions d’un champ dense multiplie ses nœuds approximativement par huit. Chaque nouveau champ de concentration ou de phase devra donc annoncer ses octets, passes, historiques, readbacks et pic de transition. Allocation à l’usage et domaines restreints sont des candidats ; aucun gain chiffré n’est revendiqué.

## Préparer les mélanges de liquides

### Colorant dilué dans l’eau

**Paliers déjà livrés : transport, absorption et diffusion de l’encre aqueuse diluée en 2D, sous activation de développement.** M1 attache la concentration à la matière ; M2 compose son absorption intérieure dans le profil déclaré. M3 diffuse maintenant la concentration de manière conservative et bornée, sans échange à travers les solides déclarés ; D=0 conserve le transport sans diffusion. Le brassage seul peut étirer un motif : sa présence dans une image ne prouve pas une homogénéisation, qui demande des mesures de concentration. Ce modèle passif reste valable seulement tant que le colorant ne modifie pas sensiblement densité ou viscosité. Une atténuation arbitraire de couleur ne doit pas effacer de la matière dans un domaine fermé. Les [preuves M3](../2026-10-02-ink-diffusion/README.md) conservent les limites de géométrie, d'image et de matériel.

En 3D, la concentration doit être visible à l’intérieur. Le volume porte une absorption locale et, si nécessaire, de la diffusion de lumière. Une couleur de peau SSFR seule manquerait le panache immergé. Le [modèle de transmittance PBRT](https://www.pbr-book.org/4ed/Volume_Scattering/Transmittance) relie l’atténuation à l’intégrale d’extinction sur le trajet, avec composition multiplicative des segments ; les ombres doivent également tenir compte du volume.

**Invariants proposés :** quantité de colorant conservée sans source/sortie, concentration non négative, état uniforme invariant, aucun transport à travers un solide et résultat indépendant d’un simple réordonnancement des particules. Choisir explicitement concentration massique ou fraction volumique, et les unités de diffusion ; ne pas les mélanger.

### Liquides miscibles aux propriétés différentes

Pour un colorant concentré ou deux liquides de densités/viscosités différentes, la matière agit sur le mouvement. Il faut transporter la composition et définir comment masse volumique et viscosité en découlent. La moyenne des couleurs ne définit aucune de ces lois.

Le [modèle de mélange implicite de Xu et al. 2023](https://eprints.bournemouth.ac.uk/40107/1/Wb4Nx-papers_671s4-file1.s.pdf) traite des fractions de volume, vitesses de phase, échanges de quantité de mouvement et viscosité. Il adapte aussi la contrainte d’incompressibilité au volume pour des densités non uniformes. Son [code TiSPH](https://github.com/sakamotoyan/TiSPH_multiphase) constitue un nouveau témoin de recherche 2D/3D. Taichi et les expériences RTX 3090/Cycles ne sont pas une réalisation interactive WebGPU prête à intégrer.

**Point de décision :** tester si une extension bornée du PBF satisfait les invariants et le budget. Comparer un solveur alternatif seulement si ce besoin concret échoue ; aucun portage complet décidé dans cette veille.

### Eau et huile

Pour une huile non miscible à l’eau, conserver une interface, des densités/viscosités propres et une tension interfaciale. La séparation gravitaire, la coalescence, les gouttes et le mouillage font partie du modèle. Les tensions eau–air, huile–air et eau–huile sont des propriétés de paires ; un seul curseur global ne suffit pas à tout représenter.

Le travail [SPH multiphase de Zhang, Lourenço et Hu 2025](https://arxiv.org/abs/2503.16082) vise notamment la stabilité et la conservation de quantité de mouvement aux interfaces, avec des validations 2D/3D. Son résumé est vérifié ; ni le code ni les mesures de l’article n’ont été reproduits. Les cadres VOF ou de champ de phase sont d’autres familles possibles, avec leurs coûts de grille et de résolution ; aucun choix de migration n’est fait ici.

Le renderer devra connaître les deux milieux à chaque frontière et parcourir eau puis huile dans le bon ordre. Une grille séparée par phase ou un champ de composition accompagné de la frontière externe peut être étudié. Il faudra conserver les interfaces lors du filtrage : lisser deux phases ensemble peut inventer un liquide miscible.

### Sang et autres matériaux opaques

Un « sang » destiné à l’atelier peut d’abord être un matériau artistique dense et absorbant, avec viscosité calibrée pour les scènes souhaitées. Une simulation physiquement plus ambitieuse doit considérer une suspension et une viscosité dépendant du cisaillement ; la [revue 2026 de rhéologie du sang](https://arxiv.org/abs/2609.20855) décrit plusieurs comportements non newtoniens. Ce serait un lot distinct, pas un preset médicalement fidèle obtenu en colorant l’eau en rouge.

De même, « encre » peut désigner un colorant aqueux ou une suspension de pigments. Le [mélange des attributs FLIP Fluids](https://github.com/rlguy/Blender-FLIP-Fluids/wiki/Domain-Attributes-and-Data-Settings) distingue mélange RGB et Mixbox. Cette distinction est utile pour les pigments ; elle ne remplace ni la concentration physique ni le transport de lumière dans une solution transparente. Notre contrat optique devra choisir absorption, diffusion et modèle de couleur selon la matière représentée.

### Données communes à prévoir

**Proposition d’architecture :** identifiant de matière et composition attachés à la matière simulée ; catalogue de densité, loi de viscosité, diffusion, IOR et coefficients optiques ; propriétés d’interface par paire de phases. Le mélange dilué conserve une seule phase mécanique. Les liquides immiscibles conservent des phases mécaniques et des frontières internes ; un seul champ union ne suffit plus.

Le cycle de vie englobe injection, émission, tri, compaction, capture de snapshot, croissance de capacité et sérialisation. La sélection par indice actuel n’est pas une identité stable. Les nouveaux attributs suivent les mêmes permutations que les positions, et les tests doivent volontairement provoquer ces permutations. Ne pas confondre sauvegarde de paramètres de scène et sauvegarde de l’état exact de l’eau.

## Progression et preuves attendues

| Étape proposée | Cas discriminants | Preuves avant extension |
| --- | --- | --- |
| Qualité de l’eau existante | Repos aux coins, vitre et mire, jet/obstacle, caméra air→eau, travelling lent | Comparaison native R31-b, oracles optiques et acceptation visuelle distincts ; coût et limites déclarés |
| Contrat de matière | Tri forcé, émission/suppression, croissance de capacité, snapshot | Composition attachée au bon état, unités et compatibilité mono-eau ; budgets des buffers |
| Encre diluée 2D puis 3D | Goutte sans courant, vortex, panache derrière un objet | Conservation/bornes, diffusion distincte de l’advection, volume et ombres cohérents |
| Propriétés variables | Couche dense sous légère, jet visqueux, deux sources | Bilan de masse et de quantité de mouvement, repos hydrostatique, loi de viscosité et coût contrôlés |
| Eau–huile | Deux couches, goutte déformée, coalescence, contact paroi | Pas de mélange parasite, tensions par interface, ordre des milieux et longueurs optiques |
| Sang artistique puis loi avancée | Coulée/impact, changement de cisaillement, dilution | Modèle annoncé, apparence sous plusieurs lumières, stabilité ; lot rhéologique séparé si demandé |

L’ordre actif GPU/budgets → surface/optique → caustiques → flottaison/assets reste celui du 27 septembre. L’encre rejoint le lot panaches AQ25-6 ; les liquides actifs et non miscibles sont une extension à contractualiser. Leurs besoins orientent les interfaces futures sans rejouer R30/R31-a ni retarder artificiellement le jalon aquarium.

Les futures comparaisons se feront à même état physique, caméra, lumière, exposition, résolution et qualité effective. Rapporter séparément coût solveur/reconstruction/optique, mémoire demandée, conformité numérique, stabilité temporelle et réponse au geste. Les p95 isolés restent reportés selon la décision existante ; aucun benchmark nouveau dans cette passe.

## Mises à jour des dépôts déjà suivis

Lecture via l’API GitHub des commits de la branche par défaut le 2 octobre. Les dates ci-dessous sont les dates UTC du committer, et non le champ `updated_at`, les étoiles ou une date de crawl. `pushed_at` est enregistré séparément dans le JSON : une activité du dépôt n’est pas nécessairement un changement du code de sa branche principale.

| Dépôt | Dernier commit vérifié | Résultat de veille |
| --- | --- | --- |
| [jeantimex/fluid](https://github.com/jeantimex/fluid/commit/9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f) | 17 avril 2026, `9daf3ae`, correction device tilt | **SHA identique** à notre référence du 1er septembre. FLIP hybride déjà ajouté en avril ; aucune nouveauté à présenter comme récente |
| [jeantimex/webgpu-water](https://github.com/jeantimex/webgpu-water/commit/59d680ce4d39d62758fb10820dc754adedf622c9) | 21 juin 2026, `59d680c`, dépendances npm | Pas de commit de branche par défaut daté après cette date ; ancien SHA local non consigné dans les audits lus |
| [jeantimex/threejs-water](https://github.com/jeantimex/threejs-water/commit/f35a700a16fe386beac997806ed4471018c93ef7) | 7 septembre 2026, `f35a700`, waveform du torus knot | Mise à jour postérieure à l’audit du 5 septembre : deux fichiers de déplacement/proxy modifiés. Pas une nouveauté de mélange de liquides |
| [matsuoka-601/Splash](https://github.com/matsuoka-601/Splash/commit/3df5d621e6f153d7269037cbd8606bd83796f3fd) | 22 avril 2025, `3df5d62`, fusion main | Référence historique de reconstruction ; aucune nouveauté de la branche principale datée depuis nos audits de septembre |
| [matsuoka-601/Particles4All](https://github.com/matsuoka-601/Particles4All/commit/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0) | 24 août 2026, `58d6fa6`, README | Référence récente déjà incluse dans le bilan du 12 septembre ; pas de commit principal daté ensuite |
| [matsuoka-601/WebGPU-Ocean](https://github.com/matsuoka-601/WebGPU-Ocean/commit/3bd932778650b5e756ba2590969ed618313843ad) | 9 juin 2025, `3bd9327`, README | Pas d’actualisation récente de la branche principale |
| [shuya-tamaru/fluid-simulation-tsl](https://github.com/shuya-tamaru/fluid-simulation-tsl/commit/b43acd6bd698e79e1f5321e56ca9f0d4f9015939) | 6 septembre 2026, `b43acd6` | **SHA identique** au relevé du 13 septembre |
| [ScottieFox/caustic-volume](https://github.com/ScottieFox/caustic-volume/commit/d87351bff19831aa9d11c0679605fad6797b133f) | 26 septembre 2026, `d87351b`, version 2.2.0 | **SHA identique** à l’audit du 27 septembre |
| [InteractiveComputerGraphics/SPlisHSPlasH](https://github.com/InteractiveComputerGraphics/SPlisHSPlasH/commit/f3f677140761db7637b5443beb54f19f1f835ed4) | 1er septembre 2026, `f3f6771`, correctifs | [Release 2.18.1](https://github.com/InteractiveComputerGraphics/SPlisHSPlasH/releases/tag/2.18.1) publiée le même jour ; bibliothèque entretenue, aucune version plus récente dans la collection releases lue |
| [PavelDoGreat/WebGL-Fluid-Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation/commit/a2d292931f19d9b3b9f564e23e6c32729d2121c3) | 12 novembre 2024, `a2d2929`, PR README | Pas de mise à jour récente de la branche principale |
| [SebLague/Fluid-Sim](https://github.com/SebLague/Fluid-Sim/commit/4717b7259718d349b0001c82836f24ce5fec81d7) | 19 octobre 2025, `4717b72`, commentaires | Dernier changement sans nouveau solveur annoncé |
| [dli/fluid](https://github.com/dli/fluid/commit/ac3ee551ee33caaf4c0aa38da21e2be5562fd5ab) | 29 juin 2016, `ac3ee55`, README | Référence PIC/FLIP historique ; activité `pushed_at` distincte, non assimilée à nouveau code |
| [evanw/webgl-water](https://github.com/evanw/webgl-water/commit/73eda8be832b649367b25ea5690c1f0181bb56ad) | 7 janvier 2016, `73eda8b`, lien d’article | Référence historique ; même prudence sur `pushed_at` |
| [matthias-research/pages](https://github.com/matthias-research/pages/commit/568d9a9040a5e44e9b737decc63f7cc4c546b2c5) | 20 juin 2026, `568d9a9`, white cross solver | Ce changement ne concerne pas FLIP. Dernier commit propre au [fichier 18-flip.html](https://github.com/matthias-research/pages/commit/b5239f60d0a3d0b9b57db0db25a85374ccc84aee) : 31 décembre 2022 |
| [rlguy/GridFluidSim3D](https://github.com/rlguy/GridFluidSim3D/commit/5dbd0ca028fc6a7ec8d9e9db56501a814c0f09f1) | 24 octobre 2017, `5dbd0ca`, types mémoire OpenCL | Référence historique FLIP/whitewater, pas un développement récemment actualisé |

Ce contrôle n’est pas un inventaire exhaustif des branches, tags, PR ou forks. Pour les trois SHA anciens enregistrés, l’absence de changement depuis leur audit est directement vérifiée ; pour les autres, la conclusion historique porte sur le HEAD et sa date au relevé. La nouvelle lecture du 2 octobre compare désormais exactement les 19 SHA au JSON initial, sans changement. Les deux JSON conservent la distinction entre comparaison historique et seconde lecture du même jour.

Une [dernière lecture à 20 h 33 UTC](github-verification-final.json) reconfirme les huit premiers dépôts, sans changement, puis rencontre la limite de requêtes de l’API publique pour les onze autres (`HTTP 403`). Ce relevé partiel est conservé avec ses erreurs ; il ne remplace pas le contrôle complet réussi à 20 h 01 UTC. Job Portly `tmp_82907bd1`, code 1. La source officielle LiquiGen a également été relue : son nouveau nœud de meshing est marqué « Released », tandis que couleur/densité et attributs dynamiques restent planifiés ; la prise en charge Mac annoncée pour le 14 octobre n’est pas présentée comme disponible aujourd’hui.

## Candidats supplémentaires pour la veille

| Dépôt | HEAD vérifié au 2 octobre | Usage proposé |
| --- | --- | --- |
| [sakamotoyan/TiSPH_multiphase](https://github.com/sakamotoyan/TiSPH_multiphase/commit/c472c1a8e4e6233aae5864dfa914f258bdb6cdf0) | 21 mars 2024, `c472c1a`, README | Modèle de mélange implicite et cas 2D/3D ; priorité scientifique pour propriétés actives |
| [jeroenwjb/webgpu-fluid-sim](https://github.com/jeroenwjb/webgpu-fluid-sim/commit/b46a72ee3822cae9b4c20ce6da93a9a3a61e372c) | 8 septembre 2026, `b46a72e`, README | Résidu de pression, diagnostics de grille et mesure par passe |
| [LinzhouLi/WebGPU-Fluid-Simulation](https://github.com/LinzhouLi/WebGPU-Fluid-Simulation/commit/32105334f03705cd8d34ed0400be420052f32ece) | 11 août 2026, `3210533`, gitignore | Frontières Volume Maps dans une base PBF proche de la nôtre |
| [rlguy/Blender-FLIP-Fluids](https://github.com/rlguy/Blender-FLIP-Fluids/commit/70a0e954018fe39e1f9c3631264989569752bb7a) | 24 août 2026, `70a0e95`, lien Discord | Références de densité/viscosité variables et attributs ; distinguer dépôt moteur et mises à jour du wiki |

L’article SSFR multiphase de 2024 reste une piste déjà consignée dans l’[état de l’art du 30 septembre](../2026-09-30-water-audit/etat-art.md). L’ouverture du texte éditeur est refusée aujourd’hui ; aucune nouvelle validation de son coût, de son code ou de ses résultats n’est ajoutée. Les travaux récents retenus ici concernent surtout les interfaces et les modèles de mélange ; aucun successeur universel au renderer actuel n’est établi par cette sélection.

## Périmètre de cette livraison

La passe de veille initiale était documentaire uniquement. Les travaux autorisés ensuite, leurs corrections et leurs campagnes sont suivis dans les dossiers R31-b et encre cités en tête ; ils ne constituent pas un benchmark des applications externes.

Au début de la veille, `portly status` échouait dans la sandbox avec `kLSNoExecutableErr`. L'accès autorisé hors sandbox a ensuite rétabli le contrôle Portly et le serveur du projet :4186. Les exécutions ultérieures restent toutes supervisées par Portly ; l'échec initial ne décrit plus son état courant.
