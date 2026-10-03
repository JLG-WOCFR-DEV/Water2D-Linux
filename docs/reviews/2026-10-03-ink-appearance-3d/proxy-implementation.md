# M5-P — acquisition des proxies réels

3 octobre 2026, après checkpoint A/champ `9df71673d664f4cb6ef1a3bf2b1604c5aa9e7f8c`. Cette note remplace l'inventaire préparatoire de ce fichier. Sources et 25 tests logiciels dédiés préparés pour validation centralisée par le parent ; aucun runtime, build, test ou GPU exécuté par l'agent d'implémentation. Les preuves A/champ restent historiques et séparées. Le contrat est `proxy-contract.md`.

## Frontière et provenance

L'option de `Render3D.frame(count,time,env,maxPass,request)` réalise l'acquisition dans le même encoder que les passes historiques front/back, après les vrais uploads Sph64/ENV128/R128 et avant depth/backDepth. Elle conserve le programme producteur, les équations, les valeurs, les arguments de draw et l'ordre historique. Le compute concatène le programme `ellipsoidProgram` entier inchangé et les snippets extraits par ancres uniques. Il ne lit aucune concentration.

Le témoin privé `_rebuildSphBg` retient le groupe réellement publié et les sept entrées effectivement passées à sa création. Les inputs dérivent de ce témoin : R, Sph, parts, gdata, renderIndices, ENV, waveState, avec leurs plages. Une discordance avec les propriétés actuelles est refusée. Le profil initial exige des plages entières avec offset0. Le bindgroup compute ne prétend donc pas observer plus de données que le raster historique.

Les trois choix réels sont conservés : kind0 draw direct avec ses quatre arguments, kind1 indirect particules, kind2 indirect surface. Le mode sélection dépend historiquement de count/override/buffers et du seuil32000 ; le compte effectif indirect est lu au GPU dans le buffer réellement soumis. Aucun N hôte ne devient un compte de candidats GPU. Le buffer d'index attaché peut être le dummy hors sélection.

Les copies hôte immutables Sph/ENV/R contiennent les f32 réellement uploadés. Elles ne sont ni des lectures GPU ni des miroirs GPU. ENV absent conserve sa dernière publication connue ; un upload OFF invalide la shadow sans copie. Si `env=null` ne correspond plus à env0 connu ni à la shadow exacte, l'acquisition refuse `source-unavailable` avant effets. Elle ne force aucun paramètre ou upload.

## APIs effectives et préparation

`InkRenderSource3D.isCurrent(requireDerivatives?)` vérifie le propriétaire M4 exact, fermeture/faute/session, les huit champs d'identité, les buffers canoniques et, lorsque demandé, la vraie publication anisotropique et les références sélectionnées. Il reste utilisable après fin du borrow et retourne false après invalidation. `isBorrowed()` indique le borrow synchrone en cours.

`HeightfieldSurface3D.withPublication` expose une publication immutable avec owner, revision, buffer, résolution, domaine, niveau, `isCurrent()` et `isBorrowed()`. Les changements effectifs de waterLevel/domain, reset, submit de pas et fermeture invalident cette identité indépendamment du compteur stepCount. Les valeurs/arithmetic historiques sont conservées. Le guide n'est pas couvert par Sim.geometryRevision.

Parcours interne sous la même lease AQ25 :

1. Créer l'owner opt-in avec `InkProxyGpu3D.create(device,gate,lease,capacity,budgetFn,signal?)`.
2. Emprunter la source Sim ; dans ce callback, appeler `renderer.withInkProxyInputs(count,gate,lease,source,inputs=>inputs)`. Terminer les callbacks source/renderer/guide.
3. Appeler `await owner.prepare(inputs,signal?)` hors callbacks, en gardant la lease. Les bindgroups sont créés sous scopes puis leurs provenances revalidées avant adoption. Un échec conserve les anciens groupes. Seuls les changements de ressources/plages/draw exigent cette préparation ; les nouvelles révisions de contenu avec mêmes ressources réutilisent les groupes.
4. Dans un nouveau borrow source courant, appeler `renderer.frame(...,{gate,lease,source,preflight:i=>owner.preflight(i),encode:(encoder,packet)=>owner.encode(encoder,packet)})`. Les deux callbacks sont synchrones. La préflight est pure ; encode ne crée aucun bindgroup ni ressource et ne soumet pas séparément.
5. Les lectures explicites sont `readDiagnostics(lease,signal?)` et `readDescriptors(lease,signal?)`. `withDescriptors(lease,use)` permet uniquement un emprunt diagnostique synchrone du paquet, notamment des copies ajoutées au même encoder après encode par le harnais. Un paquet pending emprunté n'est pas une validation.

Frame et acquisition préparatoire exigent un borrow source réellement actif, afin que les mutations Sim sous la même lease soient refusées avant effets. Prepare exige l'inverse et refuse aussi tout borrow renderer/guide encore actif. Le gate est revérifié après chaque callback et avant submit. Les tokens packés, dimensions, source, guide, caméra f32 et budgets prévisibles sont admis avant la première mutation de frame.

## Paquet, ressources et livraisons

Le paquet comporte header256 puis80*CAP : centre/sc, G brut symétrique, voisinage/isolation, extents historiques, code/poids/flags/sourceSlot/instanceIndex. Header et catégories suivent exactement le contrat. Les extents sont observés ; ils ne certifient pas une bbox. L'inverse historique au seuil/fallback est signalé sans retirer le candidat. Le compute n'a ni index spatial, ni union, ni optique.

Trois ressources privées : paquet `256+80*C`, uniforme contrôle `U=alignUp(64,minUniformBufferOffsetAlignment)`, stage diagnostic64. Résident `80*C+320+U` : 960576B à12000, 2888256B à36096, 8000576B à100000 avec U256. Stage exhaustif temporaire `256+80*C`, réservé avant même la copie diagnostique du travail de lecture demandé. Les320B de paramètres hôte sont comptés séparément des ressources GPU.

`budgetFn` retourne les quatre champs `InkFieldBudget3D` : matière résidente/simultanée et autres ressources M5 résidentes/simultanées. Il exclut cet owner actif, que le module ajoute, et inclut tous autres owners/stages/captures/retirés réellement vivants. Préflight M4 8/16Mio et commun M4+M5 32/64Mio ; aucun budget renderer historique ne remplace ce ledger. Les copies source/bridge du harnais sont des ressources privées supplémentaires à déclarer dans ce contexte. Aucun usage COPY_SRC n'est ajouté aux uniforms ou indirects historiques.

Les pipelines et groupes sont candidats sous scopes. Les lectures sont exclusives pendant toute leur durée, stages compris ; une lease partagée n'autorise pas deux maps ou un encode réentrant. Reset/invalidation de source, rebind, options, guide, nouvelle frame et fermeture rendent le packet non courant et interdisent la livraison tardive. Device.lost ferme l'owner ; ses ressources restent comptées jusqu'au nettoyage de la map retenue. Les fautes GPU sont persistantes même après diagnostic zéro ultérieur. `invalidateSource()` invalide synchroniquement les livraisons sans détruire prématurément les stages ; `destroy()` ferme puis libère après leurs nettoyages.

Le getter `status` décrit la dernière extraction/validation mémorisée ; il ne remplace jamais `packet.isCurrent()` ou les gardes de livraison. Un résultat `complete` signifie acquisition validée, avec `geometryCertified:false` pour les descripteurs, et ne qualifie pas leur support, raster, union G ou optique O.

## Validation à venir et limites

Les25 tests ciblés couvrent la provenance des trois draws, les bindings réellement publiés, source/guide/renderer stale, refus avant writes, tokens/dimensions, callback/gate réentrant, budgets/scopes, caches de groupes, staging exclusif, fautes persistantes et fermeture pendant map. Les mocks ne calculent aucun noyau ou résultat géométrique ; ils vérifient seulement les comportements de lifecycle et ownership.

Commandes utiles pour le parent, uniquement via Portly et séquentiellement : `npm run lint`, `npm run build`, `npm test -- tests/inkProxy3d.test.ts`, puis suite logicielle prévue. Le parent gèle également le manifeste et les nouveaux fichiers du harnais avant ces jobs ; aucun résultat n'est anticipé ici.

Le nouvel oracle/harnais indépendant devra qualifier le programme effectivement compilé, les draws, descripteurs, front/back exacts et témoins support h28 prédéclarés sur sources f32 archivées. Un témoin réel manquant reste rouge et interdit G/O complet ; il ne justifie ni élargissement du noyau, ni fallback c(owner), ni réduction du proxy. Aucun rendu d'encre, consommation fragment, certificat continu, nouvel index ou gain de performance n'est livré par cette étape.
