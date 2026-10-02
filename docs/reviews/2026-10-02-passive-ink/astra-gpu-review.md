# M1 — revue finale GPU et application

2 octobre 2026. **Avis favorable dans le périmètre transport de colorant passif 2D, bilan et lifecycle exercés sur Apple Metal et dans l’application CPU/GPU.** Cet avis ne clôt pas toutes les exigences du [contrat](../../contracts/fluid-material-ink-2026-10-02.md) : l’égalité des trajectoires produit libres à concentration nulle reste **ouverte**. La preuve positive de parité est conditionnée au même ordre de voisins. Aucun rendu d’encre ni gain de fluidité/FPS n’est livré par M1.

Revue des sources, des harnais, des JSON et de deux captures représentatives déjà produites. Aucun test, serveur ou runtime lancé par cette revue ; seul ce document est écrit. Les sources et le contrat restent figés. Les preuves sont celles de la coordination :

| Preuve | Résultat retenu |
| --- | --- |
| Logiciel, Portly `tmp_800b7ad4` | Lint/build, 1 011 tests / 139 fichiers, code 0 ; doubles GPU distincts du matériel |
| Diagnostic libre, `tmp_2cfcb9cc` | [gpu-diagnostic.json](gpu-diagnostic.json), quatre fixtures off/off/on/on, non-reproductibilité native dès le premier pas |
| GPU final, `tmp_da9bc6d9` | [gpu-result.json](gpu-result.json), code 0 / `ok:true`, Apple `metal-3`, sources inchangées, aucune erreur page/GPU |
| Application, `tmp_f4d9f181` | [app-result.json](app-result.json), code 0 / `ok:true`, quatre cas CPU/GPU × 3 200/12 000 complets, sources inchangées, aucune erreur page/GPU |

## Transport et bilan : pourquoi l’avis est favorable

Les attributs occupent un stockage distinct de la mécanique. Le tri 2D construit `sidx` et ne permute pas `pv` ; M1 n’applique donc pas une permutation de tri erronée aux attributs. Le gather matière utilise l’ancien masque et `aliveDst` avant `compactB`. La publication distingue survivants et naissances avec les compteurs GPU de cette soumission. Une sortie et une naissance au même indice conservent leurs colonnes de contribution séparées ; les queues inactives sont nulles.

L’oracle capture dans le vrai encoder les quatre mots physiques et les quatre mots matière avant la compaction physique, puis leur état final. Il vérifie l’association complète selon `aliveDst`, les nouveaux IDs et les quantités d’émission/sortie, et somme les contributions brutes en f64. Vérifier seulement `c(id)` n’aurait pas détecté le déplacement conjoint d’un ID et de sa concentration vers un mauvais porteur. Les 600 pas de chaque campagne emploient le scatter produit normal, sans replay.

| Population initiale | Pas et durée | Naissances | Sorties | Population finale | Résidu final du bilan |
| ---: | --- | ---: | ---: | ---: | ---: |
| 3 200 | 600 × 1/120 s ≈ 5 s | 1 200 | 3 | 4 397 | −4,5881e−6, borne 3,8707e−4 |
| 12 000 | 600 × 1/120 s ≈ 5 s | 6 | 6 | 12 000 | −7,6475e−6, borne 2,7113e−4 |

Les bornes restent `1e−6 × max(1,Q_budget_abs)`, sans élargissement. Les injections contrôlent les marqueurs isolés, la demi-distance radiale, la saturation et le delta réellement stocké. Les survivants gardent exactement les mots matière ; les snapshots vérifient IDs uniques, bornes, finitude et tails nuls. Le polling volontairement absent pendant 50 soumissions laisse le N hôte surestimer les vivants sans déterminer les quantités publiées.

Les sorties discriminantes sont provoquées **uniquement par les positions physiques**, au-dessus du bac et hors des limites latérales, puis exécutées par le vrai cull produit. Aucun masque vivant ou attribut matière n’est édité pour créer ces morts. Le drainage naturel par le trou n’est pas qualifié. À CAP, les six naissances sont claires ; l’émission colorée est exercée dans la campagne nominale, notamment après le changement d’émetteur au pas 301.

La faute rouge omettant le gather provoque **3 199 désaccords**, un snapshot refusé et une sortie attendue `0,7099999785423279` contre une contribution observée nulle. Les mots physiques sont toujours ceux du vrai solveur ; aucune erreur WebGPU ne sert de substitut au rouge numérique. La fixture fautive est détruite avant les verts. Le défaut de `COPY_SRC` du premier harnais a été corrigé dans l’instrumentation seule ; seuls les résultats finaux valides fondent cet avis.

Le cas journal produit 1 200 événements en 600 pas, avec une vraie vidange, 176 événements archivés et un historique conservé 177…1 200, ACK 1 200. La seconde lecture ne recompte pas les événements. Ce cas porte des quantités nulles ; les campagnes avec doses non nulles et les doubles de validation/ACK complètent la preuve du bilan. Le journal linéaire borné et la réduction positive WG64 puis WG256 suffisent ici ; aucun accumulateur f32 indéfini ni normalisation corrective ne remplace le bilan.

## Parité c = 0 : preuve conditionnelle, gate libre ouvert

Le rouge original est conservé. Dans le diagnostic natif, les états initiaux sont identiques. Dès le premier pas, off/off diffère de 1 477 mots physiques et 2 052 indices `sidx`, avec paramètres et préfixes égaux ; on/on et off/on divergent aussi. L’occupation maximale observée vaut 8 aux pas 1/2, 9 au pas 40, sans cellule dépassant 64 à ces checkpoints. La troncature des candidats n’explique donc pas la première divergence. L’ordre atomique non trié du scatter, consommé par les sommes flottantes de voisinage, constitue un mécanisme cohérent avec ces observations.

Le [replay diagnostic](scatter-replay.mjs) enregistre l’ordre réel du baseline off à chaque pas, capture l’ordre natif on puis remplace **uniquement `sidx` avant `predict`**. Il contrôle les vrais comptes, préfixes et ensembles par cellule ; aucune position, vitesse ou sortie attendue n’est recopiée. Initialisation et 40 pas passent bit à bit pour PV, masque vivant, paramètres et compteurs. Le résultat compte 88 680 différences d’ordre natif, une occupation maximale de 9 sur tous ces pas et zéro dépassement de 64 ; Q final reste nul.

Ce vert prouve la parité sur ces fixtures à état, seeds, paramètres et ordre des voisins identiques. Il ne transforme pas le rouge natif en succès et **ne clôt pas le gate contractuel des trajectoires libres**. Le nouvel owner peut aussi suspendre le scheduling et modifier le moment du feedback `lamScale/curlScale/adaptiveIterations` ; le seed d’émission produit dépend du temps mural. Aucune égalité de cadence, de trajectoires au temps mural ou de FPS n’est déduite des pas exacts contrôlés.

## Application et lifecycle

Les quatre populations annoncées sont réellement présentes à l’activation. La recette vérifie injection en pause sans avance physique, copies possédées et indépendantes, pas unique, reprise, reset UI, resize, passage 2D→3D→2D et fermeture de l’ancienne instance. Le retour crée un nouvel owner sans matière activée ; il ne constitue pas un transfert conservatif d’encre entre modes.

Pour les deux cas GPU, l’instrumentation retarde la livraison d’une **vraie lecture déjà mappée**, pendant trois frames d’animation avec lecture active. Le pas synchrone refuse `MaterialBusyError` et le temps/ticks n’avancent pas avant admission. Un reset demandé pendant cette attente rend l’ancienne lecture `stale`, puis publie une nouvelle epoch propre, Q nul et ancien journal absent. Cela vérifie la frontière de publication et l’owner ; ce n’est pas une mesure de latence matérielle de `mapAsync`, ni une preuve de perte physique du device.

Les corrections de lecture sont cohérentes avec ces résultats : activation après anciennes lectures/poll puis census autoritaire, staging matière privé, reçu de flush à révision exécutée, invalidation immédiate au reset, ACK après validation complète et fermeture terminale. Le profil reste immuable pour toute l’instance, même après reset. Un abort après soumission annule la livraison de la lecture, sans rollback rétroactif d’une dose déjà envoyée.

Les captures `gpu-12000-pause-injection.png` et `cpu-3200-resized-data-only.png` du répertoire `output/playwright/passive-ink/` ont été examinées : elles montrent l’application et son eau existante, sans apparence d’encre M2. Elles complètent la recette de continuité du rendu ; elles ne prouvent ni absorption intérieure ni qualité optique du colorant.

## Mémoire et traçabilité

À CAP 12 000 et alignement 256 : **620 288 B résidents matière**, snapshot maximal **416 832 B**, soit **1 037 120 B** pour le module avec ce staging. L’oracle de transport ajoute **1 056 192 B** ; le pic conservateur module + snapshot + oracle est **2 093 312 B**, sous les plafonds matière 2 Mio résident / 4 Mio pic. La mémoire existante du solveur/renderer, les pipelines et le pilote ne sont pas inclus dans cette estimation.

Le replay est séparé : **350 884 B de buffers GPU diagnostiques** et **12 418 244 B de tableaux hôte** pour 41 états baseline, plus un état on courant et les transitoires de hash. Ces allocations de campagne ne sont pas des ressources produit ni une borne globale de mémoire. Les copies possédées des snapshots sont elles aussi comptées côté hôte séparément. Aucun OOM matériel ou p95 n’est revendiqué.

Les SHA présents dans le JSON GPU ont été comparés aux fichiers du workspace au moment de la revue, notamment :

| Fichier | SHA-256 |
| --- | --- |
| `src/fluidMaterialGpu.ts` | `17ca98b7b943ab60624725015191d5fae2dbe9ccf7070776441e06a2b1c2755d` |
| `src/simGpu.ts` | `1e6bcc584a7aab9959695701baf179fa76f58a33c567c3a9ebc7e31934ce8d91` |
| `src/main.ts` | `39d6c7b0ae5cfdbbf6dd696e46685ca87bbec6895e73bd26dd33a0c0495bff1b` |
| Contrat matière | `58b7b2e9132ee32f2ee93574a05e6e0348a158e950e0c24fb4bca590aecc4478` |
| `scatter-replay.mjs` | `d6bc73ad829dc65f9bc54b82cf65d01532f52c939c79572902b1f14d5e8e8dbc` |

L’avis favorable porte sur ces preuves bornées. Restent ouverts : trajectoires libres off/c=0, drainage naturel, autres GPU, performance, perte matérielle du device, rendu absorbant intérieur M2, diffusion M3, matière 3D M4 et optique 3D M5. Ni huile immiscible, ni rhéologie du sang, ni persistance dynamique d’encre ne sont qualifiées.
