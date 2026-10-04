# Audit et corrections eau — 30 septembre 2026

Demande : fond 2D déformé, coins/surface 3D, reflet sous l'eau, écume, recherche scientifique/concurrentielle et direction UX/lumière. Les quatre captures utilisateur sont des observations, pas des instructions de développement. Workspace antérieur modifié préservé ; aucune réécriture du solveur.

## Dernier état — 1er octobre

Suite de géométrie livrée : [R31-a, prototype monde isolé et preuves](../2026-10-01-optical-world-geometry/README.md), [inventaire des consommateurs du produit](../2026-10-01-optical-world-geometry/consumer-map.md) et [intégration restante](../2026-10-01-optical-world-geometry/integration-next.md). Champ particulaire 33³/65³, milieux/normales/intervalles ; GPU Apple Metal `tmp_5db0bc0a` : 50 rayons/oracles, 27 mires, 25 600 rayons d’images complets, zéro erreur, snapshot vrai PBF. Lint/build et **958 tests / 136 fichiers**, `tmp_24f166a2`, code 0 ; revue Astra favorable pour le prototype. Aucun import dans le renderer produit : l’image de l’aquarium continue à utiliser les chemins corrigés ci-dessous. Le prototype ne qualifie ni la population complète ni l’esthétique finale, le verre, les corps ou la temporalité.

Retouche UI autorisée ensuite : [bloc qualité sans carte intérieure](quality-flat.md), build et 19 tests du panneau, recette à 1280/390/320 px. Ce lot ne change pas le rendu de l’eau.

La précision utilisateur « la caméra montait au lieu de descendre » a conduit à une reproduction dans les vrais callbacks : la visée Snell automatique imposait un regard ascendant pendant Avancer. Cette réorientation est retirée, les cadrages volontaires restent disponibles. Un second défaut GPU près de l’œil provenait du départ HF à 0,08 et de l’acceptation initiale d’un résidu proche : vrais hits perdus, faux hits pour certains rayons parallèles/sortants. L’intersection utilise désormais une traversée certifiée et un résidu bilinéaire local ; l’entrée air→eau à zéro garde le bon milieu incident.

Preuves finales : [diagnostic caméra et proximité](camera-crossing-followup.md), [revue scientifique et contrat §10](RECONSTRUIRE-3D.md). **Lint/build et 952 tests / 135 fichiers**, Portly `tmp_cb57c092`, code 0. **GPU `tmp_79c4bf19`, code 0** : [261 cas proches et oracles antérieurs](surface-r30-proximity-final2.json), [20 interfaces](optics-r30-proximity-final2.json), [quatre parcours caméra](qa-camera-r30-after-final-optics.json) et 28 captures d’approche. Le niveau moyen des captures ne certifie pas le côté local du guide ; les mires géométriques constituent la preuve déterministe. Limites : tolérance locale numérique heuristique, racines multiples/tangences, contact corps, verre et transport lumineux global, esthétique de mousse, temporalité et autres GPU restent ouverts. Aucune nouvelle allocation ou modification du solveur. Tous les jobs sont terminés ; app rouverte en Eau + objets/Nuit/Nager, robinet actif, un objet, lecture active. L’export préserve objets/caméra, pas l’eau exacte.

Les validations datées ci-dessous restent historiques ; le diagnostic caméra/proximité ci-dessus décrit le dernier rendu produit. Le prototype de géométrie monde existe désormais séparément ; son intégration et la refonte des autres domaines restent à réaliser.

## Résultats établis

| Défaut | Cause prouvée | Correction |
| --- | --- | --- |
| Fond et coins 2D : carrelage tordu, bandes cyan | La densité des splats s'éteint au solide ; sa dérivée devient une fausse normale eau-air. Dans la scène témoin, fond et surface libre avaient exactement la même inclinaison | Continuité optique sur les contacts solides mouillés, avec gardes pour drain, bac désactivé, goutte isolée et bord supérieur. Champ physique et présence d'eau bruts conservés |
| Volume 3D « sec » malgré une nappe au-dessus | Un candidat SSFR supprimé ou occulté gardait `isWater=true`, ce qui désactivait aussi l'absorption de secours | `surfaceComposed` suit le matériau réellement composé ; volume et repli HF sont indépendants de la seule présence d'un candidat |
| Vue sous la surface incohérente | Indice Snell déterminé par la caméra et non le milieu local incident ; calcul avant la normale finale ; transmission ne voyait pas les corps émergés | Résolution d'interface partagée après la normale finale, milieu incident local **et sens de sortie géométrique**, caméra strictement sous la surface ; parcours de scène commun corps/pierres/cadre/robinet avec premier hit |
| Whitewater 3D : composition invalide | Alpha réel jusqu'à 1,45 et couleur prémultipliée dépassant 1 sur de jeunes particules ; la pondération du fond pouvait devenir négative | Densité → couverture `1-exp(-densité)` et couleur prémultipliée bornée ; génération et physique intactes |
| Écume artificielle au fond et dans le volume | `cutPlaneFoam` utilisait toute la hauteur du mur ouvert, sans contact avec une surface libre | Bande limitée au niveau local de la surface, pleine jusqu'à ±5 unités puis nulle à ±18 ; ne prétend pas fournir une émission dynamique |

L'image inversée seule ne prouve pas un bug : une réflexion de sous-face et la réflexion interne totale peuvent être physiques. Les corrections visent le choix des milieux, l'inventaire de scène et les chemins effectivement traversés. Le diagnostic ne promet pas de supprimer toute image réfléchie du flotteur.

## Preuves et reproduction

Petit ajustement UX livré : l'inspecteur 2D/3D donne une fois l'aide sur la densité, à côté du réglage ; la consigne de déplacement ne la répète plus. Les changements d'organisation du panneau et le compositeur lumière restent les propositions détaillées du plan, pas des fonctionnalités déjà livrées.

Toutes les exécutions passent par Portly, en séquence. Serveur réutilisé : `Water2D/dev`, http://127.0.0.1:4186. Adaptateur réel Apple Metal 3, aucun repli logiciel. Les sondes consomment les shaders applicatifs, avec sortie de diagnostic ou scène analytique ; elles ne recopient pas une formule simulant le correctif.

| Boucle | Rouge | Vert | Résultat mesuré |
| --- | --- | --- | --- |
| Contact 2D | `tmp_66e48fba`, code 1 | `tmp_25aeb292`, code 0 | n.z fond 0,697 → 1 ; courbure → 0 ; normale et couleur de la surface libre inchangées |
| Volume/interface 3D | `tmp_9391db58`, code 1 | `tmp_3bdd2673`, code 0 ; compléments `tmp_5db78c67` | Écart de radiance candidat/vide 0,503 → 0 ; oracle Beer erreur <3e-8 ; 16 cas Snell/TIR et 3 premiers-hits conformes ; opaque avant candidat et seuil caméra/vague |
| Whitewater 3D | `tmp_33b8a6b9`, code 1 | `tmp_7003f488`, code 0 | 12 cas spray/mousse/bulle × quatre âges ; alpha jeunes ~0,75–0,77, âge nul invisible ; aucune erreur GPU |
| Écume de coupe | `tmp_d88264ea`, code 1 | `tmp_db958af1`, code 0 | 16 points, niveau plat et vague ; mousse nulle au fond/dans le volume/hors de la bande, contact proche conservé |
| Régression 2D | Première boucle ci-dessus | `tmp_71f7306a`, code 0 | Sept scènes : contact fermé, drain, bac désactivé, bord ouvert, goutte avec/sans bac, zoom ; identité exacte de la goutte |
| Peau SSFR sous le guide HF | `tmp_9bd47cb9`, code 1 | `tmp_22d60e01`, code 0 | Quatre interfaces descendantes supplémentaires à y=95 pour guide y=100 : air→eau, aucun faux TIR ; les 20 interfaces et tous les témoins précédents passent |

Les échecs de harnais/HMR sont distingués des rouges produit dans les diagnostics. Le premier harnais whitewater utilisait un format de profondeur incompatible : `whitewater-harness-error.json`, aucun verdict produit. Les résultats valides avant/après sont `whitewater-before.json` et `whitewater-after.json`.

Fond 2D avant puis après, état analytique identique et écume désactivée pour isoler l'optique :

![Fond 2D avant](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-30-water-audit/basin-red.png)
![Fond 2D après](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-30-water-audit/basin-green.png)

## État de l'art et suite

- [Reconstruire le module 3D : 27 domaines et sources primaires](RECONSTRUIRE-3D.md) : conserver PBF comme référence, comparer une surface en espace monde, puis unifier les milieux, le verre, les lumières et les secondaires. Le §10 consigne la revue du correctif d'interface proche réalisé le 1er octobre ; R31-a livre ensuite la preuve de géométrie isolée, avec intégration et comparaison produit encore ouvertes.
- [Comparatif de 15 dossiers et publications récentes](etat-art.md) : SSFR/narrow-range/narrow-band, optique PBRT, whitewater, mousse 2025, démos WebGPU et moteurs de production ; limites et coûts distingués.
- [Plan de refactor, lumière et UX/UI](PLAN-REFACTOR.md) : contrat de surface, volume, interfaces, intersection HF, matériau whitewater, caustiques et interface contextuelle, avec critères de sortie et missions Grok après API validée.
- [Remise Grok du 30 septembre](../../archive/PLAN-GROK-2026-09-30.md) : recette, préparation des parcours et presets sur API existante ; aucune mission externe lancée.
- [Diagnostic 2D détaillé](diagnostic-2d.md), [diagnostic statique 3D initial](diagnostic-3d.md).
- [Corrections 3D, témoins et limites](fix-3d.md).

Les défauts établis sont corrigés dans leur périmètre ; la cible « état de l'art » reste un programme d'architecture et de qualification. La suite ci-dessous livre la sélection de surface avant final/masque/normales et corrige la lèvre interne aux angles rasants. Restent notamment : qualité temporelle, contact des corps et autres consommateurs du champ résolu, représentation plus crédible de mousse/écume, cohérence optique étendue au renderer HF/verre, caustiques multi-lampes et nouveaux assets. Une sonde de composition correcte ne transforme pas les sprites actuels en mousse réaliste.

## Validation du premier correctif

Matrice GPU 2D étendue : sept scènes, verte. Parcours app initial `tmp_74b0dba7`, puis **parcours final `tmp_4a57dd85`, code 0** : 2D, hybride de jour, SSFR, caméra immergée et angle rasant de nuit ; état et captures dans `visual-check.json` / `captures/`. Aucun message d'erreur ni erreur GPU signalée, scènes capturées puis contextes fermés. Le même job final exécute ensuite l'isolation SSFR à qualité Détail et simulation figée (`ssfr-isolation.json`). Ces captures utilisent la scène initiale de l'app, pas un rechargement exact de la scène utilisateur à plusieurs corps.

Lint, build et **949 tests / 134 fichiers** passent sur le code final sous Portly **`tmp_edcafef2`, code 0** (passage antérieur vert `tmp_367e229c`). Le premier passage `tmp_913951bd` avait 948 tests verts et une assertion textuelle obsolète sur le seuil de transition Snell ; cette assertion a été actualisée après les témoins comportementaux GPU TIR, sans relâcher les oracles numériques. `git diff --check` passe. Toutes les campagnes propres à cette tâche sont terminées en séquence ; le serveur de développement réutilisé reste disponible.

L'inspection visuelle distingue la réussite des sondes du résultat produit. Les premiers clichés SSFR à Détail montraient encore une grande frange blanche malgré l'écume de surface coupée ; les vues isolées révélaient une contribution de réfraction, pas seulement de mousse. La revue a découvert que le point SSFR reconstruit sous le guide HF pouvait faire classer un rayon descendant en eau→air. Le complément rouge/vert a corrigé cette décision avec le sens géométrique de traversée. La capture finale à Détail ne montre plus cette grande frange blanche dans le même parcours. Il reste néanmoins des contours irréguliers et prolongements de la peau SSFR aux coins : **B25-2/B25-3 ne sont pas clos**. Le refactor de contact/reconstruction R30-1/3 reste nécessaire. Les comparaisons des captures sont qualitatives ; les oracles numériques à état analytique fixe constituent les preuves déterministes.

En 2D, le défaut optique de fond est corrigé ; les paquets blancs et l'apparence dynamique du whitewater restent un chantier distinct. La nuit conserve des contrastes et points lumineux à retravailler dans la direction lumière, pas une validation esthétique finale. L'essai d'isolation `tmp_ae128fff` a échoué sur un nom de vue inexistant (`reflection`, valeur réelle `ssr`) ; le harnais corrigé passe `tmp_b2bb670d`, puis sur le bundle final dans `tmp_4a57dd85`. Ce n'était pas un verdict produit.

Aucun p95, OOM matériel, qualification d'autres GPU, commit, push ou déploiement n'est revendiqué. Le solveur n'est pas modifié par ces correctifs.

## Suite demandée : raccords SSFR et intersection

La suite du refactor est détaillée dans [le contrat de surface](surface-contract-followup.md) et [le diagnostic rouge/vert](surface-fix-followup.md). La provenance solide traverse les deux producteurs et les filtres ; la sélection de surface précède maintenant les vues finales et de diagnostic. L'intersection HF est bornée et exige un résidu valide ; elle ne fabrique plus de hit en dehors du domaine ou sur un guide sec. Le matériau sous la nappe conserve une seule absorption du trajet incident, vérifiée avec une mire indépendante.

Premier parcours applicatif de cette suite : **`tmp_1d89de2f`, code 0**, huit cas à Détail, quatre angles (oblique, rasant, immergé, robinet) × SSFR/hybride. Les bascules gardent la même caméra et le même état physique en pause ; aucune erreur GPU ou applicative. Rapport [qa-surface-r30-before-lip.json](qa-surface-r30-before-lip.json), captures dans `surface-r30-before-lip-captures/`. Les essais précédents `tmp_73650ede` et `tmp_a4d60f88` échouaient dans le harnais (contrôle caché dans un accordéon, puis attente d'une queue inactive pendant l'animation) ; le protocole ouvre les contrôles et fige la scène avant changement de qualité, sans allonger les délais.

**Ce premier succès nominal ne valait pas acceptation visuelle.** Le masque et les normales de la vue rasante montraient encore une lèvre festonnée dans la même scène où le renderer hybride était régulier. Les supports volumiques denses ont ensuite reçu une provenance distincte, calculée au centre physique avec la hauteur locale du guide ; les jets au-dessus des vagues restent libres. Courbure et écume de silhouette excluent les propriétaires incompatibles. Ces changements passent leurs oracles, mais la capture `after-lip` gardait encore le défaut : ils ne suffisaient pas à clore le symptôme.

La correction déterminante classe aussi le **hit sur le rayon**. Après l'entrée par une face solide mouillée, une calotte encore dans le domaine volumique rempli ne crée pas une nouvelle interface eau-air. Le rendu choisit une vraie sortie HF devant l'opaque, ou conserve le volume seul si aucune sortie fiable n'existe. L'entrée par une paroi sèche, la première surface vue du dessus et les gouttes/jets aériens restent libres. Cette décision est bornée au modèle de volume avec guide disponible ; le SSFR autonome sans guide conserve son comportement. Il ne s'agit pas d'une correction par luminosité ou par seuil de voisinage.

**Sonde finale `tmp_83bc578d`, code 0** : [surface-r30-final-green.json](surface-r30-final-green.json), 50 couvertures final/masque/normales, 34 vrais producteurs sphère/ellipsoïde (uniforme/LOD, niveaux locaux de vague et contre-témoins), quatre filtres, stencils de courbure/écume compatibles, HF affine oblique/horizontal et mire Beer/Fresnel indépendante. Candidat interne rejeté et absence de candidat ont exactement la même radiance (delta 0) ; une vraie sortie HF est retrouvée. Le job exécute ensuite le parcours final 3D. SHA WGSL final `0f1cb85ec881cd7291f53a25bcdb0e9773451207f434a4f19a6271330a256971`. Le diagnostic détaillé distingue les rouges produit des adaptations de harnais, dont la mire 1×1 remplacée par un voisinage 129×129 ; aucun bug Metal n'est revendiqué.

**Acceptation visuelle ciblée :** le front du volume n'a plus les calottes festonnées inférieures dans les captures finales SSFR ; les coins rejoignent les montants et le dessus garde son relief. Codex et Astra ont inspecté final/masque/normales ainsi que les vues obliques. [QA 3D finale](qa-surface-r30-after-final.json), `tmp_83bc578d`, et [QA Eau + objets](qa-surface-r30-after-boundary-flex.json), **`tmp_0330ac0a`, code 0** : cinq angles (oblique, rasant, immergé, robinet, rasant de nuit) × deux renderers × deux modes, soit **20 cas** sans erreur GPU/applicative, sans mouvement de caméra ou évolution physique en pause. Les contextes de test sont fermés. L'isolation rasant SSFR contient aussi écume/crête/réfraction/SSR au même état figé.

![Front SSFR corrigé](/Volumes/Dev/Code/Water2D-Linux/docs/reviews/2026-09-30-water-audit/surface-r30-after-final-captures/grazing-ssfr-final.png)

Les ondulations et éclats supérieurs, la stabilité temporelle, la qualité générale de la mousse et les autres GPU restent à qualifier. La même sélection de surface gouverne final/masque/normales ; cela ne promet pas l'identité de toutes les isolations de matériau avec la composition du repli HF. R30-1/3 et B25-2/B25-3 restent partiels pour les consommateurs de contact des corps, les champs de normales entièrement résolus, les intersections multiples/tangentes et la qualification étendue.

Validation logicielle de cette suite : **lint, build et 949 tests / 134 fichiers**, **`tmp_612a0ec9`, code 0**, [journal final](cpu-surface-final-green.log). Le premier passage `tmp_09648865` avait 947 tests verts et deux assertions textuelles obsolètes : publication du canal B désormais propriétaire et garde volumique désormais explicite après composition de surface. Les assertions ont été actualisées dans `aniso.test.ts` et `wgsl.test.ts` après les oracles GPU réels ; aucun oracle numérique ou délai n'a été relâché. Le code produit n'a pas changé entre les sondes GPU finales et cette suite CPU. `git diff --check` passe. Après ces campagnes séquentielles, le navigateur intégré a été ouvert en **Eau + objets** : chargement terminé, commandes disponibles et bassin rendu, serveur Portly :4186 conservé. Aucun p95, OOM, autre famille GPU, commit, push ou déploiement.
