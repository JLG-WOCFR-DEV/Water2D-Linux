# Eau, objets émergés, éclairage et ergonomie — audit du 13 septembre 2026

**Compléments après cet audit initial :** [W0 reproduit le défaut après retrait d’objets](../2026-09-13-w0/README.md), avec particules et reconstruction comparées. La nouvelle [référence TSL demandée par l’utilisateur](reference-tsl.md) ajoute au périmètre la bascule Eau/Particules, les vues Surface/Normales/Profondeur/Épaisseur, Splash et la poussée en temps réel. Les constats initiaux ci-dessous restent datés de l’audit avant ces vérifications.

Le problème le mieux établi est l'incohérence entre les commandes et le rendu : une lampe peut être éditée sans actualiser l'image, et le moteur Heightfield ignore entièrement les lampes. Pour la 2D, la capture fournie montre une enveloppe d'eau très épaisse autour de balles émergées. Son origine exacte demande encore une comparaison entre positions physiques et contour rendu.

Audit et recherche, sans modification du moteur ni de l'interface. Base inspectée : `a99d9d3af02e540289b559d9b0d5f3f1728dad86`. Les livraisons G16–G21/G15/C8 restent dans leur périmètre historique. Cet audit ne rejoue ni ne clôt leurs qualifications GPU.

## Preuves et limites

- Capture fournie par l'utilisateur, recopiée sans modification : [00-user-waterline.png](captures/00-user-waterline.png).
- Parcours effectués dans le navigateur intégré Codex, à 1280 × 720, sur le serveur Water2D déjà géré par Portly, port 4186. Les références Jean Timex ont été ouvertes successivement, après pause de notre simulation.
- Recherche dans les dépôts et publications des auteurs ; deux démonstrations Jean Timex observées directement. Les déclarations de performances des projets ne sont pas des mesures comparables effectuées ici.
- Analyse hors ligne des pixels : [capture-evidence.json](capture-evidence.json), script [analyze-captures.py](analyze-captures.py), job Portly `tmp_bd27b759`, sortie 0. Quinze PNG décodés et empreintes SHA-256 enregistrées.
- Un `GPU timeout` a été observé pendant la tentative de passage Hybride → Heightfield. Le démarrage direct en Heightfield a ensuite réussi. Ce seul incident ne permet pas d'attribuer la cause au changement de moteur, au navigateur ou à la charge du Mac. [Capture](captures/13-heightfield-switch-failure.png).
- Aucun test utilisateur, lecteur d'écran, parcours tactile ou benchmark matériel isolé effectué. La scène exacte à plusieurs balles de la capture utilisateur n'a pas été reconstruite ; la nouvelle scène 2D montre un état de repos différent.

## 1. Surface libre : ce qui devrait être vrai

L'eau peut dépasser son ancien niveau : l'immersion d'un objet déplace de l'eau, une vague monte puis redescend, et le mouillage produit un ménisque local. La tension superficielle et l'adhésion expliquent certains contours courbes ; elles ne justifient pas automatiquement une coque épaisse autour de toute partie émergée. Sans échelle physique et sans séquence temporelle, on ne peut pas qualifier cette coque de ménisque réaliste. [OpenStax, cohésion, adhésion et capillarité](https://openstax.org/books/college-physics-2e/pages/11-8-cohesion-and-adhesion-in-liquids-surface-tension-and-capillary-action).

![Capture utilisateur : enveloppe autour des balles émergées](captures/00-user-waterline.png)

À l'échelle d'un bac et après dissipation, on attend une surface approximativement horizontale loin des contacts ; un objet partiellement émergé coupe cette surface. Un volume d'eau déplacé relève le niveau d'équilibre du bac. Un film de mouillage doit rester un effet local justifié, sans fabriquer une grande masse de liquide au-dessus de l'objet.

**Constats dans le code 2D :**

- [src/wgsl.ts:244](../../../src/wgsl.ts#L244) : chaque particule est dessinée avec un noyau étendu. [src/renderer.ts:581](../../../src/renderer.ts#L581) applique rayon et fusion ; [src/renderer.ts:635](../../../src/renderer.ts#L635) lisse ensuite le champ.
- [src/wgsl.ts:980](../../../src/wgsl.ts#L980) décide de la présence visuelle d'eau à partir du champ lissé et du seuil `iso`. Le rayon observé dans l'interface vaut 27, le seuil 1,05. Le contour visuel n'est donc pas la position des centres de particules.
- Les corps ne sont pas directement ajoutés comme densité liquide dans cette passe. Dire « le shader dessine chaque balle comme de l'eau » serait incorrect. L'élargissement peut en revanche réunir des particules proches autour d'un objet et épaissir le contact.
- [src/wgslComp.ts:240](../../../src/wgslComp.ts#L240) projette les particules hors d'un disque de collision. [src/wgslComp.ts:628](../../../src/wgslComp.ts#L628) estime l'immersion en comptant les particules dans une coque ; [src/buoyancy.ts:95](../../../src/buoyancy.ts#L95) donne le modèle partagé. Cette estimation n'est pas une mesure exacte de l'aire immergée. Le canard est dessiné avec une silhouette plus complexe que le disque utilisé ici.

**Hypothèses à départager, pas causes déclarées :** noyaux de rendu trop larges ; particules retenues ou projetées au-dessus des corps ; flottabilité biaisée par l'estimation en coque. La cohésion du liquide et les contacts entre plusieurs balles peuvent aussi influencer les deux dernières.

**Boucle de diagnostic à construire pour une correction :** figer la même scène physique et capturer simultanément centres de particules, champ brut, champ lissé et image finale. Utiliser un bac fermé, robinet arrêté, gravité fixe et volume constant, puis tester une balle, deux balles jointives, un canard et un objet maintenu hors de l'eau. Une seconde série garde la physique identique et ne change que le rayon/lissage. Une troisième garde le rendu identique et varie le contact/la flottabilité.

Critères proposés : aucun pont liquide permanent sans particules le supportant ; géométrie visible et collision compatibles ; retour du niveau loin des objets vers l'équilibre ; stabilité de l'immersion ; aire/volume liquide conservé hors émissions et sorties. Fixer les tolérances après calibration avec un espacement de particules connu. Ne pas écrêter arbitrairement toute eau au niveau initial : ce serait supprimer les vagues, jets et déplacements de volume légitimes.

## 2. Lampes 3D : défauts identifiés

| Défaut | Preuve | Conséquence et correction visée |
| --- | --- | --- |
| **P1 — réglages invisibles en pause** | La région `(280,230)–(970,695)` est strictement identique entre intensités 0 et 3 : 0 pixel modifié. Après reprise, 320 847 pixels changent, avec un écart RGB moyen de 27,94/255. | Séparer arrêt du temps physique et rafraîchissement du rendu. Toute édition visuelle doit marquer une image à recalculer, sans avancer la simulation. |
| **P1 — lampes ignorées en Heightfield** | [src/heightfieldRender3d.ts:1058](../../../src/heightfieldRender3d.ts#L1058) : `setLights(_data, _count)` est vide. Aucun buffer de lampes dans le shader de ce moteur. L'outil et l'inspecteur restent disponibles, avec intensité 3. | Prendre en charge les lampes dans les surfaces concernées. En attendant, annoncer explicitement la capacité manquante et proposer un passage vers un rendu compatible en conservant la scène. |
| **P1 — placement 3D imprévisible** | [src/main3d.ts:1760](../../../src/main3d.ts#L1760) place la lumière sur `boxMax[1] + 80`, avec repli de position quand le rayon ne rencontre pas ce plan. Dans le parcours, le clic visuellement situé dans le bac donne une sphère lumineuse occupant une grande partie de l'image. | Prévisualiser la position réelle, borner le placement autour du bac, afficher altitude et cible ; proposer « au-dessus du bassin ». Le rôle exact du repli dans cette capture reste à vérifier numériquement. |
| **P2 — une lampe à zéro reste visuellement lumineuse** | [src/shaders/3d/shade.ts:1576](../../../src/shaders/3d/shade.ts#L1576) utilise `1.2 + intensity * 0.9` pour la représentation de la lampe. À zéro, ce terme reste positif. | Distinguer repère d'édition et émission lumineuse. Un état éteint doit être lisible et sans disque blanc émissif. |
| **P2 — “Nuit” ne décrit pas le résultat** | [src/lightingAmbiance3d.ts:14](../../../src/lightingAmbiance3d.ts#L14) modifie azimut, élévation, clé et remplissage. [src/env3d.ts:16](../../../src/env3d.ts#L16) continue d'échantillonner l'environnement. | Piloter aussi l'environnement et son intensité pour une vraie nuit, ou renommer le réglage selon son effet actuel. |

Le problème de pause est confirmé par [src/main3d.ts:3293](../../../src/main3d.ts#L3293) et [src/cameraInput3d.ts:73](../../../src/cameraInput3d.ts#L73) : en pause, le rendu dépend du drapeau de caméra. L'édition de lampe, vers [src/main3d.ts:1599](../../../src/main3d.ts#L1599), programme la sauvegarde de scène, mais ne marque pas le rendu à actualiser.

![Intensité maximale en pause : l'image reste celle d'avant](captures/05-lamp-night-max-paused.png)

![Après reprise : la source apparaît comme un grand disque blanc](captures/06-lamp-night-running.png)

![Heightfield actif : lampe sélectionnée à 3, sans prise en charge de l'éclairage local](captures/14-heightfield-lamp-max.png)

**Modèle explicatif à donner dans le produit :** le ciel/environnement fournit une lumière diffuse et des reflets ; le soleil fournit une direction principale ; les lampes éclairent localement ; le matériau de l'eau détermine réflexion, transmission et absorption. Une eau transparente n'est pas censée briller uniformément lorsqu'on ajoute une lampe : l'effet se juge aussi sur le fond, les objets et les reflets. Un faisceau dans l'eau suppose une diffusion dans le milieu. Ici, l'intensité est un coefficient artistique sans unité physique affichée : ne pas l'étiqueter en watts sans calibration.

## 3. Comparatif open source 2D et 3D

Sélection de références pertinentes par problème, sans classement global ni affirmation de supériorité mesurée sur notre matériel.

| Référence | Modèle et intérêt | Ce que Water2D devrait en retenir | Limite de comparaison |
| --- | --- | --- | --- |
| [Jean Timex — fluid](https://github.com/jeantimex/fluid) | Démonstrations 2D SPH et PIC/FLIP ; variantes 3D et plusieurs rendus. | En 2D, observer directement les particules et les obstacles pour juger la physique ; séparer méthode de simulation et méthode de rendu. | La démo SPH 2D observée dessine des points, sans notre apparence réfractive. Pas de conclusion visuelle sur les objets flottants à partir de ce seul écran. |
| [Matthias Müller — Ten Minute Physics, FLIP](https://matthias-research.github.io/pages/tenMinutePhysics/index.html) et [code](https://github.com/matthias-research/pages/blob/master/tenMinutePhysics/18-flip.html) | Projection de pression sur grille, particules distinguant eau et air. | Référence pédagogique pour le repos, le volume et les contacts ; visualisations explicites de la grille et des particules. | Ce n'est pas un remplacement immédiat du PBF produit. Notre oracle APIC/FLIP est distinct de son intégration WebGPU. |
| [Evan Wallace — WebGL Water](https://madebyevan.com/webgl-water/) et [port WebGPU Jean Timex](https://github.com/jeantimex/webgpu-water) | Bassin à champ de hauteur, réfraction, réflexion, caustiques, sphère et déplacement d'eau. | Référence visuelle la plus directement pertinente pour un bassin calme : niveau lisible, séparation air/eau, effet de lumière identifiable. | Une hauteur par position horizontale ne représente pas tous les jets, cavités et éclaboussures d'une simulation volumique. |
| [matsuoka-601 — Splash](https://github.com/matsuoka-601/Splash) | MLS-MPM et rendu de fluide dans l'espace écran, filtre Narrow-Range. | Comparer le lissage de la surface, les reflets et les transitions de silhouette en liquide libre 3D. | Le solveur diffère ; la documentation signale des compromis d'incompressibilité. Aucun ratio de vitesse déduit. |
| [SPlisHSPlasH](https://github.com/InteractiveComputerGraphics/SPlisHSPlasH) | Bibliothèque de recherche SPH 2D/3D, plusieurs solveurs, tension superficielle, couplage avec corps rigides. | Référence pour formaliser les contacts, la flottabilité et les invariants numériques. | Bibliothèque native de recherche, pas une interface de bassin WebGPU à recopier. |
| [Pavel Dobryakov — WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) | Fluide coloré interactif en 2D. | Référence d'immédiateté du geste et de réponse visuelle. | Mauvais étalon pour une surface libre gravitaire, un niveau de remplissage ou un objet émergé. |

![Jean Timex 2D : particules observables, réglages regroupés](captures/11-reference-jeantimex-2d.png)

![Jean Timex WebGPU Water : niveau, objet et optique du bassin lisibles](captures/12-reference-jeantimex-water.png)

Notre capture du bassin Jean Timex montre une ligne d'eau claire sur les murs, un objet sous la surface et des motifs lumineux structurés sur le fond. Notre scène ajoute verre, studio et plusieurs couches de réglages ; ces éléments demandent davantage de cohérence pour conserver cette lisibilité. L'interface de Jean reste technique et en anglais : c'est une référence ciblée, pas un modèle d'ergonomie universel.

## 4. Parcours ergonomique observé

| Étape | Santé | Constat et preuve |
| --- | --- | --- |
| **1 — Choisir une expérience** | À clarifier | L'accueil illustre « Bassin 3D » avec un canard et recommande ce mode, tandis que « Eau + objets » promet la poussée et la portance. Le bénéfice de ce second choix reste abstrait. [01](captures/01-home.png). |
| **2 — Explorer le bassin** | Utilisable, chargé | Agiter, sélectionner, ajouter, pause et recentrage sont visibles. À 1280 × 720, les commandes occupent environ 163 px, soit 23 % de la hauteur, en trois rangées. Navigation, édition, fichiers, ambiance et caméra se disputent l'attention. [02](captures/02-basin-default.png). |
| **3 — Ajouter et régler une lampe** | Défaillant | « Ajouter » → « Placer une lumière » → clic ouvre l'inspecteur, mais l'altitude n'est pas expliquée, « Point (omni) » est technique, et l'image ne suit pas l'édition en pause. [03–07](captures/03-lamp-added-day.png). |
| **4 — Comprendre le repos 2D** | À corriger | Le préréglage « Calme » ouvre un robinet actif. Après fermeture du robinet et réinitialisation, la surface redevient lisible ; la scène précédente remplissait presque tout le champ visible. [08](captures/08-water2d-start.png), [09](captures/09-water2d-calm.png). |
| **5 — Chercher les bons réglages** | Difficile | « Options graphiques » contient aussi le volume sonore, le bac et la physique. « Surface », « Reconstruction », « Champ / sprites » et « Rendu 3D » répartissent des réglages qu'un utilisateur associe tous à l'eau. [10](captures/10-water2d-laboratory.png). |
| **6 — Choisir un autre rendu** | Incohérent | Le changement de moteur est enfoui dans le laboratoire. Les capacités ne sont pas indiquées ; en Heightfield, on peut régler une lampe non prise en charge. Une interruption GPU a également été observée, puis un démarrage direct réussi. [13](captures/13-heightfield-switch-failure.png), [14](captures/14-heightfield-lamp-max.png). |

![Accueil Water2D](captures/01-home.png)

![Repos 2D après fermeture du robinet et réinitialisation](captures/09-water2d-calm.png)

![Laboratoire : catégories et réglages dispersés](captures/10-water2d-laboratory.png)

**Points à conserver :** verbes d'action visibles, outil actif, pause/reprise, recentrage, inspecteur ouvert à la sélection, disponibilité d'annuler/rétablir. Le panneau d'erreur explique la reprise et donne accès au diagnostic. La base d'interaction existe ; les défauts dépassent donc la simple apparence des boutons.

**Recherche ergonomique appliquée :** NN/g recommande de garder les actions fréquentes au premier niveau et de différer les réglages rares. Cette séparation doit suivre les tâches, avec des libellés qui annoncent le contenu. Ici, « Options graphiques » ne permet pas de deviner qu'on y trouvera aussi du son et de la physique. [Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/).

L'état visible doit indiquer ce que le système fait et rendre l'effet d'une action compréhensible. Un curseur qui change tandis que l'image reste figée, sans indication, fait croire à une panne de lampe. [Visibility of System Status](https://www.nngroup.com/articles/visibility-system-status/). Pour une application complexe, organiser autour du travail à accomplir et accompagner les premières actions est plus pertinent que présenter d'abord la structure technique du moteur. [8 Design Guidelines for Complex Applications](https://www.nngroup.com/articles/complex-application-design/).

**Proposition d'organisation :** garder au premier niveau Agiter, Ajouter, Sélectionner, Pause et Recentrer. Réunir Importer, Exporter, Bibliothèque et Capturer dans « Scène ». Donner un accès clairement nommé à « Eau », « Éclairage » et à l'objet sélectionné. Conserver les paramètres de solveur et de reconstruction dans le laboratoire. Présenter d'abord des scènes concrètes — bassin calme, objet qui flotte, écoulement — puis les variantes techniques en complément. Cette proposition demande une validation utilisateur, pas une refonte automatique de tous les écrans.

Pour l'éclairage : un seul panneau « Éclairage » avec Environnement, Soleil et Lampes ; état allumé/éteint ; bouton « Voir cette lampe seule » temporaire ; repère de hauteur ; cible du projecteur visible ; aperçu immédiat en pause. Éviter d'afficher des paramètres sans effet dans le moteur courant.

**Accessibilité :** les contrôles inspectés exposent des noms et des valeurs dans l'arbre d'accessibilité. Les tiroirs latéraux reposent visuellement sur des icônes, ce qui pose un risque de découverte. Le déplacement spatial des objets et des lampes doit aussi être vérifié au clavier et recevoir une solution numérique explicite. Aucun verdict de conformité WCAG ou de contraste n'est tiré de ces captures.

## 5. Ordre de correction proposé

| Ordre | Travail concret | Critère d'acceptation |
| --- | --- | --- |
| **1** | Actualiser le rendu lors des éditions en pause ; gérer explicitement les capacités de chaque moteur. | En pause, changer une lampe modifie l'image, sans modifier positions, vitesses ou horloge physique. Le mode Heightfield rend les lampes ou annonce clairement leur indisponibilité. |
| **2** | Reproduire et isoler la coque 2D avec la scène à balles ; comparer centres, champ brut et surface finale. | Les cas sec, partiellement immergé, immergé et deux balles jointives passent les critères de contact et de volume. Les éclaboussures restent possibles. |
| **3** | Corriger placement, repère, extinction et ambiance de l'éclairage. | Un clic donne une position prévisible ; zéro a un résultat visuellement éteint ; la nuit modifie réellement l'environnement ; l'effet sur le bac est identifiable. |
| **4** | Réorganiser la première minute autour d'actions et de scènes, avec un « Calme » réellement au repos. | Quatre personnes sur cinq réussissent sans aide à agiter, ajouter un flotteur, le déplacer, rendre une lampe visible puis revenir au repos. Mesurer erreurs et temps ; protocole proposé, pas résultat déjà acquis. |
| **5** | Étendre les contrôles visuels et physiques aux différents rendus et matériels. | Tests CPU puis GPU séquentiels, oracles inchangés, validations matérielles et visuelles distinctes. Aucune clôture fictive des gates C8 historiques. |

Le premier lot est une correction fonctionnelle bornée. Le deuxième demande un scénario de reproduction physique avant de choisir entre correction de contact et correction de reconstruction. Le troisième rend l'éclairage compréhensible. Le quatrième transforme les observations de cet audit en hypothèses d'ergonomie testables.
