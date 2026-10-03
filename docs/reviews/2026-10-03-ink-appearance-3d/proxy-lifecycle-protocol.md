# M5-P — fautes et lifecycle GPU complémentaires

Exécution acquise : `tmp_145e9707`, code0, **16/16** sur Apple Metal, Chromium153.0.8010.12, descriptor10 storage.44bruts/37870000B,106métadonnées et trois chaînes WGSL observées ; sources figées, zéro erreur GPU/page. Dix maps natives960256B réellement résolues puis retenues, aucun accès mapped après invalidation et cleanup strict ; trois fautes contrôlées persistent malgré l'ancien zéro, deux refus budget avant effets et refus scope nettoyé. [Avis borné](proxy-selection-lifecycle-review.md), [rapport](proxy-gpu-result.json), intégrité3scopes `tmp_4602ae99`, code0. Support/raster/G/O/application ne sont pas qualifiés. Les sources préparatoires de ce protocole restent exactes en histories1/2.

Préparation du3octobre2026, après nominal réel `tmp_dbc260d3` (quatre cas600/12000 SSFR/hybride) et logiciel `tmp_35daa90a` (1179tests/155fichiers). Ces résultats restent historiques ; ce nouveau harnais ne les rejoue pas. Aucun runtime exécuté par son auteur. Référence normative : `proxy-contract.md` acquis ; revue source favorable ne constitue pas une qualification de ces scénarios.

## Fichiers et branchement

Nouveaux fichiers seuls : `browser-proxy-lifecycle.mjs` et ce protocole. Le module importe `proxyHarness` et `withFreshProxyDevice` exportés du harnais commun. Il n'a aucune copie des fixtures Sim/renderer, noyaux physiques, producteurs, paramètres attendus ou algorithme géométrique. Il importe le vrai `InkProxyGpu3D` et le vrai helper scopes.

`proxyLifecycleCases()` retourne16cas `{name,run(device)}`. Après le succès selection `tmp_4897e273`, root a branché ce scope distinct dans le dispatcher commun ; ses sources antérieures restent exactes dans `browser-proxy-probe.mjs.history-4` et ce protocole en `proxy-lifecycle-protocol.md.history-1`. `runProxyLifecycle()` est également disponible : il utilise un adapter/device frais par cas via le helper commun. Parent seul lance le runner sous Portly, après gel source/harnais/revue, CPU puis GPU séquentiels. Aucune campagne M4/champ/nominale supplémentaire incluse.

Commande exécutée par root sous Portly `tmp_145e9707` : `node docs/reviews/2026-10-03-ink-appearance-3d/proxy-probe.mjs --phase=gpu --scope=faults-lifecycle http://127.0.0.1:4186`. Les seize cas sont appelés un à un par l'enveloppe device commune, sans replay nominal/selection ; `completedPopulations=[]`. Le rapport laisse acquisition géométrique, fragments/raster, support/G/O/application à false ; seuls scopes/maps/fautes effectivement passés sont qualifiés.

Chaque contexte est un vrai Sim3D PBF anisotropique D0, 600vivants, CAP12000, avec vraie matière M4 et vrai Render3D. Le helper commun prépare trois sous-pas physiques pour disposer de dérivés réellement publiés ; cela initialise la fixture et ne constitue ni une nouvelle preuve600pas ni un benchmark. Le guide réel est activé pour le cas guide uniquement. Les mêmes uniforms/bindings/draw et le même programme producteur/extracteur sont utilisés ; aucun changement d'usages historiques.

## Cas fixés avant exécution

- `proxy-scope-allocation` : substitution diagnostique de `usage=0` uniquement pour le buffer paquet du candidat. La vraie erreur WebGPU de validation doit être capturée dans ses scopes. Trois buffers candidat doivent être détruits, source M4 conservée, aucun write/submit. Ce n'est ni une OOM ni une panne GPU naturelle.
- `proxy-budget-resident` : vrai buffer privé filler résident sous scopes, compté dans le ledger commun, laisse4B de moins que l'espace requis pour le candidat. Création doit refuser budget sans créer aucun buffer owner ni write/submit.
- `proxy-budget-full-stage` : acquisition initiale réelle puis vrai filler MAP_READ privé sous scopes, compté en staging. Il laisse4B de moins que la réserve du paquet exhaustif. `readDescriptors` doit refuser avant même sa copie diagnostique, sans création/write/submit.
- Trois fautes GPU contrôlées, distinctes de défauts naturels : canonical `alive[0]=2` (bit1024), vertexCount du vrai indirect=7 (bit4096), faultword du vrai state M4=1 (bit2048). Intentions archivées avant queue.writeBuffer. Les sources brutes et paquet de la même frame sont archivés avant diagnostic/assertions. Diagnostic doit être faulted avec le bit attendu.
- Dans chacun de ces trois cas : après première faute diagnostiquée, effacement contrôlé du seul mot global de faute du paquet via une référence diagnostique empruntée avant le latch. Cela simule un ancien zéro ; aucune géométrie ou c attendue n'est injectée. Le nouveau brut doit contenir0 tandis que le statut/faultFlags hôte reste faulted. Toute livraison complète et toute nouvelle admission doivent refuser faulted.
- Dix maps retenues : invalidation owner ; vrai reset source ; un sous-pas physique publié ; rebind renderer avec mêmes particules ; changement réel de waterLevel du guide ; fermeture M4 ; fermeture renderer ; fermeture owner ; AbortController ; `device.destroy` volontaire puis attente effective `device.lost`. Chaque action dispose d'un device frais et d'une acquisition indépendante.

Les sept premières invalidations attendent stale ; owner-close/abort/device-destroy attendent aborted (ou AbortError du gate). Aucun succès ancien n'est recevable. La fermeture renderer est exécutée une seule fois dans le harnais afin d'éviter une deuxième libération d'asset lors du cleanup ; cela ne prétend pas qualifier son API destroy répétée.

## Maps réelles et preuves

Le wrapper intercepte uniquement la création du stage exhaustif du vrai owner, puis appelle son vrai `GPUBuffer.mapAsync`. Il attend sa résolution native, copie et archive ses bytes pendant que le buffer est réellement mapped, puis retient uniquement la livraison de cette promesse. Ce n'est pas un délai avant soumission ni une map simulée.

Après réception du témoin `mapState=mapped` et archive, le harnais écrit l'intention d'invalidation, réalise l'action, archive l'état après mutation, puis libère la livraison retenue. Les appels à `getMappedRange` sont comptés : seul le wrapper a lu les bytes avant invalidation, le produit ne doit effectuer aucun accès supplémentaire après stale/abort/fermeture. Les stages doivent être détruits et la réserve de staging propriétaire revenir exactement au résident. Dans le cas invalidate-owner, une seconde lecture et une vraie frame sous la même lease doivent également refuser busy avant toute allocation/write/submit tant que la première map est retenue.

Le reset réel utilise la lease détenue par ce contexte après map complète. Il déclenche l'invalidation synchrone du vrai Sim et sa publication de nouvelle epoch ; aucune intégration reset de l'application n'est revendiquée. La source autoritaire `isCurrent` du paquet doit rejeter l'ancien résultat même sans prochain encode M5.

Pour owner-close/device-destroy, fermeture immédiate pendant map retenue doit encore déclarer ses ressources résidentes ; elles doivent être libérées à la fin du nettoyage. Le cas perte device exige `lost.reason=destroyed`, et reste une destruction volontaire observée, sans prétention de panne matérielle ni rollback physique. Les messages attendus sont archivés séparément des erreurs GPU/page inattendues. Aucune uncapturederror attendue, y compris pour la validation de candidat placée sous scopes.

## Ledger et archivage

Le helper commun réserve et détruit les copies privées source/packet/bridge utilisées dans le même encoder. Le budgetFn ajoute leurs vrais résidents/stages via ses quatre champs, sans double compter M4 et owner. Les fillers sont de vrais GPUBuffer alloués sous scopes : résident inférieur au plafond courant32Mio ou staging inférieur au plafond simultané64Mio avant le travail refusé. Il n'y a pas de faux compteur de mémoire externe. Les limites réelles du device sont vérifiées avant allocation.

Archives avant assertions : matériel/limites et SHA des vrais WGSL compilés (helper commun), intentions, données source/paquet de la même frame, paramètres hôte réellement uploadés en brut320B Sph64/ENV128/R128 (préserve notamment -0, provenance hôte explicite, pas lecture GPU uniforme), diagnostic fault/oldzero, bytes de map complète avant invalidation, états/refus après mutation et inventaire final des allocations. Copies hôte séparées du ledger GPU. Le cleanup final vérifie tous buffers taggés proxy/oracle/filler détruits, réservations oracle nulles et résident owner nul ; le device frais est ensuite détruit par le runner commun.

Le rapport ne qualifie que scopes/refus/fautes/lifecycle effectivement observés. Il ne conclut ni support h28, raster, bounds, union G, optique O, image native d'encre, performance, OOM matériel, autre GPU ou application. Tout rouge conserve bruts et intentions ; aucun seuil ni assertion géométrique ne sera réduit pour l'effacer.
