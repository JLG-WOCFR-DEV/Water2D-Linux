# Roadmap — Water2D

**Version active : 25 septembre 2026.** Objectif : stabiliser et qualifier l’atelier existant, atteindre la qualité visuelle et la flottaison de la nouvelle référence aquarium, puis poursuivre Shore break sur une base physique vérifiée.

**Nouvelle cible produit :** [bilan réalisme du 25 septembre](BILAN-2026-09-25-REALISME.md), fondé sur la vidéo fournie, le code et un nouveau parcours du bundle local. Verre, caustiques par lampe, assets PBR et flottabilité selon la forme deviennent le chantier **A17-12 / AQ25** ci-dessous. Deux défauts visuels prioritaires observés : bande cyan au contact eau/vitre et contour déchiqueté en SSFR. **Audit livré, correctifs et features planifiés.** Lint/build réussis, 892 tests CPU ; cela ne ferme ni la qualification physique ni les portes matérielles.

**Ordre de reprise :** G19-1 et G19-2 sont livrés dans leurs périmètres UI documentés ; B25-4, préparé par Grok puis intégré et validé, est corrigé. Voir la [remise actualisée](HANDOFF-GROK-2026-09-19.md). Ne pas rejouer ces lots ; les chantiers AQ25 et AS19 gardent leurs contrats et dépendances.

Point de départ : [bilan du 19 septembre](BILAN-2026-09-19.md), correctif des messages et validation logicielle dans le [dossier courant](docs/reviews/2026-09-19-bilan/README.md). Le [parcours illustré du 17 septembre](docs/reviews/2026-09-17-bilan/README.md) et les compléments du 18–19 restent des preuves datées ; ils ne qualifient pas automatiquement le nouveau bundle.

## Prochain travail et responsabilités

| Ordre / lot | Responsable | Travail et condition de sortie | État / dépendance |
| --- | --- | --- | --- |
| **C19-0 — Messages et ordre de reprise** | Astra/Sol, cette passe | Confirmation qui expire après une annonce live ; erreur visible qui garde sa nature ; ordre documentaire unique | Correctif logiciel livré ; preuve navigateur G19-1 restante |
| **G19-1 — Vérifier le correctif dans l’atelier** | Grok protocole / Codex exécution | Copie, Annuler/Recentrer, messages, import, changement de mode | **Livré UI** : import natif en 2 457 ms, erreur conservée après échéance ; autres parcours déjà verts ([preuves](docs/reviews/2026-09-19-g19-1/README.md)) |
| **G19-2 — Corriger les frictions UI reproduites** | Grok protocole / Codex exécution | Clavier, compact, zoom réel 200 % | **Livré dans le périmètre ciblé** : trois modes, 320/390 px ; B25-6 corrigé ; tactile et lecteur d’écran réel hors qualification ([preuves](docs/reviews/2026-09-19-g19-2/README.md)) |
| **AS19-1 — Résilience GPU et capture** | **Sol ; Astra si contrat à redéfinir** | Readback retardé résolution/rejet après bascule + opération B, perte de device/asset, reprise sans effet tardif | A17-4 restant ; harness hors chemin produit, invariants stockage/readback conservés |
| **AS19-2 — Physique et qualification** | **Astra pour diagnostic, Sol pour campagne bornée** | Traction énergétique PBF 2/3/4, contacts/rendu, matrice 12/12 par build/GPU | A17-7/8 ; p95 seulement après levée explicite du report, matériel absent = non testé |
| **AS19-3 — Faisabilité Shore break** | **Astra, puis Sol pour prototype** | Contrat fond/pente/générateur, conservation, crête et déferlement ; décision go/no-go avant UI | A17-11a/b ; après socle de résilience et diagnostic numérique requis |
| **G19-3 — Intégrer Shore break** | **Grok, plus tard** | Contrôles, preset, reset, caméras, aide et captures sur API validée | **Bloqué par AS19-3** ; aucune fausse vague animée pour simuler la réussite |
| **H19 — Usage réel et matériel** | Personnes / matériel disponible | Cinq sessions A17-5, lecteur d’écran et tactile réels ; GPU absents | OPEN ; ne bloque pas G19-1/2 ; A17-10 dépend toujours d’A17-5 |

**Délégation Grok renforcée, autorisée le 25 septembre :** [trois livrables reçus et relus](docs/reviews/2026-09-25-grok-ui-batch/README.md). B25-4 désormais intégré, lint/build et 892 tests verts, aide inspectée à 320 px dans les trois modes ; protocoles G19 exécutés par Codex. Tickets UI Verser futurs, après API. Priorité aux missions bornées Grok ; Astra en dernier recours, contrats GPU/physique conservés.

Les identifiants G19/AS19 sont des sous-lots de reprise des A17 existants, pas une seconde roadmap. Le plus difficile reste réservé à Astra/Sol ; Grok prend les parcours et corrections UI bornés. Ne lancer ni campagne lourde ni chantier physique pour préparer la remise UI.

Ce document définit l’ordre actif. La [roadmap précédente](ROADMAP-ARCHIVE-2026-09-16.md) est conservée intégralement comme archive de contrats et de décisions ; ses anciens « prochains tickets » ne sont plus des instructions d’exécution. Les plans datés et rapports restent les références de preuve des lots livrés.

## A17-12 — Aquarium : verre, lumière, objets et flottaison

Demande du 25 septembre, indépendante de Shore break. [Constats, captures et critères de sortie détaillés](BILAN-2026-09-25-REALISME.md). La reprise UI G19-1 → G19-2 est conservée ; l’audit du réalisme ne la clôt pas. Les sujets difficiles restent à Astra/Sol. Aucun lancement automatique de Grok n’est impliqué par ce plan.

| Ordre / sous-lot | Livrable | Responsable et dépendance |
| --- | --- | --- |
| **AQ25-0 — Raccords eau/verre — partiel** | B25-1 : éclairage de la paroi réfractée corrigé dans le cas reproduit ([preuves](docs/reviews/2026-09-25-aq25-0/README.md)). B25-2, B25-3 et qualification étendue restent ouverts | Astra diagnostic, Sol correctifs ; prolonge AS19-2/A17-7, oracle C2 conservé |
| **AQ25-1 — Beau bassin en verre** | Bac sans gros cadre, biseaux et épaisseur crédibles, cadre/robinet optionnels, matériaux et cadrage | Astra contrat, Sol rendu/asset ; après AQ25-0 ; Grok preset sur API validée |
| **AQ25-2 — Caustiques des lampes** | Motifs réfractés liés aux vagues, spot orientable, occultation, ombres et exposition cohérentes | Astra architecture, Sol réalisation ; d’abord un spot, puis plusieurs ; UI Grok ensuite |
| **AQ25-3 — Assets PBR** | Support UV/textures puis petit pack ballon, anneau, bois, flotteur, pierres, canard ; licences et budgets | Sol pipeline, Astra contrat au besoin ; Grok catalogue seulement après API. Asset flottant final dépend de AQ25-4 |
| **AQ25-4 — Flottaison par forme** | Volume, centre de poussée, masse/inertie, couples, eau locale et collisions adaptés à l’asset | Astra physique/contrat puis Sol ; étend AS19-2/C5, aucune force de guide ajoutée en double |
| **AQ25-5 — Presets de démonstration** | Aquarium jour/spot, commandes accessibles, lecture de flottaison explicitement estimée, sauvegarde cohérente | Grok après AQ25-1/2 et assets qualifiés ; Sol garde les migrations de stockage |
| **AQ25-6 — Volume et panaches** | Faisceaux dans l’eau diffusante, fines particules et panaches colorés optionnels | Astra faisabilité, Sol prototype ; après AQ25-2, ne bloque pas le premier aquarium |

**Premier jalon : bac propre + un spot avec caustiques liées aux vagues + ballon et planche dont la flottaison est démontrée.** Compléter ensuite le pack et les effets volumétriques. B25-4 est corrigé après G19-1/2 : la hauteur immergée est explicitement estimée, avec aide visible ; calculs inchangés. [Revue préparatoire Grok reçue](docs/reviews/2026-09-25-aq25-0/grok-review.md), sans implémentation ; son dépassement du périmètre de lecture impose de borner le contenu accessible lors de la prochaine remise.

Les sous-lots AQ25 appartiennent à A17-12 ; ils ne doublonnent pas les campagnes AS19-2. Les bugs observés ne sont pas encore diagnostiqués à la passe GPU près. Contrat et cas reproductible avant correctif ; preuves visuelles, numériques et matérielles séparées. Aucun changement de solveur, de population ou de preset par défaut sur les FPS de cet audit ; p95 isolés toujours reportés. A17-11 Shore break reste planifié, sans être un prérequis pour ce jalon.

**Piste future A17-13 — Jets et coulées interactifs.** Référence [Simone Andreotti](https://lab.simone-dev.com/water-simulation), proposée le 25 septembre : enrichir l’outil Verser existant avec une buse orientable et une coulée visuellement continue, puis impact, accumulation et projections. [Observation en direct, captures et proposition de prototype](docs/references/2026-09-25-simone-water/README.md). Démo testée dans Codex à 50 000 particules affichées : activation, gravité, orientation, largeur et étirement du rendu ; filaments intéressants, granularité visible. Étude Astra, prototype physique/rendu Sol, expérience Grok sur API validée. Statut exploratoire ; aucun remplacement implicite du PBF par MLS-MPM ; priorité G19/AQ25 conservée.

## Direction produit

La boucle à réussir est simple : **ouvrir → comprendre → agir sur l’eau ou un objet → observer → conserver sa composition → la retrouver**.

Conserver les trois expériences, les outils de manipulation, les ambiances, les lampes, les captures et les scènes locales. Les enrichissements doivent rendre cette boucle plus satisfaisante. Ils ne doivent pas élargir le laboratoire avant que l’usage courant soit validé.

Trois jalons, sans date de livraison artificielle :

| Jalon | Résultat attendu | Lots |
| --- | --- | --- |
| **J1 — Comprendre et agir** | Commandes décisives explicites, valeurs et messages cohérents, cadrage compact maîtrisé | A17-1 à A17-3 |
| **J2 — Faire confiance à l’atelier** | Parcours de sauvegarde/transition protégés, première minute testée, livraison locale reproductible | A17-4 à A17-6 |
| **J3 — Qualifier puis enrichir** | Qualité/coût établis sur les GPU disponibles, aquarium convaincant, maintenance ciblée et nouveaux usages démontrables | A17-7 à A17-12 |

Les portes matérielles de J3 peuvent être traitées dès que leurs prérequis sont réunis, mais **un seul lot applicatif et une seule campagne GPU tournent à la fois**. Leur attente ne bloque pas les lots produit indépendants.

## File active

Les charges sont des ordres de grandeur en jours de travail concentré, validations comprises, hors recrutement et attente de matériel. Elles ne sont ni des durées d’agent ni des engagements calendaires. Réestimer après le premier cas reproduit.

| Lot | Priorité | Livrable | Dépendance | Charge indicative |
| --- | --- | --- | --- | --- |
| **A17-0 — Bilan et ordre unique** | Livré, documentation | Bilan actuel, preuves, roadmap et archive de l’ancien ordre | — | Terminé dans cette revue |
| **A17-1 — Cohérence des états** | **Livré** ([1a](docs/reviews/2026-09-18-a17-1a/README.md), [1b](docs/reviews/2026-09-18-a17-1b/README.md), [1c](docs/reviews/2026-09-18-a17-1c/README.md)) | Densité fidèle, confirmations contextualisées, consignes et accueil exacts | Bilan F2/F3/F5/F6 | 1–2 j |
| **A17-2 — Actions compréhensibles** | **Livré** ([2a](docs/reviews/2026-09-18-a17-2a/README.md), [2b](docs/reviews/2026-09-18-a17-2b/README.md)) | Sauvegarde explicite, compréhension des commandes, vérification clavier | A17-1 pour les textes définitifs | 2–3 j |
| **A17-3 — Cadrage et usage compact** | **Livré** ([A17-3](docs/reviews/2026-09-18-a17-3/README.md)) | Resize/rotation, feuilles, HUD et nage qualifiés sur parcours borné | Bilan F4, acquis U3 conservé | 1–2 j, hors appareil |
| **A17-4 — Résilience des parcours** | **Livré UI** ([A17-4](docs/reviews/2026-09-18-a17-4/README.md)) | Preuves comportementales de capture, abandon, reprise et données | Acquis R2/C7/D1–D2 | 2–4 j |
| **A17-5 — Première minute réelle** | P1, **fiches prêtes** ([A17-5](docs/reviews/2026-09-18-a17-5/README.md)) ; sessions **OPEN** | Cinq sessions observées, écarts classés, verdict U1 documenté | J1 et parcours nominal A17-4 | 1–2 j, hors recrutement |
| **A17-6 — Version locale reproductible** | **Livré localement** ([A17-6](docs/reviews/2026-09-18-a17-6/README.md)) | Snapshot exact, installation/build reproductibles, smoke de production, notice de support datée | A17-4 ; peut précéder A17-5 si attente utilisateurs | 1–2 j |
| **A17-7 — Qualité et coût de référence** | P1, **visuel + démarrage livrés** ([visuel](docs/reviews/2026-09-18-a17-7/README.md), [boot](docs/reviews/2026-09-18-a17-7-boot/README.md)) ; numérique/p95 **OPEN** | Comparaison visuelle des presets, diagnostic physique restant, p95 et décisions sur preuve | Fenêtre de performance explicitement réouverte pour les p95 | À borner après diagnostic |
| **A17-8 — Matériel et stabilité longue** | P1, **dossier Apple livré** ([A17-8](docs/reviews/2026-09-18-a17-8/README.md)) ; 12/12 et GTX **OPEN** | Dossier par GPU, matrice à jour, limites publiées | Matériel accessible, build identifié, A17-7 pour les décisions de référence | À estimer par configuration |
| **A17-9 — Entretien de l’orchestration** | P2, **2 extractions** ([grab](docs/reviews/2026-09-18-a17-9/README.md), [inspecteur](docs/reviews/2026-09-18-a17-9b/README.md)) | Une extraction utile à la fois, sans changement de comportement | Parcours A17-4 disponibles | 1–3 j par frontière |
| **A17-10 — Expériences à valeur démontrée** | P2, après validation | Une expérience guidée supplémentaire ou améliorée, fondée sur les tests humains | A17-5 et socle stable | 2–4 j par expérience |
| **A17-11 — Shore break : vagues déferlantes sur une plage** | P2, **demandé le 19 septembre ; planifié, non implémenté** | Reproduire la dynamique et le rendu de la [vidéo de référence](docs/references/2026-09-19-shore-break/README.md) dans une scène interactive | Socle stable A17-4 ; étude numérique et visuelle Codex liée à A17-7 avant réalisation | À estimer après prototype borné |
| **A17-12 — Aquarium réaliste** | **P1 socle optique/assets/flottaison ; P2 volume**, demandé le 25 septembre ; planifié | AQ25-0 à AQ25-6 : verre, caustiques des lampes, objets de qualité et flottaison selon la forme, puis panaches | [Bilan et critères](BILAN-2026-09-25-REALISME.md), contrats AS19-2/C2/C5 ; aucune dépendance à Shore break | À estimer après AQ25-0 et prototype d’un spot |

**Capture trop tôt close** ([19 sept.](docs/reviews/2026-09-19-a17-4-early/README.md)). Abort headed retardé et perte de device restent OPEN. A17-10 attend A17-5.

## J1 — Comprendre et agir

### A17-1 — Aligner ce que l’interface dit avec ce qu’elle fait

Traiter les constats séparément, avec des diff limités :

1. **Densité** : reproduire le canard à 0,34 avec range à 0,35. Définir la plage représentable à partir du contrat physique ; ne pas modifier la densité physique pour simplement faire coïncider un texte. Valeur affichée, contrôle, document exporté et modèle doivent correspondre. Changer uniquement la taille doit conserver la densité ; undo/redo et réouverture de scène aussi.
2. **Confirmations** : après copie 3D puis bascule 2D/flex, aucun succès de l’ancien mode ne doit rester comme retour de l’action courante. Prévoir un cycle de vie pour les succès et les erreurs ; conserver les annonces ponctuelles accessibles.
3. **Consignes** : ne pas proposer d’ouvrir un inspecteur déjà ouvert ; vérifier le texte en mode nage et lors d’un changement d’outil sans rouvrir L4b.
4. **Accueil** : décrire la différence réelle de fonctionnement entre les modes 3D. Vérifier entrées directes neuves et scènes restaurées ; la promesse ne doit pas dépendre de l’absence d’un canard.

**Sortie** : tests comportementaux sur les valeurs et transitions concernées, build, captures avant/après des cas F2/F3/F5/F6, aucun changement de solveur ou de seuil. La règle de densité doit être explicite dans le contrat de scène si elle change.

### A17-2 — Rendre les actions importantes identifiables

Commencer par la bibliothèque : montrer le libellé **Ajouter une copie**, rendre l’étape suivante évidente après l’enregistrement, conserver l’avertissement sur l’eau non sauvegardée. Évaluer ensuite les actions Ajouter, Sélectionner, Recentrer, Bibliothèque et Capturer dans l’atelier. Les diagnostics Eau/Particules/Splash sont déjà un choix produit livré ; tout déplacement doit répondre à une difficulté observée.

**Sortie** : parcours complet à Tab/Entrée/Espace/Echap, focus visible et retour de focus après dialogues, états sélectionnés annoncés correctement, actions identifiables sans survol. Vérifier contrastes et zoom à 200 %, puis un lecteur d’écran. Produire des résultats par parcours ; ne pas déduire une conformité globale de quelques captures. Ne pas compter les actions d’un agent comme un test humain.

### A17-3 — Stabiliser la vue compacte

Reproduire bureau → portrait → paysage → bureau, en orbite puis en nage, avec inspecteur et réglages. Distinguer **vue d’ensemble** et **zoom volontaire** pour décider quand adapter la caméra ; ne pas recadrer automatiquement toute exploration. Recentrer doit toujours récupérer une vue utile.

**Sortie** : contrôles essentiels atteignables, aucun chevauchement empêchant une action, exclusivité des feuilles respectée, pad de nage compatible avec l’inspecteur. Vérifier 320×568, 390×844, 568×320 et 1280×720 ; démarrages à froid et redimensionnements sont deux cas distincts. Ajouter une session tactile sur appareil disponible ; sinon inscrire explicitement cette preuve comme manquante.

## J2 — Faire confiance à l’atelier

### A17-4 — Compléter les preuves de résilience

Ce lot prolonge les correctifs existants, sans rouvrir R2 comme s’il n’était pas livré.

| Cas | Preuve attendue |
| --- | --- |
| Readback retardé, changement de mode, puis résolution **et** rejet | Aucune sauvegarde, aucun téléchargement ni peinture du DOM depuis l’ancien mode ; contrôles du nouveau mode utilisables |
| Nouvelle capture pendant la fin de l’ancienne opération | Une opération du mode courant, sans réactivation intempestive des boutons |
| Copie nominale, rechargement, ouverture ; quota et import invalide | Document conservé ou erreur explicite ; aucune perte silencieuse de la scène enregistrée |
| Capture avant première image utilisable | Miniature valide, attente justifiée ou résultat sans miniature explicitement géré ; pas de succès visuellement trompeur |
| Échec d’asset ou perte de device contrôlée | Message utile, arrêt sûr, réessai ou retour à une expérience utilisable ; état récupérable défini avant le test |
| Sélection en pause et caméra aux limites | Horloge immobile, sélection cohérente ; compléter seulement les cas headed encore absents |

Exécuter les scénarios sur le bundle de production avec état source identifié. Les tests de helpers R2 et les preuves nominales du 17 septembre sont conservés, pas présentés comme un substitut à ces scénarios. Séparer panne injectée, limitation GPU et défaut produit.

### A17-5 — Fermer le critère humain U1

Faire réaliser le [protocole du 12 septembre](PLAN-CODEX-GROK-2026-09-12.md) à **cinq personnes non accompagnées pas à pas** : **ouvrir, agiter, ajouter, annuler, sauvegarder et retrouver**, sans aide, en moins de 60 secondes. Cible : au moins quatre réussites sur cinq. Conserver toutes ces étapes ; ne pas retirer la sauvegarde pour faciliter le seuil.

Compléter avec les quatre tâches [U1 du 13 septembre](PLAN-CORRECTIONS-2026-09-13.md) : choisir la bonne expérience ; ajouter/sélectionner/modifier un objet ; éclairer en pause ; enregistrer puis retrouver une scène. Cible U1 : quatre personnes sur cinq réussissent chaque tâche sans aide. Consigner séparément ce verdict et celui du parcours de 60 secondes. Demander également ce que conserve une sauvegarde. Relever temps, hésitations, erreurs et demandes d’aide. Un résultat inférieur au seuil produit un petit lot correctif puis un nouveau test ; il ne déclenche pas une refonte complète.

**Sortie** : fiche anonyme par session, résultats bruts, problèmes classés par fréquence/impact, verdict explicite. Cinq personnes donnent une validation de parcours, pas une mesure statistique de tout le public.

### A17-6 — Pouvoir reproduire et remettre la même version

Préparer un snapshot complet du workspace voulu, incluant les modules actuellement non suivis nécessaires au build. Le manifeste doit distinguer HEAD et modifications locales. Vérifier installation depuis le lockfile dans un répertoire isolé, lint/tests/build, puis démarrage et transitions depuis `dist`.

Mettre à jour le début du README avec la matrice de support **du build concerné**, les limites de sauvegarde et les commandes de lancement via Portly. Recontextualiser les anciennes affirmations GTX et les versions de runtime ; ne pas les effacer comme si les campagnes n’avaient pas existé.

**Sortie** : instructions exécutables, empreintes source/assets/build, rapport d’installation propre, smoke des trois modes, erreurs de ressources contrôlées. Commit/push seulement dans le cadre d’une demande de livraison correspondante. **Aucune activation de GitHub Actions** ; la preuve locale est explicitement nommée comme telle.

## J3 — Qualifier puis enrichir

### A17-7 — Établir une référence visuelle et mesurer son coût

Procéder en sous-lots séquentiels :

- **Visuel** : comparer Fluidité/Équilibré/Détail à mêmes caméra, éclairage, objets et état de simulation. Examiner cadre, silhouette du canard, contact eau/objet, transparence, nuit et immersion. Les captures du 17 septembre sont un point d’observation, pas une baseline d’oracle.
- **Numérique** : conserver le confinement R1 acquis ; diagnostiquer séparément la traction encore énergique à 3/4 itérations, puis les cases ouvertes de contact SSFR, agitation et flottabilité aux cadences prévues. Définir tout nouveau critère physique avant le patch ; ne pas assouplir les critères existants.
- **Démarrage** : mesurer le parcours froid et chaud jusqu’à la première frame utilisable, avec cache et machine identifiés. Optimiser textures/chunks seulement si les mesures localisent leur coût.
- **Performance, lorsque le report est explicitement levé** : profils C3 30/60, auto-qualité réversible, 100 k et heightfield, dans une fenêtre disponible et avec les seuils contractuels inchangés.

**Sortie** : grille de captures acceptées/refusées avec causes, données de passes GPU et p95 quand autorisées, décision argumentée de preset/renderer. Aucun changement de qualité par défaut, population, timestep ou solveur sur la seule base d’un meilleur FPS.

### A17-8 — Qualifier les configurations disponibles

Rattacher chaque résultat à une famille, un adaptateur, un navigateur, un pilote/OS et un snapshot de production. Reprendre les runners de qualification existants, les longruns et le stress de 20 minutes ; ne pas inventer une nouvelle matrice parallèle.

Ordre : consolider le dossier disponible Apple, puis rejouer le build courant sur la référence GTX 1070 lorsque disponible, puis AMD et Intel. Un résultat historique NVIDIA ne clôt pas une preuve actuelle, et une machine absente reste **non testée**, pas en échec.

**Sortie** : matrice explicite par configuration, portes 12/12 uniquement si toutes leurs preuves sont présentes, résultats solver 2/3/4 et heightfield associés, aucune extrapolation d’une famille à une autre. Si le matériel manque, conserver le lot ouvert et travailler le prochain lot indépendant.

### A17-9 — Réduire les risques de maintenance

Extraire seulement les frontières rendues utiles par les lots précédents : cycle de vie des confirmations, liaison modèle/inspecteur, coordination capture/scène. Une extraction = une responsabilité et une preuve de comportement conservé. Les 2 545/3 676 lignes des points d’entrée justifient une attention, pas une réécriture automatique.

**Sortie** : responsabilités plus localisées, écouteurs/libérations explicitement rattachés au mode, mêmes contrats de scène et numériques, mêmes parcours de production. Pas d’objectif arbitraire de nombre de fichiers ou de lignes, pas de migration de framework sans problème démontré.

### A17-10 — Enrichir les usages déjà compris

Après les tests humains, choisir **une seule** expérience répondant à une attente constatée : comparer deux densités, observer une vague, construire un éclairage immergé ou retrouver une composition. Réutiliser les scènes et mécanismes existants ; ne pas reconstruire les expériences guidées déjà livrées.

**Sortie** : intention compréhensible, une manipulation principale, un résultat observable et une remise à zéro fiable. Vérifier la réussite avec des personnes, puis décider de la suivante. La quantité de presets n’est pas un indicateur de succès.

### A17-11 — Reproduire la référence « Shore break »

Demande explicite du 19 septembre : pouvoir reproduire aussi la démonstration fournie, conservée dans ce [dossier de référence avec images et repères temporels](docs/references/2026-09-19-shore-break/README.md). Ce lot est inscrit au backlog J3 ; il ne remplace pas la file du handoff en cours. Il constitue une demande distincte d’A17-10, dont la sélection reste liée aux sessions humaines A17-5.

**Résultat visé** : une scène 3D de canal/plage à fond incliné, avec vagues qui se propagent, se redressent puis déferlent près du rivage ; crête, nappe retombante, projections et eau blanche lisibles de profil et en orbite. Conserver une vue particulaire comparable à la vidéo, puis évaluer le rendu eau de l’atelier sur le même état physique.

Procéder par sous-lots séquentiels :

1. **A17-11a — Faisabilité et contrat** : établir le profil du fond, le domaine, le mécanisme de génération des vagues et les conditions aux limites. Évaluer le PBF/whitewater existant pour les volumes, nappes et projections ; vérifier explicitement la capacité à représenter une crête qui se retourne, sans supposer que le heightfield suffit. Définir avant patch les critères de conservation, stabilité, contact avec la pente et reproductibilité. Contrats numériques/GPU sous responsabilité Codex ; aucun nouveau solveur par défaut implicite.
2. **A17-11b — Prototype physique borné** : une plage, un train de vagues réglable et un cycle propagation → redressement → déferlement → retrait. Vérifier l'absence de fuite à travers le fond et d'énergie injectée hors du générateur prévu. Fixer le domaine, la population et le timestep pour comparer les variantes ; ne pas déduire un budget de performance des compteurs filmés.
3. **A17-11c — Rendu et parcours** : crête turquoise, écume blanche localisée et projections issues du mouvement ; commandes de force/période des vagues et pente/profondeur selon le contrat retenu, pause, remise à zéro et caméras profil/oblique. Réutiliser bibliothèque et capture ; documenter la sauvegarde des paramètres de scène sans promettre la conservation de l'état instantané de l'eau. Toute évolution du format passe par le contrat stockage Codex.
4. **A17-11d — Acceptation** : séquences comparatives aux phases repérées dans la référence, mêmes paramètres et caméras documentés, cycle complet visible et remise à zéro reproductible. Présenter séparément tests logiciels, exécution sur GPU nommé, fidélité visuelle acceptée par l'utilisateur et performance mesurée lorsque la fenêtre isolée est autorisée. Ne déclarer ni temps réel qualifié ni équivalence visuelle avant ces preuves.

**Périmètre** : déferlement côtier local, sans import FFT océan ni relecture vidéo. Les autres exclusions et portes de qualification restent applicables. La vidéo fixe une cible observable ; son texte incrusté ne prouve ni son algorithme ni les performances de Water2D.

## Portes historiques conservées

| Porte | État au 17 septembre | Condition de clôture |
| --- | --- | --- |
| R1 confinement traction PBF 2/3/4 | Livré Apple | Ne pas rouvrir le défaut de plafond ; physique énergétique/matrice à qualifier séparément |
| R2 abandon bibliothèque/capture | Correctif et tests livrés | Complément navigateur retardé A17-4 |
| C7 picking/occlusion/pause | Headed Apple livré | Coins/petit objet headed, autres GPU et tactile limités aux preuves réellement présentes |
| C3/R7b p95 30/60 | Reporté par décision utilisateur | Réouverture explicite, mesures isolées selon contrats |
| 100 k / matrice solver 2/3/4 | Qualification ouverte | p95 ≤20 ms et toutes les autres portes de la matrice, sans diminution des exigences |
| Heightfield | Implémenté, gate ouvert | Preuve visuelle exigée et p95 combiné ≤4 ms dans les conditions du contrat |
| NVIDIA / AMD / Intel | Build courant non qualifié par ce bilan | Dossiers matériels de même état source/build |
| U1 humain 4/5 en 60 s | Non réalisé | Sessions réelles A17-5 |
| R3 GitHub Actions | Hors exécution, instruction maintenue | Nouvelle décision explicite avant toute activation ; ne bloque pas A17-6 local |

Références : [C8 et reliquats](docs/reviews/2026-09-12-c8/README.md), [contrat capture/bibliothèque](docs/contracts/library-capture-2026-09-12.md), [contrat de rendu C2](docs/contracts/render-c2-v1.md), [C7](docs/contracts/pick-c7-v1.md), [auto-qualité](docs/reviews/2026-09-08-r7b-auto-quality-contract.md), [workflow](AI-WORKFLOW.md).

## Règles d’exécution et exclusions

- Portly pour les serveurs et travaux bornés ; CPU puis GPU séquentiels. Vitest : `--maxWorkers=1`, `fileParallelism: false`. Ne pas compenser la charge par des timeouts plus grands.
- Un ticket doit livrer résultat observable, preuve, limites et prochain travail. Distinguer logiciel vérifié, exécution sur GPU nommé, acceptation visuelle et validation humaine.
- Préserver les modifications locales préexistantes et rattacher chaque preuve à son snapshot. Ne pas requalifier rétroactivement les anciens lots à partir des tests du jour.
- Ne pas rejouer G16→G21→G15 comme prochaine séquence ; conserver O1–O3, M9, U2, L4b et U3 comme livrés dans leur périmètre.
- Aucun arrêt d’un autre projet pour obtenir un benchmark. Aucun lancement de sous-agent sans demande explicite.
- Pas de FFT océan, ciel Hillaire, DOF cinématique, nouveau solveur par défaut, replay, assistant LLM ou compte cloud dans ce cycle. Leur ajout exigerait un besoin produit et un contrat distincts.
