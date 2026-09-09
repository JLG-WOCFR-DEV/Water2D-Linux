# Assessment A — revue de conception indépendante

Date : 8 septembre 2026. Cible : `index.html`, `src/panel.ts` et interactions 3D. Agent : `/root/design_review`. Aucun résultat de détecteur ni avis d’un autre évaluateur consulté.

## Méthode et preuves

Inspection CUA du navigateur intégré à `http://127.0.0.1:5194/`, nouvelle tab id 1, viewport observé 1280 × 720. Menu lancé au clavier : Tab vers 2D, Tab vers 3D, Entrée. WebGPU fonctionne ; scène 3D PBF observée, pause activée puis panneau Expert ouvert et parcouru. Retour à Simple avant fermeture de la tab ; aucune modification du code, du serveur ou de sa configuration.

- `assessment-a-01-menu.png` : menu avant démarrage, trois choix.
- `assessment-a-02-3d-simple.png` : scène chargée, interface Simple, focus visible sur le bouton Objets.
- `assessment-a-03-3d-expert.png` : scène en pause, défilement dans les réglages de rendu Expert.

Limites : pas d’inspection visuelle 2D, Solides, mobile, zoom 200 % ou lecteur d’écran. L’arbre d’accessibilité complète les captures, sans remplacer un test VoiceOver. Pas d’erreur GPU provoquée et pas de `?force`. Les observations de clavier au-delà du lancement et les conclusions sur les erreurs reposent sur le code. Le compteur affichait environ 20–26 fps avant pause ; ce constat de session n’est pas un benchmark ni une conclusion sur les performances du moteur.

## Spécificité et impression

Le produit a une identité nette une fois lancé : grand bac transparent, eau claire, petit canard jaune, robinet et manipulation directe. La scène sert de contenu principal et de terrain d’action. Ce n’est pas une interface interchangeable avec un tableau de bord SaaS. Le chrome cyan, sombre et translucide reste cependant très générique, et le menu vend davantage les algorithmes que l’expérience.

Le principal potentiel est de rendre les trente premières secondes aussi évidentes que le bac : choisir une expérience, agir sur l’eau, comprendre l’effet. Aujourd’hui la première décision demande déjà de traduire « PBF », « SSFR », « Coulomb » et « shape-matching » ; après lancement, la première section ouverte est Performance.

## Heuristiques de Nielsen

Échelle positive : 0 absent/critique ; 4 excellent. Les dix heuristiques s’appliquent à cet outil interactif.

| # | Heuristique | Note | Preuve et limite |
|---|---|---:|---|
| 1 | Visibilité de l’état | 3 | Mode actif, outil sélectionné, chargement, valeurs et Pause → Reprendre visibles. `index.html:233`, `index.html:275`, `src/main3d.ts:746`. HUD trop chargé et feedback ordinaire sans région live (`index.html:274`). |
| 2 | Correspondance avec le monde réel | 2 | Bac, canard, robinet et « densité plus basse = ça flotte plus » sont parlants (`src/main3d.ts:1133`). Menu algorithmique, « Lissage champ — passes », « Renderer », « Narrow-range » exigent une expertise (`index.html:165`, `index.html:305`, `index.html:364`). |
| 3 | Contrôle et liberté | 3 | Pause, eau réinitialisée, recentrage, modes disponibles pendant chargement ; reset par section et global. `src/boot.ts:91`, `src/navigation3d.ts:30`, `src/panel.ts:292`. Pas d’annulation de suppression de scène repérée ; la RàZ du rendu 3D disparaît. |
| 4 | Cohérence et standards | 2 | Système visuel cohérent et contrôles HTML natifs. « 3D PBF » devient « PBF », « 3D PBF + solides » devient « Solides » ; « Eau » désigne un reset ; RàZ absente d’une section majeure. `index.html:169`, `index.html:233`, `src/main3d.ts:581`. |
| 5 | Prévention des erreurs | 2 | Curseurs bornés et changement de renderer désactivé pendant sa transition (`index.html:302`, `src/main3d.ts:594`). Densité élevée d’actions et reset global voisin du repli ; suppression persistée sans annulation repérée (`src/main3d.ts:1022`). |
| 6 | Reconnaissance plutôt que mémorisation | 2 | Liste d’objets et indices contextuels utiles (`index.html:189`, `src/main3d.ts:942`). Huit outils sans libellé visible ; raccourcis dispersés et termes Expert insuffisamment expliqués (`index.html:246`, `index.html:379`). |
| 7 | Souplesse et efficacité | 3 | Nombreux raccourcis, Simple/Expert persistant, commandes d’objets et réglages sauvegardés (`src/main3d.ts:1554`, `src/panel.ts:64`, `src/persist.ts:289`). Valeurs uniquement en sliders, parcours d’agitation/placement pas complet au clavier. |
| 8 | Esthétique et minimalisme | 3 | Bac très présent, palette cohérente, panneaux repliables. Performance ouverte en Simple ; petit HUD encyclopédique ; `R3D_OK` visible en bas à gauche dans les captures (`index.html:299`, `src/boot.ts:12`). |
| 9 | Identification et récupération d’erreur | 2 | Chargement protégé, bouton Réessayer ; un échec de changement de renderer conserve le précédent (`src/boot.ts:129`, `src/main3d.ts:604`). Messages GPU bruts ; erreur fatale affichant Reprendre sans action de réinitialisation du moteur à cet endroit (`src/main3d.ts:2530`). Évaluation sur sources, non reproduite. |
| 10 | Aide et documentation | 2 | HUD, titres d’outils, hints de densité et shortcuts. Pas de centre d’aide utilisateur dans la surface évaluée ; « chaque curseur est un terme de la formule » n’explique ni la formule ni l’effet attendu (`index.html:379`). |
| | **Total** | **24/40** | **Acceptable : améliorations UX significatives, base utilisable.** |

## Charge cognitive

Menu : trois options, composition claire, charge structurelle faible ; charge extrinsèque forte dans les mots et la comparaison de méthodes. Le texte de lancement rassure sur l’inactivité du GPU, mais n’aide pas à choisir le premier mode (`index.html:163`).

En 3D Simple, quatre échecs sur huit au checklist : **focus unique**, **découpage en petits groupes**, **hiérarchie de l’action principale**, **nombre minimal de choix**. Les groupes visuels existent ; le HUD conserve le contexte ; l’utilisateur peut agir sans passer par tous les réglages ; Simple/Expert et accordéons apportent une divulgation progressive réelle mais incomplète.

Points comptés au-dessus de quatre : huit outils simultanés (`index.html:246`), cinq réglages dans Performance en Simple (`index.html:302`), sept sections de panneau en Simple après filtrage 3D. En Expert, la section de rendu expose deux listes, dix-neuf sliders et une case sans sous-groupes (`index.html:361`). La capture 03 montre plus d’une quinzaine de sliders entièrement visibles simultanément, plus des lignes tronquées aux bords. La barre supérieure propose seize commandes réparties en quatre groupes : ces seize commandes ne sont pas assimilées à une décision unique, mais leur cumul explique la concurrence visuelle.

## Parcours et personnes

- **Jordan, débutant** : choisit entre trois technologies, découvre un bac séduisant, puis hésite entre huit pictogrammes et un panneau Performance. Le HUD donne le geste « glisser », mais le précède de la méthode et de références scientifiques. Il manque une recommandation « commence ici » et un petit premier geste lié à un résultat.
- **Alex, expert** : démarre vite et trouve de vrais accélérateurs. Il peut sauvegarder implicitement ses réglages et inspecter une scène. Il perd cependant du temps dans un ruban de dix-neuf sliders sans saisie numérique, recherche ou sous-groupes, et ne trouve pas le reset de la section Rendu 3D. La sauvegarde locale existe dans le code mais n’est pas expliquée dans la surface.
- **Sam, clavier/lecteur d’écran** : le lancement au clavier fonctionne et le focus est visible ; les outils ont des noms accessibles et un état pressé ; la liste d’objets donne une alternative à la sélection visuelle. Mais le canvas est exposé comme `image c`, sans nom de tâche ni focus explicite (`index.html:182`), et agiter/verser/positionner restent attachés au pointeur (`src/main3d.ts:1323`). Les touches de caméra ne constituent pas un équivalent complet de ces actions. La case Robinet est sans nom dans l’arbre AX (`index.html:337`).

Parcours émotionnel : premier creux au choix technologique ; pic à l’apparition du bac et du canard ; nouveau creux lorsque l’expérimentation devient réglage d’un modèle. Pause, Recentrer et réinitialisation de l’eau rassurent. La fin de session ne donne pas de repère visible sur ce qui sera conservé ou sur la manière de retrouver une expérience.

## Forces à préserver

1. **La scène porte le produit.** Grand bac, eau et canard donnent une prise immédiate sur les possibilités et une tonalité ludique compatible avec un outil technique.
2. **Des sorties simples existent.** Pause → Reprendre vérifié ; Recentrer, Eau et annulation d’un chargement via autre mode documentés dans le code.
3. **Le socle d’accessibilité et d’adaptation est réel.** Focus visible observé, boutons natifs avec noms accessibles, états pressés, régions de chargement annoncées, inspecteur d’objets et mode Simple/Expert. Il faut compléter ce socle.

## Cinq priorités concrètes

### P1 — Construire un vrai premier parcours Simple

**Problème :** la première décision et le premier panneau parlent d’implémentation. Menu 01 et scène Simple 02 ; `index.html:163`, `index.html:165`, `index.html:299`.

**Action :** nommer les cartes par expérience (« Jouer en 2D », « Explorer un bac 3D », « Eau et objets »), garder les méthodes en détail secondaire, recommander un départ ; en Simple ouvrir une section Expérience avec trois ou quatre actions et un choix qualité. Déplacer Particules, passes et résolution interne dans Expert. Afficher le nom de l’outil actif et rendre visibles les libellés des actions centrales ; grouper création d’objets et éclairage.

**Vérification :** un nouveau venu lance, agite, ajoute un objet et revient à un état connu sans devoir comprendre un sigle. Commandes suggérées : `$impeccable onboard`, `$impeccable clarify`, `$impeccable distill`.

### P1 — Donner un équivalent clavier à la manipulation centrale

**Problème :** menu et réglages accessibles, mais le cœur « agir sur l’eau » reste un geste de pointeur. `index.html:182`, `src/main3d.ts:1323`, `src/main3d.ts:1554`.

**Action :** nommer et rendre focalisable la scène ; proposer une impulsion/versement au point visé avec touches documentées ; permettre placement et déplacement de l’objet sélectionné via contrôles ou clavier ; nommer la case Robinet. Conserver les raccourcis et leur garde sur les champs existants.

**Vérification :** réaliser lancer → agiter → créer/sélectionner → déplacer → supprimer → recentrer uniquement au clavier, puis avec VoiceOver. Commande suggérée : `$impeccable harden`.

### P2 — Restaurer la réinitialisation propre au rendu 3D

**Problème observé et localisé :** les sections affichent RàZ sauf « Rendu 3D — hybride nappe+volume » une fois la scène chargée. `src/panel.ts:301` ajoute un bouton dans chaque summary ; `src/main3d.ts:581` affecte `summary.textContent` et détruit ce bouton. Capture 02 et arbre AX après chargement.

**Action :** modifier seulement le texte du titre dans un nœud dédié et préserver le bouton de section. Clarifier en parallèle « Eau » en « Réinitialiser l’eau » et conserver un nom cohérent pour la remise à zéro.

**Vérification :** modifier deux réglages de rendu, remettre uniquement cette section à zéro, confirmer que la caméra, les objets et les autres réglages restent intacts. Commande suggérée : `$impeccable harden`.

### P2 — Organiser Expert autour des effets et de la précision

**Problème :** longue colonne de dix-neuf sliders, sans sous-groupes ; relations entre valeurs et résultat visuel implicites. Capture 03 ; `index.html:378`.

**Action :** créer des sous-groupes de trois ou quatre réglages : surface, absorption/couleur, reconstruction/stabilité, éclairage. Ajouter saisie numérique pour la précision, unités utiles et une phrase indiquant l’effet de chaque paramètre. Garder les termes scientifiques pour ce public ; les relier au résultat. Placer la vue de diagnostic du groupe au même endroit.

**Vérification :** retrouver et comparer deux réglages associés sans parcourir toute la section ; saisir une valeur exacte au clavier. Commandes suggérées : `$impeccable layout`, `$impeccable clarify`.

### P2 — Rendre l’erreur GPU récupérable dans la même interface

**Problème sur sources :** un arrêt fatal affiche le message technique et transforme le bouton en Reprendre, mais ce bouton ne recrée pas le moteur ni ne nettoie l’erreur fatale. `src/main3d.ts:746`, `src/main3d.ts:2530`, `src/main3d.ts:2549`. Aucun incident provoqué lors de cette inspection.

**Action :** distinguer pause volontaire et panne ; afficher un message utilisateur avec « Relancer la scène », « Choisir un autre mode » et détails techniques repliés. Utiliser une annonce accessible. Masquer les logs tels que `R3D_OK` en usage normal.

**Vérification :** test contrôlé de perte de device, message explicite, relance ou changement de mode opérant, détails conservés pour diagnostic. Commande suggérée : `$impeccable harden`.

## Observations mineures et questions de conception

- Texte 9–12 px dans le chrome et cibles de toolbar 36 × 36 px ; à vérifier à 200 % et sur mobile, sans conclure à partir de cette capture bureau (`index.html:43`, `index.html:113`, `index.html:149`).
- « Options graphiques » contient aussi Bac, Robinet, Physique et Objets : titre trop étroit pour son contenu (`index.html:276`).
- Le reset de section est injecté dans un summary interactif ; vérifier le parcours clavier de cette composition dans les navigateurs ciblés (`src/panel.ts:301`).
- Question à porter dans la synthèse : si l’utilisateur ne touchait aucun paramètre pendant sa première minute, l’expérience serait-elle assez claire et satisfaisante ?
- Question à porter dans la synthèse : le public prioritaire vient-il pour jouer avec l’eau, apprendre la physique ou comparer des rendus ? Ce choix doit organiser les niveaux Simple et Expert.

Fin d’Assessment A. Serveur laissé tel que fourni ; tab créée fermée ; seuls ces fichiers de preuve et de notes ont été écrits. Le parent assure la synthèse finale et les questions à l’utilisateur.
