# Water2D — roadmap de finition UX et passation à Grok

12 septembre 2026. Demande : préparer une roadmap et un handoff pour Grok, avec les parties complexes codées par Codex avant la remise. Point de départ : [bilan Impeccable du 12 septembre](BILAN-2026-09-12.md). Ce plan prolonge celui du 8 septembre ; G0–G14 restent livrés dans les limites de leurs preuves. G15 et C8 ne sont pas déclarés terminés.

## Décision produit

Un atelier aquatique qui donne envie de toucher l’eau et dont les compositions se retrouvent. Préserver le bassin, le canard, le robinet, les assets, les trois modes, les tokens et la typographie système. Donner une hiérarchie à l’interface : jouer, composer, puis ouvrir le laboratoire à la demande.

La priorité mobile est une décision de travail fondée sur le défaut mesuré : 488 px de commandes à 390×844. Elle ne justifie aucune dégradation du bureau. Pour la bibliothèque, conserver pour ce lot la sémantique existante « nouvelle copie », rendue explicite ; ne pas inventer une sauvegarde automatique ou une mise à jour implicite de la scène sélectionnée. Ces choix sont réversibles et ne nécessitent pas de modifier le moteur.

Références de conception : Splash pour la place de l’eau ; Pavel Dobryakov pour le geste ; David Li pour les outils liés à la phase ; Algodoo pour retrouver une composition. [Comparaison sourcée des six références](docs/reviews/2026-09-12-bilan/concurrents.md). Il ne s’agit pas d’une compétition de FPS ou de nombres de particules.

## Répartition et séquence unique

| Ordre | Responsable | Lot | État à la remise / résultat attendu |
| --- | --- | --- | --- |
| 0 | Codex | D0 — dépendances | Déjà mises à jour dans le bilan ; lockfile et prérequis Node inclus |
| 1 | Codex | D1 — intégrité de la bibliothèque, F3 | Codé avant handoff : publication atomique, lecture v1, erreurs visibles, restauration sans écrasement |
| 2 | Codex | D2 — durée de vie du buffer de capture, F8 | Codé avant handoff : libération sur succès et erreurs d’encodeur/queue/mapping/lecture |
| 3 | Grok | **G16 — place de l’eau et responsive** | À réaliser ; F1 et F6 |
| 4 | Grok | **G17 — clavier et dialogues** | À réaliser ; F2 |
| 5 | Grok | **G18 — précision et description du canvas** | À réaliser ; F4 et F5 |
| 6 | Grok | **G19 — bibliothèque compréhensible et capture** | À réaliser ; F7 et F9, en consommant D1/D2 |
| 7 | Grok | **G20 — accueil et découverte** | À réaliser ; diminuer les choix concurrents sans enlever les parcours |
| 8 | Grok | **G21 — validation du parcours UX** | À réaliser ; preuves du même état source/build |
| 9 | Grok | **G15 — installation vierge, CI, documentation** | Ticket existant, placé après les corrections pour vérifier le produit final |
| 10 | Codex | **C8 — revue et décision de livraison** | Reste ouvert ; revoir les risques touchés et les gates historiques non acquis |

Les identifiants G16–G21 évitent de réutiliser les tickets déjà livrés. G15 reste volontairement en fin de file. Aucun ticket Grok n’a été exécuté par la préparation de ce document. La remise opérationnelle se fait avec [HANDOFF-GROK-2026-09-12.md](HANDOFF-GROK-2026-09-12.md).

Un seul ticket applicatif actif. Grok utilise le modèle réellement disponible dans son outil ; le plan précédent recommandait `grok-4.6`. Effort medium pour G16/G18/G19/G20/G15, high pour G17, low pour l’exécution du protocole G21 déjà défini. Consigner le réglage réel ; aucune disponibilité ni configuration n’est présumée appliquée.

## Ce que Codex a fait avant de transmettre

Le [contrat bibliothèque/capture](docs/contracts/library-capture-2026-09-12.md) décrit les interfaces, les erreurs et les limites. Ces sujets demandent une cohérence entre plusieurs états et des preuves négatives ; Grok reçoit leur implémentation et leurs tests, sans devoir concevoir la transaction ni la synchronisation GPU.

- D1 : la clé de bibliothèque conserve son nom historique, mais porte une enveloppe interne v2 regroupant titres, documents et miniatures. Une seule écriture publie une opération. Les bibliothèques v1 sont lues et migrées lors d’une mutation réussie. Refus/quota : ancienne valeur conservée. Stockage inaccessible : résultat d’erreur, pas de mémoire de secours annoncée durable. Renommer/supprimer signalent leurs erreurs dans la barre. Un rétablissement en conflit ne duplique pas l’identifiant.
- D2 : `readGpuTextureRgba` détruit le buffer dans `finally`, y compris si l’encodeur, l’attente GPU, `mapAsync` ou la lecture échoue. Les lignes alignées et la conversion BGRA restent testées. Ni shader ni contrat physique modifié.
- Dépendances : Vite 8.3.0, Vitest 5.0.0, TypeScript 6.0.3, ESLint 10.10.0, Playwright 1.63.0 et mises à jour associées. TypeScript 6.0 reste borné pour respecter les peers. Node 22.23.2 utilisé localement ; `minWorkers` n’existe plus dans Vitest 5.

Validation et artefacts exacts : [preuve de préparation](docs/reviews/2026-09-12-handoff/README.md) et son manifeste. Le bilan et ses anciens reproducteurs sont des preuves **avant** correction : ne pas réécrire leurs résultats pour les faire passer.

## G16 — laisser la scène respirer

**Sévérité P1 ; Impeccable `adapt`, `distill`, puis `polish`.** Fichiers : `index.html`, styles et branchements de présentation dans `src/panel.ts` ; autres composants seulement si nécessaire pour regrouper leurs commandes.

Livrer une barre compacte dont les actions principales restent Agiter, Ajouter, Pause/Reprendre, Recentrer. Les modes, opérations de scène et réglages ont un niveau secondaire identifiable. Les panneaux restent accessibles mais ne se superposent pas aux instructions. Conserver les IDs des contrôles quand ils sont déplacés ; si un ID doit changer, mettre à jour ses consommateurs et les smokes dans le même ticket. Ne pas dupliquer un contrôle avec le même ID pour le mobile.

Critères d’acceptation :

- À 320×568 et 390×844, panneaux fermés : barre principale ≤168 px, scène manipulable sur au moins 60 % de la hauteur visible, aucun défilement horizontal ni bouton hors écran.
- À 568×320, privilégier une barre compacte et des panneaux défilables ; Pause et fermeture du panneau restent visibles. Au bureau 1280×720, la scène reste dominante et les commandes principales directement accessibles.
- Cibles tactiles principales d’au moins 44×44 px ; focus visible ; instruction entière lisible sans recouvrement par Objets ou Options.
- Les messages de fichier ne doivent pas repousser les commandes vers une rangée inattendue ; vérifier succès et erreur, pas seulement l’état silencieux.
- Ouvrir un panneau, le fermer, changer de mode et redimensionner ne crée aucun contrôle inaccessible. Vérifier 2D, Bassin 3D et Eau + objets.
- Captures avant/après, mêmes viewports, état et zoom. Une capture redimensionnée pendant la pause ne qualifie pas le cadrage du rendu : reprendre/rendre et attendre un état stabilisé pour cette preuve.

Ne pas remplacer une réduction de complexité par huit rangées de petites pilules, du texte minuscule, des actions uniquement au survol ou des icônes sans nom.

## G17 — dialogues et clavier cohérents

**Sévérité P1 ; effort high ; Impeccable `harden`.** Fichiers : `src/panel.ts`, `src/sceneLibraryBar.ts`, `src/keyboardTarget.ts`, `src/keyboardMap.ts`, contrôleurs d’édition et branchements clavier identifiés dans `boot.ts`/`main*.ts` uniquement. Un petit contrôleur de dialogue partagé est permis ; le moteur reste fermé.

Utiliser de préférence des dialogues natifs avec `showModal()` et une source d’état commune. Sinon, mettre en œuvre réellement focus contenu et arrière-plan inerte. `aria-modal=true` seul est insuffisant. Garder une seule modale ouverte, restaurer le focus vers l’ouvreur encore connecté, puis vers un contrôle stable si un changement de mode l’a supprimé.

Critères d’acceptation :

- Aide et Bibliothèque : ouverture au clavier, Tab/Maj+Tab sur plusieurs tours, Échap et bouton Fermer. Le focus reste dans la modale, puis revient à un contrôle pertinent.
- Suppr, espace, raccourcis d’édition et gestes de scène ne modifient pas le bassin quand la modale est ouverte. Échap ferme une seule couche.
- Menu Ajouter : si `role=menu` est conservé, flèches/Home/End/Échap et activation sont complets ; sinon utiliser un groupe de boutons normal parcouru avec Tab. Ne pas promettre une navigation de menu non implémentée.
- Aucun listener cumulé après trois changements de mode. Vérifier document actif, champ de texte, canvas et dialogue ; les raccourcis fonctionnent encore dans leur contexte normal.

Après deux tentatives sans nouvelle preuve, remettre le reproducteur et le diff à Codex ; ne pas modifier les gestes physiques pour réparer le routage UI.

## G18 — une seule valeur et une description accessible

**Sévérité P2 ; Impeccable `harden`.** Fichier principal : `src/panel.ts`, tests du composant de nombre et du remplacement de canvas.

Après Entrée ou perte de focus, le champ numérique affiche exactement la valeur réellement retenue par le contrôle, après bornage et alignement au pas. Pour Volume avec pas 5, saisir 41 doit aboutir à **40 affiché et appliqué**. Lire la valeur normalisée du range ou utiliser un helper partagé ; ne pas modifier la valeur physique autorisée ni le pas pour faire passer le cas.

Tester minimum/maximum, pas décimal, origine du pas non nulle, champ vide et texte invalide. Une entrée refusée conserve l’ancienne valeur, marque `aria-invalid` et relie son explication au champ. Échap annule sans appliquer deux fois. Aucun changement involontaire par un raccourci pendant l’édition.

`copyCanvasIdentity` conserve le lien `aria-describedby` au résumé de scène, le nom et l’accès clavier. Vérifier démarrage, changement 2D/3D/Eau + objets et reprise après remplacement de canvas. Conserver les IDs et les compteurs de la télémétrie.

## G19 — bibliothèque et images sans ambiguïté

**Sévérité P2 ; Impeccable `clarify`, `harden`.** Fichiers : `index.html`, `src/sceneLibraryBar.ts`, messages de présentation. **Ne pas modifier le backend `sceneLibrary.ts` ni le readback `frameCapture.ts`.**

Contrat de ce lot : le bouton de sauvegarde s’appelle **« Ajouter une copie »** et crée une entrée avec un nouvel ID depuis la composition actuelle. Il ne remplace jamais implicitement la scène sélectionnée. Dupliquer copie la scène enregistrée sélectionnée. Renommer et Supprimer s’appliquent uniquement à la sélection. Une future mise à jour de scène ouverte exige un contrat explicite distinct.

Critères d’acceptation :

- Sans sélection : Ouvrir/Dupliquer/Renommer/Supprimer sont désactivés ; leur état suit la sélection et le traitement en cours.
- Pendant sauvegarde ou capture : état occupé visible et accessible ; aucune mutation concurrente depuis la bibliothèque, aucune double sauvegarde.
- Capacité globale exacte sur les trois modes : 12 au total. Le compteur ne peut pas annoncer « 0/12 » disponibles quand un autre mode remplit la bibliothèque. La liste peut rester filtrée par expérience avec ce filtre explicitement indiqué.
- Sélection d’une ligne et actualisation de la liste conservent le focus sur une cible valide. Les messages de succès arrivent après résultat positif ; conserver la corbeille et la sélection en cas d’erreur.
- Expliquer brièvement « composition et réglages conservés, sans l’état instantané de l’eau ». Ne pas faire croire à un replay.
- Remplacer « Capturer + UI » par **« Avec titre et légende »**, et nommer l’autre sortie **« Image du bassin »**. Conserver PNG 1280×720 et proportions, sans capturer arbitrairement les panneaux HTML.
- Vérifier bibliothèque vide, plusieurs scènes, filtre vide avec capacité occupée ailleurs, limite 12, quota/refus, duplication, suppression/rétablissement et rechargement.

Consommer les erreurs du backend avec `libraryStatusMessage`/`libraryErrorMessage`. Ne pas substituer une mémoire temporaire au stockage local ni effacer une bibliothèque illisible.

## G20 — donner envie d’ouvrir le bassin

**Sévérité P2 ; Impeccable `onboard`, `distill`.** Fichiers : accueil `index.html`, contenu et assets de prévisualisation locaux.

Un aperçu réel du bassin recommandé montre immédiatement le produit. Garder les trois expériences principales identifiables et les trois parcours guidés accessibles dans un niveau secondaire. Décrire ce que l’utilisateur peut faire et voir ; la différence entre Bassin 3D et Eau + objets doit être compréhensible sans acronymes de solveurs.

Pas de nouvelle direction de marque, de faux screenshot, de promesse de solveur unifié, de dépendance UI ni de police distante. Réutiliser une capture native stable et une taille d’image maîtrisée. Ne pas lancer plusieurs moteurs pour animer les cartes.

Acceptation : parcours clavier complet ; l’image ne masque pas l’action ; page usable sans démarrage GPU ; mobile 320/390 et bureau ; erreurs de chargement avec action de reprise ; les anciens points d’entrée continuent d’ouvrir le mode ou l’expérience attendue. Les captures de G16 et du bilan sont les références de continuité visuelle.

## G21 — preuve du parcours complet

**Sévérité P1 ; effort low pour exécution, medium si le runner UI doit être adapté.** Ne lancer aucune nouvelle campagne numérique ou p95 longue pour ce lot.

Sur un seul état source/build identifié :

1. Lint, build et tests concernés, puis suite CPU sérielle une fois. Conserver tous les tests et délais. Enregistrer les échecs et leurs logs ; ne pas relancer en boucle pour obtenir du vert.
2. Ensuite seulement, navigateur headed sur un GPU identifié : ouvrir les trois modes séparément, agiter, ajouter, sélectionner, annuler/rétablir, recentrer, mettre en pause et reprendre.
3. Clavier : aide/bibliothèque/menu, focus, nombre normalisé et description du canvas. Bibliothèque : copie, sélection, renommage, quota/refus, suppression/rétablissement, rechargement. PNG : contenu et dimensions.
4. Captures 320×568, 390×844, 568×320 et 1280×720. Vérifier visuellement l’eau visible, le HUD dégagé, les états ouverts et vides ; un simple nombre de screenshots ne vaut pas acceptation esthétique.
5. Archiver commandes, sorties, SHA-256 sources/JS, navigateur, adaptateur, viewport/DPR, seed, état simulé et limites. Séparer contrôles logiciels, exécution matérielle et avis visuel.

Le test utilisateur « 4 personnes sur 5 accomplissent ouvrir/agiter/ajouter/annuler/sauvegarder/retrouver sans aide en moins de 60 s » reste un protocole proposé. Ne pas le remplacer par un score automatisé ni le déclarer réalisé.

## G15 et C8 : fermer ce qui est réellement vérifié

G15 conserve le périmètre du plan du 8 septembre : installation vierge **du checkpoint complet**, `npm ci`, workflows existants, assets/licences, base path, documentation. Un clone du seul HEAD omet les modifications locales et n’est pas la version remise. Utiliser un dossier isolé, pas le node_modules de ce workspace. Aucun push ni déclenchement distant de CI n’est nécessaire pour préparer ces preuves ; si l’environnement distant n’a pas été exécuté, le noter.

Codex reprend C8 après retour des diffs et preuves. Les timeouts CPU du bilan initial et les rouges historiques G14 ne deviennent pas verts par le handoff. La qualification de performance isolée reste reportée par décision utilisateur. GPU/physique/optique, oracles, seuils, horloges, qualité automatique et changements de population restent chez Codex.

## Règles de remise par ticket

Indiquer : problème initial, comportement livré, fichiers touchés, commande et résultat, capture ou reproducteur, limite restante, prochain ticket. Réviser le test d’un ID ou d’un texte uniquement si le contrat UI change explicitement, jamais une assertion numérique. Préserver toutes les modifications antérieures. Aucun refactoring transversal de `main3d.ts`, aucune nouvelle feature décorative pour masquer un défaut. Utiliser Impeccable sur le lot concerné, sans relancer un audit complet avant chaque bouton.

Tous les jobs sont lancés via Portly ; `portly wait` donne le véritable code de sortie. CPU puis GPU, un seul navigateur/campagne de ce travail à la fois, aucun arrêt d’un autre projet. Après deux essais sans progrès observable, revenir à Codex avec les preuves et continuer seulement les tickets indépendants autorisés.
