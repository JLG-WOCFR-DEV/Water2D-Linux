# M4 — carte du transport matière dans Sim3D

3 octobre 2026. Lecture seule du produit après M3 (`01287d5`). **Aucune réalisation ni qualification M4.** Seul ce document est écrit ; aucun runtime, test, build, GPU, serveur ou Portly exécuté. Le contrat concret d’Astra doit précéder le code. Références : [contrat général §§6/9/10](../../contracts/fluid-material-ink-2026-10-02.md), [exclusivité AQ25-7b](../../contracts/gpu-session-aq25-7b.md), [allocations AQ25-7d](../../contracts/render-allocation-aq25-7d.md).

## 1. État physique et frontières de transport

Le produit 3D est **GPU uniquement** : `Sim3D` (`src/sim3d.ts:289`), contrairement aux deux backends 2D. CPU M4 signifie oracle indépendant, pas nouveau solveur. Les canaux canoniques sont `pvBuf:vec4f` (xyz + bulk déjà occupé), `velBuf:vec4f` (xyz + w), `aliveBuf:u32`. `qq/qv`, `tmp/tmp2`, `outBuf`, `smoothBuf`, `gBuf`, `curl/lam`, la sélection de surface et le champ heightfield sont des données dérivées ; aucun n’est un stockage matière libre.

Ordre réel de `step(dt,poll,prepareRender)` (`sim3d.ts:1513–1773`) : émission anticipée hôte → paramètres/stats → predict → gridCount/scan/scatter/order sur positions prédites → gridReorderA/B et copies physiques → contraintes PBF/Flex/IPBF → finalize et vitesse → whitewater/corps/rochers → aliveScan → compactA/compactVelA → compactB/compactVelB → préparation rendu optionnelle → submit. Les passes physiques doivent rester byte identiques.

| Frontière existante | État réellement disponible | Hook M4 proposé |
| --- | --- | --- |
| Avant predict | PV/vel/alive finaux du pas précédent, matière courante | Admission sans effet puis injections locales 3D ; pas de diffusion, D non nul, Flex/IPBF refusés |
| Après gridReorderA, **avant gridReorderB** | `sidx[i]` est encore la permutation old→sorted ; sentinelle `_gstart[nCells]` donne le nombre actif | Gather matière courant→travail avec exactement la même permutation/source vivante |
| Après B et copies `tmp→pv`, `tmp2→vel`, `velOld→qq`, `acc→qv`, `aliveDst→alive` | Physique désormais en ordre contigu trié | Publier/swap matière triée, sans changer les buffers physiques |
| Après aliveScan, avant compactB | Masque mort/vivant et prefix exclusif `aliveDst` | Gather survivants matière triée→travail et contributions removedQ avant écrasement du masque |
| Après compactB **et compactVelB** | `stats[5]` = survivants ; `stats[0]` = survivants + naissances réellement publiées | Publication matière sur toute CAP : survivants, IDs/c émetteur pour rang `i−stats[5]`, tail nul ; bilan borné |
| Après publication | PV + vel + alive + matière finaux cohérents | Snapshot/census/readonly source ; jamais `renderIndexBuf`, `outBuf` ou ancien `sidx` |

`src/shaders/3d/kernels.ts:244` A lit `sidx`, écrit physique triée et masque ; B (`:273`) lit la même permutation pour les vitesses puis fait **`sidx[i]=i`**. Un gather matière après B serait faux. La grille compte/scatter tous les vivants via `cellId` ; aucun sous-ensemble de rendu n’intervient. Un test rouge doit déplacer uniquement le gather après B, dans le harnais.

Deux scans de vivants sont réels : scan monogroupe jusqu’à `nSim≤32768`, hiérarchie au-delà (`sim3d.ts:978`, `:1604`). La hiérarchie réutilise **sidx comme flags** (`kAliveFlags`) ; le transport de compaction doit dépendre uniquement de `alive/aliveDst`, pas de cet ancien index. Les compteurs finaux sont identiques dans les deux variantes. `kFinalize` et ses variantes mettent les morts dans alive ; leur quantité doit être relevée avant la compaction, sans renormaliser les survivants.

## 2. Naissances, reset et temps

`spawn` (`sim3d.ts:1155`) utilise un réseau S=16 avec jitter `Math.random`, remplit PV/alive, remet vélocité à zéro, N/aliveN et tap.acc, incrémente `_gen`. La capacité minimale allouée normale est 12000, la population par défaut `maxN=6000`. L’activation doit prendre les vivants GPU figés sans respawn ni consommation RNG. Reset matière doit être une nouvelle epoch liée au vrai spawn, pas un retour à c=0 en conservant les IDs.

Autres écritures de population à inventorier dans l’implémentation : `configureCanonicalScene` appelle spawn puis réécrit PV ; `configureTractionScene` remplit directement PV/vel/alive et remet les compteurs. Ces chemins doivent reset/init matière de façon explicite s’ils sont autorisés après activation. Les appels hôte ne se limitent pas au bouton reset : `main3d.ts:617/621/674/682/1067/2612/2982/3036/3060/3144` couvrent population, eau %, boîte, document/import, audits et scénarios.

`step` réserve emitK avec **N hôte**, pour robinet ou `pour` (débit pour au moins 280), puis compactB génère les positions et compactVelB les vitesses des nouveaux. Les naissances réelles suivent les deux compteurs GPU, pas `emittedTotal` ni le débit demandé. Réservation d’IDs avant effets : bornée, monotone u32, trous non consommés possibles ; emittedQ = nombre réellement publié × c émetteur. Aucun changement de seed/positions/vitesse d’émission.

Le vrai host 3D possède déjà `PhysicsTicks3D` avec `syncTelemetry()` (`main3d.ts:2670`). `Sim3D.syncTelemetry` attend un ancien poll, déclenche le nouveau et attend sa livraison (`sim3d.ts:1782`). `_poll` publie N=aliveN depuis stats[0], ainsi que corps/rochers et surface ; son `_gen` rejette une lecture ancienne après spawn. Préserver cet ordre pour éviter le bug M3 ancien N à CAP. Sim3D ne stocke actuellement pas un compteur `simulatedSeconds` canonique ; l’hôte utilise `simulationElapsedTime`. M4 doit définir un temps propriétaire avancé seulement lors d’un step complet (et pas injection/flush/snapshot), sans prétendre restaurer le solveur.

## 3. Capacité, domaine et transaction commune

`fitParticleCapacity3D` (`renderSafety.ts:35`) choisit 12000 par défaut/minimum produit, arrondit les demandes supérieures à un multiple de 256, borne à 100000 et aux limites buffer/dispatch. Ainsi une demande 32000 donne **32256**, une demande 32768 donne **32768**, une demande 33000 donne **33024** ; le test doit enregistrer CAP effective. `growCapacity` augmente uniquement, sans shrink. S=16, rayon solveur HRAD=28 ; bac initial 440×300×440, scale jusqu’à 2.2. L’ajustement du domaine conserve S ; un resize de viewport modifie les cibles du renderer, pas la physique ni Q.

Croissance actuelle (`sim3d.ts:597–690`) : attend poll et queue, alloue un jeu candidat sous scopes, copie **pv/vel/alive seulement sur min(N,oldCAP,newCAP)**, attend la queue puis recheck abort, publie CAP et tout le jeu, reconstruit entries/bindgroups et détruit les anciens buffers. Les buffers de travail candidats sont neufs. La transaction externe `main3d.applyCapacityGrowth` tient le lease AQ25-7b `capacity`, recheck session, rebind renderer uniquement après commit.

M4 doit joindre ses buffers dépendants de CAP au **même candidat** physique, aux mêmes scopes/copies/commit/retrait : courant+travail matière, contributions, réduction et éventuel validateur. Préflight des budgets avant aucune allocation physique ; copie full **oldCAP** de PV/vel/alive/matière courante sous réservation (supprime toute dépendance à un N hôte périmé pour le transfert). Tail nouveau zéro, scratch/travail reconstruits. Copier seulement le courant est suffisant si travail est entièrement overwritten avant sa prochaine lecture ; cela doit être un invariant de la classe. Échec allocation, copie ou abort garde CAP, matière, profil, IDs, ledger, groupes et bindings précédents. Pas d’activation séparée après commit physique, ni troisième copie canonique persistante.

`regrid`/`setBoxScale` (`:1037/:1139`) concernent les buffers grille et le domaine, pas la capacité. Ils doivent partager l’exclusivité de la matière, sans rescaler c ou Q. `setBoxScale` n’a actuellement pas de signal public ; les commandes hôte et son respawn doivent être revus ensemble, sans refonte générale non autorisée.

## 4. Propriétaire/API et lectures proposés — non gelés

Créer `PassiveInkGpu3D` optionnel en nouveau module, avec source `{pv,vel,alive,counters,sidx,gstart}` et capacité explicite. Réutiliser types/profil/commandes/journal du socle M1 par composition ou extension ciblée ; **ne pas importer InkDiffusionGpu2D ni élargir D en M4**. Aucun owner, buffer, pipeline, passage, census ou readback matière au défaut.

API candidate Sim3D : `enablePassiveInk(profile,signal?)`, `addInk(command3D)`, `setEmitterConcentration(c)`, `flushMaterialCommands(signal?)`, `readMaterialSnapshot(signal?)`, `resetPassiveInkWater(frac?)`, `destroyPassiveInk()`, `materialEnabled/materialBusy/materialNeedsFlush` et readonly `withInkRenderSource` (prépare M5, sans consommateur optique M4). Admission batch pure pour journal/IDs avant contrôleurs hôte ; nom/type final à aligner avec Astra/root avant code. Profil immutable, `diffusionPerSecond===0` obligatoire.

Snapshot **nouveau type dimension:3**, pas modification implicite de `MaterialSnapshotV1 dimension:2`. Copies possédées fullCAP de PV vec4 + vel vec4 + matière 16B (48CAP), compteur/census et journal de la même révision dans la même copie/encode sous lease. IDs/c arrays des vivants alignés ; tail matière nul ; Q somme hôte f64. Signaler que pv.w est bulk, vel.w un canal existant. Espacement16, unités simulation et temps propriétaire. Aucun snapshot restauration, persistance scène modifiée ou oracle R31 rejoué.

Les diagnostics actuels `getPhysicalDiagnostics`, traction et `getPhysicalState` font plusieurs maps du staging partagé `_stageA`, avec compteurs hôte et parfois captures PV/vel séparées. `measurePostProjectionDensity` utilise `_stageB`, modifie grille/stats. Les sérialiser avec owner activé ; ne pas les déclarer snapshots cohérents de composition. `_poll` reste télémétrie existante, pas validation matière exhaustive ni nouveau map matière par frame. Le journal borné peut être drainé aux checkpoints/flush, sans readback de transport obligatoire.

AQ25-7b couvre frames, capture/readback, croissance et bascule dans **main3d**, pas un verrou global intrinsèque de Sim3D. L’owner M4 doit protéger aussi les usages directs hors app et recheck epoch/génération après awaits/maps. Éviter inversion de verrous : host gpuGate → owner matière, jamais l’inverse. Le readonly borrow finit après encode/submit synchrones ; ne pas tenir un lease jusqu’à fin queue chaque frame.

`_maxPass` peut interrompre A/B/compaction (`:1624–1648`) après effets hôte : owner actif doit **refuser maxPass < 99 avant effets** (proposition validée verbalement par Astra), conserver le chemin diagnostic historique quand matière absente. Pas de publication partielle ni snapshot censé vert après moitié de permutation. Le nombre de passes diagnostiques existant ne doit pas être décalé par les hooks matière.

Sim3D n’a actuellement pas `destroy()` : `main3d.teardown` ferme session/gpuGate puis `resources.dispose()` détruit device/renderers ; `_sim` n’est pas un disposable enregistré. Son listener `device.lost` pose seulement `lastErr`. Ajouter fermeture owner immédiate et génération/epoch invalidation explicites avant destruction device, puis listener loss pour les instances standalone. Une erreur map après fermeture doit livrer AbortError/raison aborted ; garder les erreurs GPU réelles si identité toujours valide. Rien ne prétend rollback mécanique après corruption terminale GPU.

## 5. Ledger proposé et limites de couverture

Le socle M1 actuellement vérifiable dans `fluidMaterialGpu.ts:153` coûte `48C + 16ceil(C/64) + 32768 + 33a + 64`, où `a=max(64,minUniformBufferOffsetAlignment)`. Cela inclut courant/travail, contributions, réduction, journal 1024 × 32, uniforms 33 slots et state. **Son final journal ne lit que 256 blocks** : il faut un final stridé exhaustif pour C>16384, sans changer les anciens noyaux M1 livrés.

Proposition de validateur exact de permutation : marques atomiques privées **4C**, clear avant gather ; chaque source sélectionnée doit être bornée, vivante et marquée une seule fois ; certification exhaustive `marks[src]==1` pour tous vivants,0 pour morts, activeN égale census. Le même scratch peut vérifier la destination de compaction. Pas de hash tronqué ni sélection écran. Erreur source/permutation terminale postsubmit explicitement diagnostiquée ; aucun rollback physique promis. Un diagnostic 64 B distinct, s’il est nécessaire, doit s’ajouter au ledger ci-dessous, pas se dissimuler dans un compteur physique.

Estimations **proposées, non contrat ni mesure** sur a=256, state 64 B pour fautes/census + staging diagnostic 64 B résident, conformément au choix Astra communiqué :

| CAP | M1 adapté sans marques | Avec marques 4C | Snapshot maximal ponctuel `48C+32832` | Matière+snapshot |
| --- | ---: | ---: | ---: | ---: |
| 12000 | 620352B | 668352B | 608832B | 1277184B |
| 36096 | 1782976B | 1927360B | 1765440B | 3692800B |
| 100000 | 4866352B | 5266352B | 4832832B | 10099184B |

Ancien 12 000 + candidat 100 000 avec marques =5934704B ; deux jeux 100 000 théoriques =10532704B. Les plafonds M4 retenus 8 Mio résident / 16 Mio simultanés incluent matière ancienne+candidate+staging réellement simultanés ; exclusion snapshot / growth doit être assurée par réservation. Captures RGBA simultanées et staging physique restent à intégrer au plan de pic root/Astra, hors plafonds renderer 384 / 768 Mio et sans prétention mémoire globale. Pipelines/pilote et copies hôte possédées sont séparés. Les buffers physiques de capacité eux-mêmes coûtent196C sans anisotropie,244C avec, plus hiérarchie alive scan : ils ne sont pas un crédit M4.

**Couverture de cette carte :** chemins sources CAP effective 12 000…100 000, seuils 32 000 sélection / 32 768 scan / 80 000 batching, croissance réelle et lifecycle hôte lus ; aucune exécution M4. La preuve historique R31-a rapporte CAP physique 12000 et 343 actifs seulement ; elle ne qualifie ni matière M4 ni100000actifs. Les tests logiciels existants de `sim3dCapacityAbort` utilisent un double CAP 6000 → minimum 12000 et vérifient abandon après copie/refus mémoire, pas transport réel. Le scope décidé par root/Astra est PBF3D anisotrope, vrais 600 / 12 000 actifs, croissance demandée 36 000 → CAP effective 36 096 puis vrais vivants > 32 768 pour le scan hiérarchique et la sélection de surface. Flex/IPBF et D > 0 sont refusés avant allocation/écriture. La capacité 100 000 du produit reste une borne source, hors qualification M4 initiale. Ne pas annoncer 100 000 qualifiés à partir du seul plafond source.

## 6. Répartition proposée

- Sol : nouveau owner3D/kernels matière, hooks Sim3D admission/reorder/compact/reset/growth/read/loss ; nouveau snapshot3D et tests core/lifecycle. Aucun fichier shader physique.
- Root : main3d/session/contrôleurs, API dev/global types, capture/teardown/rebind du renderer après growth, temps/clock/batch ; lanceurs et toutes validations Portly CPU/GPU séquentielles.
- Astra : contrat final/API/budgets/fault semantics/critères, revue sans qualification avant preuves.
- Oracle : f64/mapping c(id)/ledger indépendants ; sondes raw aux deux frontières et capture des candidats. Aucune copie expected matière dans le produit.

Signature de joint proposée à root : `growCapacity(requested,signal?,prepareBindings?:(next:ParticleCapacityBindings3D)=>()=>void)` ; `ParticleCapacityBindings3D={capacity,pv,vel,alive,out,smooth?,anisotropy?,renderIndex}`. Le callback prépare les bindings du renderer sur candidat dans les mêmes scopes, retourne un commit sans allocation, appelé seulement après validations/abort et adoption commune. Les entries/bindgroups physiques doivent eux aussi être préparés avant publication. Le joint partagé est `growCapacity` : allocation/copies/publication propriété Sim3D côté Sol ; entrée du lease capacity et rebind côté root. Les reset indirects/imports constituent le deuxième joint à couvrir explicitement. M4 ne colore aucun pixel SSFR/hybride, ne diffuse pas, ne change aucun solveur et ne livre pas M5.
