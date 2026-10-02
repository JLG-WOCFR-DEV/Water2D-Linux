# M3 — protocole indépendant, figé avant exécution

**État au terme du 2 octobre :** ce protocole préparatoire a ensuite été exécuté dans les périmètres consignés au [bilan final](README.md) : oracle, CPU, Apple Metal, supplément et application. Les formulations « préparé / non exécuté » ci-dessous décrivent les gels successifs antérieurs et sont conservées comme historique, pas comme statut actuel. Les tolérances et définitions originales restent inchangées. Les limites non qualifiées, notamment la frame UI multi-ticks avec tous les contrôleurs simultanés, sont explicites dans la [revue finale](final-review.md).

2 octobre 2026. Références sous [contrat M3](../../contracts/ink-diffusion-m3-2026-10-02.md), §8. Les fichiers sont préparés sans runtime. Root seul lance les jobs Portly, CPU puis GPU séquentiels ; un résultat d'oracle seul n'est ni une qualification produit ni une preuve matérielle. Aucun ancien lot M1/M2/R31 n'est rejoué ou amendé.

## Autorités et unités

`oracle.mjs` ne dépend d'aucun module produit : nombres binary64, graphe exhaustif `i<j`, intersections disque par distance au segment, AABB par intervalles fermés, extrémités orientées par ID croissant. Poids `(1-r²/h²)³`, nul pour r≥h et segment opaque avec epsilon1e−4 u. Les paires contribuent des flux opposés depuis un vecteur ancien séparé. Pas de cellules/hash ni de seuil optique B. Les données brutes `{id,x,y,c,alive}` sont seules entrées ; les slots morts sont ignorés, même empoisonnés.

S11/h26 en unités monde u, D en u²/s et dt en secondes simulées. La formule rationnelle du contrat fait autorité pour M2repos ; le réseau centré indépendant publie son moment, son tenseur et l'écart. Publier D demandé, beta f64, beta f32 effective, betaAdmission et dt effectif. L'oracle peut recevoir explicitement le coefficient effectif utilisé par le produit ; cette comparaison ne remplace pas la vérification séparée de sa conversion. Sigma [.04,.02,.01] u⁻¹ est une donnée optique, indépendante de D. Le rendu ne réinjecte aucun champ dans les concentrations.

## Tolérances avant campagne

| Mesure | Seuil contractuel |
| --- | --- |
| D0 | c(id) bits exacts ; aucun owner/allocation/pipeline/passe/readback M3 |
| Bornes mesurées | [−2e−6,1+2e−6], sans correction ; canonique réellement valide M1 [0,1] |
| Bilan600 sous-pas | abs(Qlive−Qbudget)≤1e−5 max(1,Qbudget_abs), audit f64 |
| Paire/chaîne | erreur absolue≤2e−6 un sous-cycle ; ≤2e−5 après600 sous-pas |
| CPU/GPU graphe figé | erreur absolue c≤2e−5 |
| Variance fixe fermée | hausse par sous-cycle≤2e−6 max(1,Vinitial), V=Σ(c−moyenne)² ; baisse non triviale exigée |
| Tenseur de repos f64 | diagonales1 et croisé0 à1e−12 |
| Moment radial | incrément4Dt, erreur relative≤1%, fenêtre intérieure certifiée |

Une valeur c dans la tolérance de mesure mais hors domaine canonique n'autorise pas un snapshot réussi invalide. Le clamp, une renormalisation de Q et une réduction silencieuse D/dt sont des rouges, pas des réparations. Les seuils optiques M2 restent ceux du contrat M2 : T1e−4 constant/1e−3 interpolé. Les PNG/exposition ne sont pas l'oracle numérique.

## Graphes isolés

- Paire à15 u et chaîne x=0,15,30 u : Euler discret analytique. Contraste paire multiplié par1−2aδt ; chaîne modes1−aδt et1−3aδt. Un pas et600 sous-pas sur le même graphe. Cas oscillant admissible : aucune monotonie individuelle requise.
- Uniformes c0/.375/1, graphe vide, porteurs isolés, support exactement26, D0 et dt0. Le dt0 ne consomme aucune commande ni révision/horloge ; dt négatif/non fini est un refus.
- Dense128 irrégulier, ordre permuté, >64 voisins réellement comptés. Oracle f64 par paires et Q indépendant ; rouges dirigés40/64, normalisation par ligne, mise à jour en place. Un opérateur tronqué symétrique peut conserver Q : l'écart d'opérateur est alors obligatoire.
- Clique3200 puis12000, tous vivants, même point et c non uniforme : μ+(c−μ)(1−N betaδt)^(K×pas). D=.1, quelques pas isolés seulement, taux(N−1)beta et Kréel attendus publiés. Le GPU réellement plein effectue jusqu'à144M évaluations de candidats par passe à12k ; ne pas exécuter600 pas denses pour remplacer le runtime espacé.
- Cloison AABB épaisseur.02 u, passage extérieur, coin fermé et disque tangent, bande epsilon intérieure/extérieure, ID et ordre permutés. Rouge masque omis ; aucun échange bloqué et échange non trivial sur passage visible. Géométrie mobile GPU supplémentaire : obstacle courant autoritaire avec copie hôte volontairement périmée.
- Coordonnées finies1e12/−1e12, porteurs coïncidents et morts empoisonnés. Cas de collision hash dédupliquée à fixer avec le hash déclaré de Sol : résultat comparé au graphe brut exhaustif, jamais au même index.
- Tache sur43×43 réseau carré centré, huit sous-cycles au plus : distance initiale231 u>8h208 u ; demi-échelle115.5 u>8×13=104 u. Vérifier Kréel1 sinon réduire la fenêtre avant exécution, jamais affirmer une frontière intérieure non prouvée. S11/h26 puis S5.5/h13, D20 constant et moment recalculé/4. Ce gate ne prouve ni invariance produit h26 ni convergence continue d'un nuage déformé.

## Admission et faults

CAP réelle12000 et majorant(CAP−1), marge admission.89, seuil opérateur.9 ; publier Kcap/Kréel, maxRate, versions et nombre réel de dispatches non nuls. D20 doit être admissible à1/60,1/120,1/240. Frontières64/65 indépendantes des positions, conversion f32 normale, valeurs D/dt invalides, capacité/solides>32 et corps non représenté. dt0 Kcap=Kréel0 ; D0 chemin historique sans coûts M3.

Un refus ordinaire est durable et précède tous les effets du batch, y compris commandes acceptées en attente, IDs, journal, tick/replay/RNG, tap.acc/N, splash/brassage/piston, temps, positions et write/submit GPU. Comparer signatures brutes avant/après, pas seulement Q. Aucun tick d'un batch de plusieurs ticks ne part si un sous-pas est inadmissible. Reconfiguration explicite restaure l'état ; une frame suivante ne masque pas le refus.

Sources GPU NaN/Inf, doublon ID/canonique invalide, chaîne hash cyclique, indirect/Kmajorant fautif et device détruit sont des sondes fault-injection isolées. Elles doivent obtenir un état terminal persistant, aucun candidat partiellement publié et aucun snapshot/capture livré en succès. Ne pas exiger rollback mécanique : la physique déjà soumise reste déclarée comme telle. Recréation/reset change epoch, invalide anciens handles et ne réutilise pas un poll ancien vert. Instrumentation brute réservée à la sonde : jamais écrire A/B/I/T optiques ni un résultat d'oracle dans le produit.

## Vrais runtimes et application

CPU3200 puisCPU12000, GPU3200 puisGPU12000 : vrais Sim, CAP12000, N vivant autoritaire au démarrage.600 sous-pas1/120 s, nuages réellement espacés, snapshots privés périodiques (début et tous50 pas), Qbudget audit f64 et minima/maxima c. Chaque checkpoint porte epoch/révision/configuration, IDs, état physique et matière signés, diagnostics rates/K, ledger et octets. Les trajectoires libres CPU/GPU ne sont pas comparées.

Injection réelle avant diffusion, naissances via émetteur0 puis1, cull physique latéral réel après diffusion et mapping par ID : la naissance ne diffuse qu'au sous-pas suivant, la mort retire sa concentration finale. Aucun faux journal de diffusion comme injection/retrait. La CAP pleine n'est jamais remplacée par128, ni par une sélection de rendu. La variance et4Dt ne sont pas exigés sur ces graphes advectés/ouverts.

Root possède le harnais application : pause/flush sans diffusion ; renduoff/diffusionon ; reconfiguration D0↔20 préservant IDs/c/Q ; resize physique puis reconstruction, zoom/DPR sans modificationD/h ; reset/map/abort/capture après défaut, mode2D→3D→2D et destruction réelle avec handle encore observable. Une navigation qui détruit le contexte n'est pas une observation AbortError. Captures natives/M2c/Tcam/Tsource au même snapshot, lumière classique az270/el0 sans lampe/corps ; repos/brassage/émission. Comparaison D0/D>0 à positions comparables ou graphe figé, et preuve numérique des c étalées : une image floue seule ne qualifie pas la diffusion.

## Ledger et artefacts

GPU M3 supplémentaire326000 B ; M1+M3 à alignement256=946288 B ; snapshot maximal compris1363120 B. Vérifier les tailles réellement allouées, l'alignement du device et aucun stockageO(C²). CPU tableaux privés et snapshots hôte séparés. D0 résident/passes M3 nuls après destruction réelle des owners retirés. Admission globale16/32Mio inclut M1/M3/M2 courant, retirés, candidat, staging/capture et snapshots ; activation avant/aprèsM2, candidat budget refusé et abort sous capture.

Le launcher archive les anciens rapports numérotés et signe src, contrats et harnais avant/après. Un résumé JSON contient tableaux de cas, rouges avec cause, extrêmes/erreurs et premiers IDs fautifs, ledger, paramètres, device et sources inchangées ; les snapshots complets restent fichiers privés dédiés si root les sauve. Pas de megabuffer JSON. Un gate non réalisé reste explicitement manquant : aucun `ok` général ne le déduit d'une référence analytique ou d'un helper CPU. Les verdicts logiciel, matériel et visuel sont distincts ; pas de FPS/p95/OOM/autre GPU/3D annoncé.

## État des fichiers préparés

`oracle.mjs`, `oracle-cases.mjs`, `browser-probe.mjs`, `probe.mjs` et `probe.html` sont des sources engagées **non exécutées**. Les hooks Sim annoncés par Sol (`configureInkDiffusion`, `preflightMaterialBatch(steps,dtPerStep)`, `inkDiffusionState`, `refreshInkDiffusionDiagnostics`) ne sont pas encore réalisés au gel documentaire : `runRuntime` les vérifie et échoue explicitement s'ils sont absents. Ce brouillon n'est pas un runtime600 branché ou vert.

Le launcher exige `--phase=software|cpu|gpu`; sa portée navigateur par défaut est `--scope=full`. `--scope=isolated` sélectionne explicitement les opérateurs et cliques sans les600 pas, et garde `coverage.productRuntime600=false`, `qualification=false`. Même une sortie `ok=true` n'est que le succès des contrôles sélectionnés : les gates application, admission atomique de frame, budgets sous M2 réel, solide mobile autoritaire, capture/resize/device/modes et lecture visuelle restent à compléter par root avant toute qualification. La phase software exécute seulement l'oracle indépendant et ses rouges. Les résultats sont archivés dans ce nouveau dossier, jamais dans les dossiers M1/M2 historiques.

### Complément de préparation après reprise M3 réelle

Le même harnais contient maintenant le chemin proposé600 sous-pas pour les deux vrais Sim, avec gate explicite de présence des hooks encore en réalisation. Avant D20, quatre pas D0 vérifient c(id) bits et coût M3 nul ; D20 est configuré sans changer les carriers. L'audit GPU copie la matière **après diffusion et avant compactA**, plus PV/alive/destination/contributions/publication : retrait f64 sur les morts, naissances réelles et mapping quatre mots exact. L'audit CPU observe naissance/retrait sur l'owner réel et somme leurs c finales indépendamment du ledger. Les culls32 porteurs sont strictement PV-only aux étapes1/301 ; robinet réel avec émetteur0 puis1, snapshots tous50 pas et signatures brutes. Aucune qualification ni exécution n'en découle.

Le complément numérique prépare aussi : configuration préaborted, commande pending intacte après dt0/négatif/NaN/Inf avec compteur write/submit GPU nul, D20→0→20 exact et libération réelle ; GPU3200 seulement, snapshot maintenu **après son mapAsync réel** puis reset et destruction de l'owner, libéré après trois rAF. Le rapport nomme la vraie erreur (`stale`/`aborted`/AbortError) sans inventer une observation de capture UI. Fautes isolées GPU préparées : PVNaN, Kmajorant uniform corrompu, lien privé cyclique ; canonique inchangé, diagnostic terminal persistant et nouvelles opérations refusées. Ces fault-injections ne touchent aucun oracle optique ni solveur physique.

Gates restant spécifiquement à l'app/root : atomicité avant tous les effets de frame/batch multi-ticks et RNG/contrôleurs ; refus durable K64/65 et géométrie via vrais contrôles ; solides mobiles GPU courants contre copie hôte stale ; budget16/32Mio avec M2 courant/retired/capture/candidat ; renduoff/diffusionon, resize/zoom/DPR ; native M2 au repos/brassage/émission, captures après faute, actual mode/device destruction avec anciennes lectures observables. Le moment deux résolutions demeure une mire indépendante, le produit reste h26. API non présente, fault rouge manqué ou gate runtime manquant provoque un échec du scope full ; le scope isolated reste explicitement borné. Tous ces fichiers sont **non exécutés**.

### Gate4Dt produit nominal

La mire nominale `rest-s11-h26`43×43 est aussi une entrée raw des deux opérateurs **produit CPU/GPU**, huit sous-pas1/120, Kréel1 exigé à chaque contexte. Le vecteur sauvegardé et le rapport publient le moment radial avant/après,4D×dtEffectif×8 et l'erreur relative≤1%, plus distance231 u et influence maximale8h208 u. Le harnais refuse une fenêtre invalidée par Kréel différent : aucune comparaison de moment dans une boîte saturée. La mire S5.5/h13 reste seulement la famille indépendante f64 `oracleReport`, explicitement distincte du produit h26 ; aucune configuration h13 produit n'est annoncée. Les tolérances/oracles figés n'ont pas été changés. Preuve préparée, **non exécutée**.

### Archives f32 et comparaisons directes

Les graphes figés sauvegardent leurs vecteurs c f32 dans `output/playwright/ink-diffusion/<run>-<phase>-<case>.f32`, au plus48000 B par vecteur. SHA256 et nombre de c accompagnent chaque fichier. La phase GPU relit le rapport CPU vert de mêmes hashes source et compare directement tous les c des mêmes mires à2e−5, en vérifiant leurs signatures ; aucun JSON de megabuffers. Ce gate inclut la tache nominale et les cliques3200/12000, mais ne compare aucune trajectoire libre. Le runtime GPU effectue le **poll réel** et attend `pollPromise` à chaque checkpoint, notamment après cull1/301, pour actualiser le N hôte et permettre les naissances suivantes ; il n'écrit jamais N pour simuler une population. Les seules écritures physiques de fixture restent les32 PV latéraux déclarés.
