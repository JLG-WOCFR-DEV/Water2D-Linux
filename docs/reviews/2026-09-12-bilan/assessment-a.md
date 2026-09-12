# Évaluation A indépendante — Water2D

Évaluateur : `/root/design_review`. Cible : `/Volumes/Dev/Code/Water2D-Linux/index.html`, `src/boot.ts`, `src/panel.ts`, barres de scènes et bibliothèque. Lecture du code, des contrats C1 et du plan actif ; inspection CUA native dans un **nouvel onglet** sur `http://127.0.0.1:4186/`. Aucun détecteur, ancien rapport Impeccable ou résultat B consulté. Aucun fichier du projet modifié, test, build ou benchmark exécuté par A.

## Verdict de spécificité

**Le produit a une personnalité propre ; son interface se dilue dans l’accumulation de commandes.** Le bassin transparent, le canard, le robinet, la manipulation directe et les verbes français ancrent réellement Water2D dans un atelier aquatique. Ce n’est pas un tableau de bord générique avec des statistiques de remplissage. La scène 3D a été vue : bac central en trois quarts, eau cyan claire et petit canard jaune, sur fond lumineux. Elle constitue l’identité la plus forte de l’app.

L’accueil est cohérent mais essentiellement textuel : deux rangées de cartes presque identiques, aucune représentation de ce que chaque expérience permet de faire. Les dimensions, moteurs et intentions pédagogiques arrivent côte à côte. La grande possibilité de design consiste à **faire commencer l’expérience avant de faire administrer l’atelier** : un départ recommandé très clair, puis des commandes qui suivent l’action de l’utilisateur. Pas besoin de remplacer la palette ni d’ajouter des effets décoratifs.

## Scores Nielsen

Scores de l’interface actuelle, intégrant lecture source et preuves navigateur ci-dessous. Les comportements uniquement lus dans le code sont signalés ; aucune prétention à une validation complète des interactions physiques. Les dix heuristiques s’appliquent à cet outil interactif.

| # | Heuristique | /4 | Justification |
|---|---|---:|---|
| 1 | Visibilité de l’état | 2 | Chargement, erreur et état actif explicites ; HUD masqué par Objets, bibliothèque sans états inactifs/en cours. |
| 2 | Correspondance avec le monde réel | 3 | Agiter, Ajouter, Robinet, Nager sont concrets ; « Eau + objets » suggère à tort que le bassin normal n’en contient pas, « solides à particules » reste opaque. |
| 3 | Contrôle et liberté | 3 | Échap, Recentrer, Annuler/Rétablir et restauration de suppression existent ; parcours bibliothèques/modales encore imparfait. |
| 4 | Cohérence et conventions | 2 | Système visuel cohérent ; modales annoncées mais focus libre, Effacer rangé dans Ajouter, capture UI ambiguë. |
| 5 | Prévention des erreurs | 2 | Bornes et saisie numérique validée ; sauvegarde ambiguë et boutons de bibliothèque sans sélection toujours actifs. |
| 6 | Reconnaissance plutôt que mémoire | 2 | Boutons principaux nommés ; panneau replié sans nom visible, aide gestuelle partiellement cachée, détails de bibliothèque à inférer. |
| 7 | Souplesse et efficacité | 3 | Raccourcis, sélection par liste, saisie numérique, historique ; déplacement de focus et opérations de bibliothèque ralentissent l’usage expert. |
| 8 | Esthétique et minimalisme | 2 | Scène dominante sur desktop et palette sobre ; 23 contrôles au premier niveau, chrome mobile sur plus de la moitié de l’écran. |
| 9 | Diagnostic et récupération | 2 | Erreur claire, diagnostic replié, Réessayer disponible ; reprise observée restée en chargement jusqu’à fin de la visite, commandes non opérantes encore actives. |
| 10 | Aide et documentation | 2 | Aide visible et phrases utiles ; onze puces hétérogènes en 3D, focus initial sur Fermer fait défiler le début hors vue. |
| **Total** | | **23/40** | **Acceptable, améliorations UX significatives nécessaires.** |

## Points forts

1. **Le bac et la manipulation font le produit.** L’eau, le canard et les objets permettent de comprendre la promesse sans connaître le solveur. La 3D ne ressemble pas à un écran d’administration.
2. **Le laboratoire est réellement à la demande.** Au premier lancement, les panneaux sont repliés ; paramètres physiques et rendus avancés sont derrière Laboratoire. Les contrôles simples sont nommés, le contraste des textes principaux est visuellement lisible. Sources : `src/panel.ts:497`, `index.html:104`, `index.html:534`.
3. **La base des retours et récupérations existe.** Chargement visible, erreur compréhensible, détails techniques repliés, vrai bouton Réessayer, annulation d’édition, Échap et recentrage. Les réglages graphiques ont une liste de domaines explicite, qui évite de réinitialiser involontairement le solveur. Sources : `src/boot.ts:167`, `src/panel.ts:11`, `src/panel.ts:603`.

## Priorités

### [P1] Le chrome mobile prend la place de l’eau

**Preuve navigateur.** Sur le bassin 3D en interface Simple, `#modebar` mesure **115,39 px sur 1280×720**, puis **488 px sur 390×844**, soit **57,8 % de la hauteur mobile**. Le petit écran affiche huit rangées de commandes avant le contenu : modes, outils, aide/son/ambiance, robinet, lecture, historique, fichiers, caméra. Les commandes totalisent 23 contrôles, dont deux boutons d’historique initialement désactivés. La capture mobile a été prise après le timeout, pendant le chargement de reprise ; sa géométrie est celle du chrome 3D, indépendante du rendu physique.

**Pourquoi.** Le parcours « jouer avec l’eau » commence par chercher dans les commandes ; le bassin disponible est trop réduit sur téléphone. Le passage à 44 px des cibles améliore leur atteignabilité mais le simple retour à la ligne n’est pas une composition mobile.

**Correction.** Conserver au premier niveau Agiter, Ajouter, Pause et Recentrer ; regrouper Scène (import/export/bibliothèque/capture) derrière une seule entrée, présenter l’expérience comme un choix courant plutôt que trois boutons permanents et faire apparaître l’historique lorsque l’édition commence. Placer les commandes de manipulation dans une barre compacte compatible avec le pouce. Conserver les labels usuels. Vérifier une vraie zone manipulable du bac aux dimensions contractuelles, pas seulement l’absence de débordement CSS.

Sources : `index.html:39`, `index.html:379`, `index.html:417`, `index.html:247`. Le contrat demande « barre compacte » et canvas manipulable, `docs/contracts/ui-settings-v1.md:76`.

Commande suggérée : `$impeccable adapt`, puis `$impeccable distill`.

### [P1] Les dialogues ne tiennent pas leur contrat clavier

**Reproduction navigateur.** Ouvrir Aide → focus placé sur Fermer → Tab. Le focus passe sur `panelToggle` (« Afficher les options graphiques ») tandis que `helpDialog.hidden` reste `false`. L’aide porte pourtant `aria-modal="true"`. La bibliothèque utilise la même structure déclarée modale et ne prévoit ni piège de focus ni inertie de l’arrière-plan : ce second cas est une preuve source, non un test live complet.

**Effet supplémentaire observé.** À 1280×720, focaliser Fermer fait défiler le dialogue de sorte que le titre est rogné à l’ouverture. Après panne puis Réessayer, le canvas recréé ne porte plus `aria-describedby="sceneSummary"` : absence confirmée dans le DOM ; `copyCanvasIdentity` ne recopie que le nom et tabindex.

**Pourquoi.** Un utilisateur clavier peut sortir de la surface active sans la fermer. Le lecteur d’écran reçoit une structure modale qui ne correspond pas au focus réel ; la description du bassin disparaît après une transition.

**Correction.** Utiliser un vrai dialogue modal avec focus contenu, arrière-plan inerte, fermeture Échap et retour au déclencheur, ou assumer explicitement un panneau non modal. Focaliser le titre/point de départ avec `preventScroll` plutôt que le bas d’une longue aide. Préserver les attributs accessibles du canvas à chaque remplacement. Vérifier ouverture, Tab/Maj+Tab, Échap, retour de focus et changement de mode.

Sources : `index.html:483`, `index.html:502`, `src/panel.ts:528`, `src/panel.ts:70`, `src/panel.ts:385`, `src/sceneLibraryBar.ts:85`.

Commande suggérée : `$impeccable harden`.

### [P1] La bibliothèque confond enregistrer, sélectionner et créer une copie

**Preuve source, non reproduite en live à cause de la reprise GPU inachevée.** Le bouton Enregistrer appelle toujours `saveLibraryDocument(...)`, qui alloue un nouvel identifiant : sélectionner une scène puis Enregistrer crée une seconde entrée, sans possibilité de mettre à jour celle sélectionnée. Le même champ Nom sert à nommer une nouvelle sauvegarde et renommer une entrée existante. Ouvrir, Dupliquer, Renommer et Supprimer restent activés sans sélection et retournent immédiatement sans retour visuel. `paint()` remplace tous les boutons de lignes après chaque sélection : la ligne focusée est donc détruite.

**Cas de capacité trompeur, établi par source.** La liste et le compteur sont filtrés sur le mode courant, mais le plafond de 12 est global. Douze scènes 2D peuvent produire une bibliothèque 3D affichant **0 / 12**, avec un refus « Bibliothèque pleine ». Aucune liste transversale ne permet de comprendre le stockage depuis cette vue.

**Pourquoi.** La fonction qui doit rendre la scène durable oblige à deviner ce qui va être créé ou modifié. Les sauvegardes homonymes et les actions silencieuses minent la confiance au moment de conserver son travail.

**Correction.** Séparer « Enregistrer une nouvelle scène » de « Mettre à jour [nom] » ; placer les opérations d’une entrée auprès de celle-ci ; désactiver avec explication les opérations sans cible ; conserver la ligne et son focus pendant la sélection ; annoncer le nombre global ou rendre les modes consultables. Pendant capture/sauvegarde, exposer l’état occupé au lieu d’ignorer les clics supplémentaires.

Sources : `index.html:502`, `src/sceneLibraryBar.ts:99`, `src/sceneLibraryBar.ts:139`, `src/sceneLibraryBar.ts:153`, `src/sceneLibraryBar.ts:162`, `src/sceneLibraryBar.ts:208`, `src/sceneLibrary.ts:143`.

Commande suggérée : `$impeccable clarify`, puis `$impeccable harden`.

### [P2] La première instruction est physiquement recouverte

**Preuve navigateur.** À 1280×720, HUD : x=12, y=126, largeur=197,14, hauteur=30,80. Bouton Objets replié : x=12, y=128, 44×46. L’icône couvre le début de « Glissez sur l’eau pour l’agiter ». Sur 390×844, HUD et Objets commencent tous deux à x=8, y=496 ; même collision. Les captures desktop et mobile le montrent.

**Pourquoi.** Le message qui doit aider au premier geste devient moins lisible précisément lorsque les panneaux sont repliés pour simplifier l’expérience. Le défaut se reproduit aussi sur le message de chargement.

**Correction.** Réserver une place au HUD dans la composition plutôt que lui donner la même origine que l’inspecteur ; décaler selon l’état replié/ouvert ou l’intégrer à la barre contextuelle de l’outil. Vérifier le texte entier pour Agiter, Ajouter, pause, erreur et sélection.

Sources : `index.html:38`, `index.html:261`, `index.html:264` et règles de l’inspecteur replié.

Commande suggérée : `$impeccable layout` / `$impeccable polish`.

### [P2] L’accueil explique les variantes techniques avant de montrer l’expérience

**Preuve navigateur/source.** Six cartes textuelles dans deux groupes de trois ; « Bassin 3D » recommandé et « Eau + objets » sont voisins alors qu’un canard est déjà visible dans le bassin 3D. « Solides à particules » n’explique pas la différence d’action ou de résultat pour un débutant. Sur mobile, les expériences guidées commencent sous les trois cartes de moteurs.

**Pourquoi.** L’utilisateur choisit une architecture qu’il ne connaît pas avant de toucher l’eau. Le beau bassin vu après le lancement est absent de l’écran qui doit donner envie d’entrer.

**Correction.** Faire du bassin recommandé une entrée visuelle avec un aperçu statique natif du produit, utilisable sans démarrer le GPU ; garder les variantes visibles mais secondaires, expliquées par ce que l’on peut faire. Reformuler « Eau + objets » avec sa différence expérimentale réelle. Faire des expériences guidées une alternative « découvrir avec un objectif » plutôt qu’une seconde grille visuellement équivalente.

Sources : `index.html:278`, `index.html:293`, `index.html:298`. Palette et actifs existants à conserver conformément au plan, sans nouvelle identité décorative.

Commande suggérée : `$impeccable onboard` / `$impeccable clarify`.

## Charge cognitive

**Atelier : charge élevée selon la grille Impeccable, 4 échecs sur 8.** Cette grille est un outil d’évaluation, pas une mesure cognitive faite auprès d’utilisateurs.

| Item | Résultat | Preuve |
|---|---|---|
| Focalisation unique | Échec | Le premier geste côtoie 23 contrôles et, sur mobile, huit rangées de chrome. |
| Découpage en petits groupes | Échec | Ajouter contient six choix, dont Effacer ; bibliothèque propose cinq actions puis deux captures avant les entrées. |
| Groupement visuel | Réussi | Proximité, bordures et groupes distincts rendent outils, lecture, scène et caméra identifiables. |
| Hiérarchie visuelle | Échec | Nombreuses pilules de poids similaire ; modes, ambiance et sauvegarde rivalisent avec le geste principal. |
| Une chose à la fois | Réussi avec réserve | Le bassin accepte un geste direct et le laboratoire n’est pas nécessaire ; les cartes guidées proposent trois actions. |
| Choix minimaux | Échec | Six possibilités initiales, six dans Ajouter, opérations de bibliothèque presque toutes visibles d’emblée. |
| Mémoire de travail | Réussi avec réserve | Outil et scène restent visibles ; le HUD contextuel constitue une bonne aide lorsqu’il n’est pas masqué. |
| Divulgation progressive | Réussi | Paramètres avancés et inspecteur se replient ; manque surtout au chrome et à la bibliothèque. |

## Parcours émotionnel

L’accueil rassure par une phrase simple et un départ recommandé. L’apparition du bassin et du canard est le moment fort : elle justifie la promesse de jeu. La vallée est l’interface permanente, surtout mobile ; l’utilisateur retrouve le poids d’un logiciel technique au-dessus d’un jouet aquatique. La sauvegarde devrait constituer une fin claire (« cette scène est à moi, je la retrouverai »), mais ses homonymes et états implicites fragilisent ce dernier moment. L’erreur rencontrée est formulée calmement et le diagnostic reste secondaire ; le retour à un chargement sans achèvement observé empêche toutefois de valider une bonne récupération de bout en bout.

## Personas

- **Jordan, première visite.** Comprend Agiter et Ajouter ; hésite entre Bassin 3D et Eau + objets alors que les deux comportent des objets. L’aide du premier geste commence derrière le bouton Objets. Sur téléphone, l’atelier semble d’abord être un menu. La découverte guidée est plus pédagogique mais arrive sous les choix techniques.
- **Sam, navigation clavier/lecteur d’écran.** Les contrôles nommés, états pressés et focus visible constituent une base utile. Aide annonce une modale mais Tab en sort ; après reprise le canvas perd sa relation au résumé. La bibliothèque reconstruit la ligne au moment de la sélectionner, avec perte probable du focus — ce dernier point est prouvé par structure source, pas par lecteur d’écran lancé.
- **Alex, utilisateur régulier.** Bénéficie de raccourcis, historique, saisie numérique et recentrage. Le coût vient de l’organisation de la bibliothèque : Enregistrer crée toujours une entrée, le même Nom sert à plusieurs opérations, les scènes des autres modes sont invisibles dans le compteur. L’aide réunit commandes de déplacement, édition, fichiers, scènes et audio dans une seule liste.

## Observations secondaires

- « Effacer » est placé dans Ajouter (`index.html:399`) : incohérence lexicale facile à retirer sans augmenter la barre principale.
- Le nom « Options graphiques » contient aussi Volume et Composer le bassin, dont le niveau d’eau réinitialise une distribution physique (`index.html:553`, `index.html:560`) ; « Réglages » serait plus fidèle, avec groupes clairement séparés.
- « Capturer + UI » recompose une bande Water2D et le HUD ; cela ne capture pas les contrôles visibles de l’interface (`src/frameCapture.ts:105`). Préférer un libellé fidèle à cette sortie si elle est intentionnelle.
- Copie du diagnostic sans confirmation visible ni gestion d’échec du presse-papiers (`src/boot.ts:215`).
- La promesse « scènes … sans l’eau » est honnête et utile. La rendre plus explicite au premier enregistrement éviterait d’attendre un replay de l’instant exact.

## Incident runtime et limites de preuve

Le navigateur natif sélectionné est **Codex In-app Browser**, viewport desktop initial 1280×720. La scène 3D a réellement affiché le bassin, son eau et le canard. Ensuite, avant une manipulation physique, l’interface a affiché **« La simulation s’est arrêtée »**, avec diagnostic **« GPU timeout »**. Ouvrir Ajouter a coïncidé avec la découverte de l’erreur ; aucune causalité entre ce clic et le timeout n’est démontrée. Une seule tentative Réessayer a été faite. Elle est restée en chargement pendant le reste de l’inspection, supérieure à une minute ; l’évaluation a été arrêtée sans nouvelle tentative.

Conséquences : **le parcours physique complet et les opérations live de bibliothèque ne sont pas validés par A**. L’UI d’aide, les dimensions responsive, le chevauchement du HUD et les attributs DOM ont été vérifiés dans les états explicités. Les constats de bibliothèque sont issus du code. Pas d’inspection active 2D/flex, pas de lecteur d’écran complet, pas de mesure instrumentée de contraste, pas de performance ni de jugement sur toute la qualité de rendu à partir d’une image.

La campagne A n’a commencé qu’après `CPU_DONE`, avec créneau GPU exclusif accordé par le parent. Le viewport temporaire a été réinitialisé. Retour à l’accueil constaté, puis onglet A fermé ; GPU libéré. Captures CUA affichées dans les sorties d’outil ; aucun fichier PNG autonome n’a été émis par l’API utilisée. Aucun changement roadmap ni démarrage G15.

## Questions utiles à la décision produit

1. Le succès de la première minute est-il principalement de jouer avec une belle eau, de composer une scène durable, ou de comprendre une loi physique ? La barre doit donner priorité à l’un de ces parcours.
2. Une scène sauvegardée doit-elle représenter une composition d’objets ou l’instant d’eau exact que l’utilisateur vient de créer ? L’interface et la capture doivent rendre ce contrat évident.
3. Pour un téléphone, quelles quatre commandes doivent rester présentes pendant que le doigt agit sur l’eau ?

Ces questions sont remises au parent pour le close Impeccable ; A n’interroge pas directement l’utilisateur.
