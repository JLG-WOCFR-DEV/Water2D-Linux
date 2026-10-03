# RT3 — publication de télémétrie après seed/reset 3D

3 octobre 2026. Contrat Astra, sources lues au checkpoint `15c6317af476d93ead3e8fd2dbb0411f6d75d3e5`. Préparation seulement : aucun correctif produit, test ou runtime exécuté par l'auteur. Ce scope précède G/O ; il ne réouvre pas les qualifications M4/M5 acquises.

## 1. Défaut et résultat requis

Le contrôle réel [reset-birth-control](../2026-10-03-ink-appearance-3d/proxy-boundaries-reset-birth-control.json), parent `tmp_1005d07b`, reproduit le défaut : après reset de12 000 à11 968 porteurs, N/aliveN et le snapshot valent11 968 ; un nouveau poll relit les anciens compteurs, remonte N à12 000 et supprime les32 naissances attendues. Le contrôle sans ce poll réussit. Il s'agit d'un **bug API produit**, non d'une faute numérique du champ ou de l'oracle.

Après tout seed publié, `syncTelemetry()` doit être appelable avant le premier pas physique, OFF comme ON matière. Il doit conserver le census du seed, les objets courants et les diagnostics initiaux déclarés. La séquence **reset→snapshot/lecture exhaustive→poll→émission32** doit réussir sur le produit corrigé. Enlever le poll du nouveau test, écrire N/alive, ajouter un pas compensatoire ou élargir les assertions est interdit.

## 2. Frontières de publication

Les sources autoritaires sont `src/sim3d.ts` : `spawn`/`spawnUnreserved`, `configureCanonicalScene`, `configureTractionScene`, `resetPassiveInkWater`, `syncTelemetry` et `_poll`. Les appels UI de `main3d.ts` passent notamment par `resetWater`, le slider d'eau, le bouton reset et la population.

Un helper commun publie la télémétrie **à la fin des trois opérations publiques de seed** :

1. `spawn`, après toutes les écritures du seed ;
2. `configureCanonicalScene`, après ses overrides et éventuelle création du corps d'impact ;
3. `configureTractionScene`, après le seed direct du lattice.

Ne pas publier seulement à l'intérieur de `spawnUnreserved` : canonical appelle ce seed intermédiaire avant de terminer sa scène. Les wrappers gardent leur transaction/lease, génération, temps matière, nouvel epoch et révisions existants. La publication est synchrone dans cette frontière : les écritures de queue précèdent tout poll soumis après le retour. Aucun await, nouveau dispatch, nouvelle copie GPU→CPU ou nouvelle allocation GPU n'est nécessaire au seed.

L'initialisation ne change ni les positions/vitesses produites, ni le nombre calculé par le seed, ni les corps ajoutés par une scène, ni le mécanisme de reset matière. Les populations de tests correspondent au census effectivement attendu ; les erreurs de seed ne sont pas réparées par les compteurs.

## 3. État initial exact

| Donnée | État au seed final |
| --- | --- |
| N / aliveN hôte | Census exact du seed, dans CAP |
| `statsBuf`64B | mots0 et5 = census ; les14 autres mots =0 |
| `surfaceColumnsBuf`256 mots | Tous0 ; aucune mesure physique de surface nouvelle |
| `measuredWaterLevel` | `null`, jusqu'à production d'une mesure valide |
| `densityErr`, `densityMeanError`, `_errStreak` | 0,0,0 comme diagnostics initiaux |
| sélection de rendu hôte | `renderSelectionActive=false`, selected/surface counts=census, stride1 |
| dérivés de rendu | Restent invalidés jusqu'au chemin de synchronisation/production existant |
| WW | Le seed vide déjà `wwBuf` ; compteurs8/9/10 remis0, y compris curseur |

Le mot5 est le census avant émission utilisé par la compaction ; les producteurs historiques `aliveScan`/`aliveFinalize` le publient avec le mot0. Le seed ne contient aucune émission, donc0 et5 sont égaux. Les mots de densité ne prétendent pas mesurer une densité au repos ; ils déclarent l'absence d'échantillons.

**Un poll sans échantillon de densité (`u[7]===0`) ne doit pas entraîner l'adaptation d'itérations.** Les polls répétés d'un seed à pause ne sont pas des étapes convergées. La condition d'adaptation garde ses seuils et son calcul historiques dès que des échantillons existent ; ni `iters` ni les options utilisateur ne sont réinitialisés par ce correctif.

Les buffers existants sont réutilisés. Un scratch hôte dédié de16u32 et un tableau nul256u32, soit au plus1 088B, peuvent être réservés/réutilisés. Aucun nouveau buffer/texture/pipeline/bindgroup/staging GPU. Ne pas laisser N dans `_zeroStats`, dont les sous-vues servent de zéros au pas suivant.

## 4. Corps, roches et lectures retardées

Un reset d'eau préserve les corps et roches existants ; les seeds canonical/traction conservent leurs propres règles de scène. Ne pas appeler `_writeBodies` au seed pour rendre arbitrairement le GPU autoritaire : canonical impact crée son corps après le seed intermédiaire, et les modifications hôte en attente doivent rester intactes.

Pour chaque poll, figer séparément l'admissibilité de copie de corps/roches depuis le GPU : sous-domaine non dirty au départ. Après map, ne republier ce sous-domaine que s'il a été copié et reste non dirty. Le flag dirty reste au producteur existant ; le poll ne le nettoie pas. Un sous-domaine inadmissible ne doit pas être interprété à partir des octets d'un ancien staging. Les autres parties valides de la télémétrie, dont N, restent lisibles.

La garde `_gen` doit continuer à écarter un poll commencé avant seed, **avant `getMappedRange` et avant toute écriture hôte**. Les gardes matière génération/fermeture/lease restent présentes. Ne pas remettre `_pollBusy` ou `_pollPromise` à zéro au seed : une vraie map en vol doit finir et libérer sa réservation. `syncTelemetry` conserve l'attente de la lecture précédente puis le poll courant.

ON matière, `resetPassiveInkWater` et le reset UI invalident les lectures avant d'attendre la lease. Un snapshot retenu doit rejeter sa livraison ancienne, puis le reset doit publier son nouvel epoch et ses compteurs. Aucune livraison ancienne réussie, aucun deadlock ni accès tardif à une plage invalidée n'est permis. Un emprunt synchrone de source reste protégé contre une réentrée de reset.

## 5. Invariants et limites

Les WGSL physiques, matières, descripteurs, champ et F80 restent **byte-exacts**. Pas de nouvelle formule, force, diffusion, viscosité, dt, capacité, seuil numérique, ordre de voisins, sélection de population ou réallocation GPU. Le correctif n'introduit aucun readback périodique. Les limites mémoire existantes ne changent pas ; le scratch hôte éventuel est déclaré séparément.

Le code commun peut toucher les options OFF de Sim3D, mais la campagne matérielle bornée qualifie PBF3D avec anisotropie seulement. Elle n'est pas une matrice Flex/IPBF/DFSPH ou de renderers. Les campagnes M4/M5 précédentes, R30/R31 et leurs oracles ne sont pas rejoués. Pas de FPS, p95, OOM ou autre GPU revendiqué.

## 6. Preuves de sortie

La validation logicielle doit utiliser les vraies méthodes Sim3D sur une queue/buffers simulés, avec compteurs anciens discriminants : comparer les données publiées et les effets hôte du poll, pas la seule présence d'un appel helper. Tester OFF/ON, les trois wrappers, les dirty corps/roches et une vraie promesse de map retenue. Vérifier absence de GPU allocation supplémentaire au seed et absence de mutation physique par poll. Les cas et critères détaillés sont dans [implementation-ready.md](implementation-ready.md).

La preuve GPU centrale reprend l'ordre fautif avec poll **avant** le pas, sur populations600/12 000, OFF/ON. Le census plein CAP et les compteurs doivent être exacts ;32 naissances doivent suivre un seul pas. Un sous-cas OFF retient une vraie map poll avant reset ; un sous-cas ON retient une vraie map snapshot avant reset. L'application à pause vérifie le vrai contrôle de reset, un poll/advance0 et l'absence d'avance physique.

Conserver le contrôle historique rouge et attribuer les résultats aux SHA réellement exécutés. Le seul passage des preuves de séquence ne qualifie pas G/O, le support h28 ni une apparence native. Le jalon peut être clos quand le correctif produit, les preuves logicielles/matérielles ciblées et la recette API/UI sont favorables dans ce périmètre.
