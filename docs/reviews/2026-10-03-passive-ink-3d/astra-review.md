# M4 — revue source Astra en cours

3 octobre 2026. **Revue source prélogicielle finalisée après le gel explicite annoncé par Sol/root ; aucun avis de livraison.** Contrat : [M4](../../contracts/passive-ink-m4-2026-10-03.md). Lecture statique uniquement ; aucun runtime, test, build ou job GPU lancé par le reviewer. Le résultat oracle annoncé par root (`tmp_fbad48d7`, 12 cas, code 0) reste distinct des validations produit à venir ; l'import seul `tmp_a51c6a56` n'est pas une qualification.

## Périmètre lu

Intégration de `main3d.ts`, `fluidRenderer3d.ts`, `globals.d.ts` et `particleCapacityRenderer3d.test.ts`. Lecture complémentaire de `gpuExclusive3d.ts`, des méthodes d'attachement réelles des renderers, de `frameCapture.ts`, puis des premières versions de `fluidMaterialGpu3d.ts` et des hooks matière de `sim3d.ts`. La croissance et certains hooks de Sol sont encore en cours : leur absence temporaire n'est pas classée comme défaut livré.

## Réserves de la première lecture et corrections suivies

1. **Cycle croissance/reset UI — correction root relue, preuve à venir.** La croissance détenait le gate puis attendait `spawnRequestedParticles(value, lease)`, lequel attendait une chaîne pouvant contenir un reset UI attendant ce même gate. La branche avec lease exécute maintenant directement son spawn ; seules les demandes sans lease passent par la chaîne. Cela coupe le cycle identifié. À tester avec croissance retenue, input de population sous l'ancienne capacité, puis libération : la croissance termine et la dernière demande UI reste applicable.

2. **Admission du batch et émission UI — ouvert lors de cette lecture.** `advance` capture les substeps et admet le lot avant les doses/contrôleurs. Mais son majorant d'IDs dépend du robinet/pour actuels ; leurs handlers UI peuvent changer ces valeurs pendant les awaits de télémétrie. Près de l'épuisement u32, un lot admis robinet fermé peut avancer puis refuser après ouverture, donc publier une partie d'un lot rejeté pour une cause hôte normale. Majorer les IDs par `steps×CAP`, ou figer/différer les paramètres d'émission pendant la réservation. Le préflight de chaque frame ne suffit pas à satisfaire l'admission du lot entier.

3. **Lecture invalidée pendant l'attente du gate — correction Sol annoncée, à relire au gel.** `owned` capturait la génération avant acquire, mais ne vérifiait celle-ci qu'après l'opération. Une lecture déjà invalidée pouvait ainsi consommer les commandes/journal d'une nouvelle epoch avant de rejeter stale. Vérification requise immédiatement après acquisition, avant toute opération, en plus de la garde de livraison.

4. **Reset direct rejeté après sa propre publication — correction Sol annoncée, à relire au gel.** Le wrapper `owned` traitait le changement de génération causé par `spawn/resetMaterial` comme une lecture périmée. L'autorisation de changer de génération doit être explicite et réservée aux transactions reset/growth/regrid, séparée de l'autorisation de réparer une faute ; les lectures ordinaires gardent la vérification stricte.

5. **Journal plein sans voie de vidange — ouvert lors de cette lecture.** `add` pouvait accepter une commande à journal plein, puis `flush` et `snapshot` refusaient tous deux son encodage faute de place. Le consommateur ne pouvait plus vidanger sans reset. Réserver la place journal à l'admission de la commande avant modification de file/révision, ou offrir une vidange préalable explicitement transactionnelle. Gate requis : 1 024 événements, commande refusée sans mutation, vidange, réadmission et application exactement une fois. Vérifier aussi journal 1 000 avec une file approchant 32 commandes.

Ces réserves ont été transmises directement à root/Sol. Les statuts « correction annoncée » ne valent pas vérification des sources figées ni test exécuté.

## Éléments cohérents dans la version lue

- `frameOnce` admet les sous-pas avant le flush des doses et avant piston/splash/stir/horloge physique. Le callback `beforeWork` de l'API `advance` admet le batch avant sa première frame. Le loop vérifie l'admission avant `clock.take`/pas manuel et réserve le checkpoint journal séparément. La réserve sur les paramètres mutables du batch ci-dessus reste applicable.
- La lease AQ25 est transmise à step/télémétrie et aux API matière. Reset invalide la génération des lectures avant l'attente du gate. Le teardown ferme le gate, annule la session et détruit la matière ; device.lost suit ce chemin terminal.
- La préparation de capacité utilise un objet stage dérivé du renderer, appelle uniquement les attachements particules/anisotropie/sélection et conserve les changements propres pour un commit sans allocation. Les méthodes réelles lues remplacent leurs champs/bind groups et ne font pas de queue.writeBuffer de corps. Les tests couvrent publication différée, échec du second groupe et billboard ; ils ne sont pas encore exécutés et ne prouvent pas la transaction Sim+renderer complète.
- Capture native/API : diagnostic matière sous lease, garde `résident + pitch aligné×hauteur ≤16 Mio`, rendu frais puis copie avant un nouvel await GPU. Le snapshot matière complet n'est pas ajouté à la capture PNG. La fermeture est revérifiée par les wrappers avant livraison. Les lectures réellement retenues, reset et perte du device restent à prouver matériellement.
- Le module matière lu utilise au plus huit bindings storage, un scratch marks partagé après clear, un diagnostic persistant, et une réduction finale stridée `t, t+256, …`. Le ledger correspond au tableau du contrat. Le profil retourné est la copie gelée du profil canonique ; la shallow copy de l'état applicatif n'expose pas une absorption mutable.

## Relecture avant gel logiciel

Les cinq réserves de la première lecture sont maintenant **corrigées dans les sources relues**. Cela ne vaut pas encore exécution de leurs tests :

- L'admission d'IDs prend `steps×CAP`, indépendamment des changements du robinet entre les awaits du batch. Elle ne réserve réellement que les IDs des naissances prévues par le pas ; aucun changement physique du débit.
- `add` vérifie la place journal avant enqueue/révision ; `drainMaterialJournal` vidange uniquement les événements déjà réalisés, sans appliquer une dose en attente. Le scheduler automatique ne le demande qu'après un refus budget avec journal à vidanger.
- `owned` vérifie les générations avant l'opération et avant livraison. Les transactions reset/growth/regrid peuvent explicitement changer la génération de lecture ; leurs gardes de gate/fermeture/owner/epoch avant commit restent distinctes. Une simple invalidation de lecture pendant une croissance ne transforme plus un commit réussi en faux échec postérieur.
- Le polling de fond essaie une acquisition synchrone et passe son tour si le gate est occupé ; il ne crée plus de promesse attendant derrière sa propre frame. Après map, il vérifie génération physique/matière, fermeture et lease **avant** N/aliveN, niveaux, corps ou rochers hôte.
- `frameOnce` reçoit la lease explicite des captures/API bibliothèque. Le callback UI de croissance relit la dernière population demandée et effectue le reset sous sa lease, sans attendre une chaîne UI bloquée par celle-ci.

Une sixième réserve a été vérifiée et levée avant gel : pendant une activation non encore publiée, `step` et `preflightMaterialSteps` refusent désormais busy avant leur branche `!ink`. Un test vérifie l'absence d'écritures, soumission, changement de N et d'accumulateur. Hors activation, la branche historique reste directe, sans création d'owner, allocation ni passe matière.

La transaction de croissance lue prépare les allocations, tableaux hôte, groupes physiques et groupes consommateurs sous scopes ; elle copie l'ancienne CAP entière, ainsi que les dérivés nécessaires à un rendu en pause. Elle attend les copies puis vérifie lease/session/owner/epoch/CAP avant le commit synchrone commun et la destruction de l'ancien. Le regrid M4 prépare son ensemble de grille et les groupes matière/physiques avant publication ; ses erreurs détruisent le candidat. L'objet stage possède un cache de bind groups propre et ne vide pas celui du Sim courant. Les chemins inactifs conservent leurs branches antérieures. Aucun diff de noyau dans `src/shaders` ou `src/wgsl3d.ts` à cette lecture.

Le transport relu place le gather et sa certification entre A et B, publie avec les copies physiques, puis compacte depuis alive/aliveDst avant compactB. Le contrôle des naissances vérifie aussi que leur nombre ne dépasse pas `P.phase`, plage d'IDs réservée. Les événements d'injection précèdent celui du transport, y compris lorsque le dernier entier de révision est utilisé ; le snapshot capture son temps sous lease. Réduction exhaustive, empreinte mémoire et nombre de bindings restent conformes au contrat.

Les tests présents couvrent admission, générations/maps simulés, journal plein, ordre des événements, copies pleine capacité et rollback sur échec du consommateur. La croissance simulée remplace `prepareCapacityEntries` : elle ne prouve pas la création effective de tous les groupes physiques. La campagne réelle de croissance/regrid, les vrais maps retardés et les interleavings UI convenus restent donc nécessaires.

**Avis source sur la version gelée : favorable pour la validation logicielle, puis pour la campagne GPU si cette validation réussit, sans finding bloquant restant identifié.** Le gel est annoncé ; les résultats logiciels complets et les preuves matérielles/applicatives restent attendus. Ce n'est ni un avis matériel ni une livraison M4.

## Vérifications restant nécessaires après gel

Relire les sources stabilisées, les points exacts de gather avant B/publication/compaction, les compteurs de naissances et les candidats de croissance après scopes. Vérifier que tous les mutateurs physiques accessibles en M4 respectent le gate avant écriture, que les fautes connues bloquent les succès, et que les diagnostics copiés ne certifient jamais une autre révision. Puis distinguer logiciel complet, opérateurs GPU, vrai Sim3D, recette application et lecture des captures. Aucune qualification Flex/IPBF/DFSPH, M5, FPS/p95 ou autre GPU n'est déduite de cette revue.

## Défaut matériel OFF et exception contractuelle bornée

La validation logicielle `tmp_3656621e` est annoncée verte (lint/build, 1 127 tests/151 fichiers), suivie de la copie exacte de 425 fichiers `tmp_96aeee05`. Elle ne détectait pas le défaut matériel pleine CAP ensuite observé.

Lecture du rouge M4 `tmp_35f4cfa9` : dès le premier pas à 12 000, le porteur 11 999 conserve ID/c/PV mais perd alive et reçoit une vitesse nulle ; compteurs à 12 000, diagnostic matière encore sans faute à cette frontière. Inspection des sources : `kCompactB`, `kCompactVelB`, `kRenderPack` ne gardaient que CAPC=100 000 alors que 188×64 lanes s'exécutent sur des buffers de 12 000 slots. Les branches de fin écrivent hors borne. Aucun changement du mapping matière ou de son oracle n'est justifié par cette trace.

La sonde OFF séparée `tmp_919f1145`, code 1, confirme un défaut sans owner matière (0 B), sur sources inchangées et sans erreur GPU/page. Détails relus :

| Graine | Vivants effectifs / compteurs | Résultat |
| --- | --- | --- |
| 0x3d00cafe | 11 999 / 12 000 | alive du dernier slot perdu ; PV et vitesse bit exacts |
| 0x12000a11 | 12 000 / 12 000 | invariant physique conservé sur cette graine |
| 0x12000b22 | 11 999 / 12 000 | alive du dernier slot perdu ; PV et vitesse bit exacts |

Les 15 fichiers bruts restent associés au rapport rouge. Le comportement exact des accès hors borne sous Metal n'est pas déduit de ces seuls résultats : les traces M4/OFF diffèrent pour la vitesse et l'une des trois graines OFF passe. Le dépassement statique et son caractère indépendant de M4 sont suffisants pour autoriser l'exception étroite ; le vert doit encore confirmer la correction.

Avis Astra : **favorable à l'amendement §10 et uniquement aux trois gardes arrayLength**. Le diff publié par Sol a été relu : seuls les trois gardes annoncés sont remplacés par leur minimum de longueurs réelles ; aucune autre branche du fichier physique n'est modifiée. Les opérateurs valides restent inchangés ; aucune réduction de population/dt, aucun padding ou clamp d'attributs, aucune relaxation d'oracle. Le sous-résultat 600×population600 de `gpu-result-history-2.json` reste historique sous SHA physique `eb10809065ca523ca8ef67618db4e90cf4ab28c60cf56fe311b04ed4660e2843` (604 événements, résidu Q −6,109476089477539e−7). Un complément ciblé sous le nouveau hash vérifie les trois opérateurs pour cette population, sans transférer la provenance des 600 pas. Restent le vert OFF, les 600 pas à 12 000, la croissance/32k, les autres gates et l'application. **Aucun avis matériel favorable global à ce stade.**
