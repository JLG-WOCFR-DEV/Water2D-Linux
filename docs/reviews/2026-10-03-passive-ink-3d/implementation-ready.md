# M4 — plan prêt pour implémentation

3 octobre 2026. Référence normative : [contrat M4](../../contracts/passive-ink-m4-2026-10-03.md). Préparation en lecture seule du runtime, sans tests/build/campagne ni modification du moteur. Sources de départ `01287d5`, acquis M1/M2/M3 et R31 non rejoués.

## Décisions fixées

PBF3D nominal avec anisotropie ; Flex/IPBF et D>0 refusés avant allocation. Matière optionnelle, pas de M5. Slot de 16 B, identité u32 complète ; type `MatSnapshot3D` distinct avec PV et vel vec4 séparés, types M1 inchangés. Identité persistante dans les vrais tris : gather **A→matière→B**, publication avec copies physiques ; compaction **scan→gather matière→compactB/VelB→publication matière**. La matière ne lit jamais les buffers de sélection de rendu.

Refuser maxPass<99 avant tous les effets lorsque matière active ; état antérieur partiellement trié exige reset, pas une activation opportuniste. Le diagnostic d'invariant GPU est terminal après soumission, sans rollback mécanique prétendu. Snapshot/API ne livrent aucun succès après cette faute ou fermeture.

Scratch marks privé de 4×CAP octets pour certification de bijection et destinations ; état de 64 B et staging de 64 B. Journal M1 adapté avec réduction finale stridée de tous les blocs, indispensable au-delà de 16 384 porteurs. Ledger à alignement 256 : 668 352 B à 12k, 1 927 360 B à CAP 36 096, 5 266 352 B à 100k ; snapshot de 48×CAP+32 832 B. Plafonds matière 8/16 Mio, distincts des budgets physiques/renderer.

`Sim3D.create` reçoit `materialGate?: GpuExclusive3D`, partagé avec main3d ou privé pour une instance isolée. Toute opération qui reçoit une lease explicite la vérifie sans reprendre le gate ; aucune déduction à partir du propriétaire courant. Reset invalide d'abord uniquement la génération des lectures par `invalidateMaterialReads()`, puis acquiert le gate et appelle `spawn(frac, lease)` pour publier physique et nouvelle epoch. Les lectures retenues rejettent l'ancienne génération à la livraison.

## Répartition et ordre

1. **Sol — module/types avant hooks.** Nouveau propriétaire GPU3D et snapshot3D ; réutiliser les types de profil/bilan sans changer la sémantique2D. Kernels init/inject/gather/certify/compact/publish/reduce/journal/census dédiés, pas de noyau physique édité. Layouts limités au device réellement demandé, huit storage au plus par stage ; scopes d'allocation/pipelines/bindings. Vérifier les paramètres96B et33 offsetsalignés, tous les octets du ledger et sa limite avant création.
2. **Sol — hooks Sim3D.** Admission avant accumulateur/N/write ; réservation directe conditionnelle, fermeture et génération. Initialisation sur alive réel, commandes, transport dans le même encoder, publication révision finale, coordonner polling et lectures physiques. Identifier et conserver l'état d'une exécution maxPass incomplète. Spawn/reset/init de scènes doivent tous soit respecter le owner, soit refuser avant leurs writes. Maintenir zéro passe/allocation matière par défaut.
3. **Sol + root — croissance à transaction unique.** Préparer physique, matière, tableaux hôte, groupes physiques et consommateurs. Copier l'ancienne CAP entière pour PV/vel/alive/matière. Conserver journal/ledger/IDs/epoch. Définir une préparation des bindings candidats retournant commit/dispose, puis un commit synchrone commun ; aucune publication CAP avant un rebind susceptible d'échouer. Le helper renderer prépare seulement les groupes particules/anisotropie/surface, sans écriture de corps par queue. Le chemin hors matière conserve son comportement acquis ; les améliorations partagées sont couvertes par les tests de rollback.
4. **Root — main3d/globals/orchestration.** API de développement `__ink3D` sous gpuGate AQ25-7b ; aucune UI générale ni optique. Transmettre la lease existante, sans réentrance. Flush journal avant un batch admissible, pas après ses premières mutations. Capture/resize/changement de renderer/capacité exclus des snapshots ; reset invalide l'ancien handle avant attente ; device/teardown ferment le propriétaire. Une API promettant un compte physique livré attend le compte identifié, pas seulement la fin de submit.
5. **Astra — revue source avant gel.** Vérifier les points de gather/publication, la réduction au-delà de 256 blocs, la réutilisation de marks, les indices de paramètres/compteurs, les canaux PV/vel, les owners et les chemins de rollback. Tout ajout de ressource modifie le ledger avant gel. Les réserves bloquantes sont corrigées dans l'implémentation, sans les masquer dans le protocole.
6. **Root/oracle — preuves indépendantes.** Nouveaux oracle/harness, sans import des fonctions de mapping matière pour fabriquer les attendus. Puis logiciel complet Portly, gel des hashes, campagne GPU séquentielle, recette applicative, lecture des images et revue finale. Aucune exécution par l'agent contrat.

## Oracles et tests à préparer avant campagne

- Tests purs de layout/plafonds 8–16 Mio, capacité effective 36 096 et IDs u32. Débordements IDs/révisions/journal, commandes invalides/limite 32, D non nul/Flex/IPBF/maxPass refusés avant effets.
- Oracle sphérique xyz en f64, notamment même x/y et z distinct ; c(id) bit exact sans source, bilan relatif 1e-5 et injection absolue 2e-6 selon le contrat. Les trois composantes entrent dans le poids.
- Capturer le vrai sidx avant B et aliveDst avant compactB ; conserver vecteurs bruts et hashes. Comparer à la composition hôte des permutations, puis à un appariement indépendant par tuple physique sans sidx/matière. Déclarer toute ambiguïté de tuple. Rouges séparés : gather omis/tardif, inversion, mauvaise compaction, réduction tronquée et N hôte périmé.
- Transactions sur faux device/scopes : allocation de buffer, pipeline, groupe physique, groupe consommateur, copie, signal avant/après, fermeture pendant map. Vérifier les destructeurs et l'ancien owner utilisable. Tester 32 768/32 769 vivants, pas seulement la capacité.
- Journal à 600 puis 1 024/1 025 événements, lecture échouée/annulée non acquittée, retry exactement une fois. Placer une contribution dans le dernier bloc à capacité étendue pour éviter un vert par zéros. L'ancien final WG256 ne lit que les 256 premiers blocs WG64 ; le rouge omet les offsets t+256 et suivants, pas une hypothétique limite à 48 blocs.

## Campagnes et critères de sortie

Logiciel et GPU ne tournent jamais ensemble sur cette machine. Root commence par `portly status`, réutilise le serveur sain, lance chaque job borné via `portly temp`/`portly wait` et conserve les vrais codes de sortie. Les anciens lots M1/M3/R31 ne sont pas rejoués.

Campagne GPU PBF avec anisotropie : 600 vivants puis 12k vivants, 600 sous-pas chacun, injection/émissions/culls réels ; croissance 12k→36 096 avec Q>0 et vérification des copies/bindings, puis vrais porteurs franchissant 32 768. Si les porteurs sont créés par reset dans un scénario séparé, annoncer clairement les deux preuves : préservation à la croissance et scan à population étendue. Ne pas prétendre un franchissement conservatif dans la même epoch s'il n'a pas été exécuté. Préférer l'émission réelle jusqu'au seuil lorsque possible, sans changer les kernels ou les nombres attendus.

Recette applicative nominale : activation explicite, injection en pause sans physique, reprise avec émission, snapshot cohérent, croissance et resize/capture, un changement de renderer supporté avec Sim identique ; le changement 2D/3D recrée une epoch et rejette l'ancien handle. Les captures montrent encore l'eau puisque M5 est absent ; l'acceptation matière provient des attributs. Les matrices SSFR/hybride/Flex/IPBF/DFSPH non exécutées restent ouvertes.

Sortie : plafonds respectés, aucune perte d'ID/c, journal exhaustif, refus attendus avant mutations, fautes terminales sans ancien succès, vérifications logiciel/matériel/application/revue séparées. Pas de qualification FPS/p95/OOM/autre GPU. Avis de préparation : **prêt pour implémentation sous ce contrat**, avec revue obligatoire de la transaction de croissance commune avant gel logiciel.

## Amendement après la sonde OFF pleine capacité

Le §10 du contrat fait autorité sur une exception ciblée à l'interdiction de modifier les noyaux physiques. La sonde `tmp_919f1145` (code 1), sans owner matière, observe la perte du dernier alive sur deux graines sur trois à CAP=N=12 000. Les 32 lanes du dernier workgroup au-delà de la capacité réelle étaient admises par CAPC=100 000. Aucun nouveau solveur n'est impliqué.

Sol ne change que les gardes d'indice de `kCompactB`, `kCompactVelB` et `kRenderPack`, avec minimum CAPC/longueurs réelles des tableaux particules indexés. Les branches valides, dispatch, populations, formules et tolérances restent identiques. Root conserve le rouge et ses 15 fichiers bruts, puis exécute le vert OFF des trois graines, les sondes ciblées des trois opérateurs et les gates M4 restants sous le nouveau hash.

Le runtime 600 sous-pas à population 600 déjà réussi reste attribué au fichier physique historique SHA-256 `eb10809065ca523ca8ef67618db4e90cf4ab28c60cf56fe311b04ed4660e2843`. Son rapport global avait ensuite échoué sur l'adapter consommé. Le complément sous le nouveau hash vérifie les opérateurs dans le domaine de cette population ; ne pas relancer aveuglément le lot ni attribuer ses 600 pas au kernel corrigé. La population 12 000 et la croissance doivent, elles, être qualifiées sur la correction. Aucun avis de livraison avant cette suite et l'application.
