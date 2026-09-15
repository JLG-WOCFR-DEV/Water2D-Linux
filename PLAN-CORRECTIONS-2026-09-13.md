# Corrections eau, lumière et ergonomie — IA / effort

Demande du 13 septembre 2026, poursuite autorisée par « ok, vas-y ». Point de départ : [audit illustré](docs/reviews/2026-09-13-water-ux-audit/README.md), code `a99d9d3` avant la passe d’icônes. **U0, L1, L2 et L3 sont implémentés ; W0 livre une reproduction GPU et son diagnostic. W1 corrige localement la physique des contacts et le contour ; son acceptation intégrée reste en Q1. I1 livre la barre de diagnostics, Eau/Particules et le Splash physique** ([preuves et limites](docs/reviews/2026-09-13-i1/README.md)). Le piston est aussi implémenté et vérifié sur GPU ([rapport](docs/reviews/2026-09-13-i1/piston.md)). La poussée directe est corrigée et vérifiée sur banc GPU et dans l’interface ([rapport](docs/reviews/2026-09-13-i1/stir.md)). **L4 livre le placement, la prévisualisation, la hauteur et l’extinction des lampes** ([preuves](docs/reviews/2026-09-13-l4/README.md)). **L5 livre une nuit réellement sombre, lampes locales lisibles** ([preuves](docs/reviews/2026-09-13-l5/README.md)). **U1 clarifie les parcours localement** ([preuves](docs/reviews/2026-09-13-u1/README.md)) ; l’acceptation humaine 4/5 reste ouverte. **Q1, acceptation intégrée Apple, est livrée localement** ([preuves](docs/reviews/2026-09-13-q1/README.md)). **O1 livre les caustiques du bac** ([preuves](docs/reviews/2026-09-15-lundin-optics/README.md)). **O2 livre le speculaire solaire de nappe** ([preuves](docs/reviews/2026-09-15-lundin-optics/o2.md)) ; C8, G14, bibliothèque/capture et le test 4/5 restent ouverts. Suite visuelle bornée restante (cadrage nage) : [PLAN-LUNDIN-OPTICS-2026-09-15.md](PLAN-LUNDIN-OPTICS-2026-09-15.md) — pas un océan FFT, pas C8. La [référence TSL](docs/reviews/2026-09-13-water-ux-audit/reference-tsl.md) fait partie du résultat demandé. Ce plan ne déclare pas tous les défauts physiques ou lumineux résolus.

## Choix de l’IA et estimation

**Terra / medium pour l’interface et l’intégration ; Sol / high pour les diagnostics physiques, le scheduler et les shaders ; Astra / high seulement si le diagnostic reste bloqué après deux hypothèses testées.** `xhigh` est réservé à un arbitrage de représentation multicausal documenté. Revenir à Terra dès que le contrat du correctif est fixé. Pas de changement automatique de modèle, de sous-agent ou de réglage global.

Ces affectations sont un jugement d’ingénierie pour ce dépôt, pas un classement mesuré sur Water2D. Les fiches officielles consultées le 13 septembre présentent [GPT-5.6 Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra) comme le compromis capacité/coût, [GPT-5.6 Sol](https://developers.openai.com/api/docs/models/gpt-5.6-sol) pour le travail complexe et [GPT-6 Astra](https://developers.openai.com/api/docs/models/gpt-6-astra) pour les tâches les plus difficiles. Tous exposent les efforts utilisés ici. La politique détaillée reste [AI-WORKFLOW.md](AI-WORKFLOW.md).

La charge ci-dessous est une **fourchette de jours d’ingénierie concentrés**, correctif et vérification locale compris. Ce n’est ni une durée d’exécution d’agent, ni un budget de tokens, ni une promesse de délai. Confiance moyenne sur UI/lampes, faible sur eau/contacts. Réestimer W1 après W0 et L3 après son prototype ; ne pas additionner ces fourchettes en engagement ferme.

## Ordre de livraison

| Ordre / lot | Priorité, état | Livrable borné | Modèle / effort recommandé | Charge indicative | Dépendance |
| --- | --- | --- | --- | --- | --- |
| **U0 — Menus par icônes** | P1, **livré localement** ([preuves](docs/reviews/2026-09-13-water-ux-audit/icons/README.md)) | Commandes compactes, palette d’objets, bibliothèque et réinitialisations ; aide au survol et au focus ; noms accessibles et états conservés | **Terra / medium** | 0 j restant dans ce périmètre | — |
| **L1 — Rendu pendant la pause** | P0, **livré localement** ([preuves et limites](docs/reviews/2026-09-13-l1/README.md)) | Invalidation indépendante de la caméra ; révision conservée pendant une frame GPU ; actualisation sans tick physique | **Sol / high** diagnostic ; **Terra / high** patch | 0 j dans ce périmètre | U0 |
| **L2 — Capacités d’éclairage explicites** | P0, **livré localement** ([preuves](docs/reviews/2026-09-13-l2/README.md)) | Palette, inspecteur et rendu indiquent l’indisponibilité ; retour Hybride accessible ; lampes importées/enregistrées conservées | **Terra / medium** | 0 j dans ce périmètre ; éclairage réel heightfield en L3 | L1 |
| **W0 — Isoler l’eau autour des objets 2D** | P0, **diagnostic livré** ([preuves](docs/reviews/2026-09-13-w0/README.md)) | Retrait reproductible, neuf cas et quatre étapes figées ; contribution physique de la traction de densité et amplification par le rayon de reconstruction | **Sol / high** | 0 j dans le diagnostic livré ; cas résiduels en W1 | L2 |
| **W1 — Corriger la cause eau/contact** | P0, **correctif borné livré localement ; rejeu Q1 Apple** ([preuves](docs/reviews/2026-09-13-w1/README.md), [Q1](docs/reviews/2026-09-13-q1/README.md)) | Pression unilatérale, glissement et contact circulaire CPU/GPU ; 900 particules conservées dans onze cas contenus ; drainage vérifié ; rayon du contour calibré à 18 ; rejeu progressif final contenu et ouvert validé | **Sol / high** ; **Astra / high** si escalade justifiée | 0 j dans le correctif borné | W0 |
| **I1 — Debug et interactions comme la référence TSL** | P1, **commandes livrées localement ; rejeu Q1 Apple** ([preuves](docs/reviews/2026-09-13-i1/README.md), [Q1](docs/reviews/2026-09-13-q1/README.md)) | Eau/Particules et quatre diagnostics accessibles ; Splash physique livré ; paroi droite mobile sans respawn ; rayon/force de poussée et annulations corrigées | **Terra / medium** UI ; **Sol / high** impulsions et validation physique | 0 j restant dans l’implémentation bornée ; tactile réel et autres GPU ouverts | U0, L1 |
| **L3 — Lampes du moteur heightfield** | P1, **livré localement** ([preuves](docs/reviews/2026-09-13-l3/README.md)) | Éclairage diffus et spéculaire, spots/atténuation partagés, extinction, contrôles disponibles et changements de moteur en pause vérifiés | **Sol / high** conception ; **Terra / high** intégration | 0 j dans le périmètre livré | L1, L2 |
| **L4 — Placement et extinction des lampes** | P1, **livré localement** ([preuves](docs/reviews/2026-09-13-l4/README.md)) | Placement prévisible près du point visé, taille de représentation stable, intensité nulle sans émission artificielle | **Sol / high** diagnostic ; **Terra / medium** UI | 0 j dans ce périmètre ; nage UI ouverte | L3 |
| **L5 — Une ambiance nocturne cohérente** | P1, **livré localement** ([preuves](docs/reviews/2026-09-13-l5/README.md)) | Ciel/sol IBL et ambiances heightfield/sol suivent midi/nuit ; midi inchangé ; lampe 0/1/3 lisible sans saturation | **Sol / high** | 0 j dans ce périmètre ; parité caustiques → O1 | L3, L4 |
| **U1 — Clarifier les parcours** | P1, **livré localement ; acceptation humaine OPEN** ([preuves](docs/reviews/2026-09-13-u1/README.md)) | Choix des trois expériences, séparation scène/rendu/simulation/audio, inspecteur contextuel et retour visible des actions | **Terra / medium** ; **Sol / high** pour la revue des parcours si besoin | 0 j dans ce périmètre ; test 4/5 ouvert | U0, L2 ; L5 pour les textes d’éclairage |
| **Q1 — Acceptation intégrée** | Obligatoire, **livré localement Apple** ([preuves](docs/reviews/2026-09-13-q1/README.md)) | Rejouer les cas eau/contacts/lumière, debug/splash/poussée et les parcours 2D/PBF/flex, captures rattachées au build U1 ; C8/G14/4/5/bibliothèque-capture restent ouverts | **Terra / medium** runner ; **Sol / high** revue numérique | 0 j dans ce périmètre Apple | W1, I1, L3–L5, U1 |
| **O1 — Caustiques du bac** | P0, **livré localement** ([preuves](docs/reviews/2026-09-15-lundin-optics/README.md)) | Parité L5 : facteur d’aire × lumière, fade soleil, slider 0 = identité, SSFR sans laplacien autonome | **Sol / high** | 0 j dans ce périmètre | L5, R5a, R8a |
| **O2 — Speculaire solaire de nappe** | P1, **livré localement** ([preuves](docs/reviews/2026-09-15-lundin-optics/o2.md)) | GGX solaire sur l’eau (pas les meshes), chemin lisible à Nuit 12° | **Sol / high** | 0 j dans ce périmètre ; suite → O3 | O1, L5 |
| **O3 — Cadrage nage / fenêtre** | P1, après O1 | Look nage immergé vers Snell + fond ; pas de nouveau kernel | **Terra / medium** | 0,3–0,5 j | R5a, O1, L4 |

Reprise confiée à Cursor/Grok à la demande de Jérôme : [handoff détaillé](HANDOFF-CURSOR-GROK-2026-09-13.md). Codex est arrêté au jalon L3. **L4, L5, U1, Q1, O1 et O2 sont livrés localement** (Q1 = rejeu Apple ; O1 = caustiques bac ; O2 = speculaire nappe). L’acceptation humaine U1 (4/5) reste ouverte. Le tactile matériel, les autres GPU et les portes C8 restent suivis séparément. Après O2, le prochain lot **visuel** borné est **O3** du [plan optique Lundin](PLAN-LUNDIN-OPTICS-2026-09-15.md), distinct de C8.

## Contrats et preuves attendues

### U0 — Icônes, sans perdre le nom des actions

Utiliser Lucide déjà présent. Remplacer les textes des actions courantes dans la barre, la palette Ajouter, les commandes d’objets, la bibliothèque et les resets. Conserver les textes des expériences, des paramètres, des scènes et des deux exports d’image dont la différence doit rester immédiatement compréhensible. Garder les raccourcis et les éléments HTML natifs ; chaque icône a un nom accessible, une infobulle au survol/focus et un état sélectionné/désactivé lisible. Pause/Reprendre et Son changent de pictogramme avec leur état.

Sortie : lint, build et tests existants verts ; inspection à 1280×720 et 360×800, contrôle du minimum 320 px ; absence de débordement ; palette utilisable au clavier, focus restitué à la fermeture des dialogues ; icônes conservées après pause, reprise et changement de mode. Archiver les preuves dans `docs/reviews/2026-09-13-water-ux-audit/icons/`. Réduction de hauteur mesurée sur le même viewport, sans prétendre prouver l’utilisabilité par la seule densité.

### L1–L2 — Rendre les commandes honnêtes immédiatement

Cause L1 confirmée : la boucle 3D autorise actuellement les frames de pause pour la caméra, mais une modification de lampe ne déclenche pas cette invalidation. Dans la zone mesurée, les captures intensité 0 et 3 en pause sont identiques, puis changent en reprise. Introduire une invalidation de rendu explicite pour lampe, ambiance, matériau, exposition, viewport et opérations de scène, avec une règle claire de consommation après frame réussie. Vérifier les opérations asynchrones pour éviter une invalidation perdue pendant un frame GPU.

Acceptation L1 : modifier successivement intensité 0/1/3, couleur, position et ambiance en pause dans chaque moteur ; l’image se met à jour sans avancer l’horloge, les particules ou les objets. La caméra continue de fonctionner. Une rafale d’entrées et un changement pendant un frame GPU ne perdent pas la dernière valeur. Retour au repos sans boucle de rendu permanente.

Cause L2 confirmée : `HeightfieldRenderer3D.setLights()` est vide. Définir une matrice explicite des capacités SSFR/hybride/heightfield, utilisée par l’inspecteur et la palette. Tant que L3 n’est pas accepté, expliquer l’incompatibilité et proposer un moteur compatible, sans détruire les lampes enregistrées. Vérifier changement de moteur, import et bibliothèque. La simple présence d’une lampe dans une scène n’est pas une preuve d’éclairage.

### W0–W1 — Eau et objets émergés

**Mise à jour W0 :** les six cas statiques ne reproduisent pas le défaut ; le retrait d’une balle immergée le reproduit après 2 s, avec 18 particules retenues et 2 224 pixels liquides dans la couronne. Le retrait double donne 32 particules et 4 383 pixels. Sans friction, sans cohésion explicite ou sans poussée du nuage solide, le défaut persiste. La pression non attractive supprime le bourrelet simple mais ne suffit pas sur deux corps et introduit des pertes de particules dans certains placements. Voir le rapport W0. W1 porte donc d’abord sur le solveur et les contacts ; aucun changement de seuil visuel ne peut être déclaré correction physique. Les paragraphes suivants conservent le contrat initial et ses exigences.

La capture montre un bourrelet qui enveloppe deux balles au-dessus de la surface générale. **La cause numérique n’est pas encore démontrée.** Candidats à départager : noyau des splats, flou/seuil de reconstruction, particules au contact, proxy circulaire, flottabilité. Aucun correctif ne doit simplement plafonner l’eau au niveau initial : vagues et volume déplacé font légitimement monter la surface.

Construire six scènes : bac au repos sans objet ; balle entièrement sèche ; balle à moitié immergée ; balle immergée ; deux balles proches ; canard dont la silhouette diffère du proxy. Robinet et agitation coupés, état initial et caméra figés. Capturer les quatre étages du rendu pour exactement les mêmes positions de particules, puis une séquence de contact et de retrait de l’objet. Faire varier séparément rayon, filtre et seuil. Mesurer niveau loin de l’objet, aire reconstruite, pénétration et bilan de volume ; figer les tolérances à partir du contrat et de la résolution avant de modifier l’algorithme.

Si les particules sont correctes mais le contour colle à l’objet : W1 porte sur la reconstruction et son traitement des solides. Si elles montent ou restent piégées : W1 porte sur collision/flottabilité. Si les deux contribuent : deux patches et preuves distinctes. Un masque visuel ne clôt pas un défaut physique.

Acceptation : l’objet sec ne crée pas d’enveloppe liquide ; l’objet retiré ne laisse pas de pont persistant ; le contact immergé reste continu ; les vagues et le volume déplacé restent présents ; les assertions numériques existantes passent. Pas de nouvel effet de mousse/reflet pour masquer le défaut.

### L3–L5 — Contrat d’éclairage 3D

L3 : centraliser les données et conventions des lampes (coordonnées monde, espace couleur, intensité, portée). Contrôler leur contribution sur une surface diffuse, un objet et l’eau séparément. Un gain du gizmo ne compte pas comme un éclairage du bassin. Pour chaque moteur, comparer une scène sans lampe puis lampe 0/1/3 et une couleur contrastée, d’abord en pause. Distinguer ce qui est réellement supporté en matière d’ombres et de caustiques ; ne pas promettre une parité absente.

L4 : remplacer le plan de placement très haut au-dessus du bac par une règle compréhensible, prévisualisée et ajustable ; couvrir orbite/nage et visée hors du bac. À intensité zéro, aucun terme émissif indépendant de l’intensité ne doit subsister dans la lampe. Le marqueur de sélection peut rester visible s’il est distinct de la lumière produite.

L5 livré : `lightingSkyScale3D` assombrit ciel/sol IBL (midi = 1) ; Lambert heightfield et ambiance du sol suivent `keyI`. Les tuples midi/nuit R8b et ACES restent. Lampes locales distinctes. Voir [preuves L5](docs/reviews/2026-09-13-l5/README.md).

### U1 — Parcours et vocabulaire

U1 livré : accueil distingue coupe / visite 3D / eau+objets ; Calme sans robinet ; panneau **Réglages** sépare image, Son et Laboratoire ; inspecteur lié à la sélection. IDs persistés inchangés. Test 4/5 **ouvert**. Voir [preuves U1](docs/reviews/2026-09-13-u1/README.md).

Tester quatre tâches sans coaching : ouvrir la bonne expérience ; ajouter/sélectionner/modifier un objet ; éclairer le bassin en pause ; enregistrer puis retrouver une scène. Consigner hésitations, erreurs, retours arrière et temps, pas seulement une capture. Cible de test à recruter : au moins quatre personnes sur cinq terminent chaque tâche sans aide. Si aucun test utilisateur n’est disponible, marquer l’acceptation ergonomique **ouverte**, même avec un smoke automatisé vert.

## Références à appliquer, avec leurs limites

| Référence ouverte | Ce qu’on reprend dans le protocole | Limite de comparaison |
| --- | --- | --- |
| [Jean Timex / fluid](https://github.com/jeantimex/fluid) | Séparer solveur, reconstruction et contrôle des particules ; comparer les scènes 2D et 3D | Plusieurs solveurs et rendus ; ne pas comparer deux images avec des modèles physiques différents sans le dire |
| [Ten Minute Physics / FLIP](https://matthias-research.github.io/pages/tenMinutePhysics/18-flip.html) | Surface libre, solide émergé/immergé, lecture didactique particules/grille | Référence pédagogique, pas une garantie de parité visuelle |
| [Jean Timex / webgpu-water](https://github.com/jeantimex/webgpu-water) et [Evan Wallace](https://madebyevan.com/webgl-water/) | Lisibilité du contact sphère/eau, réfraction, réflexion, caustiques | Champ de hauteur : ne qualifie pas retournements de surface ni liquide volumique |
| [Splash](https://github.com/matsuoka-601/Splash) | Rendu de liquide particulaire et filtrage de profondeur en 3D | MLS-MPM ; comparaison de reconstruction, pas attribution directe au PBF |
| [SPlisHSPlasH](https://github.com/InteractiveComputerGraphics/SPlisHSPlasH) | Cas de contact et de couplage fluide/solide | Moteur natif de recherche ; coût et UX non comparables à un navigateur |
| [NNGroup : divulgation progressive](https://www.nngroup.com/articles/progressive-disclosure/) et [état du système](https://www.nngroup.com/articles/visibility-system-status/) | Réduire les choix initiaux et montrer l’effet/la disponibilité réelle d’un réglage | Une collection d’icônes ne suffit pas à réduire la confusion |

Les comparaisons complètes et les sources physiques sont dans l’audit. Il s’agit de références adaptées, pas d’un classement démontré des « leaders ».

## Discipline de validation et dettes conservées

Chaque lot livre le diff, les preuves, le build/source de référence, la liste des limites et une prochaine action unique. CPU via Portly, puis GPU séquentiel sur ce Mac ; aucune hausse des timeouts ni baisse des assertions. Ne pas utiliser les timings sous charge concurrente pour qualifier le p95. Distinguer tests logiciels, exécution GPU sur matériel nommé et acceptation visuelle/humaine.

Le [bilan du 13 septembre](BILAN-2026-09-13.md) conserve les dettes traction PBF 3–4 hors domaine, annulation bibliothèque/capture, CI distante désactivée et [portes C8](docs/reviews/2026-09-12-c8/README.md) : p95 isolé reporté, rouges historiques G14, autres familles GPU. Un rouge ancien reste signalé ; un nouveau rouge causé par un patch bloque ce patch. Les corrections d’annulation qui conditionnent un parcours modifié sont à traiter avant de le qualifier. Ne pas rejouer G16–G21/G15 ni annoncer une qualification matérielle globale à partir de U0.
