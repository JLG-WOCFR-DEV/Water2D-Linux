# M4 — attributs d'encre passive dans Sim3D

3 octobre 2026. Contrat exécutable Astra, à partir des sources du checkpoint `01287d5`. Complète [le contrat matière historique](fluid-material-ink-2026-10-02.md), notamment §5/6/9/10 ; ne le réécrit pas. M1, M2, M3 et les prototypes R31 restent acquis dans leurs périmètres. Ce document autorise l'implémentation, pas une déclaration de livraison avant preuves.

## 1. Périmètre et admission

Attacher des attributs canoniques aux vrais porteurs de `Sim3D`, avec injection locale, émission, permutation de grille, cull/compaction, croissance, snapshot et bilan. Diffusion **strictement nulle** : D>0 est `unsupported`, jamais accepté puis ignoré. La qualification vise PBF3D nominal avec anisotropie, populations initiales 600 et 12 000, puis croissance au-delà de 32 768 vivants. Flex et IPBF sont refusés à l'activation avant allocation/écriture. DFSPH n'est pas un mode de ce Sim3D à qualifier implicitement. Toute extension de cette admission exige ses preuves propres.

Pas de M5, champ de concentration 3D, Beer nouveau, rendu de diagnostic dans les shaders produit, diffusion 3D, loi de viscosité/densité, eau-huile ou sang actif. Ne modifier aucun noyau physique `src/shaders/3d/kernels.ts`, constante mécanique ou choix de voisins pour rendre les tests plus faciles. **Seule exception : l'amendement borné du §10 autorise les gardes de capacité réelle de trois noyaux, après reproduction du défaut matière désactivée.** Les passes matière sont des kernels séparés. Le rendu reste consommateur de ses buffers physiques habituels, avec ses options/limitations existantes ; un test de rebind ne qualifie pas la radiométrie de tous les renderers.

Sans activation explicite : aucun buffer, pipeline, passe, staging, poll ou attente propre à la matière. D=0 activé a le coût de transport/attributs M4, **aucun coût de diffusion**. La désactivation d'un rendu futur ne détruit pas les attributs. Une destruction d'encre non nulle demeure une action explicite de reset/fermeture.

## 2. Sources réellement inspectées

- `Sim3D.step` augmente actuellement l'accumulateur/compteur hôte d'émission et écrit des paramètres avant l'encoder : toute admission M4 doit donc précéder ces opérations.
- Le scatter/ordre de la grille produit `sidx`. `gridReorderA` rassemble PV/QQ/alive ; **`gridReorderB` consomme puis remplace sidx[i] par i**. Les copies de tmp/tmp2/velOld/acc/aliveDst publient ensuite les canaux physiques triés.
- La fin mécanique modifie alive. Jusqu'à 32 768 slots simulés inclus, `aliveScan` produit aliveDst et counters[5]/[0]. Au-delà, `aliveFlags` réutilise sidx comme flags puis le scan hiérarchique produit le même contrat de destinations et compteurs. `compactB` réécrit alive/PV et les naissances ; `compactVelB` publie les vitesses correspondantes.
- L'anisotropie et le packing final réutilisent ensuite la grille et peuvent sélectionner moins de porteurs pour le rendu. Ils ne sont jamais une source matière.
- `growCapacity` copie actuellement seulement min(N,ancienneCAP) PV/vel/alive ; `CAP` et les champs sont adoptés avant `_buildEntries`, et main rebranche ensuite le renderer. Ce chemin doit devenir atomique avec les nouvelles données, y compris les groupes candidats nécessaires ; l'ancien ordre ne suffit pas à garantir le rollback demandé.
- Le journal de `PassiveInkGpu` 2D réduit seulement ses 256 premiers blocs de 64. Le recopier tel quel perdrait les contributions au-delà de 16 384. Le snapshot 2D a aussi une disposition [x,y,vx,vy] inapplicable aux deux buffers vec4 de Sim3D.

## 3. Modèle, identité et API

Slot matière canonique de 16 B : `{particleId:u32, materialId:u32, concentration:f32, reserved:u32}`. ID non nul unique dans une epoch, jamais réutilisé ; materialId=reserved=0 en M4. Concentration finie dans [0,1]. Queue inactive matière entièrement nulle. PV.w et vel.w sont des canaux physiques existants et ne stockent jamais les IDs ou c.

Unités : longueur `simulation-unit`, seconde, concentration fraction de référence ; masse de porteur conventionnelle égale à 1, Q=Σc. Espacement de spawn nominal S3=16 u, support mécanique HRAD3=28 u, lus dans les sources. Ni S² ni S³ ne multiplie le bilan Q de cette convention. Ce n'est pas une concentration physique calibrée en kg/m³.

Profil copié et immutable pendant l'epoch : schéma/espèce/référence et trois coefficients d'absorption conservés pour le futur M5, D=0. Aucune API de changement D analogue à M3 n'est exposée ici. `setInkEmitter(c)` ne touche que les naissances futures.

Surface minimale dédiée de Sim3D, exposée par l'API de développement `__ink3D`. Les signatures indiquent les responsabilités ; le placement TypeScript des paramètres optionnels reste compatible avec les appels physiques existants :

```ts
enablePassiveInk(profile, signal?, lease?): Promise<MaterialResult>
materialState: MaterialState
addInk({epoch, center:[x,y,z], radius, dose01}, lease?): MaterialResult
setInkEmitter(c, lease?): MaterialResult
flushMaterialCommands(signal?, lease?): Promise<MaterialResult>
getMaterialSnapshot(signal?, lease?): Promise<MatSnapshot3D>
preflightMaterialSteps(steps, lease?): MaterialResult
invalidateMaterialReads(): void
spawn(frac, lease?): void
disposePassiveInk(): void
```

Le reçu d'addInk accepte une commande, pas sa réalisation. File bornée à 32 ; epochs/révisions acceptée, soumise et appliquée distinguées comme M1. Coordonnées d'injection bornées à ±1e12 u, rayon entre 2^-126 et 1e12 u, dose et émetteur dans [0,1], conversion f32 unique à l'admission. Valeurs non finies/hors domaine refusées avant effet, sans clamp de paramètres. Poids sphérique `max(0,1-(dx²+dy²+dz²)/R²)^3`, dose locale plafonnée à 1-c ; effectuer le rejet par composantes puis le calcul normalisé pour éviter le carré débordant. AcceptedQ et clippedQ sont mesurés sur les vrais vivants, hors liquide zéro.

Activation initiale : IDs déterministes selon le slot vivant courant, tail nul, eau pure. Ne pas réinitialiser PV/vel/alive pour activer. Un état initial non compact/non fini ou de permutation incomplète est refusé explicitement, pas réparé silencieusement. Les IDs alloués aux naissances proviennent d'une plage hôte réservée avant le pas, mais seuls counters[0]−counters[5] IDs réellement nés contribuent au bilan ; trous d'IDs réservés permis, réutilisation interdite. Préflight avant débordement u32.

## 4. Ordre de transport et certification

Ordre obligatoire d'un pas complet, dans la même soumission et sans lecture CPU intermédiaire :

1. Admission hôte avant toute mutation : état/lease/session, dt, profil/mode, révisions/IDs, file/journal, ressources et `maxPass`. dt=0 est un no-op matière/physique sur le chemin activé, commandes non consommées ; dt négatif/non fini refusé. Les batches applicatifs admettent tous leurs sous-pas avant clock, replay, splash, brassage, accumulateur ou temps.
2. Appliquer les commandes d'injection aux porteurs t_n avant prédiction/tri ; enregistrer leurs contributions séparées et dans l'ordre d'admission.
3. Exécuter les passes physiques jusqu'à `gridReorderA`. **Avant gridReorderB**, exécuter materialGridGather depuis le courant vers travail, selon le vrai sidx et `gstart[nCells]` de ce tri, puis sa certification. Utiliser exactement le nCells effectif des paramètres/buffers physiques. Le gather parcourt CAP pour nettoyer son tail, sans limiter sa source à N reçu par polling.
4. `gridReorderB`, puis copies physiques A/B : publier la matière rassemblée à la même frontière logique, avant toute compaction matière. Le buffer travail peut être copié vers courant ou échangé avec lui si tous les bindings suivent correctement ; aucun lecteur externe entre ces étapes.
5. Mécanique inchangée. Après le scan vivant réellement utilisé, materialCompactGather lit le courant trié, alive et aliveDst, avant que compactB n'écrase alive. Il mesure Q_removed des morts avant leur disparition. Ne jamais relire sidx comme permutation à cette étape.
6. `compactB` et `compactVelB` physiques, puis materialPublish : survivants `[0,counters[5])`, naissances `[counters[5],counters[0])`, tail nul jusqu'à CAP. Émetteur et ID sont appliqués exactement aux slots physiquement nés. La révision finale ne devient publiable qu'après cette frontière. Anisotropie/renderPack/renderSelect suivants restent indépendants de la matière.

La valeur N hôte peut servir à réserver la borne de travail physique historique, **pas à déduire le nombre vivant ou né**. L'admission vérifie qu'elle couvre la frontière physique attendue ; une contradiction autoritaire n'est pas transformée en sous-population matière réussie. L'API applicative qui avance puis livre un résultat attend le polling autorisé ou le compte réel identifié avant de promettre son nombre hôte, pour éviter de reproduire le défaut d'émission M3 à CAP.

Scratch marks privé `array<atomic<u32>>`, 4×CAP, remis à zéro pour chaque usage. Au gather grille, vérifier chaque source dans [0,P.N)∩[0,CAP), source alive, attribut valide, et atomicAdd(marks[src]) précédent nul. Une passe distincte certifie marks=1 pour chaque source vivante, 0 sinon, et sentinel actif égal au recensement réel. Cela détecte omission et duplication, indépendamment des valeurs de c. Réutiliser ce scratch après remise à zéro pour certifier les destinations compactées dans [0,counters[5]) et leur unicité/complétude. Aucun tableau de paires O(CAP²).

Le diagnostic GPU persiste entre passes et pas. Une faute de source/permutation/compteur marque l'epoch terminale ; ne pas publier un candidat matière partiellement validé. Le canonique ne peut pas être présenté comme associé à une physique saine après faute. Les copies/étapes physiques déjà soumises ne sont pas annulées : **faute terminale post-soumission, pas refus pré-physique avec rollback**. À découverte, API/snapshot/capture de succès et nouvelle avance sont refusés jusqu'au reset explicite ou à une nouvelle instance. Un vieux diagnostic vert ne nettoie pas une faute plus récente. L'unicité globale des IDs est vérifiée exhaustivement par le snapshot hôte et l'oracle ; la construction/réservation et la certification des permutations garantissent l'invariant au transport, sans ajouter un second hash d'IDs obligatoire.

`maxPass<99` est indisponible avec M4 actif et refusé **avant tout effet** ; les passes matière ne décalent pas les indices des passes physiques historiques. Activer sur une instance déjà interrompue entre A/B exige un reset physique complet ou un refus ; mémoriser l'état incomplet, ne pas simplement remettre maxPass=99 et prétendre le restaurer. Les sondes fautées sont diagnostiques, distinctes de l'API produit.

## 5. Journal exhaustif et snapshot 3D

Contributions temporaires vec4f par slot : injected/emitted/removed/clipped. Réduction par groupes de 64 vers `ceil(CAP/64)` vec4f. Réduction finale : chaque lane d'un groupe de 256 somme **tous** les blocs t,t+256,… avant la réduction workgroup. À CAP100k, 1 563 blocs doivent participer. Aucun compteur f32 cumulatif infini, ni limite historique à 256 blocs. Journal borné à 1 024 événements de 32 B ; pas de perte silencieuse lorsque plein. Une lecture/vidange explicite peut récupérer la place ; l'application réserve cela avant le batch, pas au milieu d'une opération refusée.

Le bilan hôte consomme chaque événement validé exactement une fois après lecture complète. Abort avant soumission laisse la file intacte ; abort après soumission annule la livraison, pas rétroactivement la dose. Échec/map interrompu ne doit pas acquitter le journal. IDs/révisions/sequence finis, limites d'entrée vérifiées avant effet.

`MatSnapshot3D`, discriminant `dimension:3`, copie possédée comprenant epoch/revision, profil, CAP, liveCount réel, unités, spacing16, temps simulé, positions vec4f[CAP], vitesses vec4f[CAP], slots matière[CAP], IDs/materialIds/c des vivants et ledger. Conserver les w physiques pour une comparaison sans perte. Type 3D distinct : ne pas réinterpréter le snapshot 2D existant ; types et API M1 historiques inchangés.

Copier PV, vel, matière, état/census et journal de la **même frontière publiée** dans un seul encoder sous réservation. Snapshot vide valide. Somme Q et contrôle des IDs/bornes/finitude en f64 hôte ; tail matière nul, données physiques inactives conservées telles quelles sans exiger un tail physique nul que le solveur ne promet pas. Ne jamais prendre smoothBuf/outBuf/renderIndex comme vérité physique. Ce snapshot n'est pas une sauvegarde complète de RNG/corps/contrôleurs permettant reprise exacte.

## 6. Propriétaires, fermeture et croissance atomique

`Sim3D.create` accepte `materialGate?: GpuExclusive3D`. Main3d fournit son gpuGate AQ25-7b, partagé par frame, resize, capture, changement de renderer, capacité et opérations matière. Une instance isolée utilise un gate privé. Les méthodes matière, `step`, `syncTelemetry` et `growCapacity` acceptent une lease explicite optionnelle : fournie, elle est vérifiée avant et après chaque await, sans acquisition ni libération internes ; absente, la méthode acquiert et libère sa propre réservation. Ne jamais déduire une autorisation du propriétaire courant, de son genre ou d'une variable globale. Un préflight pur n'accepte un gate occupé que si la lease fournie est valide. Les mutations synchrones vérifient de même qu'elles sont autorisées avant effet.

Une réservation synchrone encode/submit peut être libérée après submit, sans attente GPU ajoutée par frame ; un map garde la réservation jusqu'à sa fin/invalidation. Les attentes physiques déjà nécessaires restent conservées. Poll et lectures physiques préexistantes utilisent le même protocole : ils ne sont pas des consommateurs concurrents oubliés. Une opération interne appelée sous lease ne reprend jamais le gate.

Reset appelle d'abord `invalidateMaterialReads()` : cette opération synchrone ne change que la génération des lectures, sans écrire la physique, l'epoch ou le bilan. Un snapshot déjà mappé mais retenu est rejeté à sa livraison (stale/Abort), ce qui permet ensuite d'acquérir le gate. Sous cette réservation, `spawn(frac, lease)` publie ensemble physique, nouvelle epoch/eau pure et bilan nul. Un reset refusé ou non encore publié ne fait pas croire que l'ancienne epoch est réparée. Teardown et device.lost ferment propriétaires, invalident les handles et empêchent toute publication tardive, même si le vrai map s'était terminé avant le signal. Signaux transmis aux scopes et aux opérations. Le défaut n'ajoute pas de poll matière par frame ; diagnostic greffé aux lectures explicites/contrôles rares déclarés. Le produit peut conserver une image ancienne interrompue, mais pas exporter un nouveau snapshot/capture « valide » depuis une session terminale.

Croissance, y compris avec Q>0 :

1. Sous réservation, refuser les commandes matière en attente sans les flusher implicitement ; attendre les anciennes lectures/soumissions sans muter l'état courant. Calculer capacité effective selon les limites réelles de `fitParticleCapacity3D` et publier demandé/effectif. Pas de baisse silencieuse de population pour tenir le budget.
2. Préflight conjoint physique/matière/consommateurs, budgets M4 ci-dessous et limites effectives du device. Préparer **tous** les buffers, tableaux hôte et groupes candidats avant adoption. Allocation/pipelines/bind groups sous scopes validation/OOM/internal. Aucun groupe paresseux indispensable ne peut découvrir son premier échec après adoption.
3. Copier PV, vel, alive et matière courante sur **ancienneCAP entière**, pas min(N,aliveN). Nouveau tail nul par allocation/clear vérifié. Scratch matière candidat nul, journal/état/identité hôte transférés sans reset Q/IDs/epoch. Seuls les buffers physiques autoritaires nécessaires au prochain pas sont copiés selon leur contrat actuel ; les dérivés sont reconstruits avant consommation.
4. Préparer les groupes physiques et les rebinds du/des consommateurs réellement actifs en utilisant les buffers candidats sans remplacer leurs champs publics. Main peut fournir un callback de préparation retournant commit/dispose ; une transaction équivalente est acceptable. Le helper de préparation renderer ne crée que les bindings particules/anisotropie/surface nécessaires ; il n'effectue aucune écriture de paramètres de corps par queue ni mutation du renderer courant. Si la préparation échoue, détruire le candidat seul et garder ancien Sim **et ancien renderer** utilisables.
5. Après copies/scopes et vérifications d'epoch/session, publier ensemble CAP, buffers, groupes, tables hôte et owner-generation, sans await dans le commit. Détruire l'ancien uniquement après sa dernière utilisation. Retourne le compte préservé identifié, pas un aliveN retardé. Les refus allocation/budget/abandon/rebind conservent capacité, PV/vel/alive, IDs/c, nextId, profil, journal, ledger et bindings anciens.

Les plafonds physiques/renderer existants restent distincts : ce lot n'invente pas une borne mémoire globale du produit. En revanche, aucun octet matière ou staging n'est financé implicitement par les 384/768 Mio renderer.

## 7. Ledger matière exact avant code

C=CAP, G=ceil(C/64), A=`minUniformBufferOffsetAlignment` réellement demandé, U=alignUp(96,A). Paramètres matière au maximum 96 B par slot, 32 injections plus un slot transport/census ; toute extension doit changer ce tableau avant allocation.

| Ressource résidente M4 | Octets |
| --- | ---: |
| Courant + travail matière | 32C |
| Contributions vec4f | 16C |
| Marks permutation/compaction partagé | 4C |
| Blocs de réduction vec4f | 16G |
| Journal 1 024×32 B | 32 768 |
| Uniforms 33 slots | 33U |
| État/census/diagnostic persistant | 64 |
| Staging diagnostic réutilisable, réservation exclusive | 64 |
| **Résident R(C)** | **52C+16G+32 896+33U** |

À U=256 : R(12 000)=668 352 B ; R(36 096)=1 927 360 B ; R(100 000)=5 266 352 B. Snapshot ponctuel maximal `S(C)=48C+64+32×1024=48C+32 832` : 608 832 / 1 765 440 / 4 832 832 B. Le staging diagnostic résident reste compté, même s'il ne mappe pas simultanément le snapshot.

Plafonds **8 Mio résident / 16 Mio pic matière**, anciens/candidats/stagings/owners retirés compris. Croissance full-owner : majorant R(old)+R(candidate), snapshot exclu réellement par réservation. À 12k→36 096 : 2 595 712 B. Snapshot à 100k : R+S=10 099 184 B. Une implémentation partageant des ressources fixes peut compter moins, mais doit publier le ledger réel et prouver les alias/destructeurs ; aucun buffer ajouté hors tableau. Pipelines/objets pilote non chiffrables déclarés séparément.

La capture PNG sous M4 ne prend pas un snapshot matière complet en parallèle : elle vérifie le diagnostic identifié de 64 B sous la même lease, puis réserve le staging image avant allocation. Garde conjointe conservatrice `R(C)+alignUp(4×width,256)×height≤16 Mio`, avec tout autre staging encore vivant ajouté. Les cibles renderer existantes gardent leur budget distinct ; aucun staging capture omis parce que son propriétaire est différent.

Copies hôte de snapshot : 48C pour PV/vel/matière, plus 12N pour IDs/materialIds/c, plus copie brute de staging si elle coexiste et objets ledger/set d'IDs séparés. Les tableaux physiques existants (_spawnData, _spawnAlive, _zeroVel) et leurs candidats restent inventoriés dans la transaction physique, hors plafond matière s'ils ne sont pas ajoutés par M4. Pas de second état physique miroir persistant ajouté pour faciliter l'oracle.

## 8. Preuves figées avant réalisation

Portly par root seulement, CPU logiciel et campagnes GPU séquentiels. Aucun replay des lots acquis. Sauver hashes sources/noyaux/harness, device/limites demandées, modes effectifs, CAP/populations réelles, options de scan/rendu, dt, commandes et graines/états. Séparer logiciel, opérateur isolé, vrai runtime, application et lecture visuelle ; M4 ne peut pas revendiquer une apparence d'encre absente de M5.

Tolérances : c(id) **bit exacte** pour tout survivant D=0 sans source locale ; IDs uniques/tails zéro/comptes exacts. Injection contre oracle sphérique f64 : erreur absolue c≤2e-6, canonique toujours [0,1] sans clamp correctif. Bilan 600 sous-pas : `abs(Qlive−Qbudget)≤1e-5×max(1,QbudgetAbs)` avec somme f64 et sorties réellement mesurées. Positions/vitesses copiées lors d'une croissance sont bit exactes par slot/ID ; les tests de transport ne transforment pas l'ordre non déterministe d'un scatter natif en promesse de trajectoires libres bit exactes.

Oracle indépendant : capturer le vrai sidx **avant B** et le vrai masque/destination **avant compactB**, dans des staging diagnostiques comptés séparément. Construire sur hôte la composition des permutations et événements ; comparer IDs/c et canaux physiques provenant des mêmes slots sources. Le kernel matière produit n'est pas l'oracle de son propre mapping. La trajectoire mécanique de chaque sous-pas peut être prise comme donnée observée, sans second solveur. Une fixture peut déplacer des PV physiques pour provoquer un cull ; elle ne peut écrire les attributs attendus, aliveDst/sidx ou compteurs canoniques pour fabriquer un résultat vert. Les variantes volontairement fautées restent isolées et étiquetées rouges.

Compléter la composition brute des permutations par un appariement indépendant sur tuple physique, sans sidx ni attribut matière. Déclarer explicitement les tuples ambigus, sans affectation arbitraire : une corruption conjointe des IDs et c ne doit pas s'auto-valider. Pour le rouge journal, supprimer les contributions des blocs d'indice ≥256 et placer un signal non nul au-delà de 16 384 puis 32 768 porteurs ; la première réduction produit 188 blocs à 12k, pas 48.

| Gate | Vert requis | Rouge discriminant conservé |
| --- | --- | --- |
| Défaut / activation / pause | Zéro ressource matière hors activation ; profil D>0/Flex/IPBF refusé sans effet ; c=0 initial, injection sphérique pause sans déplacement ni temps | Allocation par défaut, injection2D ignorant z, source invalidée acceptée |
| Tri physique réel | Deux réordonnancements non triviaux consécutifs, mapping hôte indépendant PV/vel/ID/c, avec motif c irrégulier | Gather omis, gather après B, permutation inversée/sidx périmé |
| Compaction + naissance | Morts début/milieu/fin, source colorée, naissance/cull même pas, tails nuls et Q_removed avant écrasement ; poll hôte retardé | Mauvais aliveDst, attribution basée sur N hôte, ancien c transmis à un nouveau porteur |
| Scan et croissance | Préserver Q/IDs/PV/vel/epoch sur grow12k→requested36k, CAPeffective36 096 ; atteindre réellement 32 768 puis >32 768 vivants et vérifier les deux scans sur plusieurs vrais pas | Seuil piloté par CAP seule, copie tronquée par N/aliveN, limitation32k, oubli de rebind |
| Journal étendu | Contribution non nulle au-delà des slots16 384 et32 768 ; réduction couvrant tous les blocs ; cas journal1 024/1 025 avec refus puis vidange/retry exact une fois | Ancien final256blocs, omission dernierbloc, double acquittement après abort |
| 600 sous-pas produit | Vrais Sim3D PBF aniso à 600 puis12k initiaux ; injection/émission claire-colorée/cull, snapshots périodiques, mapping et bilan complets | Relecture c par indice après tri ; c uniforme qui masquerait un mauvais mapping |
| Transactions/fermeture | Croissance Q>0 et refus budget/scopes/rebind/abort avant puis après copies ; vrai map retardé+reset/device.loss ; candidat seul détruit, ancien utilisable quand session vivante | Ancien détruit prématurément, publication CAP avant rebind, succès ancien après fermeture |
| Application | Activation/injection en pause, reprise, émission, croissance, resize/capture et un changement renderer supporté sous mêmes owners ; mode change=nouvelle epoch explicite | Snapshot depuis outBuf/renderSelect, image/capture annoncée M5, ancien handle réutilisé |

Les 600 pas à populations nominales ne deviennent pas 600 pas d'amas dense ou100k. Le ledger/allocateur est vérifié jusqu'à100k par tests purs et transactions simulées ; la qualification matérielle requise du jalon est12k puis36 096 capacité avec population réelle franchissant32 768. Si le device ne permet pas ce profil, rapport `unsupported` honnête et gate croissance non qualifié, pas remplacement par un cas plus petit déclaré équivalent. Comparaison matière off/on mécanique : échantillon contrôlé avec ordre de voisins rejoué si nécessaire ; toute divergence off/off native est conservée et interdit une claim de trajectoire libre.

## 9. Condition de livraison

Source revue, logiciel complet, campagne matérielle et application exécutées avec les gates ci-dessus, rouges conservés, ledger exact et provenance lisibles. Avis final borné aux modes/device/capacités réellement testés. Pas de nouveau solveur, diminution de population/dt/qualité pour verdir, FPS/p95/OOM matériel, M5, diffusion3D ou qualification Flex/IPBF/DFSPH. L'implémentation peut commencer après revue croisée de ce contrat et du plan associé ; le présent document seul ne ferme aucun gate matériel.

## 10. Amendement borné — accès au-delà de la capacité physique réelle

Amendement du 3 octobre, autorisé après la sonde OFF `tmp_919f1145`, code 1. Il remplace l'interdiction absolue de modification WGSL uniquement pour les trois gardes ci-dessous. Il ne change aucune tolérance, population, durée, constante physique, formule de solveur, voisinage ou choix de renderer.

Le fichier physique historique `kernels.ts`, SHA-256 `eb10809065ca523ca8ef67618db4e90cf4ab28c60cf56fe311b04ed4660e2843`, borne `kCompactB`, `kCompactVelB` et `kRenderPack` par CAPC=100 000. À N=CAP=12 000, 188 workgroups de 64 invoquent pourtant 12 032 lanes. Les 32 lanes supplémentaires peuvent écrire alive, vitesse ou outBuf au-delà des tailles réellement allouées. Les tableaux n'ont pas la capacité CAPC.

La sonde sans owner matière et avec zéro octet M4 a conservé 15 fichiers bruts, sources inchangées, zéro erreur GPU/page. Sur trois graines, `0x3d00cafe` et `0x12000b22` produisent 11 999 vivants contre 12 000 dans les compteurs : le slot 11 999 perd alive, avec PV et vitesse encore bit exacts dans ces deux traces. `0x12000a11` conserve les 12 000 vivants. Le rapport global rouge est conservé intégralement ; cette variabilité interdit de présenter l'écriture hors borne comme un clamp déterministe. La causalité précise de la robustesse du backend Metal demeure une hypothèse ; l'accès hors taille et le défaut OFF sont observés indépendamment du transport matière.

Correction autorisée : dans **ces trois noyaux seulement**, remplacer le garde CAPC seul par une capacité effective prenant le minimum de CAPC et des `arrayLength` de tous les tableaux particules indexés par i dans le noyau. La garde précède toute lecture/écriture par i. `kRenderPack` doit aussi protéger PV/alive : les arguments de `select` ne constituent pas une évaluation conditionnelle protectrice. Les branches pour les indices valides, les compteurs, le dispatch, les tailles d'allocation et CAPC restent inchangés. Aucun masque du dernier porteur, padding de capacité, baisse de population, déplacement de cull ou correction de l'oracle n'est autorisé pour contourner ce défaut.

Preuves séparées avant livraison :

1. **OFF rouge/vert pleine CAP.** Conserver le rouge historique et ses trois graines. Après correction, reprendre la même sonde et le même oracle de compaction sur les trois graines, N=CAP=12 000 réel, sans owner/ressource M4. Exiger 12 000 vivants effectifs, cohérence avec counters et mapping PV/vitesse/alive de chaque survivant, y compris le dernier. Pas de comparaison de trajectoires libres entre deux exécutions non déterministes.
2. **Bornes des trois noyaux.** Preuve ciblée pour compactB, compactVelB et renderPack sur données physiques figées : indices valides conformes à leurs formules historiques, dernier slot préservé, lanes excédentaires sans écriture. Conserver la variante ancienne fautée séparément ; son éventuel passage sur une graine ne remplace pas le rouge observé. Démontrer la garde par les longueurs de bindings réellement allouées, pas seulement un test textuel.
3. **M4 sur le kernel corrigé.** Reprendre les 600 sous-pas à population initiale 12 000, la compaction/naissance colorée et les preuves de croissance/franchissement 32k avec les mêmes oracles, tolérances et contrôles de mapping. Les rapports rouges antérieurs ne deviennent pas verts rétroactivement.
4. **Sous-résultat historique à population 600.** `gpu-result-history-2.json` contient `actual-pbf-aniso-600`, 600 sous-pas, sous-résultat ok, 604 événements et résidu final Q de −6,109476089477539e−7 ; le rapport global a ensuite échoué sur un adapter déjà consommé. Conserver ce sous-résultat sous son ancien hash physique. Un complément ciblé sur le nouveau kernel vérifie les trois opérateurs dans le domaine de cette population, où les lanes restent sous la capacité réelle de 12 000. Cette composition de preuves est admise pour le jalon, sans prétendre que les 600 pas historiques ont tourné sur le nouveau hash et sans les rejouer aveuglément.

Refaire les vérifications logicielles appropriées et enregistrer les nouveaux hashes avant la prochaine campagne. L'exception se ferme après preuves ; elle n'autorise aucune autre modification physique ni qualification de tous les GPU.
