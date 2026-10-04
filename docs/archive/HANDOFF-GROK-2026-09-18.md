# Handoff Grok — fiabiliser l’atelier Water2D

18 septembre 2026. Remise demandée par Jérôme après le [bilan du 17 septembre](BILAN-2026-09-17.md). **Commencer par A17-1a, la fidélité de l’inspecteur.** Ce document prépare le travail de Grok ; aucun correctif applicatif n’a été exécuté pendant la remise.

## 1. Mission et point de départ

Faire progresser l’atelier existant par petits correctifs démontrables. Le résultat attendu est une UI dont les valeurs, messages, commandes et cadrages correspondent au comportement réel. Ne pas refaire les moteurs ou le design global.

Lire dans cet ordre :

1. [AGENTS.md](../../AGENTS.md), puis ce handoff.
2. [ROADMAP.md](ROADMAP-2026-10-03.md), sections J1 et A17-4 uniquement pour commencer.
3. [Parcours illustré](../reviews/2026-09-17-bilan/README.md), captures 03 à 10.
4. Les fichiers et tests du sous-lot en cours, indiqués ci-dessous.

Source de départ : HEAD `256f7d3d66def8a3ba4f4b89e7b0597da0d95c98` **plus le workspace modifié et ses fichiers non suivis**. Le commit seul n’est pas la version examinée. `src/confineBox3.ts`, notamment, fait partie des corrections locales. Ne pas nettoyer, réinitialiser, écraser ou stasher globalement ce workspace pour « repartir propre ».

Baseline exécutée le 17 septembre : lint + build + **835/835 tests dans 117 fichiers**, job Portly `tmp_147c3bde`, sortie 0. Preuve : [journal](../reviews/2026-09-17-bilan/validation-portly.log). Les sources/build sont identifiés par le [manifeste du bilan](../reviews/2026-09-17-bilan/manifest.json). La [fiche de remise](../reviews/2026-09-18-grok-handoff/README.md) et son manifeste permettent de détecter une divergence au départ. Aucun nouveau test logiciel/GPU n’est revendiqué pour la remise documentaire.

L’ancien handoff du 13 septembre et l’ancienne roadmap sont historiques. **Ne pas reprendre « avant L4 », G15 ou le son comme prochain travail.** G16–G21/G15, O1–O3, R2, C7 headed, M9, R1 confinement, U2, L4b et U3 sont déjà livrés dans leurs périmètres.

## 2. Répartition et ordre d’exécution

| Sous-lot | Travail confié à Grok | Critère pour passer au suivant |
| --- | --- | --- |
| **A17-1a** | Fidélité du champ de densité et isolation des modifications d’inspecteur | Valeurs cohérentes, taille sans modification cachée de densité, undo/redo/export vérifiés |
| **A17-1b** | Cycle de vie des confirmations et erreurs UI | Aucun message du mode précédent ; aucun ancien minuteur effaçant un message récent |
| **A17-1c** | Textes de sélection et distinction des modes | Textes exacts sur scène neuve/restaurée, inspecteur ouvert/fermé, nage |
| **A17-2a** | Libellé visible de sauvegarde et hiérarchie locale de la bibliothèque | Bouton réellement visible après initialisation des icônes, compact et clavier vérifiés |
| **A17-2b** | Vérification des autres actions et accessibilité | Corrections justifiées par cas précis ; limites d’accessibilité déclarées |
| **A17-3** | Cadrage après resize et parcours compact | Vue générale récupérée sans téléportation de la nage ni perte des vues volontaires |
| **A17-4 UI** | Compléter les preuves comportementales d’annulation/capture et parcours d’erreur | Matrice de preuves, défauts backend transmis à Codex, pas de clôture globale sans preuve |
| **A17-5 préparation** | Préparer fiches et instructions d’essais utilisateurs | Protocole prêt ; les résultats restent ouverts jusqu’aux vraies sessions |
| **A17-6 préparation** | Documenter/remettre une version locale reproductible | Snapshot exact et preuve d’installation/build ; pas de publication implicite |

Ne pas mêler les sous-lots dans un gros diff. Après chaque sous-lot vert, consigner résultat, fichiers, preuves et limites puis poursuivre le suivant indépendant. Une preuve nécessitant un humain ou un appareil absent reste ouverte ; elle ne doit pas bloquer les préparatifs indépendants.

**Codex conserve** les contrats numériques/GPU, les tolérances, les changements de solveur et le backend stockage/readback. Fichiers protégés du [contrat D1/D2](../contracts/library-capture-2026-09-12.md) : `src/sceneLibrary.ts`, `src/frameCapture.ts`, `tests/libraryIntegrity.test.ts`, `tests/frameCaptureLifetime.test.ts`. Grok peut les lire, exécuter leurs tests et fournir un reproducteur, pas modifier leur transaction, leur format ou leur synchronisation dans ce handoff.

A17-7/A17-8, optimisation des shaders, changement de preset/renderer par défaut et qualifications p95 ne font pas partie de la file autonome de Grok. A17-9/A17-10 attendent les preuves et décisions prévues dans la roadmap.

## 3. A17-1a — Densité : corriger la représentation sans changer la physique

### Cause établie par la lecture du code

- `src/buoyancy.ts` définit `DEFAULT_DUCK_DISPLACEMENT_RATIO_3D = 0.34`, balle = 0.58. `tests/buoyancy.test.ts` protège ces valeurs.
- `Sim3D.dropBody` utilise ces constantes. Le canard 3D à 0,34 est donc intentionnel.
- `index.html`, `#insp_ratio` : minimum 0,35, maximum 1,15, pas 0,01.
- `fillInsp3` dans `src/main3d.ts` écrit `b.ratio` dans le range, mais affiche séparément `b.ratio.toFixed(2)`. Le navigateur ramène le range sous son minimum à 0,35, tandis que le texte reste 0,34.
- `applyInsp3` est appelé **aussi bien par Densité que par Taille** et relit les deux champs. Il réécrit systématiquement `b.ratio` avec un clamp minimum 0,35. Cela explique le risque de mutation physique lors d’une simple édition de taille. Cette mutation doit être reproduite et mesurée avant de la déclarer corrigée.
- `src/main.ts` possède la même forme de remplissage/application pour la 2D. L’élément DOM est partagé entre modes : un réglage d’attribut laissé par le 3D peut affecter le mode suivant.

### Nuance physique à ne pas perdre

En 3D, `ratio` est une masse rapportée au **volume sphérique de référence**, pas directement la densité du mesh canard. Le proxy canard occupe environ 56 % de cette sphère : 0,34 correspond à une densité effective proche de 0,61 selon le commentaire de `buoyancy.ts`. Ne pas remplacer 0,34 par 0,61, 0,35 ou la valeur 2D 0,68. Ne pas « harmoniser » les masses des trois modes.

Le parseur de `sceneDocument.ts` accepte une valeur finie pour `ratio` ; il ne limite pas tous les documents importés à la plage du slider. **Plage d’édition UI et contrat de fichier ne sont pas la même chose.** Ne pas ajouter un clamp à l’import/export pour simplifier ce ticket.

### Stratégie recommandée

1. Reproduire sur un canard neuf 3D, en pause : relever `ratio` du document, texte et `valueAsNumber` du contrôle. Relever à nouveau après modification de taille uniquement.
2. Permettre au contrôle 3D de représenter au moins la valeur nominale 0,34, sans changer `buoyancy.ts`. Configurer explicitement la plage à l’entrée/sélection du mode concerné ; rétablir la plage 2D au passage en 2D. Ne pas se contenter d’un remplacement global de `min` dans HTML.
3. Distinguer **synchronisation modèle → UI** et **édition utilisateur → modèle**. Le remplissage du panneau ne doit provoquer ni modification de scène ni commande d’historique.
4. Une édition de Taille ne doit écrire que la taille ; une édition de Densité ne doit écrire que la densité. Conserver les effets requis du champ concerné (`_bodyDirty`, rendu, persistance, historique). Éviter de dupliquer tout le bloc objets/lampes/robinet.
5. Lire les nombres avec un contrôle explicite de finitude. `parseFloat(value) || ancien` ne distingue pas une valeur zéro et une entrée invalide. Une valeur absente/invalide ne doit pas écrire un NaN ni déclencher une normalisation de l’autre champ.
6. Préserver les valeurs finies importées même hors plage ou hors pas lorsqu’on ne les édite pas. Si le range ne peut pas les représenter fidèlement, afficher l’état hors plage et la valeur conservée, ou utiliser une représentation explicite appropriée ; **ne pas montrer un range normalisé comme s’il était la valeur réelle**. Définir ce cas dans le petit contrat UI avant le patch. Si une modification du format ou de la physique semble nécessaire, transmettre ce cas à Codex.
7. Conserver les identifiants d’objets, le regroupement d’un geste d’édition dans l’historique et les captures `from`/`to`. Voir `modifySnapshot` dans `sceneEdit.ts`, `editHistory.ts` et les handlers `endInspModify`.

### Matrice minimale de preuve

| Cas | Résultat attendu |
| --- | --- |
| Canard neuf 3D, ouverture/fermeture du panneau | Ratio 0,34 inchangé ; texte et contrôle concordants |
| Taille 30 → 35, puis undo/redo | Taille restaurée/rétablie ; ratio inchangé à chaque étape |
| Densité éditée volontairement, puis undo/redo | Seule la densité change ; historique cohérent |
| Balle 3D ; canard et balle 2D | Valeurs nominales propres à chaque mode préservées |
| 3D → 2D → flex → 3D | Attributs du contrôle configurés pour le mode courant, pas hérités par accident |
| Composition avec ratio fini hors plage ou hors pas (ex. 0,3437) | Sélection, modification de taille, export/réouverture ne normalisent pas silencieusement le ratio |
| Champ invalide au niveau du helper/handler | Pas de NaN, de corruption de l’objet ou de commande d’historique parasite |

Tests proches : `tests/buoyancy.test.ts`, `tests/sceneDocument.test.ts`, `tests/scenePersist.test.ts`, `tests/editHistory.test.ts`, `tests/sceneEdit.test.ts`. Ajouter un test ciblé du comportement corrigé. Une assertion `toContain('min="0.34"')` ne protège pas contre l’écriture implicite à 0,35.

**Interdits spécifiques** : modifier le shader de flottabilité, assouplir `buoyancy.test.ts`, convertir les anciens documents, arrondir la donnée physique parce que le libellé est à deux décimales, changer tous les champs de l’objet à chaque événement.

## 4. A17-1b — Messages : séparer ancien succès, erreur active et opération abandonnée

### Le défaut et la frontière

La capture 09 du bilan montre « Scène ajoutée à la bibliothèque » après passage en 2D. `publishSceneFileStatus` dans `hudCopy.ts` écrit dans `#sceneFileStatus` et relaie vers `#actionStatus`. Ces éléments vivent dans le DOM commun. `sceneLibraryBar.ts` écrit aussi `#libraryStatus`. `boot.startMode` change de génération, abandonne le mode sortant puis charge le suivant.

Ce défaut peut être un **texte déjà affiché qui reste présent**. Ce n’est pas à lui seul la preuve qu’une promesse obsolète a écrit après l’abandon : R2 protège déjà plusieurs continuations. Ne pas réécrire le backend pour effacer un ancien texte.

### Politique UI à fixer puis implémenter

- Au changement de mode, invalider les messages opérationnels du mode sortant à la frontière de transition, avant que le nouveau mode ne publie ses propres résultats.
- Un succès peut expirer après une durée documentée ou être remplacé par l’action suivante. Une erreur utile reste lisible jusqu’à nouvelle action, acquittement ou changement de contexte approprié. Une erreur de chargement/GPU (`loadStatus`) n’est pas un toast de succès.
- Une opération en cours ne devient pas un succès par simple expiration. Ne pas annoncer l’effacement d’un message comme une nouvelle action à chaque frame.
- Si des minuteurs sont ajoutés, associer chaque publication à un identifiant/révision. Le callback ne peut effacer le message que si cet identifiant est encore courant. Annuler le minuteur lors d’un remplacement/abandon ; vérifier aussi l’identité, car un callback déjà en file peut encore s’exécuter.
- Garder `bootGen` et `AbortSignal` existants. Ne pas créer un deuxième système concurrent pour décider quel mode est vivant.

Pseudo-logique, **contrat et non patch à copier aveuglément** :

```text
publication A -> révision 12 -> timer A(12)
publication B -> révision 13 -> annuler timer A
si timer A arrive malgré tout : 12 != révision courante -> aucun effet
changement de mode -> invalider la révision et les messages du mode sortant
publication nouveau mode -> nouvelle révision
```

**Preuves** : succès A puis B avant expiration A ; A puis erreur B ; succès puis changement de mode ; changement pendant opération ; ancien callback après nouveau message. Vérifier texte visible et annonces accessibles. Utiliser des horloges contrôlées pour les tests de minuteurs, pas de longs `sleep`.

## 5. A17-1c / A17-2 — Textes et commandes réellement visibles

### Consignes et accueil

`selectionHud` et `tapHud` suggèrent d’ouvrir l’inspecteur même quand il est ouvert. La correction la plus simple peut être une phrase valable dans les deux états ; ne pas ajouter une machine d’état de panneau pour une seule phrase si elle n’est pas nécessaire. Préserver `contextHud3D` : en nage, un outil de pose garde sa consigne ; Agiter conserve l’aide de nage (L4b).

L’accueil doit expliquer un bénéfice réel de chaque mode. Vérifier les routes `2d`, `pbf`/`3d`, `flex`, la sélection de solver dans `boot.ts` et les états initiaux/restaurés avant de rédiger. Les deux modes 3D peuvent contenir un canard ; supprimer la distinction « ici vous les ajoutez » si elle induit une promesse fausse. Ne pas retirer le canard de flex pour faire correspondre le produit au texte.

### Piège des icônes

`setActionIcon` dans `src/actionIcons.ts` fait `replaceChildren(svg, span.sr-only)`. Un texte ajouté seulement dans le HTML sera donc **remplacé au démarrage**. De plus, `#libraryActions .icon-action` impose `width:44px; padding:0`.

Pour rendre « Ajouter une copie » visible : prévoir une exception explicite pour une action avec icône **et texte**, appliquée par le helper et compatible avec les styles. Garder nom accessible, icône décorative, focus et états `disabled`. Ne pas rendre tous les `.sr-only` visibles et ne pas supprimer globalement la compacité des autres boutons.

**Preuves** : label visible après initialisation, ouverture/fermeture, mode changé et état occupé ; bouton non tronqué à 320/390 px ; Tab/Entrée/Espace/Echap et retour de focus. Préserver noms et ids persistés. La bibliothèque doit continuer à annoncer composition/réglages sans état instantané de l’eau, plafond 12, copie distincte de duplication, capture avec titre/légende distincte d’une capture des panneaux HTML.

A17-2b : vérifier les autres actions avec les observations de l’audit. Ne pas déplacer Eau/Particules/Splash ou masquer le laboratoire au nom d’une préférence personnelle. Mesurer les contrastes si on les revendique ; une capture ne qualifie pas un lecteur d’écran. L’essai humain reste séparé.

## 6. A17-3 — Caméra et resize : préserver l’intention de l’utilisateur

### Ce qui est observé et ce qui ne l’est pas

Captures 07/08 : après passage de 1280×720 à 390×844, le bac est tronqué ; Recentrer le rend entier. Cela ne prouve pas un défaut de démarrage à froid mobile. Tester les deux parcours.

`applyRes3` dans `main3d.ts` redimensionne aussi en réponse à la résolution graphique et à l’auto-qualité. Il possède des gardes `gpuFramePending`, `rendererSwitchPending` et `resizeDeferred`. **Ce callback n’est pas exclusivement un changement de format de fenêtre.** Y appeler aveuglément Recentrer déplacerait la caméra lors d’un changement de qualité.

`recenterCamera3D` dans `navigation3d.ts` recalcule distance et cible, remet yaw/pitch et force `flyEye = null`. C’est une action explicite de récupération, pas une fonction neutre de resize. En immersion, le wrapper `recenterCamera` de `main3d.ts` utilise au contraire `aimUnderwaterSnell3D`, sans déplacer l’œil.

### Algorithme à borner avant modification

Distinguer au minimum trois situations :

| Situation | Comportement de resize recommandé |
| --- | --- |
| Vue générale par défaut ou après Recentrer explicite | Adapter le cadrage au nouvel aspect, sans réinitialiser simulation ni sélection |
| Vue orbitale volontairement zoomée/panoramiquée ou caméra restaurée/importée | Préserver la vue ; garder Recentrer accessible |
| Nage / `flyEye` présent | Préserver œil, mode et direction ; ne pas téléporter l’utilisateur hors de l’eau |

Préférer un état UI explicite « suit le cadrage général » à une heuristique magique du type `distance > 600`. Initialiser cet état selon l’origine de la caméra, le quitter lors d’une manipulation volontaire, le réactiver par Recentrer en orbite. Ne pas créer un champ de scène persisté/versionné pour cela dans ce lot. Ne pas oublier les commandes clavier et les restaurations de caméra.

La fonction de cadrage peut réutiliser le calcul existant basé sur le volume du bac et le champ de vue ; elle doit être testable sans GPU. Si elle modifie une caméra volontaire ou la nage, le contrat est violé. Un changement de DPR/échelle de rendu à aspect CSS identique doit laisser la caméra intacte. Enchaîner plusieurs changements de taille doit utiliser les dernières dimensions, jamais appliquer tardivement une ancienne pose.

Conserver la sérialisation des ressources GPU existante, la pause et l’invalidation du rendu. Ne pas redémarrer la simulation pour reconstruire la caméra.

**Matrice** : 320×568, 390×844, 568×320, 1280×720 ; démarrage froid, rotation/resize, mode nage, zoom volontaire, scène restaurée, pause, changement de qualité sans resize CSS. Rejouer Objets/Réglages/pad avec U3 conservé. CPU `navigation3d`, puis UI sur un seul GPU déclaré. Si un tactile réel manque, le dire ; ne pas utiliser une largeur de viewport comme preuve tactile.

## 7. A17-4 UI — Annulation : compléter la preuve sans réécrire le readback

### Modèle mental obligatoire

Une promesse ne s’arrête pas parce qu’un `AbortSignal` a été abandonné. Après un `await`, son code peut encore reprendre. Et les boutons de l’ancien et du nouveau mode sont les **mêmes nœuds DOM**. Un ancien `finally` qui les réactive peut casser une opération du nouveau mode.

R2 a déjà ajouté des contrôles dans `libraryOp.ts` et `sceneLibraryBar.ts` : préserver ces gardes. Une capture de succès nominal, un helper testé seul et un test avec GPU réel sont trois preuves différentes.

Chronologie à tester explicitement :

```text
mode A : copie/capture démarre -> pixels en attente
bascule vers B : signal A abandonné, contrôles repris par B
mode B : nouvelle opération démarre -> contrôles occupés
promesse A : se résout OU se rejette
attendu : ni écriture, ni téléchargement, ni message/paint de A,
          ni réactivation des contrôles de B par le finally de A
promesse B : se termine -> seul résultat B publié
```

### Deux étages de preuve

1. **Intégration UI déterministe** : monter la vraie coordination `installSceneLibraryBar` avec des hôtes contrôlés, promesses différées, magasin de test isolé et espions de téléchargement. Piloter résolution/rejet dans un ordre choisi. Vérifier les effets aux frontières, pas simplement qu’un helper lève `AbortError`.
2. **Navigateur / bundle** : vraie scène, vraie capture nominale, changement de mode et parcours associé. Pour rendre le retard reproductible, utiliser une injection de test limitée à la frontière hôte si nécessaire ; la documenter et la garder hors du chemin produit normal. Ne pas remplacer la vraie image par un faux PNG puis qualifier le readback matériel.

Ne pas ajouter une dépendance ou des hooks globaux mutables partout pour obtenir cette preuve. Préférer les points d’injection existants (`SceneLibraryHost`) et un harness local. Tout appel/hook nouveau doit être nommé, borné et décrit dans le rapport. Utiliser les outils navigateur autorisés dans l’environnement ; ne pas contourner leurs restrictions.

### Détails à surveiller

- `freezeLibraryCopy` fige le titre mais **ne clone pas profondément** le document : il conserve sa référence. Vérifier que `captureDoc()` fournit déjà un snapshot indépendant ; ne pas supposer que le nom du helper garantit l’immuabilité. Tester une édition du titre/de la scène pendant l’attente.
- Miniature facultative : échec d’une opération encore vivante → copie sans vignette permise. Abandon → aucun effet. Ne pas transformer toutes les erreurs en abandon, ni tous les abandons en simple miniature manquante.
- `grabPixels` utilise un verrou local `gpuFramePending`, l’attente de frame et le backend `readGpuTextureRgba`. Ne pas libérer prématurément la texture/device depuis l’UI pour « annuler » la copie.
- Les diagnostics globaux comme `__lastCaptureError` sont également partagés. Une écriture tardive dans ces diagnostics doit être relevée séparément, même si le stockage est correctement protégé.
- Fermer le dialogue et quitter un mode ne sont pas nécessairement la même annulation. Garder la politique actuelle et l’annoncer ; ne pas inventer un nouveau comportement en silence.
- Une capture lancée trop tôt peut échouer ou produire une miniature noire. Examiner le PNG et la readiness ; ne pas repeindre une vignette factice, allonger arbitrairement un timeout ou boucler jusqu’à succès.

### Ce que Grok livre si le backend échoue

Un dossier avec étapes, ordre des événements, version, navigateur/GPU, erreurs exactes, JSON/capture pertinents et hypothèse minimale. Laisser la porte ouverte et transmettre à Codex. Ne pas toucher à la transaction atomique, au format de bibliothèque, aux plafonds, à la destruction du buffer ou aux files GPU.

Conserver : une seule écriture atomique d’enveloppe v2, scène exportable v1, 12 entrées, 1 800 000 octets UTF-8, migration avant nettoyage, absence de verrou inter-onglets, PNG 1280×720. Les tests existants de ces contrats restent inchangés.

## 8. Ce qui exige des personnes ou du matériel

Préparer A17-5 avec deux verdicts distincts :

- Protocole du 12 septembre : **ouvrir/agiter/ajouter/annuler/sauvegarder/retrouver**, sans aide, en moins de 60 s, réussite d’au moins 4 personnes sur 5. Ne retirer aucune étape.
- U1 du 13 septembre : bonne expérience ; ajouter/sélectionner/modifier ; éclairer en pause ; enregistrer/retrouver. Au moins 4/5 réussissent **chaque tâche** sans aide.

Un agent qui suit des sélecteurs ne compte pas comme un participant. Sans sessions, livrer les fiches prêtes et marquer OPEN. Même principe pour lecteur d’écran réellement utilisé, tactile physique et familles GPU absentes.

La performance isolée reste reportée par décision utilisateur. Ne pas utiliser les timings sous charge comme raison d’optimiser le solveur ou d’abaisser la qualité. Ne pas arrêter un autre projet. R1 garde les particules dans le domaine mais ne qualifie pas la traction énergétique : ne pas déclarer la matrice solver verte.

## 9. Validation, commandes et preuve de chaque lot

Lire le skill Portly disponible dans l’environnement avant sa première utilisation. Commencer par `portly status`. Réutiliser seulement un serveur Water2D sain et vérifier son chemin/port. Un serveur de développement ancien ne prouve pas que le bundle de production courant a été examiné.

Exemple de validations CPU **séquentielles**, à adapter aux tests réellement pertinents :

```sh
portly status
portly temp 'npm test -- --maxWorkers=1 tests/buoyancy.test.ts tests/sceneDocument.test.ts tests/editHistory.test.ts' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
# Copier l’identifiant réel retourné, puis :
portly wait IDENTIFIANT_REEL
```

Après les tests ciblés et les corrections du sous-lot :

```sh
portly temp 'npm run lint && npm run build && npm test -- --maxWorkers=1' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait IDENTIFIANT_REEL
```

Attendre la fin réelle du CPU avant d’ouvrir les scènes GPU. Une seule campagne GPU ; fermer les pages de test avant de relancer le CPU. Conserver `fileParallelism: false`, ne pas utiliser `minWorkers`, ne pas augmenter les timeouts. Un timeout sous charge doit être distingué d’une assertion fausse ; documenter le premier échec et sa cause supposée avant un rejeu justifié.

Un preview ponctuel passe par `portly temp 'npm run preview -- --host 127.0.0.1 --port PORT_LIBRE --strictPort' ...` avec un port réellement vérifié libre. Ne pas lancer de serveur direct ou en arrière-plan. Arrêter seulement le job créé pour le lot ; son arrêt SIGTERM volontaire n’est pas un échec des tests.

Pour chaque sous-lot, créer `docs/reviews/2026-09-18-a17-1a/` ou un nom correspondant à sa date réelle, avec :

```text
README.md : défaut initial, cause, correctif, résultat, limites, prochain sous-lot
validation.log : commandes et vrai code de sortie Portly
ui.json : cas, résultat observé, navigateur, adaptateur si identifié, viewport/DPR
captures/ : avant/après nécessaires, fichiers ouverts et inspectés
manifest.json : HEAD + empreintes des fichiers modifiés et du build testé
```

Capturer un état stable, pas un écran de chargement ; ouvrir chaque image avant acceptation. Comparer les mêmes presets et caméras pour une conclusion visuelle. Ne pas recopier « Apple / metal-3 » d’un ancien rapport sans identifier le GPU de la campagne courante.

**Validation proportionnée** : tests ciblés pendant le développement ; validation globale une fois le sous-lot stable ; pas de répétition de toute la matrice à chaque libellé. Un changement uniquement documentaire demande une vérification des liens et du diff, pas une nouvelle campagne GPU.

## 10. Règles de livraison et critères d’arrêt

- Le résultat doit rester petit et attribuable. Un défaut nouveau causé par le patch bloque le sous-lot ; un ancien rouge documenté garde son statut et ne doit pas être masqué.
- Après deux tentatives sans nouvelle preuve sur le même défaut complexe, produire un diagnostic borné pour Codex. Ne pas empiler des contournements, des délais ou des flags.
- Si la résolution exige de changer un invariant physique, un format, une borne numérique, le readback ou la propriété des ressources GPU : arrêter **ce sous-lot**, consigner le cas, poursuivre seulement un lot indépendant.
- Pas de changement de framework, nouveau store global, refonte complète des panneaux ou extraction massive des `main*` dans cette passe.
- Pas de FFT océan, Hillaire, DOF cinématique, promotion IPBF, baisse de population ou changement des seuils de qualification.
- Pas de GitHub Actions. Pas de commit, push ou déploiement demandé par ce handoff. Ne pas réutiliser une autorisation de publication d’un ancien lot pour publier ce workspace.
- Pas de sous-agent demandé par cette remise. Exécuter une file séquentielle.
- À chaque clôture, renseigner séparément : **implémenté / tests logiciels / parcours navigateur / qualification matérielle / acceptation humaine**. Un statut absent ne devient pas vert.
- Mettre à jour la ligne du sous-lot dans la roadmap ou sa référence de suivi, sans réécrire rétroactivement les preuves du bilan du 17 septembre.

## 11. Prompt de reprise à donner à Grok

**Remplacé le 19 septembre par [HANDOFF-GROK-2026-09-19.md](HANDOFF-GROK-2026-09-19.md).** Le prompt ci-dessous est historique : A17-1a et les lots livrés ne sont plus à démarrer. Reprendre à G19-1 ; conserver les contrats de ce document.

> Lis AGENTS.md puis HANDOFF-GROK-2026-09-18.md. Travaille sur le workspace actuel, pas sur HEAD seul. Commence par A17-1a : reproduis 0,34 dans le modèle contre 0,35 dans le slider, puis la modification de taille susceptible de changer la densité. Préserve les constantes physiques et le format des scènes. Suis ensuite les sous-lots UI dans l’ordre, un à la fois, avec Portly, CPU/GPU séquentiels et preuves par sous-lot. Utilise les explications détaillées du handoff pour les messages partagés, la caméra et les promesses abandonnées. Ne modifie pas le backend stockage/readback ou les contrats numériques ; rapporte les défauts concernés à Codex. Ne réactive pas Actions, ne lance pas de p95, ne commit/push/déploie pas. Ne déclare aucune preuve humaine ou matérielle non exécutée. Termine chaque lot par son résultat, ses preuves, ses limites et le suivant.
