# Avis Astra — première qualification GPU du champ M5-A

3 octobre 2026. **Avis final favorable, borné au core A/champ et aux cas exécutés, après le complément coloré nominal 12k.** La lacune de sélection initiale reste documentée et n’est pas réattribuée rétrospectivement : ses 220 nœuds ne rencontraient pas l’encre. Le complément contrôle maintenant 27 nœuds A positifs contre f64 dans chacun de deux états à 12 000 vivants. Ce résultat ne livre pas l’apparence M5 : aucune géométrie G complète, intégration Beer produit, radiométrie, image de panache ou application n’a été qualifiée.

Revue en lecture seule ; aucun runtime, test ou GPU lancé par le reviewer. Ce fichier est le seul document créé pour cet avis. Le [contrat](../../contracts/ink-appearance-m5-2026-10-03.md), les sources, tests, oracles et anciens avis restent inchangés. La [revue source](astra-source-review.md) relie déjà les validations CPU 16/16 et logiciel 1 154 tests /154 fichiers ; elles restent distinctes des preuves matérielles présentes.

## Rapports et provenance

| Scope exécuté | Job root, code 0 | Rapport | Preuve locale |
| --- | --- | --- | --- |
| Nominal | `tmp_83394c5f` | [history-1](field-gpu-result-history-1.json) | 600 et 12 000 vivants ; six observations, trois pas physiques par population ; 24 raw |
| Fixtures | `tmp_45e5422a` | [history-2](field-gpu-result-history-2.json) | Dense 129, tail32770/CAP 36096, solide explicitement partiel ; 12 raw |
| Fautes | `tmp_eae8da32` | [history-3](field-gpu-result-history-3.json) | Cinq corruptions ciblées et refus persistants ; 15 raw |
| Lifecycle | `tmp_ec10de3e` | [history-4](field-gpu-result-history-4.json) | Six vraies maps résolues puis retenues ; 12 raw |
| Complément A coloré 12k | `tmp_ac6bf902` | [rapport courant](field-gpu-result.json) | Deux observations, 247 nœuds chacune dont 27 A positifs comparés ; trois pas physiques ; 8 raw |

Les quatre rapports portent `ok=true`, `sourcesUnchanged=true`, zéro erreur GPU et zéro erreur de page. Ces drapeaux n’annulent pas la lacune de sélection 12k détectée ensuite. La comparaison des quatre `sourceHashesBefore` donne le même ensemble gelé ; chaque ensemble est égal à son `sourceHashesAfter`. Les 63 raw sont référencés avec octets et SHA. La vérification du root `tmp_968052d9`, code 0, confirme 310 sources/tests, 63 raw (43 356 760 B), 29 métadonnées et quatre chaînes de shader identiques. Cette revue ne prétend pas avoir recalculé chaque oracle depuis chaque binaire.

Le complément est également vert, sans erreur GPU/page et avec inputs inchangés pendant son exécution. Seuls ses nouveaux harnais/ancres ont évolué, sans modification du produit, des oracles ou tolérances. Les trois inputs initiaux sont archivés avec leurs SHA exacts ; la [preuve initiale](field-core-initial-evidence.json) demeure séparée. La [provenance finale](field-final-evidence.json), job root `tmp_f1fcb555`, code 0, rapproche les cinq campagnes : **71 raw /49 073 800 B, 33 métadonnées, cinq archives WGSL de même contenu**, huit observations nominales/complémentaires et 14 gates. Les 310 sources/tests restent identiques à la suite 1154/154. L’avis compose ces preuves avec leurs attributions, sans prétendre que les cinq campagnes ont employé le même hash de harnais.

Le shader observé à `createShaderModule`, archivé comme code réellement soumis, a le SHA256 `bd614d19b961d802e1701f0eb51e1d5350209196c912007ccdd30bdf04c5aac1` et 5 795 octets. Sa provenance est plus forte qu’un seul hash de fichier Vite ; le harnais vérifie son égalité avec l’export importé, et le hash de l’archive nominale a été relu. Les devices sont demandés frais par cas ; le rapport identifie Apple /metal-3 et Chromium 153.0.8010.12. Le descriptor demande dix storage par stage pour le contexte Sim ; cela ne prouve pas encore le futur layout fragment M5 limité à huit.

## Portée numérique exacte

Le [harnais navigateur](browser-field-probe.mjs) copie PV/alive/matière/state/counters sur CAP complète. Il déclare la sélection de nœuds avant l’encode, puis recopie la source dans **le même encoder** que le champ et vérifie l’égalité des deux sources. L’oracle f64 somme directement tous les vivants à chaque nœud sélectionné ; il ne reprend ni l’index ni un plafond de voisins WGSL. Le census GPU vérifie vivants, insertions et nombre de nœuds reconstruits. Les champs complets sont archivés, mais leur comparaison f64 est **selected-only**, explicitement `allNodesF64=false`.

| Observation | Nœuds comparés f64 | Nœuds GPU reconstruits | Erreur absolue maximale A/B |
| --- | ---: | ---: | ---: |
| Nominal 600, clair/injecté/après 3 pas |220 à chaque observation |230 202 |9,062e−8 au plus |
| Nominal 12 000, clair/injecté/après 3 pas |220 à chaque observation |249 275 |1,818e−7 au plus |
| Complément 12 000 injecté |247, dont 27 A positifs |249 275 |1,262e−7 |
| Complément 12 000 après 3 pas |247, dont 27 A positifs |249 275 |1,880e−7 |
| Dense 129 |165 |729 |4,260e−6 |
| Tail,32 770 vivants /CAP 36 096 |220 |527 425 |1,362e−7 |
| Solide mince,600 vivants |220 |230 202 |8,285e−8 |

Ces comparaisons respectent la tolérance contractuelle `2e−5*max(1,abs(ref))` sans modification de l’oracle, mais ne suffisent pas lorsque le signal attendu n’est pas échantillonné. Au nominal 12k initial, la commande est centrée au slot de fraction .53 tandis que l’ancre de sélection était de fraction .5 ; tous les A sélectionnés sont nuls alors que le champ complet contient plus de 3 800 nœuds A non nuls. Sa ligne dans le tableau prouve donc B et des zéros de A, pas le numérateur coloré.

Le complément déclare avant encode les ancres du centre de commande réelle et de la position courante de son ID stable 6361 ; aucune valeur du champ ne choisit les nœuds. Chaque état compare 247 nœuds et exige explicitement des numérateurs strictement positifs côté GPU et f64 : 27 satisfont cette condition. Les maxima GPU A sont 0,6443269849 puis 0,6058732271, les maxima f64 correspondants 0,6443269341 et0,6058732385. Les erreurs maximales A/B restent 1,2613741696e−7 et1,8797142842e−7. Le census brut après trois pas porte 12 000 vivants/insertions, 249 275 nœuds et zéro flag ; matière soumise et physique évoluent respectivement 1→4 et 0→3.

La nouvelle instance possède Q=19,548499871712586, identique entre injection et après trois pas. Cette valeur diffère légitimement du premier nominal : nouveau snapshot/jitter et commande réelle, aucune parité de trajectoire ni reproduction de son Q initial n’est revendiquée. Le complément résout la lacune A coloré 12k sans rejouer les acquis 600, c0, dense, tail, fautes ou lifecycle.

Le dense place 129 vrais porteurs à l’origine par une fixture PV déclarée, après injection M4 uniforme réelle ; aucune étape physique du nuage coïncident n’est exécutée. Les 129 contributeurs f64 discriminent les plafonds40/64/128. Ce cas ne qualifie pas toutes les configurations denses jusqu’à CAP 100k.

Le tail est une **nouvelle instance** CAP 36 096 avec32 770 vivants et injection réelle au slot 32769 : Q≈0,9, concentration positive au-delà de 32768 et contribution au champ examinée. Il prouve la lecture du tail de cette source, pas une croissance12k→36k, une copie matière ni un rebind M5. `growthQualified=false` est correct.

Aux deux populations nominales, l’injection est une vraie commande M4 sphérique. Q passe de 0 à 6,572299154… /19,120279326… et reste identique après trois pas. L’identité de source suit ces publications ; aucune trajectoire libre longue ni nouvelle campagne de conservation M4 n’est déduite de ces trois pas. Chaque observation crée un nouveau propriétaire de champ (`fieldRevision=1`) : la reconstruction répétée et le cache d’un même owner dans une boucle produit restent à qualifier.

Pour c0, le harnais vérifie `A===0` sur tous les nœuds lus, identité analytique globale distincte de la sélection f64. Cela ne constitue pas la neutralité pixel bit exacte d’un renderer M5 absent. Le solide mince conserve `status=partial` et `visibilityCertified=false` malgré l’accord des nœuds sélectionnés : aucune certification générale de visibilité, de tangence, de BVH ou de proxies n’est acquise.

## Fautes et livraisons retenues

Les corruptions des sondes diagnostiques sont écrites explicitement dans les buffers sources PV/alive/matière/state, jamais dans un attendu A/B : position NaN, position hors domaine, alive=2, c=NaN et révision GPU M4 différente de l’identité publiée. Les flags respectifs observés sont 65,66,192,68,32 (census inclus lorsqu’une insertion est refusée). Le cas hors domaine retourne `unsupported`, les autres `faulted`. La lecture suivante est refusée et l’encode suivant retourne `faulted` dans les cinq cas. Ces fautes prouvent les discriminants et leur latch ; elles ne simulent pas une faute du solveur courant ni une panne matérielle spontanée.

Le harnais retient une **map réellement terminée**, archive son contenu, puis attend trois RAF avant de libérer sa continuation. Cinq stages AB font 1 870 848 B chacun ; le diagnostic fait 64 B. Invalidation et reset rejettent l’ancienne livraison avec `stale` ; abort, destruction d’owner et destruction du device la rejettent avec `aborted`. Le diagnostic invalidé est également rejeté. Aucun ancien succès n’est livré dans ces six cas.

Le reset appelle le vrai Sim et publie un nouvel epoch pur Q0, mais son coordinateur est **le harnais**, qui appelle immédiatement `invalidateSource()` avant d’attendre la lease. Ce n’est pas un raccord applicatif M5 déjà livré. La perte du device est provoquée par `device.destroy()` puis confirmée par `device.lost.reason='destroyed'` ; elle reste distincte d’une perte matérielle inattendue.

## Octets et limites de mémoire

Les ressources réelles du champ, leurs descriptors et tailles sont observés. Pour le domaine nominal 63×58×63 : AB 1 841 616 B, paquet 70 288 B, uniforme 256 B, diagnostic 64 B, soit **1 912 224 B** pour le champ. Avec M4 à 668 352 B : **2 580 576 B résidents**, puis **4 451 424 B** pendant la lecture AB. Le cas solide ajoute 32 B au paquet.

Le nominal 12k initial et son complément utilisent tous deux le domaine nodal 65×59×65 : champ 2 067 324 B, total résident 2 735 676 B, staging AB 2 945 280 B (pitch 768), soit 5 680 956 B pendant cette lecture. Les snapshots, positions et Q diffèrent ; les dimensions nodales et Δ restent identiques.

Le tail atteint **6 344 220 B résidents M4+champ**, puis **11 109 660 B** pendant sa lecture AB. Il reste sous les plafonds 32/64 Mio, avec M4 sous 8/16 Mio. Le staging oracle source est séparé (`36*CAP+128`) et détruit avant le staging de lecture AB ; il ne faut pas les additionner comme simultanés. À l’inverse, `combinedPeakDuringFieldRead` est un **pic de phase**, pas toujours le maximum du cas : en dense 129, la copie source coexistante porte le total à 1 154 996 B, au-dessus des 743 604 B de la phase de lecture AB. Les deux montants restent sous les plafonds.

Les buffers physiques/renderer préexistants sont empruntés et les copies hôte sont séparées. Cette campagne n’exerce ni OOM, ni ancien+candidat de croissance M5, ni owners retirés de rendu, ni refus de capture PNG. Les règles de ces transitions restent exigées par le contrat et le préflight, sans nouvelle preuve matérielle ici.

## Suite requise

La preuve acquise permet de poursuivre l’acquisition des vrais descripteurs et l’audit de leur support. Aucun blocage résiduel n’est identifié pour ce core dans le périmètre matériel examiné. Les conditions du [préflight G/O](geometry-preflight.md) restent ouvertes : union bulk/proxies, franges h28, BVH cadre/robinet, guide HF exhaustif et identité, prédicats certifiés, layout commun et mémoire, chemins primaire/secondaire/source, quadrature bornée et décomposition radiométrique.

Aucun replay M4/M2/R31 n’est requis par cet avis. Aucun panache produit, image, capture native, neutralité renderer, croissance M5, couverture 99%/99,9%, diffusion 3D, autre GPU, gain FPS, p95, OOM matériel ou déploiement n’est déclaré. **Avis final du champ borné ; document GELÉ.**
