# Apparence volumique de l’encre en 3D

3 octobre 2026. M5 en cours, après le transport passif M4 livré et poussé dans `4a0beb182b86448f203e3f37dde43f171a73e36c`. Le résultat visé est un panache intérieur advecté visible dans les vrais renderers SSFR et hybride, aux populations 600 et 12 000. D reste nul. L’apparence de l’encre n’est pas encore livrée ni qualifiée.

Le [contrat M5](../../contracts/ink-appearance-m5-2026-10-03.md) fixe un champ monde exhaustif, l’intégration Beer avant gamma, des chemins caméra et lumière distincts, les admissions et les plafonds. Le [plan](implementation-ready.md) séquence source et ressources, géométrie et champ, radiométrie puis application. La [carte des consommateurs](consumer-map.md) relève notamment les gouttes absentes du seul bulk, le vrai robinet au-dessus du bac, les sept buffers storage déjà utilisés par le fragment, et les contributions sous-marines. Le [protocole préparatoire](protocol.md) distingue références CPU, opérateurs GPU et captures natives. Sa référence CPU et le [harnais GPU du champ](field-protocol.md) sont maintenant exécutés dans les périmètres décrits ci-dessous ; géométrie complète, optique et images restent à traiter.

## État des preuves

Le [manifeste de départ](baseline-product-hashes.json), produit par `create-baseline.mjs` sous Portly `tmp_faaba368`, code 0, confirme les 148 sources produit M4 et archive 302 fichiers source et tests à la base annoncée. Cette vérification de provenance n’est ni une nouvelle suite de tests ni une exécution GPU M5. Les preuves M1–M4 et R30/R31 restent attribuées à leurs sources historiques.

La préparation M5 ajoute un emprunt readonly sous réservation GPU, des révisions de publication, un plan de ressources et un garde de publication d’images. Aucun de ces modules ne suffit à qualifier une image d’encre : les vrais chemins, le support des proxies et les critères de couverture restent à vérifier. Le renderer produit n’a pas encore reçu la composition optique M5.

## Acquisition des proxies réels : nominal, sélection et lifecycle acquis

Le [contrat M5-P](proxy-contract.md) et l'[extracteur opt-in](proxy-implementation.md) relient désormais les vrais uploads et bindings SSFR/hybride aux publications canoniques pleine CAP. Le compute reprend le programme ellipsoïde historique entier, sans modifier ses shaders front/back. Il est appelé dans l'encoder de la vraie frame, après uploads et avant les passes historiques ; les descripteurs sains restent explicitement `geometryCertified=false`.

Oracle indépendant **12/12**, `tmp_43831613`, code0. Logiciel final `tmp_35daa90a`, code0 : lint/build et **1 179 tests /155 fichiers**, copie1 331 dont312 sources/tests. Les adaptations de publication hôte ont leurs hashes propres ; les preuves du champ ci-dessous restent attribuées aux sources de leur checkpoint `9df7167`. Les checks ciblés de syntaxe/lint suivants vérifient les312 sources/tests inchangés et les nouveaux harnais, sans rejouer cette suite produit.

| Campagne Apple Metal | Preuve acquise | Job, code réel |
| --- | --- | --- |
| [Nominale](proxy-gpu-result-history-4.json) |600/12k×SSFR/hybride, huit observations clair/coloré ;50 400 candidats et45 600 slots hors draw comparés ; géométrie bit exacte à l'injection | `tmp_dbc260d3`,0 |
| [Sélection et croissance](proxy-gpu-result-history-6.json) |32770/CAP36096 : surface indirecte, indirect normal et stride4 ; vraie croissance12k→CAP36096 avec ancienne publication stale | `tmp_4897e273`,0 |
| [Fautes et lifecycle](proxy-gpu-result.json) |16cas : erreur sous scopes, deux refus de budget avant effets, trois fautes GPU contrôlées persistantes et dix maps natives résolues puis retenues | `tmp_145e9707`,0 |

Chaque cas utilise un adapter/device frais, Chromium153.0.8010.12, apple/metal-3 et limite demandée10 storage. Sources figées, zéro erreur GPU/page. Les trois chaînes réellement compilées sont archivées ; SHA du nouveau compute `0b47cd5e6b26a55d5bfac675e164bc8414365194d8a047b53e14f0ebafae1753`. Ce résultat ne qualifie pas un device de limite8 ni une panne GPU naturelle.

Les cinq observations de sélection comparent **85 569 candidats et70 815 slots hors draw**. Son nouveau snapshot surface compte20 606 candidats, dont18 872 valides et1 734 intérieurs absents, corroborés par code/index/slot/alive/PV et voisinage. Les trois choix de draw conservent PV/alive/matière bit exacts. Le slot32769 vivant est acquis par le draw normal. Le rouge volontaire « stride4 interprété comme1 » est discriminant ; la croissance conserve12k vivants et l'époque matière tout en refusant l'ancienne lecture avant sa copie. Aucune nouvelle preuve de transport600pas n'en découle.

Le premier essai sélection `tmp_7646daa8`, code1, demeure [archivé](proxy-gpu-result-history-5.json). Son assertion mélangeait flags weight4/sampledWall et absence de surface, incompatibles dans le producteur. Son correctif renforce la corroboration de tous les absents, conserve leur minimum positif et le census, et ne change aucun oracle, seuil, tolérance ou shader. Les autres rouges logiciels/GPU nominaux et leurs inputs exacts restent également conservés.

Les dix maps lifecycle contiennent réellement960256B avant invalidation. Sept actions refusent stale ; owner-close, abort et `device.destroy` volontaire refusent aborted. Aucun accès supplémentaire aux bytes mapped après invalidation ; staging et ressources propriétaires sont nettoyés. Les fillers sont de vrais buffers31 925 508B et64 519 684B, comptés avant admission, pas une OOM matérielle. Le reset est coordonné par le harnais, sans hook applicatif M5.

Le [manifeste combiné](proxy-final-evidence.json), `tmp_4602ae99`, code0, vérifie **96bruts/100704208B**,205métadonnées et neuf archives WGSL de campagnes (trois chaînes distinctes). Paramètres320B par acquisition archivés comme copies hôte bit exactes des uploads, pas readback GPU uniforme. Les [avis nominal](proxy-nominal-review.md) et [sélection/lifecycle](proxy-selection-lifecycle-review.md) sont favorables dans ces périmètres. **Fragments/raster, support h28, coexistence champ/proxies, union G, Beer O et image volumique native restent ouverts.** La prochaine recette distingue la quantification RGBA16F du contrôle géométrique f32 et de la preuve de support ; elle n'est pas encore exécutée.

La [consolidation sélection/lifecycle](proxy-selection-lifecycle-evidence.json) passe sous `tmp_9b3a43b8`, code0 : comptes et refus rapprochés des métadonnées exactes, dix maps natives et nettoyage final confirmés. Dernier contrôle syntaxe/lint `tmp_4b2108d1`, code0 :18scripts,312 sources/tests toujours identiques à la copie logicielle ; dernière intégrité3scopes `tmp_b9b0c00b`, code0, archives et histories exactes après documentation. Aucun brouillon du prochain scope n'est inclus dans ce jalon.

## Socle source et champ : preuves historiques

L’[oracle CPU](cpu-result.json) passe **16/16** sous `tmp_43629ac4`, code 0, inputs inchangés. Il vérifie ses références indépendantes f64 du champ, des seuils, de la visibilité analytique et des proxies déclarés. Les identités Beer fermées sont des attendus mathématiques ; aucun opérateur optique produit, proxy observé, GPU ou image n’est qualifié par ce résultat.

Lint, build et **1 154 tests / 154 fichiers** passent sous `tmp_f211f7c2`, code 0, sur copie vérifiée de **1 306 fichiers**, dont 310 sources/tests. La [preuve de copie](software-copy-proof.json) conserve les sept fichiers protégés et les programmes WGSL M4 à l’identique de la base. Les 24 nouveaux tests vérifient le core et les gardes à l’aide de fixtures logicielles ; ils n’exécutent pas ses noyaux. Deux premiers refus sont conservés : lancement direct du script sans droit d’exécution (`tmp_edac1fe7`, code 126), puis contrôle de flux TypeScript (`tmp_3eb2eb55`, code 2, [log historique](software-build.log.history-1)). La garde d’emprunt est maintenant évaluée avant le retour sur l’owner existant. La [revue Astra](astra-source-review.md) reste bornée à ce socle.

## Champ GPU : premier jalon acquis

Les cinq jobs ci-dessous passent sur **Apple Metal**, Chromium 153.0.8010.12, avec sources figées et zéro erreur GPU/page. La chaîne WGSL réellement soumise à `createShaderModule` est archivée et identique dans les cinq campagnes : `bd614d19b961d802e1701f0eb51e1d5350209196c912007ccdd30bdf04c5aac1`. À ce checkpoint, les sources produit et les310 sources/tests étaient identiques à leur copie logicielle. L'extension hôte M5-P ci-dessus a sa propre validation ; ces résultats historiques ne lui sont pas réattribués.

| Campagne | Preuve acquise | Job, code réel |
| --- | --- | --- |
| [Nominale](field-gpu-result-history-1.json) | Vrais600/12000, c0/injection/3pas ; six observations,220nœuds f64 par observation | `tmp_83394c5f`,0 |
| [Mires](field-gpu-result-history-2.json) | 129contributeurs ; vrai32770/CAP36096 et injection au slot32769 ; cloison thin explicitement partial | `tmp_45e5422a`,0 |
| [Fautes](field-gpu-result-history-3.json) | Non-fini, support hors domaine, alive invalide, matière invalide et révision GPU incohérente ; refus read/encode persistants | `tmp_eae8da32`,0 |
| [Lifecycle](field-gpu-result-history-4.json) | Six maps réellement résolues puis retenues ; invalidate/reset/abort/owner.destroy/device.destroy rejettent les anciennes lectures | `tmp_ec10de3e`,0 |
| [Complément coloré12k](field-gpu-result.json) | Injection réelle puis3pas ;247nœuds prédéclarés dont27 numérateurs positifs comparés à f64 dans chaque observation | `tmp_ac6bf902`,0 |

La contre-lecture des bruts a détecté une lacune de sélection dans la première nominale12k : l’ancre au slot `.5` ratait l’injection au slot `.53`, et tous les numérateurs sélectionnés y étaient nuls. Ces preuves initiales conservent leur valeur B/fullCAP/c0 et leurs sources historiques ; elles ne sont pas réattribuées à un panache coloré. Le complément ajoute **avant encode** les ancres de commande et de position courante de son ID stable, puis exige des A positifs effectivement comparés. Aucune attente, tolérance ou source produit n’a été modifiée. Les trois anciens harnais sont conservés byte exact en `*.history-1`.

Erreur maximale A/B du complément12k : **1,8798e−7**, contre la tolérance contractuelle `2e−5*max(1,abs(ref))` ; dense129 : **4,2597e−6**. Q du complément vaut19,5484998717 avant/après ses3pas. C’est un nouveau snapshot, pas une promesse de parité des trajectoires avec le premier run. Les deux champs c0 ont A exactement nul sur tous les nœuds ; cela ne prouve pas encore la neutralité de pixels natifs.

Le [manifeste final du champ](field-final-evidence.json), vérifié sous `tmp_f1fcb555`, code0, relie huit observations et14gates, **71raw/49073800B**,33métadonnées et cinq archives WGSL à leurs tailles/SHA. Les bruts restent locaux et ignorés par Git ; métadonnées, manifestes et WGSL sont versionnés. Le [manifeste initial](field-core-initial-evidence.json), `tmp_968052d9`, code0, est conservé ; sa référence alors courante au lifecycle correspond maintenant à `field-gpu-result-history-4.json`. La syntaxe et le lint réels des nouveaux harnais passent sur copie exacte (`tmp_efc819d7`, puis `tmp_7dbbf776` après le complément) ; le premier essai `tmp_00d4cfef` avait seulement contrôlé la syntaxe, le lint signalant deux chemins hors base.

Le champ GPU entier est archivé et son census vérifie chaque nœud calculé, mais **seuls les165/220/247nœuds prédéclarés selon le cas ont une référence f64**. Les sources de ces références sont fullalive pleine CAP sans limite de voisins. Chaque observation possède un owner neuf (`fieldRevision=1`) : reconstruction répétée sur le même owner et transaction de croissance M5 restent à éprouver. Le tail est un scénario distinct de création CAP36096, pas une croissance depuis12k.

Résident commun M4+champ observé :2580576B à600,2735676B à12k,6344220B au tail. Pic **de la phase readField** :4451424/5680956/11109660B respectivement, distinct du maximum de toutes les phases. Par exemple la copie source dense129 monte à1154996B, au-dessus de sa phase readField743604B. Tous ces octets déclarés sont sous32/64Mio ; aucune preuve OOM matériel n’est déduite. Les copies hôte/pilote sont séparées. Le reset observé est coordonné par le harnais (invalidate champ avant le vrai reset Sim) ; aucun hook applicatif M5 n’est encore branché.

La [revue du champ](astra-field-review.md), le [préflight G/O](geometry-preflight.md) et le [plan d’extraction des proxies réels](descriptor-next.md) séparent ce jalon de l’apparence. **Aucune capture native M5, union géométrique complète, Beer/radiométrie, mesure de fluidité ou acceptation visuelle M5 n’a encore été produite.**

## Limites maintenues

Le prototype R31 reste isolé. Les équations peuvent informer le nouvel owner produit, mais son plafond de 512 particules et son consommateur ne sont pas importés. La concentration ne dépend ni du premier hit ni de la sélection visuelle. Les gouttes sans support suffisant, les configurations incompatibles et les trajets non résolus restent explicitement signalés ; un repli eau n’est pas une réussite M5.

Les jobs restent séquentiels sous Portly, avec sources et harnais figés pendant leur exécution. Prochaine étape : comparer les vrais fragments/raster SSFR/hybride et auditer leur support d'encre, avant union G puis radiométrie O. Aucun nouveau solveur, diffusion3D, mélange eau–huile actif, campagne FPS/p95, qualification d'autres GPU ou déploiement n'est inclus.
