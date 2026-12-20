# Environnements réalistes · fiches d’exécution pour Claude et Neon

16 décembre 2026 · base inspectée `7798737b` · [feuille de route](../../ROADMAP.md) · [cycle R15–R24](roadmap-realisme-2-2026-12.md) · [cadre de travail](agents/CADRE.md)

**Premier résultat attendu.** Le visiteur lâche un galet. Il peut suivre une même vague du point d’impact au bord, puis voir un filet descendre sur la face extérieure, une flaque s’étendre et deux perles se rejoindre sur le bois. Il revient avant le geste et retrouve une table sèche. Une personne qui ne touche à rien trouve encore un bac plein une minute plus tard.

**Statut.** Ce document propose du travail. Les noms de nouveaux modules, les dimensions d’essai, les seuils et les budgets sont des propositions à éprouver. Les mesures historiques sont identifiées. Conserver les changements derrière une sélection explicite de scène ou de banc jusqu’à leur qualification. L’accord sur les nouvelles couches visuelles reste celui d’O1. La publication fera l’objet d’une demande distincte.

## Démarrage à deux

| Ordre | Neon | Claude | Échange attendu |
| --- | --- | --- | --- |
| 1 · E1a | Rejouer les témoins, compter l’eau de part et d’autre du verre et mesurer le coût par quantum | Écrire le scénario du premier geste, fixer deux caméras et les masques de mesure sur les scènes existantes | Un même fichier de cas avec scène, graine, qualité, geste en mètres, instant et caméra |
| 2 · E1b | Construire le bac pilote et comparer trois largeurs de domaine | Brancher le pilote dans le banc, vérifier prise du galet, orbite et lisibilité du débordement | Un débordement APIC de référence, sans perles ajoutées |
| 3 · E2 | Livrer un modèle CPU de dépôt et de transport puis son équivalent GPU | Dessiner une flaque depuis des données synthétiques conformes au contrat ci-dessous | Même test de 10 mL sur CPU, GPU et vue en coupe |
| 4 · E3 | Ajouter le film extérieur et la fusion déterministe | Raccorder le verre au travail R17, puis les commandes et la première minute | Décision documentée sur l’accueil |
| 5 · E4 et E5 | Construire le cylindre fixe après avoir validé les marches d’E4 | Finir la piscine de jour, puis éclairer le verre fixe | Deux scènes indépendantes, aucun changement global de matériau |
| 6 · E6 à E8 | Qualifier le contact, ensuite le récipient mobile et le transvasement | Valider le ménisque, la manipulation et chaque décor | Une décision par interaction, y compris si un prototype reste au banc |

**Répartition des fichiers.** Neon garde `src/next/liquid/apic/`, les bancs physiques de `src/next/dev/` et les formats d’état. Claude garde `src/next/render/`, `src/next/play/`, `src/next/ui/`, les contenus FR/EN et les scripts de parcours. Pour chaque changement partagé, Neon définit les données et le validateur, Claude ajoute la scène et la lecture. Intégrer dans cet ordre les modifications de `liquid/api.ts`, `liquid/runtime.ts`, `scene-v2/` et du registre des scènes. Chacun travaille dans son worktree. Un seul banc GPU à la fois sur la machine.

**Articulation avec le réalisme en cours.** Utiliser le banc R15 dès le premier essai. Isoler l’effet de R16 sur les arêtes avec des comparaisons à version du TAA constante. Partager avec R17 les coordonnées de vitre et le dessin des perles. R19 fournit les gouttes volantes de présentation. Ne jamais les convertir en litres. Comparer les options de R20 séparément et consigner leur état effectif par appareil. Tant qu’un chantier de rendu attend son verdict, avancer sur les cas synthétiques, les mesures et la géométrie.

## État de départ et choix d’architecture

| Ce qui existe dans le dépôt | Conséquence pratique |
| --- | --- |
| [Atelier libre](../../src/next/ui/App.ts) et [bac de base](../../src/next/liquid/productTank.ts) de 60 × 40 cm au sol, haut de 40 cm, avec 18 cm d’eau | Il reste 22 cm avant le bord. Un déplacement de 2,1 L ne donne qu’environ 8,75 mm de hausse moyenne idéale. Préparer un récipient dédié, sans changer `productBaseScene()` pour toutes les expériences. |
| [MaterialSystem](../../src/next/liquid/apic/MaterialSystem.ts) autorise l’ouverture avec `tankTopBoundary: 'open'` et l’active initialement avec `overflow: true`. [removeOverflow](../../src/next/liquid/apic/materials.wgsl) retire les particules au-dessus d’un seuil vertical | Une goutte qui monte au centre pourrait retomber dans le bac. Ce compteur ne suffit pas à localiser un déversement. Garder ce comportement pour les scènes qui l’utilisent. |
| [L’aquarium qui déborde](../../src/next/content/scenes/debordementScene.ts) utilise quatre boîtes de verre dans un domaine externe fermé et quatre rebords de plateau | L’ouverture physique est celle du récipient intérieur. La grille couvre aussi de l’air, la table et l’extérieur. Le plateau occupe déjà les huit boîtes disponibles. |
| [Mouillage](../../src/next/render/core/water/13-wetness.wgsl) sur les faces intérieures du bac global, désactivé en diorama. [Le moteur](../../src/next/liquid/runtime.ts) impose le diorama pour le bureau | Enregistrer les vraies faces des obstacles en verre et leur côté. Réactiver simplement le drapeau dessinerait aux mauvaises coordonnées. |
| [Piscine](../../src/next/render/core/scene/environment.ts) avec carreaux de 25 mm au sol. [Bocal](../../src/next/content/scenes/bocalScene.ts) sphérique fermé | Réutiliser la palette et les tests du bocal. Créer une géométrie ouverte distincte pour le verre. |

**Choix proposé pour la première version.** Garder en 3D l’eau du bac, la crête et sa chute. Transférer au modèle de table l’eau extérieure qui arrive au sol. En E3 seulement, intercepter aussi une partie du ruissellement le long du verre. Le transfert est à sens unique tant que la table ne peut pas renvoyer une vague dans le bac. Garder le plateau APIC intégral comme témoin pour les grandes profondeurs, les objets dans une flaque ou une table inclinée.

Chemins proposés sous `src/next/` pour les nouveaux modules. Neon crée `liquid/apic/spill.ts`, `spill.wgsl` et `dev/spillCheck.ts`. Claude crée `render/core/water/14-spill.wgsl` et un cas de banc dans `scripts/realism-bench.mjs` à la racine du dépôt. Vérifier les limites de l’adaptateur et les liaisons effectivement libres avant de réserver une ressource. Aucun tampon extérieur sur les scènes qui ne l’utilisent pas.

## E1 · Une vague franchit vraiment le bord

### E1a · Mesurer avant de modifier

**État au 17 décembre.** La part de Claude est faite pour A0 à A5 ([journal](journal/E1a-mesures.md)), avec le décompte des franchissements d'E1b (point 5, `--flux`). A0 et A1 restent secs. A2 donne le même bilan sur trois passages. Aucune vitre n'est traversée. La pause et le retour arrière rendent la même eau au bit près, et rien ne reste de la branche abandonnée. Reste la part de Neon : coût par noyau, M4 et pilote `aquarium-table`.

**Neon.** Exécuter `calme`, `grand-splash` et `debordement` en Standard. Mesurer séparément repos, premier impact et plateau rempli. Dans le banc, lire les positions en mètres après conversion depuis la grille, les codes actifs, le volume unitaire et les poses au même tick. Le [format CPU](../../src/next/liquid/apic/particleLayout.ts) comporte 20 flottants par particule. Ne pas utiliser le pas GPU de 64 octets pour parcourir cet instantané. Relever nombre actif, réserve effectivement émise, mailles, sous-pas, coût de projection, P2G, G2P, contacts, rendu et rapport temps simulé / temps réel.

La [mesure du 9 décembre](journal/O2.md) donnait 13,8 i/s et 45 % du temps réel sur M4 pour `debordement`. Le tri G2P avec réserve est déjà en place. Refaire la mesure sur le commit testé avant d’attribuer un gain à E1. Le robinet du témoin remplit la scène progressivement. Comparer aussi les volumes actifs pour éviter d’attribuer au solveur un gain dû à une scène moins remplie.

**Claude.** Ajouter un jeu de cas `environments` à côté du préréglage de référence de R15. Rendre les instants relatifs au lâcher reproductibles à toutes les qualités. Enregistrer l’instant réellement atteint après arrondi au quantum du palier. Prévoir une vue générale en trois quarts et un gros plan qui contient bord, face avant et pied du verre. Mesurer séparément le fond sec, la vitre et le sol mouillé. Les masques génériques du banc ne distinguent pas forcément les obstacles transparents du bac extérieur.

| Cas proposé | Action fixée dans le fichier de cas | Observation ou assertion |
| --- | --- | --- |
| A0 · repos | 60 s sans geste, robinet fermé | Aucune sortie ni apparition de flaque, niveau stable |
| A1 · retour | Impulsion verticale au centre assez faible pour retomber dans le bac | Au-dessus du bord puis retour, zéro dépôt extérieur |
| A2 · impact | Galet décentré, lâché au repos à une hauteur fixée. Relever avant, puis à 0,15 / 0,5 / 1 / 3 / 8 s | Franchissement sur le côté attendu, eau au pied, résidu visible après le reflux |
| A3 · coin | Même geste près de deux faces, puis miroir gauche/droite | Un seul débit par particule, aucune fuite sous la vitre, comparer les volumes par face |
| A4 · durée | Versement borné, puis 30 s de repos, pause et reprise | Pas de croissance sans apport, pas de dérive en pause, pas de file saturée |
| A5 · historique | Revenir avant impact, rejouer, puis essayer un geste différent | Table sèche restaurée, même bilan au rejeu, aucune goutte de la branche abandonnée |

### E1b · Bac pilote

**État au 17 décembre.** Les points 1 à 3 et 5 sont faits par Claude, sur décision de l'utilisateur ([journal](journal/E1b-pilote.md)). Le pilote existe en trois largeurs, avec 7,2 cm d'air de plus au-dessus de l'eau. Le galet lâché de 20 cm fait sortir environ 190 mL, de façon reproductible. Aucune vitre n'est traversée et le plafond reste libre. Les embruns touchent les parois invisibles au-dessus des rebords dans les trois largeurs, deux fois plus en étroit : on garde la largeur `large`. E2 devra recevoir ce qui passe les rebords. Correction du moteur : un corps de forme touche les boîtes fixes par sa surface, et non plus par un cube de 1,8 rayon qui le faisait flotter au-dessus du verre. Le point 4 est fait le 18 décembre : le galet naît tenu au-dessus de l'eau. On le saisit et on le relâche, ou on utilise « Lâcher le galet » (bouton, touche L), et « Reprendre le galet » revient d'un coup avant la chute. Reste la marge de 5 mm.

1. **Neon** duplique la géométrie de `debordement` dans une scène de banc `aquarium-table`. Garder l’eau douce, la gravité verticale et le bureau horizontal. Retirer le robinet automatique. Conserver la réserve nécessaire aux outils effectivement proposés. Laisser de l’air au-dessus pour le galet et le retour des jets. Compter tout contact avec la limite haute ou latérale artificielle.
2. Partir de l’ouverture intérieure de 21,6 × 14,4 cm et d’environ 9 mm de marge. Elle représente environ 280 mL jusqu’au bord. Commencer par une sphère de rayon 35 mm, environ 180 mL une fois immergée. Dans ce cas, le débordement dépend de la vague. Tester ensuite 5 mm de marge, environ 156 mL disponibles. Vérifier la marge réelle au repos, la taille du galet et le dégagement de la main. Le gros rocher de l’atelier ne rentre pas nécessairement dans ce bac.
3. Aligner les faces sur la grille et respecter les épaisseurs de [fixedObstacles](../../src/next/liquid/apic/fixedObstacles.ts). Garder fixes taille du bac, pas spatial, particules, vitesse et instant du geste pour comparer le domaine existant à deux bandes extérieures plus étroites. Si le calcul automatique change le pas, l’indiquer et isoler la variable dans un banc dédié. Rejeter toute variante où une éclaboussure rebondit sur une limite invisible.
4. **Claude** propose un galet saisissable et la même action au clavier via « Lâcher le galet ». Lâcher sur commande enregistrée, sans chute automatique au chargement. Laisser le bas de la vitre visible en portrait et ne pas masquer l’impact par le panneau d’objet. Après le premier geste, l’aide disparaît. Permettre immédiatement de recommencer.
5. Pour le diagnostic, colorer uniquement dans le banc les régions intérieur, surplomb, extérieur et contact table. Classer par position actuelle pour le bilan instantané. Pour un flux, tester le segment parcouru contre les plans du bord, avec départage stable aux coins. Un passage au-dessus du niveau du rebord n’est pas à lui seul un franchissement latéral.

**Sortie E1.** A0 et A1 secs, A2 reproductible et non nul sur trois passages, A3 sans traversée et première comparaison de coût publiée dans le journal local. Si la marge déclenche un débordement au repos, corriger la géométrie ou le remplissage avant de poursuivre. Garder le pilote hors accueil.

## E2 · Une flaque conserve l’eau reçue

### Contrat commun à coder avant les effets

| Donnée proposée | Producteur et lecteur | Convention |
| --- | --- | --- |
| `SpillSurface` | Géométrie → solveur et rendu | Identifiant stable, origine, axes locaux unitaires U/V, normale sortante, dimensions en m, résolution et masque solide. Table en XZ, hauteur en Y. |
| `SpillDeposit` | APIC → table ou face | Tick, sous-pas, index canonique, cible, UV local, vitesse tangentielle en m/s, volume entier. Un dépôt consommé une fois. |
| `SurfaceState` | Solveur → vue en lecture seule | Volume et quantité de mouvement tangentielle par cellule, état de contact, éventuelles gouttes individualisées. La hauteur en m est dérivée du volume et de l’aire. |
| `SpillLedger` | Solveur → banc et interface | Volumes par compartiment, entrées, sorties définitives, retraits manuels, erreurs de capacité et tick. Les compteurs de passage cumulés restent séparés. |

**Bilan de référence à chaque tick de contrôle**

```text
eau initiale + eau réellement émise
  = APIC actif (intérieur + extérieur + en vol)
  + dépôts en attente + film des vitres + flaques + perles individualisées
  + eau retirée par l’utilisateur + eau définitivement sortie du domaine
```

La réserve inutilisée reste hors du bilan. Un débit recyclé est un transfert interne. Si une bonde stocke de l’eau avant réémission, ajouter ce stock. Une trace de mouillage, un reflet ou un embrun purement graphique pèse zéro. Ne jamais additionner le cumul des franchissements au contenu actuel de la table.

**Unité proposée.** Prendre 1 particule = 1 024 unités entières pour le premier essai. Convertir en litres avec [particleLitres(dx)](../../src/next/liquid/apic/materials.ts) divisé par 1 024. À 7,2 mm, une particule représente environ 46,66 µL. Tester la quantification des plus petites perles. Vérifier à l’initialisation la borne des stocks et des flux temporaires en `u32`, y compris un dépôt concentré dans une cellule. Pour les cumuls longs, utiliser deux mots ou réduire à intervalles bornés. Ne pas employer d’atomiques flottants. Les fractions d’une division reviennent à la dernière destination dans un ordre défini. Tester les échanges en unités entières, afficher aussi le résidu en mL.

### Neon · dépôt, transport et retour arrière

1. Écrire un oracle CPU sur une grille 8 × 8. Cas initiaux de table sèche, goutte centrale, angle fermé, deux arrivées simultanées, ligne de cellules bloquées et bord ouvert. Générer les entrées GPU à partir des mêmes vecteurs.
2. Dans [ApicSim3d](../../src/next/liquid/apic/ApicSim3d.ts), repérer la fin de chaque sous-pas près de `materials.removeOverflow`. Conserver le segment avant correction de contact si celle-ci efface la vitesse d’impact. Détecter un contact descendant avec le plan du bureau **hors de l’empreinte du récipient**, par une traversée ou un contact résolu dans la bande du sol. Une particule au fond du bac reste active. Conserver l’émission R19 en fin de quantum.
3. D’abord écrire une destination par index canonique. Valider masque et capacité avant désactivation, puis débiter une seule fois les codes et la population active via un chemin distinct du compteur de perte. Garer l’index comme dans le chemin existant et vérifier tri, population, rendu, pression et réserve au sous-pas suivant. Si la destination est indisponible, laisser l’eau en APIC et incrémenter un diagnostic. Ne pas sélectionner les gagnants d’une saturation selon l’ordre d’arrivée GPU.
4. Projeter le dépôt sur quatre cellules admissibles. Renormaliser les poids aux bords, conserver le résidu entier et transférer l’impulsion tangentielle bornée. Commencer à 128 × 96 puis comparer à 256 × 192 sur la même surface. Une cellule masquée par le fond du bac ne reçoit aucun flux.
5. Pour chaque face entre cellules, calculer une proposition de flux signée à partir de la vitesse transportée et de la pente de la surface libre. Freiner à faible épaisseur, bloquer les faces solides. Pour chaque donneur, limiter ensemble ses sorties à son stock. Enregistrer chaque flux entier une fois, puis réunir les contributions entrantes et sortantes dans un second tampon. Alterner lecture et écriture. Traiter les cellules sèches sans division par zéro. Borner le déplacement par sous-pas d’après la taille de cellule et les vitesses admissibles. Fixer le nombre de sous-pas par configuration et journaliser tout dépassement.
6. Sur bureau horizontal, mesurer l’étalement et l’arrêt. Tester des seuils distincts pour commencer à avancer et pour se retirer afin que le contour ne tremble pas. Les paramètres du vernis sont artistiques tant qu’ils ne sont pas calibrés. Si l’eau atteint le bord de la table, la garder dans un plateau explicite ou la compter comme sortie. Éviter les parois invisibles en plein bois.
7. Inscrire les états persistants dans `rewindSources()`, l’instantané CPU, sa validation et sa restauration. Sauvegarder la parité des tampons ou remettre l’état dans un tampon canonique. Recréer les données dérivées et vider les historiques de rendu après saut. Recalculer [rewindPlan](../../src/next/liquid/apic/rewind.ts) avec les octets réels, dans le budget de 256 Mio. Tester le chemin hors budget et la libération au changement de scène.

### Claude · aspect de la table

- Préparer une grille synthétique contenant un dépôt de 10 mL, deux lobes qui se rejoignent et une zone sèche sous le bac. Rendre d’abord la hauteur et le masque, ensuite les normales par différences de hauteurs en mètres. Filtrer uniquement l’affichage. Vérifier l’alignement UV avec un motif asymétrique aux quatre coins.
- Intégrer la couche dans [l’environnement](../../src/next/render/core/water/02-environment.wgsl) et [l’ombrage](../../src/next/render/core/water/06-shading.wgsl) là où le rayon rencontre le bureau, y compris à travers le verre. Garder le veinage visible, déformer localement sa lecture, faire apparaître le reflet de la fenêtre à incidence rasante. Borner la réfraction au voisinage d’un pied de verre pour éviter un trou clair.
- Distinguer une flaque épaisse, un film mince et le bois simplement humide. La trace résiduelle change progressivement la rugosité. Elle ne doit pas dessiner une seconde surface d’eau. Désactiver l’accumulation temporelle sur les pixels qui viennent de changer de milieu et vérifier aussi caméra fixe.

**Sortie E2.** Sur 10 000 pas CPU de redistribution, résidu entier nul, aucun stock négatif et aucun passage sous le bac. Même bilan GPU sur A0–A5, sans débordement arithmétique. Pour 10 mL synthétiques, quantifier l’entrée une fois et vérifier la somme des hauteurs multipliées par les aires contre cette entrée à une unité près en lecture haute précision. Rejouer sans dessiner puis avec plusieurs images par quantum. L’état physique final doit être le même sur un même appareil.

## E3 · Film extérieur, perles et première minute

**Neon.** Décrire séparément chaque face extérieure des quatre boîtes de verre. Enregistrer les arêtes communes et la transformation d’une extrémité basse vers la table. Dans la bande de contact, admettre seulement l’eau déjà extérieure qui rencontre la face et longe la paroi. Laisser en vol les jets qui s’en éloignent. Si une particule touche vitre et table au même sous-pas, retenir le premier contact valide avec priorité fixe en cas d’égalité. Tester la vue miroir.

1. Réutiliser le transport conservatif d’E2 en projetant la gravité sur la face. Accumuler en haut, descendre par filets et transmettre le flux du bord bas à la table. Dans la première version, laisser le filet attaché jusqu’au pied. Pour une rupture en plein vol, ajouter ultérieurement un stock balistique compté jusqu’à son atterrissage.
2. Commencer par des perles de présentation dans les cellules peu mouillées. Pour obtenir des fusions physiques, extraire un volume entier de la cellule, créer une perle persistante avec identifiant, position locale, vitesse et volume. Si la liste est pleine, le stock reste dans le film. Éviter de dessiner film et perle pour le même volume.
3. Chercher les paires dans des cases voisines. Accepter les paires mutuellement prioritaires par distance puis identifiant. Une fusion par perle et par sous-pas. Garder l’identifiant le plus petit, sommer les volumes, pondérer positions et vitesses par volume. Une grosse perle rejoint la grille en un seul transfert. Tester trois perles en contact simultané.
4. Une goutte accrochée démarre avec un seuil supérieur à celui qui l’arrête. Varier faiblement l’accrochage en coordonnées du matériau, à graine fixe. Aucune évaporation du stock dans la première version. Seules les traces sans masse peuvent sécher avec le temps simulé.

**Claude.** Utiliser les normales et le dessin de R17 sur la face correcte. Choisir la calotte d’une perle à partir du volume et d’un angle de contact de test. Vérifier que doubler le volume à angle fixe multiplie les dimensions par environ 1,26. Faire glisser le reflet avec la caméra et garder la perle attachée au support. Éclairer en lumière rasante. Chercher au ralenti les rangées de perles, la disparition brutale, le scintillement des contours, les gouttes traversant un coin et les reflets répétés à l’identique. Une garniture de petites perles doit rester localisée à la zone réellement touchée.

**Commandes proposées.** « Recommencer » restaure l’état initial complet. « Essuyer la table » retire seulement le stock du bureau et ses traces, sans vider le bac ni arrêter un filet encore sur le verre. « Remplir » ajoute la dose disponible jusqu’à la consigne et indique la réserve épuisée. Journaliser les deux dernières commandes, y compris en pause, avec le curseur tick/séquence. Vérifier deux actions successives au même tick et l’annulation de la seconde. Garder le détail en mL dans le mode expert.

**Bascule de l’accueil.** Dans [FreeWorkshopRoute](../../src/next/ui/App.ts), sélectionner le nouveau bac pour l’entrée libre sans préréglage seulement après validation. Conserver les liens boule, jet, vagues, les parcours, le catalogue et un accès visible au bac classique. Tester les outils libres un par un, en particulier le gros rocher, la boîte réglable, la gravité, les fluides multiples et le batteur. Si le petit pilote ne les accepte pas, garder une entrée « Aquarium sur table » séparée ou redimensionner le bac et le requalifier. Ne pas faire disparaître silencieusement les fonctionnalités de l’atelier.

**Sortie E3.** Même geste au clavier, à la souris et au toucher. Table sèche au retour avant impact. Une goutte franchit le pied sans saut de volume, deux perles fusionnent, une trace s’estompe sans perte de liquide. Tester le scénario de [première minute](../../scripts/first-minute-check.mjs) sur l’artefact local aux largeurs 360, 768 et 1280 px en FR et EN. Conserver l’ancien scénario avec le gros rocher. Condition d’accueil détaillée en fin de document.

## E4 · Une piscine carrelée qui montre la profondeur

**E4a · Claude, bassin de jour.** Créer une variante `piscine-mosaique` à côté de [piscine](../../src/next/content/scenes/piscine.json) et de `piscine-nuit`. D’abord garder la même échelle physique et la même balle pour comparer à geste égal. Faire disparaître la silhouette d’aquarium posé sur une table. Encastrer le bassin dans une terrasse minérale, rendre les quatre parois opaques et le fond avec une mosaïque continue. Réutiliser `FLOOR_STYLES.pool`, compléter par une origine commune aux faces, une teinte par carreau à graine fixe et des joints filtrés selon leur taille projetée. Un changement d’échelle vers un bassin de plusieurs mètres nécessite sa propre qualification du pas, de la gravité et des temps de vague.

**E4b · Neon, marches.** Placer trois volumes pleins reposant au fond, non superposés, de hauteurs décroissantes. Aligner chaque face sur la grille à la qualité testée. Exclure les marches de l’ensemencement, recalculer la quantité d’eau et choisir la même ligne d’eau pour les essais avec et sans marches. Vérifier la montée de la balle, l’absence de poche sous les marches et le retour au repos. N’ajouter une goulotte qu’après avoir mesuré le coût en obstacles. Pour la recirculation, partir de la fontaine à vasques et mesurer séparément l’eau en transit.

**E4c · Claude, optique.** Raccorder le même calcul de carreau aux marches, aux contremarches et aux parois. Porter les caustiques sur chaque surface réceptrice visible, avec test d’occlusion et orientation correcte. Une marche à l’ombre ne doit pas recevoir la caustique du fond. Vérifier la continuité d’un joint à travers l’interface, la variation des reflets à angle rasant et la ligne de mouillage après la vague. Prévoir une vue plongeante, une vue à hauteur des margelles et une traversée de la surface. Réserver échelle en inox et variante intérieure au second passage. Réutiliser ensuite les LED de nuit.

**Recette.** P0, eau plate et caméra fixe. Suivre trois intersections de joints sur la partie sèche pendant 60 images. P1, même impulsion face aux marches à trois qualités, comparer le premier retour de vague et l’ombre de la balle. P2, avancer la caméra de l’air jusqu’à l’eau puis reculer, sans image noire, double ligne de surface ni carreaux qui glissent. P3, allumer la variante nuit et vérifier qu’aucune lumière ne traverse un mur. Mesurer le coût séparé des carreaux, des récepteurs de caustiques et des marches. Livrer d’abord P0–P2.

## E5 · Un verre de 25 cl immobile

**Choix de prototype.** Cylindre droit ouvert, sans pied, à fond épais sur la même table qu’E2. Rayon intérieur proposé de 32 mm et hauteur utile de 78 mm, soit environ 251 mL. Éprouver 125 puis 235 mL. Démarrer par une coupe sans biseau et un unique verre. La forme évasée attend la validation du bord.

### Neon · géométrie commune

1. Créer une description versionnée avec centre du fond extérieur, axe vertical local, rayon intérieur, rayon extérieur, épaisseur du fond et hauteur totale. Vérifier valeurs finies, ordre des rayons, dégagement du fond et absence de collision initiale. Conserver la lecture des anciens documents dans [scene-v2](../../src/next/scene-v2/types.ts) et [son codec](../../src/next/scene-v2/codec.ts). Valider aussi les entrées de contenu et le coût mémoire.
2. En coordonnées locales, poser `r = length(xz)`, `y = 0` sous le verre. Solide = disque plein de rayon extérieur entre 0 et l’épaisseur du fond, uni à l’anneau entre les deux rayons jusqu’à la lèvre. Aucun disque en haut. Écrire d’abord la distance signée 2D à chaque rectangle du profil radial puis tester la révolution, en traitant l’axe du disque comme intérieur. Éviter la fausse face interne à la jonction du fond et de la paroi. Utiliser la frontière du profil uni pour les distances près des raccords.
3. Vérifier la distance et la normale sur l’axe, au fond, des deux côtés du fût, au-dessus du trou et à la lèvre. Employer la même définition dans l’initialisation, les fractions de faces, la pression, les contacts de particules, la correction de densité et le tracé des rayons. Comparer CPU et WGSL sur des points de part et d’autre de chaque surface.
4. Dimensionner le domaine en centimètres avec un pas réellement compatible avec la paroi. Pour un premier essai conservateur, viser deux mailles dans l’épaisseur. Si le coût est excessif, tester au banc une paroi analytique avec contact balayé et fractions de faces adaptées. Ne pas amincir uniquement le verre dessiné pour dissimuler l’écart.

### Claude · verre optique

Construire un mode de diagnostic qui affiche la suite des milieux traversés et le nombre de rebonds. Trier les intersections positives et sélectionner le milieu de chaque côté de la surface. Tester air → verre → eau, air → verre → air au-dessus du niveau, air → eau par l’ouverture et eau → verre → table au fond. Réutiliser les indices de la scène, orienter la normale selon le milieu incident et prendre en charge la réflexion totale interne. Borner les rebonds et mesurer les pixels qui atteignent la borne. Éviter de créer une lame d’air fictive entre eau et verre. Ajouter l’arrondi de lèvre après validation en coupe.

**Recette.** V0, verre vide devant une grille et sur bois veiné. V1, demi-verre au repos pendant 60 s, aucune fuite ni eau dans le fond épais. Comparer le niveau moyen à `V / (π × rayon²)` au-dessus du fond intérieur, viser une maille d’écart au plus hors ménisque. V2, ajouter 30 mL aux 235 mL et laisser stabiliser. Comparer le débordement à la capacité discrète mesurée, en séparant les éclaboussures précoces du trop-plein lent. V3, refaire V1 avec un demi-pas de grille décalé dans le banc pour détecter les fuites liées à l’alignement.

## E6 · Ménisque et capillarité

**Claude, voie visuelle.** À partir de la normale du verre et de la hauteur locale de l’interface, construire une bande de raccord courte qui suit la ligne de contact. Mesurer sa largeur en mètres. L’atténuer sur les jets détachés et lors des impacts. Comparer une coupe de profil, une vue plongeante et une rotation lente. Le raccord graphique ne doit changer ni le compteur de volume ni la sonde. Désactiver le raccord artificiel là où le solveur produit déjà la courbure.

**Neon, voie physique.** Lire [surfaceTension.ts](../../src/next/liquid/apic/surfaceTension.ts), `surfaceTension.wgsl`, `CapillaryForce.ts` et `dev/capillaryDiag.ts`. Relever le mode réellement actif de R7/R20. Établir la référence sans force, puis avec la force existante, enfin avec une normale d’interface contrainte au contact du solide. Définir l’angle mesuré à travers le liquide et tester le signe contre une paroi plane avant le cylindre. Commencer par un angle fixe, ajouter ensuite des angles distincts à l’avancée et au recul. Sourcer les valeurs physiques choisies. Calculer le pas capillaire à partir du pas spatial et des propriétés du matériau par qualité.

**Recette.** Comparer trois résolutions sur goutte libre, paroi plane et verre au repos. Mesurer pression de Laplace, oscillation de Rayleigh, courant parasite maximal, profil de la ligne de contact, volume et coût. Reprendre la cible du cycle R7, erreur inférieure à 10 % sur les deux premiers bancs. Refuser toute dérive entretenue du niveau ou de l’énergie au repos. Si la bande n’est pas résolue ou la cadence insuffisante, garder la correction visuelle identifiée comme telle et laisser le couplage physique expérimental. E7 peut démarrer avec E5 stable.

## E7 · Saisir, incliner, verser

**Neon.** Commencer par une trajectoire prescrite du verre unique. Conserver la gravité du monde, transformer les points dans le repère du récipient à chaque sous-pas et imposer au contact la vitesse locale `vCentre + ω × (point − centre)`. Actualiser aussi les faces mobiles de la projection et le volume solide balayé. Tester translation pure, rotation pure puis combinaison. Limiter le déplacement maximal de la lèvre par sous-pas, subdiviser selon une borne cinématique définie par configuration ou contraindre la trajectoire demandée. Ne jamais téléporter une paroi à travers l’eau. Invalider les caches des obstacles fixes concernés. Conserver position, orientation, vitesses et commandes dans le rejeu.

**Claude.** Distinguer une prise sur le fût d’une orbite sur le décor. Proposer une poignée de rotation, une commande au clavier et « Redresser ». Bloquer l’enfoncement dans le plateau et ramener la rotation progressivement au relâchement si le mode assisté est actif. Afficher l’angle seulement pendant le réglage. Déplacer le mouillage avec les coordonnées locales du verre, conserver les flaques dans le repère du bureau. Gérer la perte du pointeur, la pause pendant la prise et le retour arrière à mi-versement.

**Recette.** T0, translation lente du demi-verre, zéro fuite par les côtés. T1, inclinaison lente à 15°, maintien et retour, surface redevenue horizontale dans le monde. T2, inclinaison progressive jusqu’à 75°, maintien 1 s et retour. Détecter la première sortie au bord bas, mesurer eau restante, eau en vol et eau déposée. T3, même trajectoire rejouée avec des fréquences d’affichage différentes, puis retour au milieu du geste. Garder le trajet prescrit comme démonstration de secours si la prise libre échoue.

## E8 · Trois extensions indépendantes

| Priorité | Neon | Claude | Preuve de sortie |
| --- | --- | --- | --- |
| E8a · Deux verres puis carafe | Placer deux récipients dans un domaine commun. D’abord un verre mobile et une cible fixe. Suivre séparément source, cible, vol et pertes. Ajouter le bec après le test cylindrique. | Définir une vue où le filet et les deux niveaux restent visibles. Aider à aligner le bec et offrir une répétition du geste. | Essais centré et volontairement raté. La cible reçoit davantage dans le premier, la table dans le second. Le bilan se ferme dans les deux. |
| E8b · Glaçon | Réutiliser un corps flottant de volume connu. Vérifier le volume déplacé à l’équilibre, la non-pénétration du verre et le coût des contacts. | Arêtes adoucies, transparence, quelques inclusions internes. Vérifier les interfaces air, glace, eau et verre. | Flotte, tourne et heurte le bord sans vibration entretenue. Pas de fonte annoncée sans modèle thermique. |
| E8c · Évier | Réutiliser le robinet, la bonde et le circuit des fontaines. Isoler alimentation externe et boucle recyclée. Tester l’amorçage depuis un évier sec. | Inox brossé, reflets allongés, bouchon et commande de débit. Rendre la trajectoire vers la bonde lisible. | Remplir bouchon fermé, vidanger, puis relancer. Aucune création d’eau par la boucle. Un tourbillon visible doit correspondre au mouvement calculé. |

Conserver la fontaine et le bocal existants comme témoins de régression. L’ambiance intérieure de piscine, la condensation, le son et la fonte peuvent attendre la revue de ces scènes.

## Mesures, intégration et décision d’accueil

### Bancs à lancer localement

Commencer par `portly status`. Réutiliser le serveur sain du bon worktree. Pour chaque commande bornée, utiliser `portly temp '<commande>' --path <worktree> --timeout 30m`, puis `portly wait <id>`. Remplacer les paramètres entre chevrons. Garder les sorties de référence et candidates dans des dossiers distincts. Aucune CI distante.

| Moment | Commande interne ou travail à préparer |
| --- | --- |
| À chaque livraison | `npm run verify` puis `npm run docs:check` si la documentation évolue |
| Avant et après changement de solveur | `npm run liquid:suite`, puis les cas ciblés de `apicCheck` pour repos, Eurêka, pression, obstacles, fontaines, bocal et retour arrière selon le changement |
| Première référence R15, sans geste ajouté | `node scripts/realism-bench.mjs --base=<url> --cases=calme@2,grand-splash@1,debordement@1,debordement@12 --exact --repeat=3 --out=output/env-ref` |
| Cadence produit | `node scripts/liquid-pace.mjs --base <url> --route debordement --tiers default --seconds 15 --warm 3 --dpr 1 --out output/env-pace.json`. Refaire au DPR 2, au repos avec `--still`, puis avec le pilote enregistré. Utiliser la garde GPU au repos disponible sur la machine. |
| Rendu ou parcours visible | Couvrir `npm run liquid:smoke` dans une version compatible avec les règles locales, puis les cas de la fiche. Distinguer vérifications automatiques et verdict humain. |
| Candidate locale | `node scripts/build-artifact.mjs`, `node scripts/artifact-check.mjs`, puis `node scripts/first-minute-check.mjs`. Repasser avec `--width 360 --height 800 --touch`. Vérifier que le contrôle ouvre toutes les expériences jouables, y compris les ajouts. |

**Linux.** Chromium Playwright en mode sans fenêtre exclusivement. Conserver le préchargement global et les options Vulkan du dépôt. Vérifier l’adaptateur et écarter les mesures logicielles. Certains anciens scripts demandent une fenêtre ou copient l’écran. Adapter les chemins concernés avant usage selon les consignes locales. Lire pixels et compteurs via `page.evaluate` et les tampons GPU. Éviter les options de capture et de scintillement de R15 tant qu’elles utilisent des captures d’écran. Le mode exact sert à comparer des états, la cadence se mesure séparément sans profilage ni lecture de diagnostic. Les scripts qui prennent déjà le verrou GPU n’ont pas besoin d’un second verrou.

### Critères proposés pour changer la scène par défaut

| Question | Critère de passage | Si le critère échoue |
| --- | --- | --- |
| L’eau est-elle conservée ? | Résidu comptable nul en unités entières, zéro perte silencieuse, aucun dépôt en A0/A1, aucun contact avec une frontière artificielle en A2 | Garder le témoin APIC et localiser le premier tick divergent |
| Le temps est-il crédible ? | Trois passages sur GPU libre en Standard, même caméra et même geste, M4/Metal et GTX 1070/Vulkan consignés séparément. Viser 60 i/s. Minimum proposé par passage de 30 i/s en moyenne et temps simulé / temps réel ≥ 0,95 à vitesse normale. Publier aussi p50/p95 du temps d’image et les chutes pendant l’impact. | Mesurer séparément grille, obstacles, transfert, ombrage et résolution. Garder le pilote optionnel si le temps physique décroche. |
| L’atelier reste-t-il utilisable ? | Première minute complète, outils libres et préréglages préservés, pas de régression au clavier ni au tactile, restauration sans perte après pause et rembobinage | Garder l’accès classique par défaut et corriger le premier obstacle du parcours |
| L’ensemble paraît-il naturel ? | Revue à vitesse normale puis ralentie de la crête, du pied de vitre, du contour de flaque et du repos. Verdict de l’utilisateur consigné par scène. | Conserver les options expérimentales séparées, retoucher seulement l’effet incriminé |
| La livraison reste-t-elle réversible ? | Ancien atelier sélectionnable par un seul changement de configuration, anciens documents valides, aucune allocation persistante après dix changements de scène | Retirer la sélection par défaut et rétablir les chemins stables |

**Ordre de repli.** Réduire d’abord les échantillons de reflets secondaires et la finesse visuelle des perles. Conserver la masse, les contacts, le pas et l’historique. Une variante physique moins coûteuse se choisit explicitement au chargement et se requalifie. Si E3 reste trop cher, livrer E4 indépendamment. Si le verre mobile échoue, proposer le verre fixe avec remplissage.

**Journal commun proposé** dans `docs/refonte-2026-10/journal/environnements.md`. Pour chaque lot, renseigner le commit, le cas, l’appareil, le navigateur, la qualité, le pas, la résolution, les options, les volumes avant/après, les coûts, l’empreinte au rejeu, la décision et la commande de reproduction. Marquer chaque résultat « mesuré », « non vérifié » ou « à juger ». Une mesure sur Linux ne qualifie pas Metal, un test tactile émulé ne qualifie pas un téléphone. Garder les rapports volumineux dans `output/`.
