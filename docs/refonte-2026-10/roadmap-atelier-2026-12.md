# Water2D · Un atelier pour faire, revoir et comprendre

Feuille de route transversale du 20 décembre 2026 · proposition de travail · aucune mise en ligne prévue.
Les résultats cités viennent des journaux du projet. Les durées, seuils et nouvelles fonctions sont des propositions
à tester. Les identifiants de fiches de ce document restent distincts des lots Opus et des séries E, N et R.

**Première livraison à viser.** Lâcher un galet au milieu, regarder où l’eau est allée, reprendre le galet, le décaler
vers un coin et constater la différence. L’instant décisif vient après la vague. La surface du bac s’apaise, la dernière
goutte rejoint la flaque et le reflet de la fenêtre permet d’en lire le contour. On doit pouvoir réussir le second
essai sans rouvrir le catalogue ni parcourir les réglages.

**Deuxième livraison.** Appliquer le même principe à la plage. Envoyer une onde, voir jusqu’où elle monte, rejouer
avec un autre mouvement du piston. Le galet éprouve les contacts et les matières. La plage éprouve la continuité d’une
lame, le reflux et le rythme. Ensemble, ces deux expériences donnent un critère concret pour arbitrer les dépenses GPU.

**Choix d’architecture.** Conserver TypeScript, Preact, WebGPU et APIC. Extraire les responsabilités autour du premier
transfert d’eau. Garder l’observateur comme instrument de référence. Emprunter à Rattle les contrats arithmétiques et la
séparation entre une spécification lisible et ses versions rapides. Aucun compilateur supplémentaire dans le produit.

## 0. Point au 22 décembre et ordre révisé

**L'ordre a été revu le 25 décembre** : [lots 2 à 7](../../ROADMAP.md#point-du-25-décembre-2026--ordre-des-travaux). Les rangs 1 à 3
ci-dessous sont faits ; les rangs 5 à 10 sont repris dans ces lots. Le tableau reste pour ses critères.

[Bilan détaillé](journal/bilan-2026-12-22.md). Les étapes 01 à 07 du §11 sont faites, sauf la 02, faite
en partie : des bancs demandent encore une fenêtre et comptent sur le réglage global qui la leur refuse. Cette section prime sur l'ordre du
§11 ; les fiches qu'elle cite restent la description du travail.

**Trois constats changent l'ordre.**

1. L'eau qui franchit le rebord est comptée à l'unité près, mais elle disparaît de l'image. Tant qu'on ne la dessine
   pas, personne ne peut juger le bureau. Le dessin passe avant la reprise longue et les perles.
2. La relecture a trouvé des erreurs de reprise là où un état changeait hors du journal. Toute nouvelle grandeur (hauteur
   de flaque, mémoire humide) entre dans le journal et dans `time-travel-check` le jour où elle est créée.
3. Les résolutions multigrille prennent 57 à 68 % du temps profilé du solveur. Les petites passes n'offrent plus de gain
   mesurable : ne plus y consacrer de chantier.

| Rang | Travail | Contenu | Terminé quand | Effort proposé |
| --- | --- | --- | --- | --- |
| 1 ✓ | **A3a** · La flaque s'étale ([fait le 22 décembre](journal/opus-eau-surfaces.md#a3a)) | Flux entre cellules de `spill/surface.ts` porté sur le GPU, sans mémoire humide | 1, 5 et 10 mL : 10 000 pas sans perte, barycentre à moins d'une cellule, rejeu identique au bit près | 2–3 j |
| 2 ✓ | **G1a** · La flaque se voit ([fait le 22 décembre](journal/opus-eau-surfaces.md#g1a)) | Contour, reflet et assombrissement du bois lus dans la grille de hauteur ; gouttes en vol dessinées comme les autres | À chaque image, eau dessinée et eau comptée sont aux mêmes cellules. Témoin sans flaque inchangé | 2–3 j |
| 3 ✓ | **S1** · Le bord qui suinte ([fait le 22 décembre](journal/opus-eau-surfaces.md#s1)) | L'arête du verre portait l'eau et l'eau lente bouillonnait ; les deux sont corrigés entre des vitres. Surface bosselée et poche noire sous le galet corrigées [le 23](journal/opus-eau-surfaces.md#s1b), agitation en qualité Haute [le même jour](journal/opus-eau-surfaces.md#s3) | Descente à 2 cm/s : moins de 1 mL dehors. L'impact garde son volume sorti à 5 % près | 1–2 j |
| 4 | **Revue du bureau** ([verre, lumière et surface corrigés le 23](journal/opus-eau-surfaces.md#v1), verdict attendu) | Deux lâchers, centre puis coin, avec la vraie flaque | Verdict de l'utilisateur. Décide si l'aquarium ouvert devient l'accueil | — |
| 5 | **M4** · Qualification | Les contrôles du bilan, puis cadence de l'atelier, du débordement et du pilote. Reprendre les cadences d'O2 : le plafond de trois images en attente peut changer les chiffres affichés | Tableau publié par scène, échecs compris | 1 j sur la machine |
| 6 | **P2a** · Pression | D'abord relever combien d'itérations servent avant l'arrêt sur la tolérance. Ensuite, un seul essai pour s'arrêter plus tôt. Le lancement indirect à zéro groupe est écarté : 0,2 ms chacun dans Chrome (25 décembre) | Gain médian ≥ 5 % sur le quantum complet, état identique au bit près sur cinq scènes | 1–3 j |
| 7 | **S2** · Restes d'eau en bloc | Amas de la fontaine à vasques et couche du fond trop peu dense après un choc, suivis dans le temps | Amas divisé par deux sans changer le débit ; densité du fond au-dessus de 0,95 cinq secondes après le choc | 2–3 j |
| 8 | **U4** · Ne plus perdre sa composition | Redémarrage et changement de qualité reposent les objets, la lumière et les forces par les commandes du lien partagé | Trois objets retrouvés à leur place après chaque changement | 1–2 j |
| 9 | **U5** · Tout faire au clavier | Remuer, tourner et zoomer au clavier ; contraste d'au moins 4,5 pour 1 sur les vitres de l'interface | `workshop-ui-check` étendu, contraste mesuré sur les 40 scènes | 1–2 j |
| 10 | **A4, A3b, A5, C2** | Reprise à 30 s, trace humide, film sur la vitre, plage | Critères de leurs fiches | Voir §11 |

Rang 6 : la résolution part déjà de la pression précédente et s'arrête sur une tolérance, mais les noyaux suivants restent
lancés. N5 a montré qu'une passe accélérée de 43 % pouvait ralentir le quantum : mesurer le quantum complet, GPU libre.

**Décisions qui reviennent à l'utilisateur.** Verdict O1 sur l'image. Un seul réglage de qualité au lieu de deux (tiroir
et panneau des performances) ; proposition : garder celui du panneau. Un lien « Atelier libre » dans le catalogue.
Vocabulaire du robinet (« Fermer » ou « Couper ») et de la matière (« Densité » ou « Masse volumique »).

**Porte de sortie de chaque rang**, sur cette machine, sans fenêtre et un banc GPU à la fois :

```sh
npm run verify
node scripts/time-travel-check.mjs --base=<url>
node scripts/workshop-ui-check.mjs --base=<url>
node scripts/spill-flight-check.mjs
node scripts/spill-transfer-check.mjs --base=<url>
```

Un contrôle nouveau doit d'abord échouer sur la version précédente. Une source servie ne se modifie pas pendant un banc :
Vite recharge la page et fausse le résultat.

## 1. Mode d’emploi et arbitrages

[État du pilote](#base) · [Créativité](#creativite) · [Simulation](#simulation) · [Graphisme](#graphisme) ·
[Refactoring](#refactoring) · [Performance](#performance) · [Rattle](#rattle) · [Interface et son](#usage) ·
[Contrôles](#verification) · [Ordre des 14 travaux et estimation](#execution)

| Pour décider de… | Lire | Résultat demandé |
| --- | --- | --- |
| La prochaine modification | §2 et §4, A0 à A2 | Une particule arrive une fois sur la bonne surface |
| La première démonstration | §3, §4, §5 | Deux lâchers comparables et une flaque lisible |
| L’ordre du refactoring | §6 | Chaque extraction a son test avant le déplacement |
| La dépense GPU | §7 | Un coût par quantum, par image et par geste |
| L’intérêt de Rattle | §8 | Un test falsifiable pour chaque contrat retenu |
| Le parcours et la sortie | §9 à §11 | Une candidate locale et ses limites par appareil |

### La file de travail proposée

| Étape | Travaux essentiels | Travaux indépendants possibles | Critère de sortie |
| --- | --- | --- | --- |
| J0 · Base | Q1, A0, F1, P0, V1 | C1 sur papier, inventaire G0 | Témoin rejouable, contrôles négatifs efficaces, coûts séparés |
| J1 · Deux gouttes | A1, A2, F2 | G1 synthétique, P1 | Deux trajets, deux destinations, aucun double compte |
| J2 · Un geste réversible | A3, A4, F3 | C2 sur la plage existante, P2 | Flaque stable et reprise fidèle après 30 s |
| J3 · Revue du bureau | G1, G2, C1, U1, P3 | U2 et tests d’accès | Deux essais lisibles, dossier de revue O1, coût acceptable |
| J4 · Seconde expérience | C2, G3, P4 | A5 si le pied de vitre est approuvé | Front, reflux, retour arrière et comparaison exploitables |
| J5 · Candidate | Q2 et Q3 | U3 facultatif, V2 en laboratoire si justifié | Paquet local, appareils et décisions documentés |
| Après décision | A6, C3 à C6, G4 | Une seule exploration de recherche à la fois | Un phénomène supplémentaire démontré par cycle |

J0 à J2 correspondent au travail de fond des lots Opus 3 à 5. J3 rejoint le lot 6. Les lots 7 et 8 sont A5 et A6.
La prise en main du lot 9 commence au prototype, la qualification du lot 10 se prépare dès J0. La revue O1 reste
ouverte. Tant que son verdict manque, préparer les calculs, les tests et les maquettes de cadrage. Attendre la décision
avant d’ajouter une couche visuelle. Conserver l’accueil, les expériences publiées et le mode de jeu libre.

**Si la capacité est réduite**, couper dans cet ordre les variantes de décor, le son supplémentaire, les perles,
l’affichage comparatif, puis la seconde scène. Conserver le transfert, la restauration, la lisibilité et la mesure.
Un essai qui échoue laisse un témoin et un interrupteur de retour. Une branche dont personne ne peut reproduire
le résultat ne devient pas la base du chantier suivant.

### Liens avec les décisions existantes

- [Cadre des agents](agents/CADRE.md) pour les invariants. [Plan Opus](roadmap-opus-eau-surfaces-2026-12.md)
  pour les équations, le transfert et la reprise. La mission historique des lots 0 et 1 y est déjà réalisée sur la
  branche de réalisme. Reprendre ici au §4.
- [Environnements E1 à E8](roadmap-environnements-2026-12.md) pour les géométries, la piscine et les récipients.
  [Réalisme R15 à R24](roadmap-realisme-2-2026-12.md) pour les défauts de rendu encore ouverts.
- [Budget O2](journal/O2.md), [gains et échecs N5](journal/n5-compute-reduction-2026-12.md),
  [banc déterministe R15](journal/R15-banc-deterministe.md) et [premier parcours](plan-amelioration-2026-12.md).
  Les anciens chiffres des défis restent historiques. Le programme proposé ne les réintroduit pas.

<a id="base"></a>
## 2. État de départ et risques à traiter

### Révisions à ne pas confondre

Le dossier principal lu le 20 décembre est sur `modernisation/2026-12` à `441aa62a`, avec des documents locaux.
Ce commit corrige notamment la sonde, la boîte et le rafraîchissement en pause. Le pilote le plus avancé est dans
`Water2D-wt-realism`, branche `fix/water-realism`, à `6b56a74e` plus les changements locaux du lot 2.
Les chemins du pilote ci-dessous sont relatifs à **ce dernier arbre**, notamment
`docs/refonte-2026-10/journal/opus-eau-surfaces.md`, `scripts/spill-check.mjs` et `src/next/liquid/spill/`.
Un clone du seul commit ne contient pas tout le lot 2. Ne pas déduire l’état de l’artefact de l’état Git.

| Source et périmètre | Fait constaté ou relevé antérieur | Conséquence pour le plan |
| --- | --- | --- |
| E1b, Standard, GTX 1070 Vulkan | Pilote large, 65 740 particules, maille de 7,2 mm, galet tenu à 20 cm depuis la table | Garder les mêmes unités, l’origine et le lâcher à 1 s |
| Journal du lot 2, observateur | Repos sec pendant 60 s. À +3 s, 154 mL dehors dont 124 mL arrivés sur le plateau et 28 mL ayant franchi le rebord | Les 28 mL indiquent une traversée. Leur point de chute sur le bois reste à calculer |
| Même essai | Environ 60 particules dehors sans première destination à +3 s. Des colonnes atteignent 16 mm | Ne pas forcer toute l’eau extérieure dans une couche mince |
| Même journal | Environ 62 000 contacts examinés, 29 cas d’arrondi séparés. Le compteur d’observation repart après rembobinage | Vérifier les cas limites et sauvegarder le vrai stock avant de permettre la reprise |
| Cas lent | Environ 20 mL sortent encore pendant la descente lente. Les marges réduites ont fui avant le geste | Garder la marge actuelle d’environ 9 mm et ouvrir un diagnostic distinct |
| Fontaine à vasques | 212 particules serrées dans la dernière comparaison, 163 après la seule première correction, 279 avant | Refaire une série temporelle avant toute nouvelle correction globale |
| R19, R15, R16 et R22 | Gouttes isolées, banc déterministe, stabilité des arêtes et biseaux ont déjà reçu des corrections | Vérifier leur tenue en mouvement avant de recommencer ces travaux |
| R17, R18 et R20 | Les anciennes perles peuvent sembler fixes, des creux ouverts sont pris pour des poches. Des options attendent le M4 | Prouver le déplacement et la fermeture. Garder les options expérimentales isolées |
| N5, autre révision | Une passe de redistance accélérée de 43 % sur le barrage Haute a rendu le quantum complet plus lent de 1,64 % | Mesurer systématiquement la boucle complète, profilage coupé |

Les volumes sont arrondis et les classes concernent la première destination observée. La simulation laisse encore les
gouttes bouger. Ne jamais fabriquer un bilan exact avec ces valeurs. En mode transfert la physique change après la
première désactivation. Rechercher l’identité avant cet instant seulement, puis vérifier le bilan et la répétabilité
du nouveau mode. Les mesures du pilote ne qualifient ni Metal ni un téléphone.

<a id="creativite"></a>
## 3. Créativité et composition des expériences

### C1 · Le dernier reflet, premier geste de référence

**Question proposée au visiteur** — « Si je le lâche ici, jusqu’où l’eau ira-t-elle ? » Une consigne suffit au départ.
La mesure en mL reste facultative. L’animation doit se comprendre sans le panneau expert.

| Moment simulé ou événement | Ce que l’on doit lire | Intervention et contrôle |
| --- | --- | --- |
| Ouverture | Galet déjà en main, bord, ligne d’eau et portion de table devant le bac | Trois quarts fixe. Garder le galet et le pied de vitre dans la zone libre. Aucune impulsion automatique du bac classique |
| Déplacement | Relation entre la main, la hauteur et le futur impact | Position sous le pointeur, décalage tactile au-dessus du doigt. Maintenir la hauteur choisie lors de la translation |
| Lâcher | Chute puis première couronne | Aucun mouvement de caméra imposé. Repérer le premier contact réel dans le journal |
| Première sortie | Distinguer une goutte qui retombe dedans de celle qui passe la vitre | Tester devant la fenêtre et devant la zone sombre du bois. Préserver la silhouette des petites gouttes |
| +1 à +3 s | Lire la jonction au pied du verre et la flaque qui gagne du terrain | Proposer le gros plan à la demande. La caméra ne déclenche aucun nouveau pas |
| +8 s puis repos | Voir un contour arrêté et le reflet qui reste | Garder « Reprendre le galet » accessible. Laisser tourner jusqu’à 30 s pour éprouver le point de reprise |
| Second essai | Déplacer le point de chute et comparer | Afficher à la demande les deux volumes à la même durée depuis le lâcher, avec les positions de départ |

**Deux variantes à prototyper sur le même état initial.** Centre puis coin à ±5,8 cm en x et 2,2 cm en z.
Ensuite même point et deux hauteurs admissibles. Afficher la hauteur du bas du galet au-dessus de l’eau quand on
parle de chute. L’altitude du centre depuis la table reste une donnée de banc. Ne pas annoncer d’avance quel essai
débordera le plus. Écarter toute comparaison où la quantité initiale, le matériau, le calme ou la qualité diffèrent.

**Comparaison légère.** Conserver les commandes, la révision, le point de départ et une série de valeurs échantillonnées.
Rejouer les essais l’un après l’autre sur un seul moteur. Si le départ n’est plus disponible, garder une lecture
chiffrée nommée « Essai précédent » et retirer le bouton de rejeu. Aucun deuxième solveur GPU. Pour le premier
prototype, abandonner la comparaison à la fermeture de l’onglet et le dire. Aucun partage permanent implicite.

**Essai d’usage proposé.** Cinq personnes découvrent la scène sans consigne orale. Observer si elles peuvent lâcher,
retrouver le galet et viser une autre zone. Viser quatre réussites sur cinq dans la première minute. Demander ensuite
où est passée l’eau. Consigner séparément les échecs de manipulation et de lecture du phénomène. Ce test exploratoire
ne permet pas de généraliser à tous les utilisateurs.

### C2 · La vague qui redescend

Partir du [canal de plage](../../src/next/content/scenes/plageScene.ts). Longueur 1,6 m, profondeur initiale 8 cm,
pente de 1 pour 4, pied à 0,85 m et sonde à 0,45 m. Garder la scène de référence intacte. Ce canal a une géométrie
artistique documentée. Ne pas déclarer une reproduction de l’expérience de Synolakis.

1. Proposer deux boutons dans un prototype de parcours. Réutiliser les impulsions manuelles `reference` (4,5 cm
   sur 0,8 s) et `strong` (6 cm sur 0,3 s). Elles changent deux paramètres. Pour isoler la vitesse, ajouter au banc
   une paire à course identique. Garder la même masse d’eau et le même point de reprise.
2. Vue latérale fixe au départ. Laisser de l’espace devant le front et au-dessus de la crête. Repérer le passage de
   la crête à la sonde, l’arrivée au pied, la montée maximale, l’inversion et le premier retour. Un bouton facultatif
   présente la même vague au ras de la pente. Annuler la transition au premier geste de caméra.
3. Définir la ligne d’eau sur la masse connectée au bassin. Écarter les embruns détachés. Comparer deux seuils
   d’épaisseur et publier leur écart. Reporter la position le long de la pente et la hauteur verticale séparément.
   Refuser une mesure lorsque la ligne atteint le bord du domaine avant l’inversion.
4. Rejouer au ralenti autour de l’inversion. Comparer la continuité du filet, la première zone sèche au reflux
   et le décalage entre le front physique et le bord visible. Si la lame disparaît seulement à l’image, traiter G3.
   Si le volume se fragmente dans la grille, ouvrir une étude physique isolée.
5. Cible de sortie sur un appareil, trois répétitions au même niveau de qualité avec les mêmes événements au même
   tick. Entre Standard et Haute, rapporter les écarts de temps et de hauteur. Au-delà de 10 % sur une grandeur
   bien résolue, suspendre toute promesse quantitative et conserver la lecture qualitative.

### C3 à C6 · Quatre expériences candidates, du réemploi au transvasement

| Idée | Geste et surprise | Réemploi et travail spécifique | Condition de poursuite |
| --- | --- | --- | --- |
| C3 · Dessiner avec la lumière | Déplacer le soleil, laisser tomber une goutte, passer sous l’eau. Retrouver la fenêtre derrière le pli de la surface | Relier `soleil-caustiques` à `fenetre-snell`. Sauver les réglages d’éclairage et de vue hors de la physique | L’ombre reste ancrée et le passage sous l’eau n’altère aucun état simulé |
| C4 · Le chef d’orchestre | Donner deux impulsions, changer leur intervalle, chercher l’amplification puis l’annulation | Utiliser `resonance-bac` et le batteur. Enregistrer l’intervalle en ticks. Comparer l’amplitude à une même sonde | La différence dépasse le bruit de repos et subsiste sans son. Ne jamais ajouter une onde pour enjoliver le résultat |
| C5 · Le jet qui vise juste | Choisir le jet qui portera le plus loin, déplacer un repère puis lancer l’écoulement | `jets-torricelli`, vue de côté, premier contact médian par buse, exclusion des gouttes recyclées déjà comptées | La portée lue à l’image et le point mesuré concordent à une maille près. Montrer les écarts à la théorie |
| C6 · La dernière goutte | Incliner un verre, verser puis redresser au moment choisi | E5 puis E6, récipient immobile, paroi mobile à vide, transvasement E7 ensuite. Utiliser le registre de A1 | Aucun passage à travers la paroi mobile, aucun gain de volume au changement de récipient. Revenir au verre fixe si échec |

Commencer par C3 si le coût principal est le contenu. Choisir C4 si les lecteurs réclament une expérience sonore.
Garder C5 pour une passe de validation des jets et C6 pour le cycle consacré aux contenants. Avant de créer une
nouvelle entrée, essayer une étape dans [les parcours guidés](../../src/next/play/journeys.ts). Les programmes
d’[ouverture](../../src/next/play/openings.ts) existants restent identiques hors du parcours.

<a id="simulation"></a>
## 4. Simulation et fiabilité du geste

### A0 · Figer le témoin et isoler le défaut de la descente lente

- Établir la liste des fichiers suivis et nouveaux du lot 2, en particulier le WGSL de l’observateur. Écarter le lien
  local `node_modules`. Dans le worktree d’intégration de la future session, conserver les corrections de `441aa62a`
  et vérifier les interactions dans `runtime.ts` et `LiquidWorkshop.ts`. Un seul auteur modifie un orchestrateur à la fois.
- Geler scène, graine, caméra, qualité, paramètre de calme et matériel. Relever les empreintes historiques
  `434a3639` au départ, `c439cb02` à 4 s et `98782be1` à 9 s sur la configuration correspondante. Si elles diffèrent,
  chercher le premier tick puis comparer les tableaux. Un hash seul ne démontre pas l’égalité.
- Comparer `off` et `observe` sur les six cas du banc. Isoler les cas à moins de la tolérance géométrique dans une
  liste avec distance, normale et surfaces en concurrence. Éprouver chaque côté de la tolérance avec une paire de
  trajectoires synthétiques. Ne pas élargir le seuil pour effacer une divergence.
- Descente lente, au centre puis près d’une vitre. Arrêter la main avant, pendant et après l’immersion. À chaque
  palier mesurer volume immergé géométrique, place libre, niveau médian au centre, niveau par anneau contre le verre,
  pression, déplacement de correction de densité, vitesse verticale et première sortie. Comparer à un bac sans galet
  puis à un galet initialement immergé au même endroit. Séparer dépassement par une vague et fuite persistante.
- Répéter à 2 et 4 cm/s, trois fois, puis en Haute. Si l’écart suit la maille, étudier la position effective du bord.
  S’il suit la correction de densité, isoler son déplacement au voisinage de la surface. S’il dépend du geste,
  examiner la vitesse imposée au solide. Désactiver un mécanisme seulement dans une contre-épreuve de banc.
- Objectif de recherche pour la descente quasi statique après stabilisation, moins de 1 mL cumulé, aucune nouvelle
  sortie au palier final de 30 s. En cas d’échec, publier la borne atteinte, conserver l’impact comme démonstration
  qualitative et retirer les affirmations de précision sur la descente. Ne pas retoucher le niveau pour réussir le test.

### A1 · Du contact à la destination, lot Opus 3

**Premier test à faire échouer.** Une seule particule active de 1 024 unités arrive au centre d’une cellule libre.
Une répétition du même événement et un second sous-pas au repos suivent. Le résultat attendu est une seule disparition
de la population, 1 024 unités sur la table, zéro sortie définitive et aucune contribution résiduelle au rendu APIC.

1. N’autoriser `transfer` qu’en développement, sur le pilote large, eau douce, gravité verticale, sans pompe ni mélange.
   Le type existe dans `spill/types.ts`. La sélection actuelle de `spill/mode.ts` ne branche que l’observation et l’arrêt.
   Rejeter une combinaison non prise en charge avant la première allocation. Garder les autres scènes sur `off`.
2. Produire les candidats avant le contact avec la limite artificielle. Retenir fraction du trajet, position, vitesse,
   normale, identifiant stable de particule, tick et sous-pas. Départager avec les conventions de `spill/impacts.ts`.
   Préserver cet identifiant au passage par la version triée de G2P.
3. Valider la destination après les corrections de position. Réserver la capacité avant le débit en ordre stable
   de particules. Si plusieurs candidats convoitent la même cellule, vérifier la somme avant écriture. Si refus,
   garder la particule active, enregistrer la raison et faire échouer la qualification du cas.
4. Isoler l’engagement dans [MaterialSystem](../../src/next/liquid/apic/MaterialSystem.ts) près de
   `removeOverflow`. Contrôler `USE_POPULATION`, `codes[i]`, le compteur actif `overflow[4]` et les sorties
   par liquide. Une particule transférée ne peut plus être consommée par la sortie classique. Préserver l’émission
   en fin de quantum et la distinction entre une place réutilisable et une réserve de robinet.
5. Séparer préparation, validation et consommation par des commandes GPU ordonnées. Une barrière locale de groupe
   ne suffit pas pour garantir la fin du travail des autres groupes. Utiliser des compteurs entiers et un rangement
   stable. Aucun aller-retour CPU obligatoire par image.
6. Recalculer les vues dérivées avant affichage. Vérifier densité, pression, tri, rendu, réactivation et restauration
   après la dernière particule retirée. Suivre la première image après le débit et la première après rembobinage.

**Bilan de référence à la frontière de chaque tick de test**, avec les noms du registre existant.

```text
stock = active + pending + flight + table + films + beads + recycled
résidu = initial + emitted − stock − wiped − exited
attendu = 0 unité
```

Calculer le stock une seconde fois depuis les codes actifs, les cellules et les listes de vol indépendamment des
compteurs de mouvement. Un transfert manquant des deux côtés d’un registre peut donner un bilan apparemment correct.
Interdire les masses négatives, les doubles propriétaires et les entrées consommées orphelines. Les volumes imprimés
en mL sont dérivés à la fin. Contrôler séparément les composantes tangentielles et la dissipation normale de l’impact.

### A2 · Au-delà du rebord, deuxième test rouge

- Construire deux trajectoires de même origine, l’une interceptée par la lèvre, l’autre assez haute pour la franchir.
  Ajouter un angle, une trajectoire rasante, une arrivée sur une flaque préexistante et une cellule bloquée.
  Le cas qui franchit le rebord doit compter d’abord dans `flight`, puis dans `table` au point de chute sur le bois.
- Calculer le temps restant après franchissement, puis avancer à pas fixe avec position et vitesse initiales du contact.
  Comparer au trajet analytique sous gravité constante. Découper au premier vrai obstacle. Cible pour une table plane,
  erreur de position inférieure à une demi-cellule de surface, instant d’arrivée dans le sous-pas correct.
- Traiter le sommet du rebord comme un récepteur étroit ou garder l’état APIC tant que la destination est ambiguë.
  Réserver les vols aux sorties irréversibles du pilote. Un retour possible vers l’intérieur reste un cas non qualifié
  jusqu’à la gestion de cette transition.
- Déduire l’étendue utile de la table des atterrissages extrêmes, puis tester une marge supplémentaire. Une limite
  numérique sur du bois encore visible produit une erreur de couverture. Seul un vrai bord ouvert produit `exited`.
  Interdire le rabattement sur la dernière cellule et la téléportation au point de franchissement.
- Vérifier les cas W-impact, W-bord, les deux coins, repos et descente. Chercher explicitement un rebond contre une
  limite invisible. Un dépôt intérieur, une saturation ou une goutte visible simultanément en APIC et en vol bloque J1.
  Repli global sur `observe` pour la session suivante, jamais au milieu d’un état transféré.

### A3 · Étaler sans perdre d’eau, lot 4

| Expérience | Variable isolée | Preuve et cas d’arrêt |
| --- | --- | --- |
| Dépôt central sur table sèche | 1, 5 puis 10 mL, vitesse tangentielle nulle | Contour connecté, symétrie sur grille carrée, barycentre à moins d’une cellule, 10 000 pas sans perte |
| Même dépôt sur trace humide | Mémoire uniquement, volume initial identique | Le bord peut repartir différemment sans ajouter d’eau. Désactiver la mémoire doit rétablir le témoin |
| Impact oblique puis inversé | Signe de la vitesse tangentielle | Déplacement initial dans le bon sens, deux essais miroirs à une cellule près |
| Deux flaques voisines | Distance et volume | La jonction suit une cellule réellement alimentée. Une barrière d’une cellule bloque la fusion |
| Pied du verre | Masque de la paroi et coins | Aucune cellule mouillée sous le bac. La surface admissible reste cohérente avec l’aire libre |
| Colonne épaisse | Hauteur comparée à la maille et au niveau local | Conserver en 3D la partie incompatible avec le modèle mince. Quantifier toute eau en attente et sa durée |

Commencer par le transport conservatif de `spill/surface.ts`. Calculer les flux sortants depuis un état figé, limiter
leur somme au stock disponible, répartir les restes en ordre fixe, rassembler dans un second tableau puis permuter.
Vérifier la limite par cellule avant toute addition et la borne de quantité de mouvement signée. Tester les bords
ouverts et fermés séparément. N’introduire les seuils d’avancée et de retrait qu’après validation de ce témoin.

**Repos mesurable.** Après la fin des apports, publier l’aire, le périmètre, la vitesse maximale et le déplacement du
barycentre pendant 5 s. Cible initiale, moins de 1 % de variation d’aire et moins d’une cellule de dérive sur une table
horizontale au repos. Faire échouer une variante qui gèle tout immédiatement avec un test distinct d’avancée initiale.
Consigner les coefficients artistiques comme tels. Sourcer les valeurs physiques avant leur utilisation.

### A4 · Reprendre le galet et bifurquer, lot 5

Le [plan de reprise](../../src/next/liquid/apic/rewind.ts) fixe 1 200 ticks de fenêtre, 256 Mio GPU et 4 Mio de
journal. Réserver le point juste avant lâcher dans le même budget. Mesurer les octets réellement alloués, alignements
compris, puis recalculer la fenêtre et ses emplacements. Conserver le prédécesseur du premier tick accessible.
Si le plan ne tient pas, garder une reconstruction déterministe depuis l’état initial avec indicateur de progression
et mesurer son coût. Ne pas promettre une reprise instantanée dans ce mode.

- Capturer la position tenue, l’identité du corps, les commandes déjà appliquées au tick, le solveur, les codes,
  les cellules, les vols, la mémoire humide et les compteurs. Inclure la phase des buffers alternés si elle influence
  la lecture. Reconstruire les vues. Annuler les lectures asynchrones périmées par changement de génération.
- Faire utiliser la même commande de lâcher au bouton, au clavier et à la fin d’un glisser. Distinguer annulation
  du pointeur et lâcher volontaire. Tester un second geste au même tick via `nextSequence`.
- Reprendre à 0,2 s, 9,9 s, 10,1 s et 30 s après le geste. Rejouer sans changement, puis déplacer le galet et
  bifurquer. Vérifier que le futur abandonné ne réapparaît ni dans les volumes, ni dans l’audio, ni dans les reflets.
- Refaire en pause, en rotation de caméra, après changement d’orientation et avec une lecture de sonde en cours.
  Garder le critère du lot 5, p95 sous 250 ms sur 20 reprises à chaud par appareil, première image correcte comprise.
  Si cette cible est atteinte, viser 150 ms sur 30 essais pour l’état épinglé sans augmenter la mémoire.
  Conserver séparément le temps de reconstruction depuis zéro.

### A5 et A6 · Une vitre, puis plusieurs gouttes

**A5, film.** Choisir une seule face extérieure de la vraie boîte. Déposer une quantité connue en haut, suivre son
barycentre en coordonnées de vitre puis le premier débit vers la table. Tester la même face vue de derrière.
Quand le film alimente le sol, débiter et créditer dans la même transition. Mesurer la vitesse et la fraction arrivée.
Retourner la gravité projetée dans un essai synthétique pour révéler une animation exclusivement liée au temps.

**A6, perles.** Ajouter une identité persistante seulement si le film échoue à rendre les petites gouttes observées.
Cas de référence, deux perles immobiles séparées, une troisième les rejoint, fusion puis départ. Décider les couples en
ordre stable. En cas de capacité maximale, garder l’eau dans le film. Vérifier que le déplacement en coordonnées monde
survit à une orbite de caméra, à la pause et au rejeu. Laisser l’ancien effet décoratif hors de cette face pour éviter
de la mouiller deux fois. Étendre ensuite aux quatre côtés et aux arêtes. Chaque extension repasse le bilan de A1.

<a id="graphisme"></a>
## 5. Graphisme, lumière et direction artistique

### G0 · Établir une lecture commune avant les retouches

Préparer trois cadrages reproductibles, large à hauteur du bord, face au pied du verre et lumière rasante sur le bois.
Pour chacun, enregistrer caméra, distance, exposition, définition interne, format de sortie, graine et tick. Examiner
repos sec, première crête, franchissement, première arrivée, +3 s, +8 s et retour au repos. Voir aussi la scène en
mouvement normal. Une vue fixe après convergence temporelle peut cacher une traînée.

| Symptôme | Première expérience d’isolement | Décision |
| --- | --- | --- |
| Gouttes collées en plaque | Comparer les trajectoires aux contributions du jet, puis isoler les gouttes devant deux fonds | Si seules les contributions se rejoignent, examiner [R19](journal/R19-gouttes-et-jets.md) avant de toucher à la densité |
| Montant pointillé | Mesurer largeur projetée et contraste du biseau avec et sans accumulation temporelle | Réexaminer [R22](journal/R22-aretes-du-verre.md) si le défaut traverse les variantes |
| Fantôme après un geste | Comparer image courante et historique à caméra fixe puis en orbite | Vérifier classe de milieu, profondeur, mouvement et invalidation [R16](journal/R16-taa-aretes.md) |
| Bois plastique ou noir | Décomposer albédo, normale, rugosité, transmission, reflet et ombre | Modifier un terme à la fois. Conserver la lecture du veinage à travers l’eau |
| Mousse en nappe | Comparer creux ouverts et poches fermées sur les mêmes ticks | R18 avant augmentation du nombre de bulles |
| Eau qui flotte au-dessus du bureau | Reporter impact et plan d’intersection dans le même repère | Corriger géométrie ou conversion avant toute ombre de contact |

### G1 · Une flaque de référence sans simulation active

1. Préparer quatre cartes synthétiques avec volume connu, table sèche, disque plat, coin au pied d’une vitre, deux
   disques proches séparés par un sillon sec. Déduire hauteur et couverture de la grille physique. Les normales et
   les mipmaps sont dérivées. Elles n’entrent jamais dans le registre d’eau.
2. Partir de [la fonction de table](../../src/next/render/core/water/06-shading.wgsl) et du chemin de
   [traversée des obstacles](../../src/next/render/core/water/04-bodies.wgsl). Sur le bureau, intégrer au point
   réellement rencontré par le rayon, y compris derrière le verre et depuis l’eau. Ne pas dessiner la flaque au
   dernier pixel de l’écran si la vitre ou le galet l’occulte.
3. Construire d’abord une vue de diagnostic de couverture. Ajouter ensuite la déviation du veinage à travers la
   hauteur locale, le reflet de l’environnement variant avec l’angle, puis l’adoucissement sous-pixel du bord.
   Conserver l’échelle physique du bois et les canaux du [manifeste](../../src/next/render/core/environment/assets/SOURCE.json).
4. Limiter les lectures de la surface aux rayons qui atteignent le bureau utile. Éviter qu’un filtrage bilinéaire
   franchisse un obstacle. Vérifier les cellules sèches, le premier pixel couvert, les coins et le reflet à incidence
   rasante. Tester une source lumineuse derrière puis devant l’observateur.
5. Cibles sur le banc à exposition fixe, table sèche identique au témoin avec le chemin coupé, erreur de position
   du bord inférieure à une cellule dans le repère monde, aucune fusion visuelle à travers une barrière et aucun
   flottant non fini. Le jury tranche la matière. Une moyenne de luminance acceptable ne suffit pas.

### G2 · Raccorder le vrai mouvement

- Relier la vue en lecture seule au tick et à la révision. Si une cellule passe de sèche à mouillée ou l’inverse,
  invalider localement l’historique temporel. Réinitialiser l’ensemble en cas de saut de temps. Comparer la première
  image à l’image après convergence, notamment juste après « Reprendre ».
- Suivre trois gouttes identifiables pendant le passage APIC → vol → surface. Vérifier à toutes les images autour
  de la transition que le centre est visible une fois lorsqu’il n’est pas occulté. Le premier essai emploie une
  goutte plus large qu’un pixel. Qualifier les sous-pixels séparément par couverture intégrée.
- Garder une palette sobre autour de l’eau, bois chaud, reflets neutres, un seul accent pour la commande principale.
  Éviter un aplat bleu pour rendre l’eau « plus visible ». Tester d’abord angle de la fenêtre, opposition clair/sombre
  et épaisseur optique. Conserver les couleurs des liquides dans les autres scènes.
- Préparer la revue O1 sous forme de parcours local guidé entre les mêmes instants. Faire juger en aveugle deux
  variantes au maximum. Poser trois questions séparées sur la lisibilité du franchissement, la matière de la flaque
  et le moment où elle paraît arrêtée. Archiver le verdict, y compris « aucune des deux ».

### G3 · Vague, bulles et lame fine

Reprendre la plage de C2, `rupture-barrage` et `ecume-bulles`. Pour chaque événement, comparer la masse 3D,
l’isovaleur reconstruite, la contribution des embruns et la couleur finale. Classer chaque trou par son premier
étage d’apparition. Tester une reconstruction locale sur les seules zones suffisamment couvertes. Rejeter une
variante qui comble également un trou d’air volontaire ou rattache un embrun détaché.

Pour R18, partir d’un masque CPU d’air connecté au ciel. Trois cas synthétiques, cuvette ouverte, poche fermée,
poche qui s’ouvre au tick suivant. Sur le GPU tester l’identification de la fermeture puis le suivi temporel avant
de produire des bulles. Compter faux positifs, poches manquées, retard et duplications. Cible de départ, zéro bulle
issue des cuvettes synthétiques ouvertes. Sur un rouleau, faire annoter quelques événements et publier les deux types
d’erreur. Retirer les naissances incertaines avant de compenser par de l’écume.

### G4 · Étendre l’ambiance seulement après validation

Construire une version diurne de la piscine E4 avec une taille de carreau constante sur les cinq faces. Regarder la
même ligne à sec, derrière l’eau, puis depuis l’intérieur. La réfraction doit expliquer la cassure. Conserver deux
matériaux et une lumière avant d’essayer la nuit. Tester ensuite la piscine nocturne existante comme contrôle des
hautes lumières. Pour le verre E5, valider une mire derrière le fond épais à vide, à moitié plein et plein avant
d’introduire un ménisque. Ne pas engager la carafe tant que la double traversée est ambiguë.

<a id="refactoring"></a>
## 6. Refactoring incrémental

### Diagnostic et règle de séparation

Sur l’arbre de réalisme lu avec le lot 2, [ApicSim3d](../../src/next/liquid/apic/ApicSim3d.ts) compte environ
4 460 lignes, [WaterRenderer](../../src/next/render/core/WaterRenderer.ts) 2 857,
[le runtime](../../src/next/liquid/runtime.ts) 2 753 et [LiquidWorkshop](../../src/next/ui/LiquidWorkshop.ts)
2 544. Le problème concret est qu’un seul geste de lâcher traverse ces quatre fichiers, deux chemins d’entrée et
plusieurs états de reprise. Une modification de liaison GPU peut en outre casser seulement les mélanges, comme lors
de l’incident de décembre. Découper aux endroits où les contrats sont vérifiables.

**Frontières proposées.** Les noms ci-dessous désignent des modules à créer si l’extraction simplifie leur appelant.
L’API publique de [Liquid](../../src/next/liquid/api.ts) reste la façade du produit.

```text
Interface → commande datée → journal et curseur → simulation à pas fixe
                                                   ├─ particules et corps
                                                   ├─ transfert et surfaces
                                                   └─ état restaurable
Vue ← caméra et préférences + état publié en lecture seule
Banc ← observations optionnelles liées à une révision
```

Pas de déplacement massif initial. Pour chaque extraction, écrire un test de comportement, déplacer à comportement
constant, mesurer, puis ouvrir une modification fonctionnelle séparée. Une extraction qui impose de faire circuler
la classe complète, un contexte global mutable ou une copie GPU supplémentaire doit être revue.

### F1 · Stabiliser le trajet avant contact et les liaisons

**Risque immédiat.** Dans le lot 2, `spillTraceShader` extrait une portion du texte de `g2pParticle` à partir de sa
signature et d’un commentaire. Ce choix évite de modifier le noyau témoin. Il rend le banc sensible à un renommage
et rejoue une partie coûteuse du calcul sur une copie.

1. Tester détection du repère absent, double ou déplacé. Comparer les trajectoires triées et non triées sur grille
   complète et près des arêtes. Un champ constant avec des voisins manquants doit conserver un gradient proche de zéro.
2. Examiner un fragment WGSL commun pour la partie avant contact, en suivant l’[assemblage existant des sections
   de rendu](../../src/next/render/core/water/index.ts). Garder la correspondance fichier et ligne des erreurs.
   Comparer le texte final du noyau témoin et enregistrer tout changement d’ordre d’évaluation.
3. En développement, produire un inventaire par point d’entrée avec groupe, liaison, type, accès, taille minimale,
   format, variante et propriétaire. Confronter les descripteurs TypeScript aux pipelines réellement compilés.
   Tester eau seule, huile, teinture, corps, jet, pause, reprise et chaque variante du pilote.
4. Si l’extraction change les bits ou le coût du mode éteint, conserver l’observateur indépendant et ses tests de
   structure. Au besoin créer une variante dédiée au transfert. N’ajouter aucune écriture du pilote au noyau ordinaire.
5. Contrôle négatif en test isolé, retirer une liaison obligatoire de la variante huile. L’erreur doit nommer la
   variante et le point d’entrée avant de lancer un tour complet du catalogue.

### F2 · Population, passages de propriété et ressources

| Sous-lot | Point d’extraction | Responsabilité unique | Test qui autorise la suite |
| --- | --- | --- | --- |
| F2a | `ApicSim3d.encodeBatch` | Décrire l’ordre des passes et leurs dépendances sans modifier les dispatchs | Même trace des passes, mêmes états sur eau seule et mélanges |
| F2b | `MaterialSystem` | Autorité sur les codes actifs, les réserves, l’émission et les sorties | Dernière particule, réserve vide, recyclage, double tentative de retrait |
| F2c | `SpillTransfer` proposé | Préparer, réserver, engager et publier les réceptions, sans décider du pas de temps | Refus atomique si capacité insuffisante, bilan A1 inchangé |
| F2d | `SurfaceStore` proposé | Détenir grilles, masques, mémoire, vols et vues dérivées, annoncer le coût des instantanés | Création, effacement, sauvegarde, restauration et destruction en boucle |
| F2e | `PressureProjection` éventuel | Regrouper cycle multigrille, PCG et réductions à ordre fixe si P2 le justifie | Même résidu par itération et même résultat final, aucune soumission supplémentaire |

Conserver un encodeur fourni par l’appelant et le propriétaire actuel des soumissions. Inventorier l’usage réel de
[ResourcePool](../../src/next/runtime/ResourcePool.ts) et [FrameGraph](../../src/next/runtime/FrameGraph.ts) avant
de généraliser un nouveau gestionnaire. À chaque ressource, associer qui alloue, qui lit, qui écrit, qui restaure,
qui détruit. Tester aussi la destruction après échec partiel d’initialisation. En mode `off`, exiger zéro tampon,
zéro pipeline et zéro commande du transfert.

### F3 · Horloge, historique et interface

- Extraire un adaptateur de commande unique autour de la prise en main (`src/next/play/held.ts` sur la branche de réalisme) et
  [des gestes](../../src/next/ui/workshopGestures.ts). Il transforme bouton, raccourci et pointeur en action métier.
  Les coordonnées en pixels restent au bord du système. La commande porte des mètres, une identité de corps et
  une position dans le journal.
- Centraliser l’épinglage et la bifurcation dans un petit module s’appuyant sur `rewindPlan`. Conserver le contrat
  d’[annulation par geste](journal/n4-gesture-undo-2026-12.md). L’interface ne détient pas une seconde copie de l’eau.
- Isoler dans le runtime la politique d’invalidation lors d’une pause. Toute modification caméra, éclairage, sonde,
  boîte, sélection, transfert restauré ou taille invalide la bonne révision. Une réponse de lecture de l’ancienne
  scène ne peut pas écraser la nouvelle. Tester les résultats asynchrones reçus dans l’ordre inverse.
- Réduire les effets Preact de `LiquidWorkshop` par domaine, d’abord les abonnements au moteur puis la capture du
  pointeur et enfin les panneaux. Tester montage, démontage pendant le chargement, navigation rapide et double clic.
  Un seul abonnement actif pour chaque source, aucune commande envoyée après destruction.

### F4 · Rendu et dépendances optionnelles

1. Extraire de `WaterRenderer.writeFrame` la description des champs et de leurs unités. Produire un test d’offset,
   d’alignement et d’encodage pour chaque champ partagé. Documenter les bits déjà utilisés avant d’allouer une option.
2. Déplacer en premier les cibles et passes du jet (`encodeJets`, allocations et destruction), puis le couple
   historique temporel et post-traitement. Comparer ordre des passes, tailles et contenu sur une scène sans jet,
   une avec trois becs et une en pause après redimensionnement.
3. Pour chaque effet, préciser ressources persistantes, entrées courantes, invalidation, coût en mode éteint et
   nettoyage. Le rendu peut lisser une normale et modifier l’échelle de tracé. Il ne peut ni déplacer une particule,
   ni décider de la production d’une goutte physique.
4. Vérifier les imports du paquet final. Les points d’entrée de diagnostic, scènes de test et observateur doivent
   être absents tant que le pilote reste interne. Mesurer aussi la première ouverture de chaque fonction chargée
   à la demande. Refuser un découpage qui reporte un blocage perceptible sur le premier geste.

<a id="performance"></a>
## 7. Performance, mémoire et énergie

### P0 · Mesurer ce qui ralentit vraiment

Séparer trois campagnes locales. Le débit brut du solveur s’obtient sans rendu ni profilage. La ventilation GPU
par famille de passes utilise les horodatages lorsqu’ils sont disponibles. La cadence vécue s’évalue dans l’atelier
complet sans lecture de diagnostic par image. Une répétition avec instrumentations sert à comprendre un incident,
jamais à annoncer le gain.

| Ensemble | Scènes | Ce qu’il isole |
| --- | --- | --- |
| Court à chaque modification | `calme`, `grand-splash`, `aquarium-table`, `vinaigrette` | Coût fixe, corps mobile, transfert, liaisons des mélanges |
| Solveur | `rupture-barrage`, `vases-communicants`, `fontaine-vasques`, `jets-torricelli`, `debordement` | Grille creuse, boîtes, pompe, amas et sous-pas |
| Rendu | `plage`, `fenetre-snell`, `piscine-nuit`, `soleil-caustiques`, `ecume-bulles` | Lame, milieux, hautes lumières, ombres et embruns |
| Non-régression | Bocal, Colladon, huile, miel, jet orientable, boîte réglable et sonde | Cas dont une optimisation générale peut changer la sémantique |
| Candidate | Catalogue complet du paquet construit et parcours de première minute | Chargement différé et interactions réelles |

**Protocole proposé.** Consigner commit et état local, navigateur, pilote, adaptateur matériel, niveau de qualité réel,
maillage, sous-pas, DPR, définition, échelle interne, présence du calme et températures disponibles. Préparer une
entrée froide distincte. Pour la cadence chaude, préchauffer sur une scène séparée puis restaurer le départ exact.
Alterner contrôle et candidat dans les deux ordres, viser cinq paires par cas, trois au minimum. Enregistrer chaque
passage, ne pas masquer un échec derrière la moyenne. En cas de dispersion comparable au gain, élargir la série.
Mesurer 30 s de jeu libre et isoler la seconde autour du contact sur une série de gestes répétés.

**Deux horloges.** Lire `temps simulé = quanta terminés × durée du quantum de la configuration`. Ne pas confondre
tick du journal, sous-pas de projection et image présentée. Le budget de simulation pour une seconde réelle se
calcule en multipliant le coût par quantum par le nombre de quanta requis. À 1/120 s, 5 ms par quantum représentent
600 ms de travail par seconde avant rendu. Un relevé à 60 images/s peut cacher un moteur à mi-vitesse. Les durées
CPU et GPU peuvent se chevaucher, utiliser la chronologie mesurée pour conclure.

| Indicateur | Cible de décision proposée | Si la cible échoue |
| --- | --- | --- |
| Pilote Standard, sur chaque appareil visé | Chaque passage ≥ 30 i/s de moyenne et temps simulé / temps réel ≥ 0,95. Viser 60 i/s | Garder le pilote en développement et isoler le premier coût dominant |
| Intervalles d’image | p95 ≤ 33,3 ms sur le parcours Standard, publier aussi p50, p99, pire intervalle et nombre au-delà de 50 ms | Rechercher compilation, allocation ou lecture bloquante au premier impact |
| Geste → première image modifiée | p95 ≤ 100 ms sur 30 répétitions, en distinguant réponse de l’interface et réponse de l’eau | Mesurer file de commandes, événements regroupés et profondeur de soumission |
| Refactoring seul | Bits identiques sur le même appareil, aucune régression répétée supérieure à 3 % hors bruit | Revenir à la dernière extraction neutre |
| Optimisation | Gain médian d’au moins 5 % sur le coût complet ciblé et p95 préservé, aucune autre scène dégradée au-delà du bruit admis | Garder en banc ou retirer. Les petites économies cumulées se rejugent ensemble |
| Pause après convergence | Zéro soumission sur 5 s sans interaction ni lecture en attente | Identifier la source d’invalidation permanente et tester le réveil |
| Mémoire | Respecter les budgets de reprise et les limites de l’adaptateur. Aucune croissance continue sur 20 allers-retours entre deux scènes | Tracer allocations vivantes, cache borné et commandes en vol |
| Chargement | Aucune augmentation inexpliquée des octets avant le premier geste. Viser −15 % sur le temps froid si le profil justifie un chantier | Revoir la ressource critique et mesurer aussi le premier accès différé |

Les exceptions de cadence O2 restent visibles dans les rapports. Le pilote expérimental ne bénéficie pas automatiquement
des exceptions du débordement historique. Le M4 reste la cible de qualification du projet. Vulkan sur GTX 1070 sert
au développement et à la comparaison. L’émulation tactile ne qualifie aucun appareil mobile réel.

### P1 · Éviter de payer deux fois le trajet

1. Relever `off` puis `observe` puis `transfer` sur repos et impact. Compter les octets copiés, les candidats utiles,
   les lectures de grille et les dispatchs. Vérifier que le mode normal n’a pas acquis les coûts d’observation.
2. Comparer sur le pilote deux versions, une copie avec recalcul du trajet et une variante de G2P qui écrit seulement
   la proposition de contact utile. Mesurer le prix de la liaison, de la divergence et des écritures même à sec.
   Retenir l’observateur séparé comme référence indépendante de la voie chaude.
3. Tester ensuite une grille dense de flaque contre des rectangles actifs avec halo. Réveiller aussi les voisins
   susceptibles de recevoir de l’eau et les cellules dont la mémoire évolue. Si l’état final diverge, revenir au dense.
   Mesurer le coût du repérage des zones et du réveil avant d’annoncer un bénéfice.
4. Garder les bilans détaillés et les instantanés de particules dans le banc. Pour afficher un volume dans l’atelier,
   réduire les compteurs entiers sur GPU et lire à cadence limitée, sans attendre dans la boucle. Étiqueter la réponse
   du tick et de la génération. Une lecture lente ne retarde pas le prochain pas.

### P2 · Projection et transferts grille-particules

Le journal N5 relevait une projection proche de la moitié du temps profilé sur le bac calme Standard. En Haute,
les transferts P2G/G2P pesaient près de la moitié sur ce même cas. Refaire la mesure sur la base de J0. Choisir
une seule ligne ci-dessous selon le premier coût retrouvé.

| Coût dominant | Essai borné | Vérification physique | Arrêt |
| --- | --- | --- | --- |
| Projection | Réutiliser les groupes et paramètres invariants du cycle multigrille. Examiner les petits lancements consécutifs sans modifier les réductions | Trace des résidus PCG, pression hydrostatique, convergence des vases, fronts du barrage | Toute dépendance globale qu’une fusion ne peut synchroniser ou tout gain local sans gain complet |
| P2G et G2P | Mesurer le coût du tri et la localité par cellule. Comparer accès triés et index stables avec réserve et corps | Sommes dans le même ordre, identité des particules, gradient près des murs, débit de chaque bec | Ordre numérique différent dans un refactoring ou surcoût sur les grilles denses |
| Boîtes fixes | Mettre en cache des informations géométriques réellement constantes. Séparer boîte mobile, vitre et bocal | Niveaux, contacts et amas dans les angles sur au moins 45 s | Réapparition d’un empilement ou baisse de précision pour récupérer des sous-pas |
| Amas résiduels | Relever maximum, durée et nombre de particules superposées par cellule, notamment autour de 32 s dans les jets | Comparer plusieurs instants et les deux coins de la fontaine. Distinguer densité élevée et positions identiques | Ne pas augmenter globalement la dispersion pour corriger un angle |

Garder `tileCompactRedistance` en expérience. Le mode à bande étroite modifie la physique du cœur. L’évaluer comme
variante scientifique indépendante avec convergence et contrôle d’énergie. Ne jamais le sélectionner par cadence.

### P3 · Rendu adaptable et démarrage

- [DynamicRenderScale](../../src/next/liquid/dynamicScale.ts) ajuste déjà l’échelle par fenêtres et teste si la baisse
  de résolution est utile. Relever sa trajectoire avant toute nouvelle politique. Évaluer coût à échelle fixe, puis
  en mode adaptatif. En cas de limitation par le solveur, restaurer la netteté. Ne pas dégrader le texte de l’interface.
- Tester d’abord la restriction des reflets secondaires à la zone humide, puis la fréquence de mise à jour des
  champs dérivés inchangés. Conserver les silhouettes, la première traversée de verre et la couverture de la flaque.
  Détecter le changement d’échelle en pause, les oscillations de résolution et l’erreur de reprojection.
- Séparer arrivée de l’interface, disponibilité WebGPU, compilation des pipelines indispensables, première eau tracée
  et premier geste traité. Le [chargement du moteur](../../src/next/liquid/loadRuntime.ts) est déjà différé.
  Éviter d’introduire une seconde attente cachée quand l’utilisateur saisit le galet.
- Les trois sources d’environnement pèsent environ 4,8 Mio. Le build local du dossier principal à `441aa62a`
  produit déjà un HDR de 1 085 205 octets après [compactage et gzip](../../vite.config.ts). Avec les deux JPEG,
  cela représente 2 992 216 octets dans le paquet. Les JPEG du bois en représentent près de 64 %.
  Vérifier les octets effectivement demandés par route, le décodage et la mémoire GPU. Tester d’abord une variante
  redimensionnée. Si le transfert domine encore, comparer KTX2 à l’existant sur les formats acceptés par chaque
  adaptateur. Inclure poids et temps du transcodeur, mipmaps, canaux de normales et repli. Aucun ajout npm implicite.
- Si une texture de secours est utile, vérifier la continuité d’exposition et de teinte à son remplacement.
  Une ressource optionnelle absente ne doit pas laisser un bureau noir ni bloquer le geste.

### P4 · Endurance et récupération

Enchaîner 20 fois atelier, mélange, pilote, plage et retour. Décompter textures, tampons, groupes, historique,
écouteurs et lectures en retard, en séparant caches stabilisés et références perdues. Répéter avec un changement de
taille pendant le chargement. Sur machine mobile réelle, prévoir aussi 10 minutes à qualité fixe avec relevé par minute,
passage en arrière-plan et reprise. Relever la température si accessible et éviter les conclusions énergétiques tirées
des seules images par seconde.

Injecter une perte du périphérique détenu par le test, une absence d’adaptateur et un échec de création de pipeline.
Fermer proprement les lecteurs et les promesses. Proposer de rouvrir l’expérience. Si l’historique n’est disponible
que sur le GPU perdu, annoncer la reprise depuis le début. Ne pas montrer une sauvegarde incomplète comme restaurée.

<a id="rattle"></a>
## 8. Rattle · décision technique et essai limité

### Ce que l’on peut en tirer

[Anthropic, présentation de Rattle](https://github.com/anthropics/rattle) décrit un langage à types dépendants,
des contrats formulés avec AnTT et une compilation vers Linux x86-64. Le dépôt est présenté comme un aperçu de
recherche non maintenu. Les auteurs déconseillent son usage en production. La licence générale est Apache 2.0 avec
des exceptions locales à examiner avant toute reprise. Sources consultées le 20 décembre 2026.

Le [lancer de rayons vérifié](https://github.com/anthropics/rattle/blob/main/rattle/examples/ray_tracer/README.md)
relie un modèle mathématique, une spécification qui admet des erreurs géométriques bornées et deux implémentations,
dont une optimisée pour CPU. Sa scène utilise des sphères et des boîtes, avec réflexion miroir et diffuse. Les
résultats de cette démonstration ne mesurent ni notre réfraction eau-verre, ni APIC, ni les performances du GPU.
La leçon utile pour le projet est de définir le résultat admissible indépendamment de la procédure rapide.

Le [modèle de confiance](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md) détaille les
hypothèses sur le compilateur, les bibliothèques et la machine, les limites connues et ce qui reste hors preuve.
Une preuve sur un programme auxiliaire Linux ne couvre ni sa traduction en TypeScript, ni son port WGSL, ni les
pilotes Vulkan et Metal. Elle ne garantit pas non plus le coût d’une image ou l’aspect naturel d’un filet d’eau.

| Usage | Décision proposée | Bénéfice vérifiable |
| --- | --- | --- |
| Remplacer le moteur ou compiler les shaders avec Rattle | Écarter pour ce cycle | Aucune cible navigateur, WGSL ou M4 documentée dans cette version |
| Remplacer le rendu par la démonstration CPU | Écarter | Modèle optique et cadence à résoudre différents |
| Spécifier les transferts et comparer plusieurs implémentations | V1 dès J0 dans les outils actuels | Révéler les doubles crédits et les dépassements aux bornes |
| Décrire ce qu’un rayon peut toucher à une arête | V1 sur les contacts puis G1 | Éviter qu’un epsilon global masque des traversées de vitre |
| Prouver un petit lemme entier avec AnTT | V2 facultatif, isolé du dépôt produit et de la CI | Vérifier si une propriété générale résiste aux cas extrêmes et reste maintenable |

### V1 · Contrats exécutables dès maintenant

Le lot 1 a déjà une référence `bigint` pour l’arithmétique et des tests de conservation. Commencer par inventorier
les propriétés effectivement couvertes dans `tests/nextSpillLedger.test.ts` et `tests/nextSpillImpacts.test.ts`.
Compléter les trous, puis faire consommer les mêmes vecteurs au port GPU. L’oracle lent doit rester indépendant de
l’algorithme de production. Les contrôles par exemples et par propriétés restent des tests.

| Fonction ou frontière | Préconditions | Résultat et test négatif |
| --- | --- | --- |
| `mulDiv(a,b,d)` | Entiers, 0 ≤ a ≤ 2³²−1, 0 ≤ b ≤ d, 1 ≤ d ≤ 2³¹ | Comparer avec BigInt, a×b = q×d+r et 0 ≤ r < d. Détecter un bit de retenue oublié |
| `distribute` | Volume entier et poids non négatifs, somme dans le domaine admis | Somme exacte, zéro poids reçoit zéro, égalités dans l’ordre prévu. Tous nuls donnent un refus. Inverser le départage doit être détecté |
| `splitMomentum` | Volumes dont la somme vaut le total, impulsion signée bornée, impulsion nulle si masse nulle | Somme signée identique, cellule vide sans impulsion. Injecter une troncature indépendante par cellule |
| `move` et dépôt | Source autorisée et assez pleine, destination libre, capacité vérifiée avant le débit | Sur refus, tous les octets du stock restent intacts. Sur succès, un seul propriétaire. Rejouer le même identifiant deux fois |
| Vol et arrivée | Un point de départ, une durée restante et une première destination valide | Vérifier le point, la date et l’exclusivité. Réutiliser volontairement tout le sous-pas pour détecter le temps compté deux fois |
| Reprise | Même révision, même résolution, même journal jusqu’au curseur | Même état canonique. Omettre volontairement la mémoire humide, puis faire un second dépôt pour révéler l’erreur |

**Vecteurs minimum.** Zéro, un, 1 023, 1 024, 1 025, passage de 65 535 à 65 536, plafond de cellule 2²⁰,
limites des types signés et non signés dans les domaines valides. Ajouter des entrées invalides à la frontière publique.
Cas lisibles à la main, 7 unités réparties sur trois poids égaux donnent 3, 2, 2. Une cellule à 2²⁰−1 recevant
deux unités doit déclencher la politique de refus avant toute mutation si elle est la seule cible. Conserver les
premiers contre-exemples minimisés dans un fichier de données versionné avec la graine.

**Bornes à examiner avant le port GPU.** La capacité instantanée multipliée par 1 024 borne le stock de particules.
Elle ne borne pas automatiquement les cumuls émis, essuyés ou sortis d’une longue session avec remplissages.
Construire une suite de cycles proche du débordement des compteurs. Si les cumuls persistent, proposer deux mots de
32 bits avec report déterministe ou une clôture d’époque à une frontière contrôlée. Tester un retour arrière de part
et d’autre. Distinguer une composante de vitesse bornée de la somme des contributions concurrentes avant écrêtage.

**Géométrie.** Évaluer une référence CPU en double précision pour les primitives du pilote. Pour un trajet non
ambigu, exiger même surface, ordre, direction de traversée et position dans la tolérance en mètres. Pour une égalité
possible, calculer les surfaces admissibles dans l’intervalle d’erreur local. Garder la priorité déterministe quand
l’égalité est exacte et toujours refuser un passage à travers un solide. Publier la fréquence et la position des
ambiguïtés. Tester notamment trajet nul, départ sur la vitre, incidence rasante, coin commun et petit segment très
lent. Un écart de fraction identique peut représenter des distances très différentes.

### V2 · Essai formel optionnel, deux jours de recherche au plus

1. **Question unique.** Pour les bornes de `mulDiv`, le quotient et le reste d’un produit décomposé en mots tiennent-ils
   dans les représentations prévues à chaque étape ? Écrire le contrat lisible, le domaine et les cas exclus.
2. **Périmètre.** Isoler une version figée du dépôt Rattle sur Linux compatible, sans entrée externe, sans dépendance
   du paquet Water2D. Examiner prérequis, taille, coût du premier lancement et hypothèses de confiance. Arrêter si
   le premier jour est consommé par l’outillage. Ne rien installer globalement dans le cadre du plan.
3. **Si faisable.** Vérifier le contrat sur le petit programme, relire les hypothèses, faire échouer une variante qui
   perd la retenue et produire des vecteurs indépendants pour TypeScript et WGSL. Archiver version et résultat exact.
4. **Décision.** Poursuivre seulement si l’essai fournit une borne utile absente des tests ou révèle un défaut
   reproductible, avec un coût de maintenance acceptable. Même en cas de succès, conserver les tests sur les vrais
   noyaux. Si l’essai est abandonné, V1 fonctionne entièrement sans Rattle.

<a id="usage"></a>
## 9. Prise en main, accessibilité et son

### U1 · Du catalogue au deuxième geste

| État | Action principale | Comportement à tester |
| --- | --- | --- |
| Chargement | Lire ce qui est prêt | Aucun bouton de lâcher actif avant le premier état valide. Ne pas perdre une prise commencée dès l’activation |
| Galet tenu | Déplacer ou lâcher | Une seule commande visible, alternative clavier, annulation sans chute |
| Impact | Regarder ou ralentir | Aucun panneau ne vient cacher le franchissement. Accès permanent à la pause |
| Après impact | Reprendre le galet | Retour au départ, focus sur le contrôle pertinent, position et volume restaurés |
| Second essai | Comparer à durée égale | Valeurs clairement nommées « sur le plateau », « sur le bois », « en vol ». Une valeur indisponible reste inconnue |
| Nettoyage ultérieur | Essuyer, remplir ou recommencer | Essuyer déplace vers `wiped`, remplir augmente `emitted`, recommencer crée un nouveau départ. Trois actions indépendantes |

Conserver le chemin vers l’atelier libre et l’ancien parcours « Où va le volume du rocher ? ». Présenter le pilote via
une entrée de développement explicite tant que les validations ne sont pas réunies. Pour un futur accueil, éprouver
deux versions séparées, une invitation à lâcher le galet et le démarrage actuel par une vague. Mesurer premier geste,
reprise, navigation vers une deuxième expérience et abandons. Ne pas déplacer l’accueil sur la seule foi d’un temps
de chargement plus court.

### U2 · Matrice d’usage et de lisibilité

- Vérifier 360 × 800, 390 × 844, 844 × 390, 768 × 1 024 et 1 280 × 800 en FR et EN. Mesurer les rectangles utiles
  du galet, du bord, des menus et de la barre de temps. Inclure zoom de texte, clavier virtuel, zones sûres et rotation
  pendant une prise. Prévoir des cibles tactiles de 44 pixels CSS lorsque l’espace le permet.
- Souris et tactile, différencier clic bref, déplacement, glisser hors du bac, seconde touche, perte de capture et
  changement d’onglet. La caméra ne doit pas prendre la main pendant une translation du galet. Vérifier un geste
  sans glisser au moyen des boutons de positionnement et de lâcher.
- Clavier, suivre le parcours complet, montrer le focus, respecter Échap et le retour au déclencheur du panneau.
  Les flèches ne déplacent le galet que si son contrôle a le focus. Éviter les annonces continues du volume.
  Annoncer la fin du geste et le résultat à la demande. Fournir l’équivalent textuel de toute information colorée.
- Respecter la préférence de réduction des mouvements pour les transitions de vue. La physique reste identique.
  Centraliser les nouveaux textes dans [les traductions](../../src/next/ui/copy/index.ts) et réutiliser les icônes
  de l’atelier. Vérifier les libellés complets dans les deux langues, en clair et sombre.
- Décrire explicitement la portée de l’historique à l’écran. Sans restauration persistante, ne pas annoncer qu’une
  composition sera retrouvée après fermeture. Les éventuels liens historiques restent couverts par leurs tests.

### U3 · Son causal et facultatif

Partir du [son des bulles](../../src/next/ui/bubbleSound.ts). Garder le réglage de silence. Après action de
l’utilisateur, tester seulement trois familles de sons, entrée du galet, arrivée groupée sur le bois et éclatement
de bulles. Déduire l’intensité du mouvement réellement reçu par la surface. Grouper les arrivées proches dans le temps
et l’espace, plafonner les voix simultanées et mesurer les impulsions ignorées. Conserver un événement dominant lisible
lors d’un choc important.

Le son ne commande jamais la physique. Une pause coupe la programmation à venir. Une reconstruction silencieuse ne
rejoue pas trente secondes de sons. Après bifurcation, seuls les événements de la nouvelle branche se déclenchent.
Tester casque, haut-parleur de téléphone et silence. Rejeter le son de la table s’il précède visiblement le contact,
s’il ressemble à un mitraillage ou si le navigateur n’a pas autorisé l’audio. Le parcours doit rester complet sans son.

<a id="verification"></a>
## 10. Vérification locale et décisions de sortie

### Q1 · Outillage à rendre fiable

Sur cette machine, le service utilisateur indique le chemin du binaire Portly hors du PATH. Utiliser le binaire
déclaré par le service si `portly` est introuvable. Commencer par son état. Réutiliser un serveur sain qui sert
**le bon worktree**. Pour un autre arbre, passer par la gestion Portly. Ne pas interrompre le serveur local partagé.

```sh
PORTLY="$(command -v portly || printf '%s' "$HOME/Downloads/Gargantua/artifacts/tooling/portly-linux-amd64")"
"$PORTLY" status
"$PORTLY" temp 'npm run docs:check' --path "$PWD" --timeout 30m
# Attendre chaque identifiant retourné avant l’étape qui en dépend.
"$PORTLY" wait <identifiant>
"$PORTLY" temp 'npm run verify' --path "$PWD" --timeout 30m
"$PORTLY" wait <identifiant>
```

Remplacer les champs entre chevrons. Chaque ligne de commande interne ci-dessous s’exécute dans son propre
`portly temp` puis `portly wait`, avec le chemin du worktree. Découper par cas si nécessaire. Une seule campagne
GPU à la fois, sous le verrou commun [gpu-lock](../../scripts/gpu-lock.mjs). Ne pas prendre deux fois le verrou
d’un script qui le possède déjà. CI exclusivement locale, aucune publication.

**Commandes internes disponibles sur le worktree qui possède le lot 2**, avec l’URL effective du bon serveur à
la place de `<url>`. Les commandes du témoin gardent les variantes de capture désactivées.

```sh
node scripts/realism-bench.mjs --base=<url> --preset=witness --only=W-impact --exact --repeat=3 --out=output/atelier/impact
node scripts/realism-bench.mjs --base=<url> --preset=witness --only=W-repos,W-lent --exact --out=output/atelier/repos
node scripts/realism-bench.mjs --base=<url> --preset=witness --only=W-coin-gauche,W-coin-droit,W-bord,W-impulsion --exact --out=output/atelier/bords
node scripts/spill-check.mjs --base=<url> --case=all
```

**Contrôles existants à adapter avant de les utiliser pour les nouveaux critères.**

- Sur Linux, imposer Playwright sans fenêtre, le Chromium headless shell fourni et ANGLE/Vulkan. Garder le préchargement
  global en place. Vérifier le fabricant, le moteur et `isFallbackAdapter`. Écarter tout résultat logiciel de la
  qualification matérielle. Ne pas lancer les variantes qui demandent une fenêtre.
- [liquid-pace](../../scripts/liquid-pace.mjs), [liquid-spike](../../scripts/liquid-spike.mjs),
  [load-bench](../../scripts/load-bench.mjs) et [liquid-gpu-faults](../../scripts/liquid-gpu-faults.mjs) demandent
  actuellement une fenêtre dans leur code. Les adapter explicitement. Pour le solveur, exécuter ensuite
  `npm run liquid:suite` avant et après. Pour la cadence, conserver `--gpu-idle`. Le lecteur actuel
  [gpu-idle](../../scripts/gpu-idle.mjs) appelle `ioreg`. Prévoir une détection Linux équivalente, par exemple
  relevés NVIDIA du bon GPU et cinq secondes consécutives sous le seuil calibré, puis vérifier la charge concurrente.
  En l’absence de preuve de disponibilité, marquer la cadence non qualifiée.
- Dans [realism-bench](../../scripts/realism-bench.mjs), éviter les chemins de capture, notamment `--shots`,
  `--ghost` et `--flicker` dans leur forme actuelle. Ajouter un mode de lecture numérique via `page.evaluate`
  sur cible de test copiable. Respecter l’alignement des lignes, l’ordre des canaux et l’espace couleur. Ne remonter
  que les métriques et quelques pixels témoins. Appliquer la même règle au contrôle visuel rapide avant de l’utiliser.
- [first-minute-check](../../scripts/first-minute-check.mjs) consigne les étapes. Il peut ignorer l’ajout si le
  menu manque ou la reprise si le curseur est inutilisable. Transformer ces deux absences en échecs explicites.
  Vérifier la présence réelle du corps puis son absence après retour. Son glisser actuel utilise la souris.
  Ajouter un vrai flux tactile automatisé et conserver une vérification séparée sur appareil physique.
- Ajouter des cas pour le transfert. Le script actuel vérifie l’observation. Ne pas lui demander l’identité entre
  `off` et `transfer` après la première sortie. Introduire les oracles A1 et A2 et comparer deux passages du
  transfert entre eux. Une sortie sans cas, un délai dépassé ou une mesure attendue absente rendent le rapport invalide.

### Q2 · Paquet local et appareils

```sh
node scripts/build-artifact.mjs
node scripts/artifact-check.mjs --dir output/artifact
node scripts/first-minute-check.mjs --dir output/artifact --width 1280 --height 800 --out output/atelier/large
node scripts/first-minute-check.mjs --dir output/artifact --width 390 --height 844 --touch --out output/atelier/portrait
```

Utiliser le même paquet pour tous ces contrôles. Le [contrôle d’artefact](../../scripts/artifact-check.mjs)
lit les identifiants du catalogue. Comparer les ensembles attendus et visités, actuellement 40 expériences.
Contrôler le préfixe de chemin, les fichiers tardifs et leur contenu, les erreurs de console, le premier état vivant,
le rechargement et l’absence du code d’observation. Un pilote encore interne se teste à part en développement.
Si une nouvelle expérience est approuvée, recalculer la cardinalité attendue à partir du catalogue.

| Appareil | Campagne | Ce qui reste à déclarer |
| --- | --- | --- |
| Linux, GTX 1070 Vulkan | Témoin, développement WGSL, non-régression, comparaison de coût à GPU libre | Préciser version, charge et limites du protocole |
| Mac mini M4, Metal | Reprendre J0, J3 et J4. Tester séparément R7, R8, R10 éteints puis activés, puis la combinaison retenue | État de chaque option, précision, coût et décision de maintien |
| Safari sur matériel réel | Démarrage, limites WebGPU, mélanges, gestes, reprise et perte de contexte | Distinguer appareil, version et prise en charge effective |
| Téléphone réel | Portrait et paysage, deux doigts, rotation, veille et endurance | Garder les gestes ou appareils non éprouvés marqués non vérifiés |
| Windows RTX 4080 si disponible | Diagnostic supplémentaire, scènes Haute et Ultra | Conserver les conclusions séparées de la qualification Metal |

### Q3 · Dossier de décision à joindre à chaque jalon

Créer un répertoire local par révision, appareil et essai dans `output/atelier/`. Le journal versionné conserve
les paramètres, la conclusion et le premier cas qui échoue. Le rapport brut reste local. Exemple de fiche à compléter.

```text
Jalon / révision / état des changements locaux / configuration du paquet
Appareil / OS / adaptateur / navigateur / disponibilité GPU / limites
Scène / graine / geste / qualité / maille / sous-pas / caméra / calme
Commande Portly / identifiant / code de sortie / nombre de cas attendus et lus
Premier tick différent / stock par propriétaire / résidu maximal / refus / ambiguïtés
Débit sans profilage / temps simulé / temps réel / p50 / p95 / p99 / pire image
Octets par famille / maximum vivant / historique / coût de reprise / erreurs de lecture
Observation physique / observation visuelle / décision de l’utilisateur / limites
Décision technique / interrupteur de retour / prochain cas à faire échouer
```

**Sortie de cycle.** Une erreur de bilan, une fuite à travers le verre, une reprise fausse ou une régression du
catalogue bloque l’intégration de la fonction concernée. Un défaut de rendu isolé revient à sa variante de référence.
Une preuve manquante sur le M4 maintient le statut expérimental. Un refus esthétique se traite dans la couche
identifiée par G0. Une validation de la candidate locale ne vaut jamais autorisation de publier.

<a id="execution"></a>
## 11. Ordre des premières modifications et estimation

Ordres de grandeur proposés pour une personne connaissant le dépôt, en jours de travail effectif. Les lignes incluent
code, tests et journal. Elles excluent attente du matériel, verdict artistique, étude formelle et réouverture d’une
piste de recherche. Réestimer après les deux vraies trajectoires de J1. Les dépendances désignent des résultats
nécessaires, pas des dates promises.

**Charge cumulée indicative**, en additionnant les fourchettes pour une seule personne, sans double compte.
Prévoir environ 9 à 17 jours pour les deux trajectoires (01 à 07), 18 à 34 jours pour la revue du bureau
(01 à 11) et 25 à 48 jours pour le cycle avec la plage et la qualification locale (01 à 14).
Le principal risque de dépassement est un changement de physique révélé par le premier transfert. Si le temps
est limité, finir le bureau et sa qualification avant d’engager le travail de présentation de la plage.

| Ordre | Contenu d’une modification ou d’un petit groupe cohérent | Dépend de | Effort proposé | Critère pour la garder |
| --- | --- | --- | --- | --- |
| 01 ✓ | Identifier le lot 2 complet, réunir la base et réconcilier la sonde, la pause et la boîte | État Git vérifié | 0,5–1 j | Contrôles locaux et six cas rejouables |
| 02 (partiel) | Sécuriser le banc headless, les mesures numériques et le contrôle de charge Linux | 01 | 1–2 j | Aucun chemin de capture invoqué, adaptateur attesté |
| 03 ✓ | V1, bornes, mutations et scénarios d’arêtes. Inventaire F1 sans modifier la physique | 01 | 1–2 j | Une faute volontaire par famille détectée |
| 04 ✓ | Diagnostic A0 de descente lente, référence P0 et série de la fontaine | 02 | 1–2 j | Première sortie localisée, cause prouvée ou hypothèses restantes explicites |
| 05 ✓ | F2a et F2b, ordre des passes et retrait unique sur grille synthétique | 03, 04 | 1–3 j | Même résultat hors transfert, rejet atomique vérifié |
| 06 ✓ | A1, premier dépôt sur plateau dans le pilote large | 05 | 2–3 j | Stock exact et disparition unique à l’image de diagnostic |
| 07 ✓ | A2, bande extérieure, vols et atterrissages | 06 | 2–4 j | Franchissement et vraie arrivée sur bois, aucune paroi fictive |
| 08 (A3a ✓) | A3, transport dense puis mémoire de mouillage si nécessaire | 07 | 3–5 j | Mouvement puis arrêt, conservation et obstacles |
| 09 | F3 et A4, reprise épinglée et bifurcation | 06 puis 08 pour la validation complète | 2–4 j | État identique à 30 s, budget tenu et mesures de reprise |
| 10 | G0 et G1, test de table synthétique et préparation de la revue | 03, décision O1 pour toute couche nouvelle | 2–4 j | Position, matière et intégration à travers le verre |
| 11 | G2, C1, U1 et U2, deuxième essai accessible | 08, 09, 10 | 2–4 j | Deux gestes complets et revue du bureau |
| 12 | P1 à P3, une seule optimisation motivée par P0, F4 seulement au besoin | 11 | 2–4 j | Amélioration globale répétée, retour possible |
| 13 | C2 et G3, banc de reflux puis expérience de plage | 02, 11 pour la présentation | 3–6 j | Événements et front contrôlés, geste reproductible |
| 14 | P4, Q2 et Q3, paquet local, endurance, appareils et bilan | 12, 13 pour les fonctions retenues | 2–4 j | Rapports complets ou réserves nommées |

Première revue réduite possible dès 07 sur le trajet et les stocks. La revue de l’expérience complète attend 11.
Si la descente lente révèle une erreur générale de conservation, la traiter avant 05. Si elle reste une erreur
d’écoulement local avec masse conservée, poursuivre le transfert en documentant la limite. A5, A6, U3, les autres
expériences et V2 sont des décisions ultérieures, hors de cette estimation.

### Prochaine mission (22 décembre)

> Pars de `fix/water-realism`. Porte sur le GPU l'étalement de `spill/surface.ts` : flux sortants calculés sur un état
> figé, bornés par le stock, restes répartis dans un ordre fixe, écriture dans une seconde grille. Écris d'abord l'essai
> qui compare 10 mL au modèle CPU cellule par cellule, et vois-le échouer. Ajoute la grille aux points de reprise le même
> jour. Quand le bilan est exact, dessine la flaque à partir de cette grille, sans jamais déplacer d'eau dans le rendu.
> Garde le mode normal identique au bit près et la mémoire humide pour plus tard.

### Première mission (20 décembre, faite)

> Repars du worktree qui contient le lot 2 complet. Vérifie sa base et les corrections locales du dossier principal.
> Reproduis W-impact trois fois puis les six cas de l’observateur, sans fenêtre et sans capture. Établis le coût de
> l’observation séparément de la cadence. Écris le premier test de A1 avec 1 024 unités et sa contre-épreuve de double
> débit. Fais ensuite passer la goutte qui atteint le plateau et celle qui doit continuer en vol jusqu’au bois.
> Laisse le mode normal inchangé et conserve une solution de repli sur l’observation. Livre le bilan avant et après
> le premier sous-pas divergent, les cas refusés, le coût des tampons et la liste des vérifications non faites.
> Garde la flaque immobile à ce jalon. Ne change ni l’accueil ni la version publiée.

