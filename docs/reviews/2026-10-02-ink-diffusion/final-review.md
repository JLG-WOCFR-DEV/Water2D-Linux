# M3 — revue finale des preuves

2 octobre 2026. Astra, lecture seule des sources, résultats, oracles et harnais ; aucun runtime lancé par cette revue. Ce document complète l'[avis source](astra-review.md) sans modifier les sources, contrats ou preuves figés.

**Avis final favorable, borné à la diffusion conservative d'encre passive 2D CPU/GPU, aux profils et parcours vérifiés.** Les preuves numériques, le supplément Apple Metal, les quatre recettes applicatives et la lecture des captures sont convergents. L'effet visuel reste discret ; cet avis ne qualifie ni un panache spectaculaire ni les performances ou les mélanges multiphases.

## Preuves examinées

| Preuve | Résultat et portée |
| --- | --- |
| Logiciel `tmp_48c40a75` | Lint/build, 1 095 tests dans 147 fichiers. Le rouge précédent 1 094/1 095 est conservé ; la garde de capture M3 restaure le nombre d'emprunts historique D=0 sans changer son assertion. |
| Copie/oracle `tmp_7a68db90` | 419 fichiers identiques ; 44 cas indépendants et cinq attaques discriminantes. |
| CPU `tmp_b91a1c1c` | 40 cas, puis vrais Sim 3 200 et 12 000 initiaux, 600 sous-pas chacun. |
| GPU `tmp_d873ec03` | 27 cas Apple Metal, puis vrais Sim 3 200 et 12 000 initiaux, 600 sous-pas chacun ; erreurs inattendues GPU/page nulles et empreintes inchangées. |
| Supplément GPU `tmp_25b1a831` | Sept gates verts, option `--dense64` exécutée ; sources et entrées inchangées, erreurs inattendues GPU/page nulles. |
| Logiciel final `tmp_d9a15e13` et copie `tmp_c8eef4f5` | Après correction du polling de l'API : lint/build et 1 095 tests / 147 fichiers, puis 419 fichiers identiques, codes 0. |
| Application finale `tmp_5160f805` | Quatre cas CPU/GPU × 3 200/12 000, 107 PNG, sources figées, zéro erreur GPU/page, code 0. |

Les [résultats CPU](cpu-result.json) et [GPU](gpu-result.json) montrent un bilan normalisé maximal de 4,133e-8 et 1,806e-8, inférieur au seuil 1e-5. L'erreur maximale de concentration contre l'oracle est 6,541e-7 CPU et 1,3773e-6 GPU. L'écart CPU/GPU maximal est 1,3783574104309082e-6, inférieur au seuil 2e-5. Ces comparaisons portent sur des graphes figés ; elles ne qualifient pas des trajectoires physiques GPU libres.

L'oracle lu construit des paires non ordonnées exhaustives en f64 et applique un flux opposé aux deux extrémités. Il n'importe ni l'index ni le shader produit. La géométrie opaque utilise ses propres calculs de segment/disque et de clipping de rectangle. La calibration centrée donne M2repos=143,49167763125183 u² ; l'intégration est Euler sous-cyclée, pas une comparaison trompeuse avec une exponentielle continue.

Les vecteurs binaires GPU paire-600, clique-12 000 et repos S11/h26 ont été lus et leurs SHA-256 recalculés par simple lecture des fichiers : concordance avec les métadonnées du JSON. La paire-600 contient environ 0,7643890 et 0,2356101 ; la clique conserve un motif non uniforme après échange. Ce contrôle d'artefacts ne rejoue aucun solveur.

Le moment radial nominal produit S11/h26 vérifie 4Dt sur la fenêtre intérieure déclarée, avec erreurs relatives 1,496e-8 CPU et 3,029e-8 GPU. La seconde résolution S5,5/h13 est une mire de l'oracle indépendant : le rapport expose correctement `twoScaleProduct:false`. Il n'y a pas de qualification de convergence continue du produit.

Les 600 sous-pas comprennent injection, émission claire/colorée, cull et transport/compaction réels. La suppression contrôlée déplace uniquement les PV de 32 porteurs hors domaine aux pas 1/301 ; elle ne démontre pas le drainage naturel par trou. La population initiale 3 200 atteint 4 336 et la population 12 000 reste à sa capacité. Le bilan des porteurs retirés emploie leur concentration après diffusion.

## Supplément GPU exécuté

Le supplément [GPU](browser-gpu-followup.mjs) cible des manques pertinents de la première campagne : rocher lu depuis le buffer GPU malgré une copie hôte périmée, clique de 12 000 avec Kréel=2 puis Kréel=64 en option explicite, lecture u32 du vrai indirect, paire à contraste oscillant mais variance décroissante, fautes de source dans le vrai SimGPU et lecture ancienne positive retardée. Les buffers auxiliaires du harnais sont déclarés à part du ledger produit.

Le [résultat du supplément](gpu-followup-result.json) confirme les sept gates. Le rouge `tmp_04bf3bf4`, archivé dans [gpu-followup-history-murh97ve.json](gpu-followup-history-murh97ve.json), vient du lecteur auxiliaire WGSL : `target` était réservé. Seul cet identifiant du harnais a été renommé `readout` ; les sources produit et les anciens oracles n'ont pas changé.

| Gate matériel | Observation |
| --- | --- |
| Rocher GPU et copie hôte périmée | Attributs avant/après blocage bit identiques, même SHA ; après déplacement GPU du rocher, échange non nul et erreur oracle 1,587e-8. |
| Clique 12 000, Kréel=Kcap=2 | Erreur oracle 4,482e-6 sous le seuil multi-cycles 2e-5 ; Q=6 000,000357627869 pour Qinitial=6 000 ; variance 3 000→18,4281. |
| Paire f=0,89 | Kréel=1, Kcap=2 ; concentrations 0,1100000143 et 0,8899999857, Q=1 et variance décroissante. Le dispatch indirect supplémentaire est nul. |
| Clique 12 000, Kréel=Kcap=64 | 64 dispatches indirects encodés, triplets u32 [188,1,1], concentration finale 0,5 partout et Q=6 000. Le diagnostic de visites vaut 144 000 000 : il compte les parcours rates, y compris soi-même, et n'accumule pas les 64 sous-cycles. |
| Sources PV puis c non finies dans le vrai SimGPU | Ancienne révision verte 3 réellement mappée puis retenue ; nouvelle révision 4 fautée ne devient pas validée. Snapshot, flush, configuration D=0 et render-borrow sont refusés ; poll ne nettoie pas la faute. Reset publie une nouvelle epoch et permet un pas sain. |
| Device détruit après map M1 terminé | `device.lost` observé avant libération, délai de trois frames ; ancien snapshot rejeté par OperationError, puis diagnostic/configuration refusés `aborted`. Aucun succès tardif. |

Les vecteurs K2, K64, indirect K64 et rocher avant/bloqué ont été relus ; leurs SHA concordent avec le rapport. La paire oscillante a également été lue. Le résultat K64 uniforme démontre ici l'aboutissement du sous-cyclage enregistré, pas une précision nulle universelle à 64 cycles.

Le test de perte de device distingue correctement la fermeture du vrai SimGPU du module de diffusion isolé : SimGPU possède un callback `device.lost` qui détruit la matière et ferme son lock ; le module isolé n'a pas son propre callback. Après fermeture, son statut consulté à travers SimGPU est `off`, mais les API rejettent les nouvelles livraisons. Ce résultat ne revendique ni rollback mécanique ni récupération automatique du device perdu.

## Application — préparation et corrections conservées

Le [harnais applicatif](app-probe.mjs) exécute quatre cas CPU/GPU × 3 200/12 000, 100 sous-pas contrôlés en plus de la campagne numérique, lecture en animation, captures natives et diagnostics M2, brassage réel, émissions, configuration D=0↔20, pause, zoom/DPR, resize et réservations pendant de vrais maps. Le cas GPU 3 200 concentre les gates de budget, capture/configuration, reset et mode/device ; ne pas attribuer ces gates à quatre exécutions matérielles distinctes.

Des corrections de harnais ont été signalées sans modifier le contrat :

- Le premier observateur RAF de lecture animée a expiré alors que le runtime enregistré était coloré, effectif et non pending. Parent conserve le rouge `tmp_5b6148e8` ; l'observation corrigée doit saisir atomiquement les mêmes conditions, sans allonger la limite ni retirer l'identité de révision.
- La première correction a ensuite produit un faux passage du wait : son prédicat asynchrone retournait une Promise truthy avant son booléen. Le rouge `tmp_839a8e82` reste conservé. Le nouvel observateur doit être strictement synchrone, préimporté, avec les mêmes conditions et le même délai ; aucun succès applicatif n'en est déduit avant recette.
- Une capture appelle rendu/settle avant le préflight PNG. Les writes de rendu sur des ressources existantes sont autorisés ; exiger zéro write global mesurait autre chose que le contrat. Le refus doit précéder l'allocation, copie et map du staging PNG. L'instrumentation corrigée distingue ce staging des writes de rendu et des petits diagnostics.

Une limite supplémentaire reste explicite : `refusedAdvance` exerce l'API avec dt=100 et un seul sous-pas. Il vérifie commandes, IDs, journal, temps, PV/matière et absence de write/submit. Il ne constitue pas une preuve matérielle exhaustive d'une frame UI multi-ticks refusée avec splash, piston et replay en attente ; cette partie repose à ce stade sur la revue source et les tests logiciels des contrôleurs.

Le gate de pic capture a aussi été recalibré sur les dimensions réelles du shade : environ 12,1 MB de staging RGBA, pas 24 MB. Un seul owner M2 proche de 16 Mio tient encore avec ce staging sous 32 Mio. Le nouveau harnais retient donc un vrai diagnostic M2 mappé, crée normalement un owner candidat, puis vérifie les octets du courant et du retraité réellement vivant avant de demander la capture. Il ne falsifie ni le compteur mémoire ni le canonique. Son résultat final, ci-dessous, discrimine effectivement le plafond.

## Application finale et lecture visuelle

Le [rapport final](app-result.json) comporte les quatre cas réussis et 107 PNG. Chaque cas conserve l'identité c=0 : zéro octet différent entre encre désactivée et activée sur le même snapshot. Après injection, les paires natives on/off diffèrent sur 37 971 / 51 421 pixels CPU et 38 232 / 50 317 pixels GPU, pour les populations 3 200 / 12 000. La lecture réellement animée observe dans chaque cas une image effective, non pending, de même epoch/révision matière que la simulation, sans imposer pause pour obtenir ce constat.

Les deux batches de 50 sous-pas changent les concentrations des porteurs survivants. Au second batch, les nombres sont 1 350 / 3 248 CPU et 1 160 / 2 360 GPU. Rendu d'encre désactivé, cinq sous-pas continuent également de changer c ; l'opérateur ne dépend donc pas du champ M2. Pause, configuration D=0↔20, zoom/DPR et resize conservent les invariants déclarés ; l'erreur maximale de remise à l'échelle physique mesurée est 6,104e-5 u.

À GPU 12 000, le premier cull contrôlé donne N hôte=11 968, puis deux IDs nouveaux c=0 et N=11 970. Le second donne 11 938, puis deux IDs nouveaux c=1 et N=11 940. Le harnais observe ces compteurs sans forcer le poll ni écrire N. Ce résultat qualifie le correctif API documenté plus bas.

Les gates lifecycle et budgets approfondis du cas GPU 3 200 donnent :

- Configuration retenue pendant un vrai map de capture déjà terminé, puis capture et configuration réussies après libération ; resize également différé jusqu'à libération du vrai map.
- Candidat D>0 refusé `budget` avec zéro allocation. Pour la capture, les deux vrais owners M2 mesurent chacun 16 122 540 B ; avec M1, 32 865 368 B restent vivants. Ajouter staging RGBA 12 100 608 B et réservation snapshot 416 832 B conduirait à 45 382 808 B : refus avant allocation, copie et map PNG. Les six writes de rendu préalable sont identifiés séparément.
- Reset pendant capture : ancien résultat `AbortError`, nouvelle epoch disponible. Mode 2D→3D : ancienne capture `AbortError`, un appel réel `device.destroy`, perte `destroyed`. Retour 2D : propriétaire distinct, D=0, aucun owner M3 ni ancien refus ; l'ancien handle reste invalide.
- Refus Kcap>64 : commande en attente conservée, zéro write/submit, puis retry explicite. La limite de couverture multi-ticks UI énoncée plus haut reste ouverte.

Douze images sélectionnées ont été inspectées directement, dont les natives CPU 3 200/12 000 et GPU 3 200/12 000 après 100 sous-pas, les diagnostics de concentration GPU 12 000 au repos/après 100/émission et l'émission native. Les fichiers sont répertoriés dans le [manifeste](captures-manifest.json). La tache de concentration est petite, localisée et douce ; l'émission colorée fait apparaître la nouvelle goutte dans le diagnostic. Les rendus natifs conservent l'eau, son fond et sa surface ; ils ne montrent pas un grand panache contrasté. Le changement de forme du liquide dans ces vues inclut la mécanique, donc les images seules ne séparent pas advection et diffusion : les preuves de graphe figé et de c(id) assurent cette distinction.

Les images `gpu-3200-budget-hud.png` et `gpu-3200-reset-fresh-epoch.png` sont des captures UI transitoires en diagnostic, avec « Encre en préparation » et zones magenta aux bords. Elles ne qualifient ni une image native finale ni la lisibilité visuelle d'un message de refus budget. Les refus et invalidations correspondants sont prouvés par les résultats API instrumentés ci-dessus ; ne pas employer ces deux vues comme illustrations du rendu livré.

## Budget et bornes du verdict

Les comptes relus restent 326 000 B propres à M3 GPU, 946 288 B pour M1+M3 et 1 363 120 B avec le snapshot M1 maximal. Le contexte de configuration ajoute M2 courant et tous les owners retirés aux limites globales 16/32 Mio. Les tableaux CPU privés, 372 096 B, sont distincts des buffers GPU ; le tas JavaScript temporaire et les ressources du harnais ne sont pas transformés en mémoire GPU gratuite. Les gates applicatifs confirment le refus du candidat et de la capture sans mutation du profil ni des concentrations.

L'acceptation finale référence le JSON applicatif complet, le supplément GPU avec K64 réellement exécuté et les captures examinées. Aucun gain FPS, p95, OOM matériel, autre famille GPU, diffusion 3D, changement de viscosité/densité, immiscibilité eau-huile ou rhéologie du sang n'est qualifié. M3 demeure une diffusion conservative de concentration passive sur le graphe des porteurs 2D.

## Complément source — polling de l'API advance

Après ces campagnes numériques, le rouge applicatif `tmp_c7509be3` a révélé un défaut réel de l'API : `advance` supprimait le polling interne des sous-pas pour rendre M2 avant toute réservation M1, mais n'appelait pas le polling déporté après le rendu. Après cull de 32 porteurs à CAP, N hôte restait 12 000 et empêchait l'émission attendue, malgré le GPU ayant libéré des slots.

Root a ajouté `pollFrameTelemetry()` après `renderCurrent()` dans le callback GPU d'`advance`, comme dans `frameOnce`. Relecture statique favorable pour D>0 : le rendu libère son emprunt synchrone ; le polling réserve immédiatement le lock M1 puis publie N après son vrai map ; `settleInkFrame` demande ensuite le diagnostic M3 sous le même lock FIFO. Une livraison saine attend donc cette publication. Un poll précédent encore propriétaire aurait fait refuser l'admission avant les sous-pas. Une erreur du polling remplit `lastErr` et empêche le succès final. Aucun shader, opérateur, coefficient, transport ou allocation n'est modifié par cette ligne.

Cette démonstration d'attente est propre au chemin D>0 : à D=0, `refreshDiffusionDiagnostics` retourne sans réserver M1 et `onSubmittedWorkDone` seul ne garantit pas la fin du callback map. Ne pas généraliser la preuve à une promesse de N hôte synchronisé pour toute API `advance` sans diffusion.

Les campagnes numériques CPU/GPU et le supplément conservent le SHA main historique `f726b2b1afd3c9984d75c1fcdc6bcd3f74c5a6dc32fc1bfbad99365d41859469`. La source relue après cette ligne a le SHA `b3f868695df1c4a9eb347f1ea3d8c390a98dbfd6191f04c9b497de7194076fd0`, également présent dans la copie logicielle finale et le rapport applicatif final. Les anciens rapports ne sont pas réécrits comme s'ils avaient exécuté cette nouvelle intégration. La validation logicielle finale `tmp_d9a15e13`, la copie `tmp_c8eef4f5` et la recette `tmp_5160f805` apportent les résultats propres à ce SHA ; les noyaux et le transport restent ceux des campagnes numériques acquises.
