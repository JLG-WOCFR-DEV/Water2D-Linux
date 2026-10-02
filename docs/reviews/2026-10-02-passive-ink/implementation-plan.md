# M1 — plan de réalisation du transport de colorant passif 2D

2 octobre 2026. Préparation Sol sur le [contrat Astra](../../contracts/fluid-material-ink-2026-10-02.md), AGENTS et ordre actif ROADMAP. **Plan seulement : aucune source, test, oracle R31 ou constante mécanique modifiée ; aucun runtime lancé.** Réalisation soumise à la libération explicite du gel R31-b par la coordination.

## Périmètre et invariants

M1 livre l'attribution optionnelle, les IDs, l'injection, l'émission, la suppression, les snapshots et le bilan dans **les vrais `Sim` et `SimGPU` 2D**. Le défaut reste sans ressources/passes/readbacks matière. D non nul est refusé `unsupported`. Aucun renderer, shader de physique, population, timestep, contrôle permanent, persistance de scène ou moteur 3D ne change. Ce transport n'est pas encore une apparence d'encre (M2).

Un porteur conserve exactement ses quatre mots `[u32 id, u32 materialId=0, f32 c, u32 reserved=0]` jusqu'à injection, naissance ou sortie. L'identité est `(epoch,id)` ; `_gen` GPU n'est pas l'epoch matière : il change aussi lors de retraits de corps/rochers. Le profil validé et copié reste immutable tant que du colorant existe. La concentration et les IDs ne consomment jamais le RNG mécanique.

## API et fichiers

| Fichier | Responsabilité circonscrite |
| --- | --- |
| `src/fluidMaterial.ts` nouveau | Types du contrat, validation stricte profil/commande, layout 16 B, état CPU privé, réservations IDs, file bornée 32, révisions et reçus. D non nul refusé explicitement. |
| `src/fluidMaterialGpu.ts` nouveau | Allocation candidate optionnelle, pipelines dédiés/bindings, commandes, transport, journal borné, owner matière 2D. Réutilise les scopes existants avec limites 2/4 Mio propres au module. |
| `src/fluidMaterialSnapshot.ts` nouveau | Snapshot possédé, unités, profil, `pv` et attributs alignés, bilan et registre ; aucune modification du snapshot R31. |
| `src/sim.ts` | API publique validée ; activation tardive ; hooks spawn/emit/cull/step/resize ; temps simulé privé ; attachement matière distinct de `packInto`. |
| `src/simGpu.ts` | Mêmes API, hooks de soumission et lifecycle, IDs réservés avant mutation, compaction suivant les vrais compteurs, snapshot sérialisé. |
| `src/wgslComp.ts` ou WGSL dans module nouveau | Kernels matière séparés ; aucun binding ajouté aux kernels physiques. |
| `src/simPassPlan.ts` | Décrit l'ordre optionnel injection/transport et zéro passe matière au défaut, sans modifier le graphe mécanique. |
| `src/main.ts` | Activation de développement explicite, réservation coordonnée avec frame/resize/reset/lectures ; teardown matière avant destruction du device. Utiliser `window.__simRef()` existant ; aucun nouveau global nécessaire. |
| Tests nouveaux et sonde nouvelle | Propriétaires CPU, doubles lifecycle/allocation GPU, puis exécution matérielle réelle après gel. Aucun oracle historique réécrit. |

Les méthodes publiques du contrat sont reprises : `enablePassiveInk`, `setEmitterConcentration`, `addInk`, `readMaterialSnapshot`. `flushMaterialCommands` interne permet au harnais/snapshot d'attendre l'application en pause sans pas mécanique. Un reçu de commande contient révision acceptée puis appliquée et quantités effectivement acceptées/plafonnées. `ok` à l'admission ne prétend jamais à l'exécution GPU.

`enablePassiveInk` valide avant allocation ; prépare ressources, pipelines et initialisation sous owner ; vérifie signal/epoch après chaque attente ; publie en une fois. Une activation déjà effective avec profil identique est idempotente ; profil différent alors que Q>0 est refusé. NaN/infini, ID inconnu, coefficient hors [0,0.2], rayon<=0, dose/concentration hors [0,1], file pleine et overflow u32 sont refusés avant mutation. État privé : aucune écriture directe par UI/test de production.

## Hooks CPU vérifiés

`Sim.buildGrid` permute **seulement `ord`** : aucun gather matière. `Sim.cull` échange avec le dernier slot puis revisite l'indice ; enregistrer le mort avant écrasement, copier les quatre mots avec le porteur, effacer le tail. Cas plusieurs morts successifs au même indice obligatoire.

`spawn` commence une nouvelle epoch, invalide file/lectures, remet bilan/temps et concentrations à zéro ; initialisation matière après création des porteurs, sans RNG additionnel. `emitTap` réserve un intervalle d'IDs avant de modifier `tap.acc`/N, crée chaque attribut au même instant que le porteur ; la quantité émise correspond aux naissances réelles. Le réglage émetteur futur ne recolore pas les porteurs existants.

L'injection applique, en ordre de file, `w=max(0,1-r²/R²)^3`, puis une écriture f32 de `min(1,c+dose*w)` ; le reçu additionne en f64 **la différence réellement stockée f32**, pas la dose théorique. Appliquer à la frontière réservée, avant le mouvement du pas ; un flush en pause n'appelle ni `step`, ni `emitTap`, ni une collision. Le resize transforme déjà positions/vitesses ; il ne touche ni IDs/c ni Q.

## Graphe GPU vérifié et compteurs autoritaires

Le tri 2D ne réordonne pas `pv` : ne jamais utiliser `sidx` pour déplacer la matière. La séquence d'une soumission avec matière devient :

1. Préflight IDs/file/journal puis injection(s) sur les vivants de l'état figé au début du pas ; contribution par slot.
2. Graphe mécanique existant, inchangé, jusqu'à `aliveScan`.
3. `materialCompactA` lit **ancien alive + aliveDst + matière courante**, écrit les survivants en travail et les contributions des morts avant toute réécriture du masque.
4. `compactA`, puis `compactB` physiques existants.
5. `materialPublish` lit `counters[5]` survivants et `counters[0]` final de **cette soumission** : copie travail aux survivants, attribue `idBase + i-liveCount` aux naissances, concentration émetteur figée pour cette émission, met queue inactive à zéro. Dispatch matière CAP complet pour assurer le tail nul.
6. Réduction bornée des contributions et publication du reçu dans journal ; `renderPack` historique et soumission commune.

Réserver jusqu'à `emitK` IDs laisse des trous si le GPU crée moins de porteurs ; aucun trou n'est compté comme émission. Refuser overflow avant mutation de `tap.acc`/N. Aucune lecture de `this.N` pollé ne choisit les survivants ou quantités. Les réservations passent en u32 ; jamais par conversion f32 des IDs.

**Premier spawn sans pas :** aujourd'hui `spawn()` écrit `pv/alive` mais pas `stats[0]`. Le snapshot/activation devra obtenir son count depuis le masque vivant autoritaire (census optionnel CAP), ou posséder explicitement une publication count liée au spawn. Le plan privilégie le census matière ; il évite de changer les compteurs physiques au défaut. Après compaction, le census vérifie le préfixe vivant et l'accord avec les compteurs. Ne pas publier un snapshot vide parce qu'un poll n'a pas encore eu lieu.

Les passes dédiées doivent rester à au plus 6 storage buffers par shader, dans les limites du device effectivement demandé. Uniforms matière séparés et paramètres par soumission figés : plusieurs injections dans un même encoder doivent avoir offsets distincts (pas plusieurs `queue.writeBuffer` sur le même uniform ensuite supposés visibles à des dispatches différents). Proposition : tableau storage de 32 commandes et 33 plages uniform dynamiques alignées à 256 B (sélection de commande plus paramètres transport). Chaque injection est suivie de sa réduction/reçu avant réutilisation des contributions : pas de tableau 32×CAP caché, reçus individuels. Réserver les entrées du journal pour toutes les commandes du batch plus son événement transport avant admission. Recalculer l'alignement à partir de `device.limits.minUniformBufferOffsetAlignment` réel.

## Réservation, snapshots et fermeture

Le propriétaire 2D protège activation, pas/injection, reset, snapshot et destruction ainsi que resize et lectures existantes qui accèdent aux mêmes buffers. `gpuFramePending` seul est un booléen host, pas un owner de snapshot ; coordonner les deux au host sans réinventer la capture 2D. `step()` conserve sa soumission synchrone au chemin nominal. Une mutation synchrone appelée sous owner asynchrone doit être refusée avant effet ; la boucle acquiert avant de consommer les ticks. Aucun saut de pas/time++ derrière un `step` qui n'a pas avancé. Une attente d'opération est une interruption de scheduling, aucune adaptation du timestep/population.

Le reset demandé pendant une lecture invalide immédiatement l'epoch attendue, puis attend une frontière sûre avant d'écrire les buffers ; la lecture retourne soit l'ancien snapshot complet **avant** cette demande, soit `stale/aborted`, jamais un mélange. Teardown/device lost ferment terminalement, rejettent les attentes et détruisent uniquement les ressources possédées. Le `finally` porte un jeton unique ; un ancien owner ne peut pas libérer le suivant. Lire/mapping/unmap et nettoyage staging restent protégés jusqu'au retour/rejet.

Snapshot GPU : staging privé au module, un encoder copie CAP `pv`, CAP matière, compteur autoritaire et journal depuis une révision figée ; await/map, copies possédées, unmap/destroy en finally ; vérifications signal/epoch après toutes les attentes. Snapshot de N=0 reste valide. Les buffers `_stageA` actuellement partagés par `getAvgSpeed` et `getPhysicalState` ne servent pas à ce snapshot. Le nouveau snapshot documente capacité, liveCount GPU réel, layout, spacing S=11, dimension=2, unités, temps, profil, registre et Q. Il ne promet pas la restauration exacte du solveur.

## Bilan GPU sans readback par frame produit

Le produit ne doit pas accumuler un f32 indéfini comme oracle. Proposition à revoir avant code : contributions par slot pour injection/émission/sortie, réduction déterministe par blocs bornés, puis journal GPU borné (1024 entrées initiales de 32 B) de révisions/quantités. Vidange par lots sous owner, accumulation hôte f64. À capacité proche du plein, vider avant admission d'un nouveau pas ; aucune écriture circulaire perdue, aucune avance partielle. Les contributions sources sont les deltas réellement stockés f32.

Le harnais lit les contributions brutes de chaque événement contrôlé et les somme indépendamment en f64 ; cela constitue l'oracle. Les agrégats du journal sont comparés à cet oracle avec la tolérance contractuelle, jamais utilisés pour décider a posteriori de la tolérance. Si une réduction simple f32 ne respecte pas `1e-6*max(1,Q_budget_abs)`, adopter une somme compensée bornée dans le kernel et l'expliciter avant campagne. Le ring/journal, sa vidange et son absence de besoin par frame produit exigent une revue Astra ; ne pas livrer seulement Q_live en prétendant avoir mesuré sources/sorties.

## Estimation mémoire additionnelle proposée

CAP2D_MAX=12000. Toutes tailles ci-dessous sont prévisionnelles, à revalider avec le layout choisi et device limits avant allocation. Les ressources sont créées seulement à l'activation.

| Ressource | Formule | CAP12000 |
| --- | --- | ---: |
| Attributs courant+travail | 2×16×CAP | 384000 B |
| Contributions par slot (injection/émission/sortie + réserve) | 16×CAP | 192000 B |
| Réduction bloc WG64, 32 B/bloc | 32×ceil(CAP/64) | 6016 B |
| Journal GPU borné | 1024×32 | 32768 B |
| Commandes et uniforms (alignement 256 B) | 32×32 + 33×256 | 9472 B |
| Count/census/état | 64 | 64 B |
| **Résident GPU M1** | Somme | **624320 B** |
| Snapshot GPU temporaire | 32×CAP + 64 + journal | 416832 B |
| Lecture brute d'événements harnais seule | 16×CAP | 192000 B |
| **Pic résident+snapshot+oracle** | Somme réellement simultanée | **1233152 B** |

L'activation initiale n'a pas d'ancien jeu matière ; le scénario refus/réessai compte un seul candidat non publié. Si un remplacement de ressources est finalement nécessaire, compter ancien+candidat+sweeps/staging et conserver 4 Mio de pic. `checkedRenderTargetAllocation3D` réutilisé pour scopes, `checkRenderTargetBudget3D` avec limites explicites 2/4 Mio pour matière ; aucun élargissement des plafonds renderer 384/768 Mio. Pipelines/layouts n'ont pas de taille WebGPU disponible : l'estimation explicite ne borne pas mémoire pilote.

Hôte CPU : canonique 192000 B, éventuellement travail 192000 B si le CPU partage la structure commune ; snapshot physique/matière jusqu'à 384000 B. Hôte GPU : copie snapshot jusqu'à 416832 B ; copies registre/contributions harnais 192000 B supplémentaires si simultanées. Les ressources CPU sont déclarées séparément du budget GPU. Aucun troisième buffer matière persistant ni champ de concentration M2 ajouté.

## Vérifications après libération du gel

1. **CPU propriétaires réels.** Test layout/validation distinct ; `Sim` réel avec IDs et motif irrégulier, cull morts début/milieu/fin et morts successifs ; vrai step vortex/obstacle, c(id) bit exact ; injection bord/saturation/hors liquide/order/file pleine/stale ; émission puis retrait dans même séquence ; reset/resize ; snapshot possédé. À seed mécanique contrôlé, activé c=0 et défaut ont positions/vitesses/N/naissances bit identiques et même nombre de tirages RNG.
2. **Doubles GPU lifecycle/allocation.** Promesses scopes/map différées ; aucune publication avant succès ; rollback allocation/limits/abort ; reset/destroy pendant lecture ; step refusé sous owner avant mutation ; ressources détruites une fois ; ancien finally sans déverrouillage ultérieur. Vérifier défaut sans createBuffer/createPipeline/readback matière. Ces tests ne qualifient pas le matériel.
3. **Sonde GPU réelle unique séquentielle.** Nouveau harnais `scripts/passive-ink-gpu.ts`, device effectivement identifié, sources/hash/options figés. Deux populations réelles : nominal 3200, CAP12000, chacune 600 pas à dt explicitement fixe ; domaine assez grand pour **vraiment remplir** 12000 (`spawn` est limité par la géométrie). Injection en pause, vortex/obstacle, émission claire/colorée, drainage+émission, polling volontairement retardé, snapshots périodiques ; IDs uniques/c finis/c(id) exact des survivants, tails nuls, bilan f64 par événement et fin. Les cas analytiques limités complètent cette durée, jamais la remplacent.
4. **Rouge discriminant.** Sur un cas de morts/naissances du vrai solveur, faute ciblée omettant le gather matière avant compactB ou publication basée sur `this.N` ; constater l'échec de mapping/bilan, restaurer source correcte et hash, puis vert. Aucun mode cassé laissé produit, aucune assertion historique abaissée.
5. **Application réelle.** Activation de développement CPU puis GPU ; pause/injection/lecture/reprise/reset/resize/teardown, nominal puis CAP ; aucune apparence d'encre attendue M1, aucun contrôle permanent ajouté. Le serveur Portly :4186 est réutilisé, pas arrêté.
6. **Validation finale coordonnée.** Tests ciblés puis lint/build/suite via `portly temp ... --timeout 30m`, `portly wait <id>`. CPU et GPU jamais concurrents, aucune commande démarrée par ce préparateur sans coordination root. Aucun p95/OOM matériel, autre GPU, commit/push/déploiement revendiqué par ce plan.

## Points de revue avant réalisation

La réalisation n'a pas besoin d'une nouvelle approbation utilisateur. Les décisions techniques à confirmer entre Astra/Sol sont le format du journal (somme compensée si nécessaire), l'admission des mutations sync sous owner, le census initial du count GPU et la borne du registre conservé dans le snapshot. Elles évitent une API promettant un bilan complet avec une accumulation f32 indéfinie ou un snapshot basé sur N pollé. Aucun de ces points ne requiert de modifier le contrat optique R31.
