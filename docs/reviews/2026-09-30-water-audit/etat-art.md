# État de l’art ciblé — surface, optique et whitewater

Recherche documentaire du **30 septembre 2026**. Sources primaires : articles des auteurs/éditeurs, dépôts des projets et documentation officielle. Sélection ciblée, sans prétention d’exhaustivité mondiale. Aucun navigateur local, démo GPU, build, test ou benchmark lancé. Les coûts sont qualitatifs ; aucun résultat publié sur une autre machine n’est extrapolé à Water2D.

## Conclusion pour le projet

Le socle déclaré dans [README.md](../../../README.md) est déjà pertinent : anisotropie Yu–Turk, narrow-range, curvature flow, Fresnel/Beer/Snell et whitewater secondaire. La priorité est de rendre leurs **interfaces géométriques et optiques cohérentes**, particulièrement aux coins, derrière les vitres et quand la caméra traverse la surface. Accumuler de nouveaux filtres ne résout pas une classification air/eau incorrecte, un chemin optique incomplet ou un double rendu hybride.

Les références de piscine à heightfield montrent une excellente composition de l’eau, du fond et de la lumière, mais ne représentent pas à elles seules les jets, nappes repliées, gouttes ou poches d’air d’un fluide volumique. Les systèmes commerciaux n’abolissent pas ce compromis : la documentation actuelle de Unity HDRP exclut explicitement la vue latérale d’aquarium. Cela justifie une comparaison par capacités et scènes, sans classement global de « réalisme ».

Cette recommandation conserve PBF et l’ordre de la [roadmap](../../archive/ROADMAP-2026-10-03.md) : socle GPU/budgets, surface/optique, caustiques, puis extensions. Elle ne relivre pas les acquis AQ25-7 ni RG26-1a et ne choisit aucun nouveau solveur par défaut.

## Quinze dossiers de référence

### 1. van der Laan, Green, Sainz — SSFR et curvature flow, 2009

[Article repris dans la thèse de l’auteur](https://research.rug.nl/files/14497408/05c5.pdf), complété par [Simon Green, GDC 2010, NVIDIA](https://developer.download.nvidia.com/presentations/2010/gdc/Direct3D_Effects.pdf).

**Méthode :** rasteriser les particules en profondeur, lisser, reconstruire les normales puis ombrer avec une estimation d’épaisseur. **Bénéfice :** surface continue sans extraction de maillage. **Coût :** passes écran et surdessin des splats d’épaisseur. **Transfert :** inspecter séparément profondeur brute, filtrée, normales et épaisseur avant de modifier l’apparence. **Limite :** la surface reconstruite est la plus proche de la caméra ; l’épaisseur ne restitue pas toutes les interfaces masquées. Un SSFR monocouche ne fournit donc pas automatiquement les trajets air–verre–eau–verre–air d’un aquarium.

### 2. Jihun Yu et Greg Turk — reconstruction anisotrope, SCA 2010 / TOG 2013

[Version auteur SCA 2010](https://faculty.cc.gatech.edu/~turk/my_papers/sph_surfaces.pdf), [bibliographie de Greg Turk confirmant l’extension TOG 2013](https://faculty.cc.gatech.edu/~turk/pubs.html.old06).

**Méthode :** PCA du voisinage, noyaux ellipsoïdaux et lissage des centres de reconstruction. **Bénéfice :** mieux représenter nappes minces et distributions locales que des sphères uniformes. **Coût :** voisinage, covariance et données anisotropes par particule. **Transfert :** conserver le calcul de reconstruction distinct des positions physiques ; les auteurs ne réinjectent pas les centres lissés dans la simulation. **Limite :** ce modèle ne suffit pas à garantir un raccord exact au solide. Étirement excessif, voisinage rare et changement brutal d’orientation restent des cas à vérifier dans notre implémentation ; ce sont des risques d’intégration, pas des défauts mesurés ici.

### 3. Nghia Truong et Cem Yuksel — narrow-range, 2018

[Page des auteurs](https://ttnghia.github.io/posts/narrow-range-filter/), [article](https://www.cemyuksel.com/research/papers/narrowrangefilter.pdf).

**Méthode :** filtrer les profondeurs dans une plage étroite et traiter spécialement les valeurs qui dépassent cette plage. **Bénéfice :** lisser en conservant mieux les limites et discontinuités que les filtres comparés dans l’article. **Coût :** échantillonnage écran dépendant du rayon et du nombre de passes. **Transfert :** vérifier unités, rayon projeté, pixels invalides et guidage de la remontée en résolution avant d’ajouter du lissage. **Limite :** cette reconstruction reste dépendante de la vue ; elle ne prouve ni l’épaisseur volumique ni la fidélité aux parois. Water2D l’emploie déjà : c’est une référence de conformité et de diagnostic, pas une nouveauté à annoncer.

### 4. Felipe Oliveira et Afonso Paiva — narrow-band SSFR, 2022

[Article des auteurs](https://sites.icmc.usp.br/apneto/pub/nbssf-cgf22.pdf), [publication](https://onlinelibrary.wiley.com/doi/full/10.1111/cgf.14510).

**Méthode :** sélectionner plusieurs couches de particules proches de la surface avec le voisinage de cellules, puis préserver la couverture et la contribution volumique. **Bénéfice :** éviter de traiter indistinctement tout l’intérieur. **Coût :** classification et entretien de la bande. **Transfert :** référence utile au LOD surface/parois/intérieur existant, avec validation indépendante de la silhouette et de l’absorption. **Limite essentielle :** supprimer simplement les particules internes produit des trous, perd des détails et retire du volume apparent. « Narrow-band » sélectionne une région de particules ; « narrow-range » filtre la profondeur. Les deux techniques ne sont pas interchangeables.

### 5. Pharr, Jakob, Humphreys — PBRT, 4e édition, 2023

[Réflexion, transmission, Snell et Fresnel](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission), [diélectriques et double interface](https://www.pbr-book.org/4ed/Reflection_Models/Dielectric_BSDF).

**Méthode :** identifier les indices de chaque côté, orienter l’interface, appliquer Snell puis Fresnel ; la réflexion interne totale supprime la transmission. **Bénéfice :** référence analytique pour les vues air/eau et les angles critiques. **Coût :** faible pour une interface, croissant avec les intersections et rebonds. **Transfert :** contrat commun pour normales, indices, orientation et état du milieu. **Limite :** une bonne formule de Fresnel ne corrige pas un rayon qui interroge la mauvaise géométrie. L’approximation d’une vitre mince a également une signification différente d’une vitre d’épaisseur finie ; choisir et documenter le modèle.

### 6. Ihmsen, Nadir Akinci, Gizem Akinci, Teschner — spray, foam, bubbles, 2012

[Article des auteurs](https://cg.informatik.uni-freiburg.de/publications/2012_CGI_sprayFoamBubbles.pdf).

**Méthode :** particules diffuses générées, transportées et dissipées par règles motivées physiquement, classées en projections, écume et bulles. **Bénéfice :** ajouter des détails secondaires à un fluide moins résolu. **Coût :** émission, classification, advection, capacité et surdessin. **Transfert :** conserver trois comportements et apparences distincts, une durée de vie et des sources liées au mouvement de l’eau. **Limite :** les forces entre particules diffuses et leur retour sur l’eau sont négligés. Ce modèle convient à un effet secondaire ; il ne simule pas une grande poche d’air couplée ni une mousse dense structurée. C’est déjà la filiation annoncée du whitewater Water2D.

### 7. Whitewater de production — Wretborn/Flynn/Stomakhin 2022 ; Wretborn/Stomakhin/Batty 2025

[Guided Bubbles and Wet Foam, 2022](https://joel.wbn.se/files/Publication-Guided_Bubbles_And_Wet_Foam/Guided_Bubbles_And_Wet_Foam.pdf), [A Unified Multi-scale Method for Simulating Immersed Bubbles, 2025](https://cs.uwaterloo.ca/~c2batty/papers/Wretborn2025/ImmersedBubbles.pdf).

**Méthode :** en 2022, bulles couplées à une re-simulation volumique locale guidée par l’eau pré-calculée ; en 2025, transition continue entre bulles sous-maille et régions aérées résolues sur grille. **Bénéfice :** mouvements collectifs et changement d’échelle plus crédibles que des sprites indépendants. **Coût :** nouveau couplage, grille et résolution physique. **Transfert :** distinguer effets secondaires et véritables volumes d’air ; préparer des interfaces de données plutôt qu’importer le solveur. **Limite :** ce sont d’abord des travaux de simulation. Les auteurs de 2022 indiquent avoir rendu des sphères simples et identifient encore le rendu volumique comme une piste ; ne pas les présenter comme un shader réaliste prêt à porter.

### 8. Optique récente de l’eau et de la mousse — 2023–2025

[Droske, Hanika, Vorba, Weidlich, Sabbadin, The Path of Water, cours SIGGRAPH 2023](https://jo.dreggn.org/home/2023_path_of_water.pdf) traite des représentations et du transport lumineux, dont les couches fines ou volumiques de mousse. [R. Li, X. Liu, R. Wang, P. Shen, L. Liu, B. Wang, BPSDF, EGSR 2025](https://wangningbei.github.io/2025/BPSDF_files/paper_bpsdf_compressed.pdf) modélise explicitement les bords de Plateau et agrège leur diffusion par un modèle neuronal intégré au path tracing.

**Bénéfice :** comprendre pourquoi une tache blanche uniforme ne couvre pas toute l’apparence d’une mousse. **Coût :** géométrie, transport multiple et représentation apprise dans BPSDF. **Transfert :** références d’apparence, distinction couche/couverture/épaisseur et éclairage de la mousse. **Non transférable directement :** ni modèle neuronal ni path tracer de production dans le pipeline interactif actuel. BPSDF étudie le rendu, pas la dynamique ; son efficacité relative au path tracing de référence ne prouve pas un coût temps réel WebGPU. Les bulles de mousse à l’air et les bulles immergées inversent les milieux : elles ne partagent pas un simple matériau « blanc ».

### 9. Evan Wallace — WebGL Water, démo historique consultée en 2026

[Démo et capacités publiées par l’auteur](https://www.madebyevan.com/webgl-water/).

**Méthode :** simulation heightfield, réflexions/réfractions par rayons, ombrage et caustiques dans un bassin simple. **Bénéfice :** référence compacte pour cohérence eau–fond–objet–lumière. **Coût :** grille 2D et intersections adaptées à une scène restreinte. **Transfert :** scène témoin de piscine, cohérence des rides, lumière et caustiques. **Limite :** surface décrite par une hauteur, géométrie de démonstration ; ne constitue pas une solution aux jets, surplombs ou corps arbitraires. La date d’origine n’est pas explicitée dans la page consultée ; ne pas la confondre avec sa date d’indexation.

### 10. David Li — Fluid Particles, dépôt consulté en 2026

[Dépôt et description de l’auteur](https://github.com/dli/fluid/blob/master/README.md).

**Méthode :** PIC/FLIP sur GPU en WebGL ; rendu de particules avec volumes d’occlusion ambiante sphériques. **Bénéfice :** lisibilité du mouvement et sensation de profondeur des particules. **Coût :** grille de simulation et rendu de particules. **Transfert :** inspiration pour un mode de diagnostic lisible et les interactions. **Limite :** ce dépôt n’annonce pas une surface d’eau continue avec transport diélectrique complet. Ne pas comparer sa population ou sa fluidité affichée à un aquarium SSFR comme s’il s’agissait du même travail. Pas de date de lancement déduite d’un souvenir ou de l’indexation.

### 11. matsuoka-601 — Splash, 2025 ; Simone Andreotti — Water simulation, relevé 2026

[Splash, code et explications](https://github.com/matsuoka-601/Splash) associe MLS-MPM WebGPU et SSFR narrow-range ; son mode particules propose des ombres obtenues à partir d’une grille de densité. L’auteur précise ne pas avoir sérieusement chronométré le surcoût du filtre. **Transfert :** organisation des passes et comparaison des filtres ; **limite :** aucun chiffre de population/FPS n’est une preuve comparative pour PBF.

Pour [Simone](https://lab.simone-dev.com/water-simulation), la consultation web textuelle a échoué aujourd’hui ; les preuves restent les [relevés locaux datés des 25–26 septembre](../../references/2026-09-25-simone-water/README.md). **Bénéfice :** direction visuelle jets/matériau et séparation surface foam/subsurface bubbles. **Coût :** non quantifié. **Transfert :** scènes et contrôles RG26 déjà spécifiés. **Limite :** ne pas transformer un réglage de velocity stretch ou une capture en preuve de continuité physique ; ne pas rejouer les missions closes. Aucune filiation de code entre Simone et Splash n’est affirmée.

### 12. ScottieFox — Caustic Volume, 2026

[Dépôt](https://github.com/ScottieFox/caustic-volume), [audit local à révision figée](../../references/2026-09-27-caustic-volume/README.md).

**Méthode :** surface de hauteur, photons projetés et, dans le sandbox, champ volumique de caustiques utilisé par les faisceaux. **Bénéfice :** éclairage de fond et volume visuellement reliés aux vagues. **Coût :** photons, couches, parcours optiques et pas volumétriques ; la résolution écran ne suffit pas à le borner. **Transfert :** spot unique, visibilité des objets, source de surface déclarée et budget partagé avant extension. **Limite :** GLSL/WebGL et heightfield ne se portent pas littéralement au PBF/SSFR ; réutiliser l’audit du 27 septembre plutôt que refaire une importation. La référence locale demeure le commit `d87351bff19831aa9d11c0679605fad6797b133f`, pas le HEAD actuel.

### 13. Epic Games — Unreal Single Layer Water et Niagara Fluids

[Single Layer Water, documentation officielle](https://dev.epicgames.com/documentation/unreal-engine/single-layer-water-shading-model?application_version=4.27), [Niagara Fluids, documentation actuelle consultée](https://dev.epicgames.com/documentation/unreal-engine/niagara-fluids-reference-in-unreal-engine).

**Méthode :** SLW compose un milieu homogène, absorption/diffusion, réflexion/réfraction avec une seule couche de profondeur ; Niagara fournit des modèles 2D, 3D et shallow water. **Bénéfice :** séparer matériau de surface, milieu et effets. **Coût :** Epic distingue explicitement les simulations 3D plus exigeantes en GPU/mémoire des modèles 2D et cite le précalcul comme option. **Transfert :** découpage de la composition et paliers de qualité. **Limite :** SLW n’est pas une garantie de multiples interfaces imbriquées d’aquarium ; Niagara n’est pas un solveur unique directement comparable au PBF. La source détaillée SLW est versionnée 4.27 : les capacités de versions ultérieures ne sont pas inférées de cette page.

### 14. Krystian Komisarek / Imaginary Blend — Fluid Flux

[Documentation 3.0.4 du 10 janvier 2025](https://imaginaryblend.com/2025/01/10/fluid-flux-documentation/), [notes 2.0 du 25 mai 2023](https://imaginaryblend.com/2023/05/25/fluid-flux-2-0-release-notes/).

**Méthode :** simulation shallow water 2D, surfaces et outils de composition ; les enrichissements incluent des volumes SDF pour certains cas. **Bénéfice :** scènes lisibles de rivière, plage et immersion. **Coût :** résolution de domaine, captures du fond et mémoire SDF. **Transfert :** composition de scène et outils de visibilité. **Limite :** l’auteur décrit explicitement l’incapacité du shallow water à capturer une déferlante retournée et son recours à des profils de vagues animés. Un tunnel masqué ou un effet de section ne transforme pas le solveur en fluide volumique général. Version de documentation citée, sans prétendre qu’elle est la dernière édition du produit.

### 15. Unity — HDRP Water, documentation 17.6

[Capacités et limitations officielles](https://docs.unity.cn/Packages/com.unity.render-pipelines.high-definition%4017.6/manual/water-capabilities-of-the-water-system.html), [limitations des caustiques, version 17.0](https://docs.unity.cn/Packages/com.unity.render-pipelines.high-definition%4017.0/manual/WaterSystem-caustics.html).

**Méthode :** types Pool/River/Ocean, bandes de vagues, matériau, caustiques, mousse et vue sous l’eau. **Bénéfice :** référence de réglages et d’intégration visuelle. **Coût :** simulation de surface, éclairage et effets ; aucun budget chiffré transféré. **Transfert :** dissocier absorption, diffusion, surface, courant et mousse. **Limites documentées en 17.6 :** vues de côté comme dans un aquarium, déferlantes et corps d’eau sphériques/verticaux non pris en charge ; mousse et caustiques monochromes. La documentation 17.0 distingue aussi les limitations des caustiques sur les transparents. HDRP sert donc de référence partielle, sans être un équivalent fonctionnel du bassin Water2D.

## Vérification des travaux récents 2023–2026

La recherche a inclus explicitement « fluid rendering », « screen space fluid rendering », foam/bubbles/scattering et les années 2023, 2024, 2025, 2026. Les dates éditoriales inscrites dans les articles priment sur les dates de crawl, parfois trompeuses.

| Travail vérifié | Résultat et portée réelle | Décision pour Water2D |
| --- | --- | --- |
| Droske et al., 2023, dossier 8 | Cours technique de transport lumineux dans l’eau ; rendu et apparence, pas nouveau solveur temps réel | Référence optique et couches de mousse |
| Zhang, Xu, Xu, Hou, Wang, Guo, Obaidat, Ban, **Real-time screen space rendering method for particle-based multiphase fluid simulation**, novembre 2024 — [éditeur, DOI 10.1016/j.simpat.2024.103008](https://www.sciencedirect.com/science/article/pii/S1569190X24001229) | Rendu SSFR multiphase par textures de fractions de phase. Résumé/notice examinés ; article intégral non obtenu dans cette passe | Piste ultérieure pour mélanges/panaches ; ne corrige pas par elle-même les coins ni la vue sous l’eau ; coûts de textures additionnelles à étudier |
| Wretborn, Stomakhin, Batty, avril 2025, dossier 7 | Avancée de simulation multiphase et bulles multi-échelles | Ne pas compter comme amélioration directe du shader SSFR |
| Li et al., EGSR 2025, dossier 8 | Vrai travail de rendu de mousse ; représentation BPSDF et Monte Carlo | Référence de fidélité, pas preuve de temps réel |
| Muhammad Waseem et Min Hong, **Real-Time Two-Way Fluid–Rigid Body Interaction via SDF Coupling with GPU-Accelerated SPH and Volumetric Rendering**, 26 mai 2026 — [éditeur, DOI 10.3390/math14111845](https://www.mdpi.com/2227-7390/14/11/1845) | La notice et le texte indexé décrivent texture de densité 3D, rendu volumique, SDF et secondaires ; ouverture directe ensuite limitée par HTTP 429 | Piste de comparaison architecturale seulement. Grille 3D et parcours volumiques ont un coût distinct du SSFR ; validation complète et code restent à examiner |

Ces trouvailles ne démontrent pas qu’un successeur universel au narrow-range serait devenu standard en 2026. Aucun gain de l’article 2024 ou 2026 n’est repris comme objectif chiffré pour ce projet. La sélection ne permet pas non plus d’affirmer qu’aucun autre travail récent pertinent n’existe.

## Proposition de contrats pour le refactor du rendu

Les propositions suivantes sont des **déductions d’architecture pour Water2D**, non des fonctionnalités livrées ou des obligations imposées par les articles.

1. **Source de surface.** Chaque renderer expose position, normale orientée, couverture valide, origine de la surface et convention d’espace. Le heightfield ne publie que son domaine représentable ; le SSFR déclare ses limites de visibilité. Dans l’hybride, une région possède un propriétaire et une transition définie : pas de mélange de deux profondeurs indépendantes à l’aveugle.
2. **Volume et contact.** Distinguer la couverture à l’écran, l’épaisseur estimée et l’appartenance au milieu. Spécifier le raccord aux parois/fond et le traitement des coins ; ne pas convertir une dilatation artistique en masse physique. L’intérieur contribue à l’absorption même lorsqu’il ne produit pas de surface visible. Un réglage d’adhérence visuelle ne remplace pas le contrat du solide.
3. **Optique commune.** Même ordre des milieux, unités d’épaisseur, IOR, orientation des normales et politique TIR pour surface, verre, réflexion, réfraction et immersion. Déclarer le budget de rebonds et le repli si l’intersection hors écran manque. Atténuer le trajet effectivement parcouru dans l’eau ; éviter d’appliquer deux fois la même extinction au passage caméra sous l’eau.
4. **Éclairage.** Même source de surface pour le rendu et les rayons caustiques d’un renderer donné. Définir visibilité avant/après réfraction, réception sur fond/objets, exclusion des solides et normalisation de l’énergie avant effets volumétriques. Les faisceaux peuvent consommer une représentation réduite de cet éclairement ; ils ne doivent pas inventer un second champ lumineux sans lien avec la scène.
5. **Whitewater.** Émission et transport consomment mouvement/contact, puis publient type, position, rayon, âge, couverture et appartenance eau/air. La mousse de surface, les bulles immergées et le spray utilisent des règles de profondeur et d’éclairage distinctes. Une texture advectée peut représenter la mousse subpixel ; les particules portent les détails proches. Ce mélange est une piste à prototyper, sans promesse de coût avant mesure.
6. **Composition et durée de vie.** Définir explicitement ordre des opaques/verre/eau/secondaires, espaces couleur linéaires, alpha et invalidation des historiques. Toute nouvelle ressource passe par les transactions AQ25 existantes, avec coût fixe/écran/volume déclaré et pic de transition. Le contrôle de qualité modifie uniquement le rendu selon le contrat existant, jamais la masse ni le solveur pour embellir un comparatif.

## Cas discriminants avant de choisir une technique

| Cas commun à tous les candidats | Ce qu’il permet de départager |
| --- | --- |
| Eau au repos, quatre coins, vue frontale puis rasante | Couverture, raccord paroi/eau, normales, artefacts qui changent avec la caméra |
| Mire et objet derrière une vitre, vues air puis eau | Ordre verre/eau, longueur optique, absorption, TIR et repli des rayons |
| Caméra traversant lentement la ligne d’eau | Classification du milieu, continuité d’exposition, doubles extinctions, historique temporel |
| Impact local et jet devant un obstacle | Conservation de silhouette/nappes/gouttes, absence de fusion à travers le solide ; limite du heightfield |
| Mousse au soleil, à l’ombre et sous la surface | Éclairage et occultation des secondaires, distinction bulles/foam/spray |
| Lampe mobile et objet qui coupe son trajet | Cohérence de la caustique, de l’ombre et du faisceau ; budget par lumière |
| Même état gelé, résolution native puis réduite | Erreur de reconstruction/upsampling isolée de l’évolution physique |

Comparer à état physique, caméra, éclairage et exposition identiques. Rapporter séparément conformité optique, qualité visuelle, stabilité temporelle et coût matériel. Les campagnes CPU et GPU restent séquentielles et exclusivement sous Portly ; elles n’ont pas été exécutées pour ce document.
