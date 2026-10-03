# M5 — revue Astra de la tranche fragments R/F

Avis du 3 octobre 2026 : **favorable dans le périmètre acquis ci-dessous**. Relecture des sources diagnostiques, du rapport et de ses métadonnées ; aucune exécution par le reviewer. Cette tranche ne clôt ni le support des surfaces produites, ni M5-G, ni l'apparence volumique M5-O.

## Attribution et provenance

La campagne `tmp_84c4fa2d`, code 0, acquiert quatre observations nouvelles, populations réelles 600 et 12 000, SSFR et hybride, CAP 12 000. Le rapport `proxy-gpu-result.json`, daté `2026-10-03T05:14:18.025Z`, porte le SHA-256 `f59ca969a9e87ec32f5954854b75e184b513a38800d854d25a8bba672dd09b95`. Il annonce des sources inchangées, vingt bruts, soixante-quatre métadonnées et zéro erreur GPU/page. Il s'agit de l'exécution Mac/Metal consignée par le parent, navigateur `153.0.8010.12`, sans extrapolation à un autre GPU.

Les 31 mires pures ont passé dans `tmp_e25ddb93`, code 0, avec nombre attendu 31 et hashes stables. Rapport `proxy-raster-cpu-result.json`, SHA-256 `44e76e97ad20c11b979745540587b66cb2c19a05b51b3055b54f3c4425a1069b`. Elles contrôlent notamment les cellules half, la provenance du point et de la direction, les identités croisées, les catégories aux seuils et le budget nodal ; elles n'exécutent pas le produit. Le contrôle syntaxe/lint de 21 MJS `tmp_261594c6`, code 0, et les 312 sources/tests inchangés sont consignés séparément par le parent. Les acquis logiciels antérieurs ne sont pas présentés comme une nouvelle suite complète exécutée ici.

Les deux rouges préparatoires sont conservés : erreur de syntaxe JS `-2**-46` dans `tmp_f22c5c4a` (oracle historique archivé, réparation par parenthèses seulement) ; refus du nom d'archive contenant `R-F` dans `tmp_5974c050` (`proxy-gpu-result-history-8.json`, module navigateur historique archivé, remplacement du nom par des minuscules). Aucun de ces rouges n'est une preuve de défaut géométrique ; aucun seuil, oracle numérique ou shader historique n'a été assoupli pour les franchir.

Les cinq programmes observés comprennent le producteur historique `ed32ccc981e7be8267ae8d739645c2376b878071808e59fdd38301a23578794f`, l'extracteur proxy acquis précédemment, le lecteur de stockage, puis deux nouveaux diagnostics : lecture native `42ba368afb8c31f54ae8f24fa2894e36633a9ee32cacf1c21a0f2f76cba50d4d` et sorties F `d35b52e34e679b416c0a99ffac6f6c9e14bdb4932e893e037811f624af2f886f`. Les hooks F sont archivés et leur retrait restitue le corps historique. La compilation F demeure distincte du pipeline produit.

## Résultats utiles, déclarés avant les sorties

Chaque observation déclare 96 requêtes : 48 pixels globaux, phases avant/arrière comprises, et 48 requêtes diagnostiques isolées. Les pixels et instances proviennent des entrées ; aucun déplacement de requête après lecture n'est permis. Le minimum exige, dans chaque phase, un F unique accepté **et comparé avec provenance qualifiée**, ainsi qu'une admission R isolée. Le rejeu natif exige séparément une admission globale comparée par phase. Ces minima sont effectivement dépassés.

| Observation | F uniques | F acceptés / comparés | F discards concordants | Nœuds f64 / 512 | Admissions natives comparées avant + arrière |
| --- | ---: | ---: | ---: | ---: | ---: |
| SSFR, 600 | 48 | 48 | 0 | 127 | 1 + 1 |
| Hybride, 600 | 48 | 48 | 0 | 138 | 1 + 1 |
| SSFR, 12 000 | 48 | 44 | 4 | 227 | 7 + 7 |
| Hybride, 12 000 | 48 | 42 | 6 | 229 | 7 + 7 |

Ainsi, 182 F acceptés sur 192 invocations uniques sont comparés sans échec ; les dix autres sont `absent` selon la référence indépendante. Aucune multiplicité ambiguë n'est observée. Les 192 comparaisons globales native/rejeu comprennent 32 admissions, sans différence finie des quatre canaux half réencodés ni de l'admission. Ce résultat est une égalité sur l'échantillon prédéclaré, pas une fidélité raster exhaustive.

Les comparaisons F conservent la tolérance géométrique `2e-4 + 2e-5 * max(1, abs(t_reference))`, sans la remplacer par l'arrondi half. L'erreur maximale observée est environ `0,013895 u`, dans la limite applicable. Instance, slot canonique et bits caméra sont contrôlés indépendamment ; direction normalisée et construction du point sont également vérifiées. Le contrôle de construction considère les opérandes f32 matérialisés et les variantes locales séparées/fusionnées et FTZ déclarées. Il ne certifie pas toute réassociation possible d'un compilateur à travers le calcul complet de la direction et de l'intersection.

## Trois niveaux de preuve distincts

**R natif.** Les vrais pipelines front/back, leurs bindings et leurs draws produisent les cibles RGBA16F. Le frontal emploie la profondeur historique ; l'arrière son blend MAX. Le lecteur utilise `textureLoad`, puis réencode les valeurs half finies : ce ne sont pas des octets physiques de texture obtenus par `COPY_SRC`. Les bruts contiennent les valeurs chargées et les mots réencodés. La cellule de stockage conservative half reste distincte de la tolérance f32. La comparaison avec le rejeu ne fournit ni le fragment gagnant d'origine, ni un rayon/interpolant spatial certifié. `nativeRasterLawVerified`, `nativeRayEnclosure` et `nativeCoverageQualified` restent faux.

**F diagnostique.** Le corps historique est instrumenté à l'entrée et à l'acceptation, par instance isolée. La profondeur frontale `ALWAYS`, sans écriture, rend les invocations observables et interdit de les appeler gagnants natifs. Seul un tuple unique est exploité. Les sorties F servent à contrôler la loi indépendante et le point f32 diagnostique ; une égalité de demi-précision avec R ne les transforme pas en témoins natifs.

**Support mathématique.** Pour les 182 points F qualifiés, les huit nœuds des cellules concernées proviennent de tous les porteurs vivants du snapshot, avec `h=28`, pas nodal 8 et normalisation `392235/117649`. Les bornes outward de B et les extrema multiaffines sont calculés par la référence f64, dans le budget partagé de 512 nœuds par observation. Les résultats `support-certified-box` ne certifient que ce champ mathématique aux boîtes demandées, ici des points F. Ils ne sont ni un readback du champ GPU aux mêmes points, ni une borne d'erreur de son calcul f32. Aucun statut de support GPU n'en est déduit.

Les minima des B interpolés sont respectivement environ `0,387957`, `0,399292`, `0,501696` et `0,649593`, loin du seuil `f32(1e-4)`. Chaque observation comprend huit points F de A positif, soit 32 au total. Il n'y a ni témoin de support manquant, ni cas proche du seuil, ni épuisement de budget observé sur le matériel. Les mires pures correspondantes restent des preuves séparées. Les pixels natifs admis gardent leur provenance spatiale non résolue ; zéro `nativeMissing` ne signifie donc pas support natif complet.

## Mémoire et fermeture

Le plan privé R/F vaut 6 250 496 B résidents et 30 720 B de staging par observation : requêtes 1 536 B, records 30 720 B, contrôles de lecture 73 728 B, contrôles F 512 B et cibles 6 144 000 B. Les deux couleurs sont RGBA16F ; les 4 B/texel de `depth24plus` sont une **estimation logique de ledger**, pas une mesure d'allocation pilote. Groupes/pipelines n'ont pas de taille en octets connue. Les copies hôte des uniforms, 320 B, sont séparées.

La réservation précède les allocations sous scopes et additionne la matière M4 (668 352 B), le proxy (960 576 B), les réservations diagnostiques et leur staging aux plafonds communs 32/64 Mio. Les copies de l'observation source sont libérées avant cette phase. Le sous-total simultané matière + proxy + R/F est 7 879 424 B résident, 7 910 144 B avec son staging ; ce n'est pas la mémoire totale du renderer/solveur/pilote. Les réservations source antérieures restent archivées à leur propre frontière.

Les quatre sorties de cleanup montrent les cinq buffers et trois textures privés détruits et `oracleResident=oracleStage=0`. La source et la publication sont revérifiées après les attentes, avant exploitation de la map, sous la réservation commune. Cette campagne n'ajoute pas une nouvelle qualification de faute matérielle, de perte de device, d'OOM ou de cycle applicatif ; ces qualifications restent celles de leurs campagnes dédiées.

## Limites et prochaine frontière

Tous les F acceptés ont `owner=0`. Les preuves matérielles présentes n'acquièrent pas les catégories caméra intérieure, entrée par clip/paroi, `bulkWall`, lèvre, voisinage de `t=.002`, tangence ni résidu `q=1.08`. Les dix discards concordants sont des absences analytiques, sans qualification générale de l'absence raster. Les mires CPU discriminantes de ces catégories ne remplacent pas leur observation produit.

Avant de conclure sur le support réel h28, il faut de nouvelles observations ciblées depuis les entrées, avec catégories et minima déclarés avant sorties, puis confronter le champ GPU aux nœuds réellement utilisés par ces points sous la même identité. La provenance d'un rayon natif ou d'une enveloppe spatiale complète reste à établir séparément. Aucun rayon, boîte de proxy ou simple accord half ne peut la remplacer. Une extension de `hComposition` attend toujours un rouge de support conservé et une décision contractuelle distincte.

Les qualifications génériques `fragments`, `raster`, `h28ActualSupport`, `coverage99`, `coverage999Plume`, G, O et application demeurent **fausses**. Aucun index/union volumique, Beer, panache produit, nouvelle physique, gain FPS ou autre GPU n'est livré par cette tranche. Aucun blocage de l'acquisition bornée R/F relue ; **document GEL après publication de cet avis**.
