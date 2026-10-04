# Water2D — atteindre la qualité de la référence aquarium

25 septembre 2026. **L’application possède déjà l’atelier interactif nécessaire, mais son rendu reste en retrait sur le verre, la continuité de l’eau, l’éclairage et les matériaux des objets.** La priorité est une petite scène aquarium cohérente, avec des preuves visuelles et physiques, avant de multiplier les effets.

Cette revue complète le [bilan du 19 septembre](BILAN-2026-09-19.md). Elle compare la vidéo fournie au bundle local reconstruit aujourd’hui et à son code. Les [preuves et conditions d’exécution](../reviews/2026-09-25-realism/README.md) distinguent observation, limitation connue et qualification manquante. Les lots ci-dessous sont intégrés à la [roadmap](ROADMAP-2026-10-03.md). **Planifiés, pas implémentés dans cette passe.**

## 1. Ce qui rend la référence convaincante

Source : `ssstwitter.com_1790325926834.mp4`, 72,307 s. Les temps ci-dessous sont les temps réels des images extraites, pas les temps demandés au décodeur.

| Passage | Qualité à viser | Conséquence pour Water2D |
| --- | --- | --- |
| 0–3 s | Bac rectangulaire sans gros cadre, arêtes fines, profondeur et fond lisibles à travers le verre ; eau assez haute | Nouveau bassin de présentation ; géométrie et matériaux comptent autant que l’eau |
| 9–15 s | Spot localisé, réseau de caustiques lumineux et contrasté au fond, relief de la surface cohérent | Relier la concentration de lumière à la surface et à chaque lampe |
| 18 s | Vue sous l’eau, absorption et particules visibles | Continuité extérieur/intérieur et profondeur ; cadrage de nage utile |
| 24–33 s | Ballon, anneau, bois, flotteur, pierres ; matières et positions dans l’eau différentes | Assets variés avec modèles de collision et propriétés physiques adaptés |
| 39–72 s | Faisceaux et panaches colorés dans le volume | Chantier volumétrique distinct des caustiques, après le socle optique |

![Référence : aquarium à 0 s](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/reference/frame-0.png)

![Référence : lumière et caustiques à 12 s](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/reference/frame-3.png)

La vidéo permet de juger une impression visuelle. Elle ne fournit ni moteur, ni code, ni budget GPU, ni mesure de flottabilité. Les panaches pourraient avoir plusieurs implémentations ; on ne les identifie pas comme une simulation particulière. Le contenu joint sert de référence, pas d’instructions.

## 2. Parcours observé dans notre app

| Étape | État actuel et qualité | Preuve du 25 septembre |
| --- | --- | --- |
| **1 — Ouvrir le bassin et passer de Fluidité à Détail** | Utilisable. Cadre très dominant, robinet pâle, petit canard et eau basse. Détail réduit nettement les escaliers du cadre ; l’image reste peu contrastée et le raccord eau/vitre reste artificiel | Captures 01 et 02 |
| **2 — Passer à Nuit et ajouter/régler les lampes** | Les lampes Point/Spot, couleur, intensité, hauteur et cône existent. Elles éclairent la scène en pause. Le résultat observé reste diffus ; la bande cyan attire davantage l’œil que le foyer lumineux | Captures 03, 04 et 05 |
| **3 — Comparer Hybride et SSFR puis déclencher Splash** | L’eau réagit. En SSFR, le bord calme présente une frange irrégulière et des petits trous. Splash est bien désactivé en pause et utilisable en marche | Captures 05, 06 et 07 |
| **4 — Inspecter le canard** | Densité affichée 0,34, taille 30 et lecture « Flotte · ligne d’eau à 55 % ». La densité du contrôle correspond au texte. La lecture de ligne d’eau reste une estimation de hauteur, pas une mesure de volume déplacé | Capture 08 et `floatReadout.ts` |
| **5 — Passer en nage / immersion** | Navigation et vue immergée disponibles. La capture immergée est largement occultée par le dessous du canard ; la vue de surface montre mieux le matériau. Ce parcours ne suffit pas à qualifier Snell ni l’éclairage volumétrique | Captures 09 et 10 |

![Notre bassin : Détail, Midi, hybride](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/02-bassin-detail.png)

![Notre bassin : Nuit, Détail, SSFR](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-25-realism/captures/06-ssfr-spot-nuit.png)

Les images de référence montrent une eau agitée et une composition différente. Ce n’est pas un comparatif pixel à pixel. En revanche, le passage Hybride → SSFR dans notre scène a été fait en pause, sans déplacer la caméra, pour rendre le défaut de contour directement visible.

## 3. Bugs et défauts à traiter

P1 = bloque la cible visuelle ; P2 = dégrade la qualité ou la compréhension. Une cause supposée n’est pas présentée comme un diagnostic établi.

| ID | Priorité / certitude | Défaut et reproduction | Travail et condition de sortie |
| --- | --- | --- | --- |
| **B25-1** | **P1, défaut visuel observé** | Large bande verticale cyan/blanche au contact eau/vitre, visible en Midi et en Nuit, y compris avant l’ajout de lampes. Bassin 3D, Détail, hybride, pause ; captures 02/03/05 | Isoler eau, verre, environnement et compositing sur une scène minimale. Obtenir une transition crédible avec reflets dépendant de la vue, sans bande uniforme dominante. Vérifier nuit/jour, air/immersion, eau calme/agitée. Ne pas supprimer les reflets légitimes |
| **B25-2** | **P1, défaut visuel observé** | Passage Hybride → SSFR en pause : contour de l’eau déchiqueté, frange cyan étendue et petites lacunes ; captures 05/06 | Diagnostiquer reconstruction, filtrage et jonction aux parois. Même scène avant/après, angles rasants et mouvement. Préserver l’oracle de contact C2 ; une capture plus flatteuse ne suffit pas |
| **B25-3** | **P2, défaut de qualité observé** | Escaliers marqués sur les longues diagonales du cadre en Fluidité ; Détail améliore ce cas, captures 01/02 | Évaluer anti-aliasing/composition des objets opaques à budget égal, puis documenter le compromis du preset. Ne pas augmenter arbitrairement particules ou qualité par défaut |
| **B25-4** | **Corrigé — proposition Grok intégrée** | « Ligne d’eau à 55 % » ne dit pas que la mesure est une fraction de la hauteur du proxy, au niveau moyen de l’eau | « Hauteur immergée ≈ N % » et aide visible explicitant la hauteur estimée ; calculs inchangés. Lint/build, 892 tests et inspection des trois modes à 320 px ([preuves](../reviews/2026-09-25-grok-ui-batch/README.md)) |

**B25-1 et B25-2 peuvent partager une cause, mais ce n’est pas démontré.** Les fonctions `applyGlass` et `fsWall` sont des pistes de lecture, pas des lignes coupables établies. Avant tout patch GPU, isoler une seule variable et garder les captures de référence.

Suivi de la reprise navigateur du 25 septembre : **B25-5, débordement horizontal de l'aide quand l'inspecteur est ouvert sur mobile, corrigé**. Une règle CSS de bureau primait sur celle du panneau compact. Mesures et captures avant/après, lint/build et 892 tests dans la [revue G19-1](../reviews/2026-09-19-g19-1/README.md). À 320 × 568, l’inspecteur recouvre le HUD, mais son aide et ses commandes restent accessibles au clavier par défilement interne ; cela ne clôt pas la revue responsive complète.

**B25-6, Espace inopérant sur les boutons 2D, corrigé** : le gestionnaire global de relâchement annulait leur activation native. Reproduction avant/après sur Chrome, contrôles clavier à 320/390 px, zoom natif 200 %, lint/build et 892 tests dans la [revue G19-2](../reviews/2026-09-19-g19-2/README.md). Les parcours clavier/compact/zoom des deux modes 3D sont maintenant complétés dans le périmètre documenté.

Le cadre épais, le robinet blanc et la composition pauvre sont des écarts de direction artistique, pas des bugs fonctionnels. L’absence de textures PBR sur les objets est une limite explicite du chargeur. L’absence de qualification GPU complète n’est pas la preuve d’un bug de flottabilité.

Risques d’accessibilité à conserver dans le plan : la position 3D d’une lampe et le réalisme ne peuvent pas être communiqués seulement par un gizmo ou la couleur ; les contrôles numériques et leurs noms accessibles doivent rester disponibles. Le faible contraste du contenu de scène la nuit mérite un parcours clavier et lecteur d’écran dédié. Aucune conformité globale ni échec WCAG n’est déduit de ces captures.

## 4. Ce qui existe déjà et ce qui manque techniquement

| Domaine | Socle vérifié dans le code courant | Limite pour la cible |
| --- | --- | --- |
| **Verre** | Fresnel air/verre et eau/verre, teinte et gestion immersion dans [`applyGlass`](../../src/shaders/3d/shade.ts) et [`fsWall`](../../src/heightfieldRender3d.ts) | Superposition et approximations de deux interfaces ; pas un trajet complet dans des vitres d’épaisseur modélisée. Rendu et géométrie du bac doivent être améliorés ensemble |
| **Caustiques solaires** | `vsCaustic` réfracte la lumière via les normales de la nappe ; `fsCaustic` utilise un rapport d’aires dans [`heightfieldRender3d.ts`](../../src/heightfieldRender3d.ts) | Améliorer portée, contraste, stabilité et cohérence entre rendus ; ce travail existe déjà et ne doit pas être réinventé |
| **Caustiques des lampes** | [`lampCaustic3d.ts`](../../src/lampCaustic3d.ts) et `lampCaustics` calculent un foyer coloré selon visée, distance et cône | Foyer gaussien sans entrée de normales/hauteur de l’eau dans ce calcul : ce n’est pas un réseau de rayons réfractés par chaque lampe. D’autres facteurs de caustiques existent dans le shading, mais ne remplacent pas ce couplage |
| **Faisceaux** | `lampShafts` existe : deux lampes, cinq échantillons, occultation simplifiée | Pas un volume diffusant général avec ombrage complet et panaches transportés. Ne pas annoncer « ajouter des rayons » comme si aucun socle n’existait |
| **Objets et textures** | GLB statiques avec positions, normales et facteurs couleur/rugosité/métal ; textures d’environnement déjà présentes | [`glbMesh.ts`](../../src/glbMesh.ts) rejette explicitement `baseColorTexture`, `metallicRoughnessTexture`, `normalTexture` et les matériaux non opaques. Acheter/importer un beau GLB seul ne résout pas le problème |
| **Flottaison** | [`kBodyAccum`/`kBodyInt`](../../src/shaders/3d/kernels.ts) : courant et couples issus des particules ; volume immergé du proxy canard selon orientation et niveau moyen ; traînée et redressement | Inertie simplifiée, redressement guidé, formes limitées. Pas un modèle générique masse/volume/centre de poussée pour anneau, planche ou caisse. Le niveau moyen ne décrit pas toute la surface locale agitée |
| **Indicateur** | [`floatReadout.ts`](../../src/floatReadout.ts), alimentation via `paintFloat` dans [`main3d.ts`](../../src/main3d.ts) | Fraction de hauteur et tendance liée au ratio/plafond de déplacement ; ne mesure pas le volume immergé réel du mesh |

Le canard à densité 0,34 avec une ligne d’eau affichée à 55 % ne prouve pas une erreur : ces nombres représentent des grandeurs différentes. La campagne 3D 30/60/120 Hz reste ouverte dans le [contrat C5](../contracts/buoyancy-c5-v1.md). Les 892 tests CPU ne la ferment pas.

## 5. Features à ajouter et ordre de réalisation

Un lot est terminé lorsque sa preuve est produite ; les images de cette revue sont des observations, pas des seuils de test nouvellement approuvés.

| Lot | Priorité / responsable | Livrable concret | Critères de sortie et dépendances |
| --- | --- | --- | --- |
| **AQ25-0 — Corriger les raccords optiques** | P1 · Astra diagnostic, Sol correctifs | B25-1/B25-2 ; étudier B25-3 après les raccords | Scène minimale identifiée, images avant/après jour/nuit et hybride/SSFR ; continuité air/immersion ; oracle C2 inchangé. Lié à AS19-2/A17-7 |
| **AQ25-1 — Bassin en verre soigné** | P1 · Astra contrat optique, Sol rendu/asset, Grok preset après API | Aquarium rectangulaire sans gros cadre, bords légèrement biseautés, épaisseur et absorption du verre, joints discrets ; cadre et robinet optionnels ; caméra et niveau de remplissage adaptés | Comparer face, coin et vue rasante à sec/plein ; arêtes lisibles sans blanc brûlé ; voir fond et objets sans les effacer. Garder le bassin existant comme autre choix. AQ25-0 d’abord |
| **AQ25-2 — Lumière et caustiques liées aux vagues** | P1 · Astra architecture, Sol prototype/rendu, Grok contrôles | Projection de caustiques par spot depuis la surface, puis extension bornée aux autres lampes ; fond, parois et occultation par objets ; exposition et ombres cohérentes ; orientation de lampe compréhensible | Une lampe éteinte ne contribue plus ; déplacer/orienter la lampe déplace le motif ; modifier la surface le déforme ; pause fige l’eau mais permet de régler la lumière. Validation avec un spot d’abord, puis plusieurs. Conserver les caustiques solaires existantes |
| **AQ25-3 — Pipeline et petit pack d’assets de qualité** | P1 · Sol pipeline sous contrat Astra ; Grok catalogue sur API validée | UV, albedo, normal, roughness/metallic, espaces colorimétriques et échantillonnage corrects ; ballon, anneau, caisse/planches, flotteur, pierres et canard amélioré | Un asset texturé de bout en bout avant le pack ; échelle/pivot cohérents, variantes humide/sec, budget géométrie/textures, licences/sources inscrites dans le manifeste. Le collider de l’anneau doit laisser son trou ouvert. Prévisualisations statiques possibles avant AQ25-4 ; flottaison déclarée seulement après |
| **AQ25-4 — Flottaison selon la forme** | P1 · Astra physique/contrat, Sol implémentation/mesures | Proxy de volume fermé par asset, centre de masse, inertie et centre de poussée ; tangage/roulis, traînée et interaction avec l’eau locale ; collisions correspondant au visuel | Objet léger flotte, lourd coule, neutre reste cohérent ; équilibre à plusieurs tailles/densités ; retour amorti après inclinaison ; contact, sillage et absence de gain d’énergie non expliqué. Scènes seedées aux cadences C5, mesures GPU et critères fixés avant patch. Ne pas doubler la force PBF avec celle du guide d’ondes. Étend AS19-2 |
| **AQ25-5 — Scène de démonstration prête à jouer** | P2 · Grok après contrats ; Sol si migration de sauvegarde | Presets « Aquarium — jour » et « Aquarium — spot », cadrage utile, petite sélection d’objets, commandes simples, capture propre ; B25-4 | Ouverture → ajout → réglage lampe → pause → sauvegarde/réouverture ; densité/asset/lumière conservés selon schéma versionné, état d’eau non sauvegardé expliqué. Dépend de AQ25-1/2 et des assets flottants qualifiés |
| **AQ25-6 — Volume, particules et panaches** | P2 · Astra faisabilité, Sol prototype, Grok présentation après API | Diffusion lumineuse dans l’eau selon sa turbidité, faisceaux occultés, fines particules ; panaches colorés en option séparée | Effet absent à concentration nulle, attenuation cohérente, pas de fuite à travers les obstacles, stabilité temporelle ; transport et coût des panaches démontrés avant intégration. Après AQ25-2 ; ne bloque pas le premier bel aquarium |

**Chemin de livraison recommandé : AQ25-0 → AQ25-1 → AQ25-2 → un asset AQ25-3 + sa flottaison AQ25-4 → AQ25-5 → AQ25-6.** Les contrats physiques et d’assets peuvent être préparés séparément ; les campagnes sur cette machine restent séquentielles.

Premier jalon montrable : **un bac en verre propre, un spot qui produit des caustiques liées aux vagues, un ballon et une planche dont la flottaison est démontrée**. Réussir cette scène avant d’agrandir le catalogue. Le pack complet et les panaches viennent ensuite. Pas besoin d’océan FFT, de nouveau ciel Hillaire ou de profondeur de champ cinématique pour ce jalon.

La tâche Shore break A17-11 reste au programme, indépendante de ce bassin : elle n’est pas un prérequis pour améliorer le verre et les lumières. G19-1 et G19-2 sont désormais clôturés dans leur périmètre UI. AQ25-5 est un futur lot, pas une autorisation de réécrire les shaders ou la physique côté Grok. Une [revue préparatoire Grok](../reviews/2026-09-25-aq25-0/grok-review.md) a été reçue ensuite ; aucun correctif livré par cette revue. Ne pas reprendre cette session, qui a dépassé le périmètre de lecture autorisé.

## 6. Validation et limites

**ESLint et build production réussis ; 892/892 tests CPU dans 124 fichiers.** Puis parcours visuel sur le `dist` courant : Bassin 3D, 6 000 particules, Midi/Nuit, Fluidité/Détail, hybride/SSFR, lampes, Splash, inspecteur et nage. Aucune erreur ni alerte remontée dans les relevés de console effectués. Le preview temporaire a été arrêté volontairement après le parcours.

Cette passe ne qualifie pas les trois modes, l’accessibilité complète, le tactile, les GPU NVIDIA/AMD/Intel, les pertes de device, les captures retardées ni les performances isolées. Les portes AS19-1/AS19-2, 12/12, lecteurs d’écran et utilisateurs réels restent ouvertes. Les valeurs FPS aperçues ne servent pas de benchmark ni de motif pour changer le solveur.

Aucun code applicatif modifié dans cette revue ; les défauts sont listés, non présentés comme corrigés. Les changements locaux antérieurs sont conservés. Pas de publication.

## Références techniques complémentaires

- La démonstration [WebGL Water d’Evan Wallace](https://www.madebyevan.com/webgl-water/) associe déjà heightfield, réflexions/réfractions, ombres et caustiques : cela soutient l’intérêt de perfectionner notre socle. Ce n’est pas une attribution de la vidéo fournie.
- Le modèle [glTF KHR_materials_volume](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_materials_volume/README.md) distingue épaisseur et atténuation dans le volume ; c’est une référence pour le contrat du verre, pas une promesse de prise en charge automatique par notre renderer. La diffusion volumétrique est un chantier distinct.
- [Position Based Fluids, Macklin et Müller](https://mmacklin.com/pbf_sig_preprint.pdf) reste une référence pour le solveur. La méthode seule ne garantit ni notre calibration ni la qualité de nos corps flottants ; les preuves doivent venir des scènes du projet.
