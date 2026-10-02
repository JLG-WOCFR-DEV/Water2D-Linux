# R31-b — corrections de continuation et de départ DDA

Sol, 2 octobre 2026. Les corrections ci-dessous sont qualifiées sur Apple Metal par les campagnes coordonnées par le root ; cette note ne remplace ni la revue Astra ni la validation CPU globale finale.

La première campagne (`tmp_d60e2a3b`, rouge conservé dans [gpu-result-red-1.json](gpu-result-red-1.json)) refusait `layer-45` après ses deux interfaces. La [sonde bilatérale](continuation-diagnostic-result.json), `tmp_dbfa4eae` code 0, montre une traversée eau→air puis une tangence air→air séparées de 2,91×10⁻¹¹, même normale. Les signes stricts et la dérivée positive sur tout le tube prouvent une seule racine physique. Le wrapper accepte maintenant ces occurrences de la source seulement si le premier événement est la traversée attendue et les suivants sont des tangences du côté aval, ordonnées, de normale concordante, dans le bracket source et à distance bornée par `min(toleranceT, positionErrorBound)`. `sourceOccurrences` conserve leur nombre ; une seule interface optique est consommée. Aucun second changement de milieu ni résultat géométrique non complet n'est accepté.

La deuxième campagne (`tmp_67d21536`, [rouge conservé](gpu-result-red-2.json)) passait les 19 mires et 18 parités, mais échouait sur le rayon central PBF343. **Son code de processus 0 ne constituait pas un vert : le JSON avait `ok:false`.** La [sonde PBF](pbf-exit-diagnostic-result.json), `tmp_99e62d89` code 0, démontre un défaut GPU, pas de Cardano : le seed z≈−4×10⁻⁶ produit `floor(start)=15`, puis la règle de proximité décrémente encore à 14. Le rayon extrapole ainsi la mauvaise cellule. Le hit GPU avait un résidu nodal −0,025855 contre −1,73×10⁻¹⁴ au hit CPU ; Cardano et la bissection indépendante concordent.

Le départ DDA utilise désormais `ceil(start)-1` sur chaque axe négatif et `floor(start)` sur les autres, puis le clamp existant. Une garde vérifie également le résidu du **champ nodal original** avant Beer/Snell : `L=2*nodeMagnitude*sum(1/h)`, budget de position `toleranceT + 8*2^-23*coordinateMagnitude`, marge d'évaluation f64. Un hit incompatible retourne `unresolvedGeometry` avant toute absorption, distance ou loi optique de ce segment. Le résidu du polynôme GPU extrapolé ne sert pas de certificat.

| Source | SHA avant campagne | SHA final qualifié |
|---|---|---|
| Transport TS | `73ce5bb09b4de8c7627740f92c2ef7df07f8a5fca1f29417caa10ea4fc6b8d3f` | `336ec6e2fb8b2569435ca518a33bd6767258a43c195bfeab3517caa733c9e593` |
| Géométrie WGSL | `bcb4b7f296a87d6f0895b3d3c9e47a9244ccc8b1cda8b62a6a60e3654130dc44` | `f17d8e10e49e60c369494c21bef5edc18380616f9f9581231f8d8b1c142ed7d9` |

Le transport intermédiaire du diagnostic PBF était `105df7e6cfef31c071846fb1dcbf06f6eaaca69e3c43f3ad545d60d0a5ff9e5a`. L'API TS R31-a et son oracle restent inchangés ; les anciennes preuves du WGSL `bcb4…` restent historiques. Aucun seuil d'oracle numérique n'est relâché.

La régression primaire [geometry-regression-result.json](geometry-regression-result.json), `tmp_520d28f6` code 0, passe 77 cas avec le nouveau SHA WGSL : snapshots figés 33³/65³, mires injectées et statuts historiques. Elle ne rejoue pas le solveur PBF. La campagne finale [gpu-result.json](gpu-result.json), `tmp_628198f8` code 0 et `ok:true`, passe 19 mires, 18 parités et 10 oracles de chemins, avec sources inchangées et zéro erreur GPU/page. Le rayon PBF auparavant rouge donne longueur GPU 116,487707627 contre CPU 116,487710762, dans le seuil conservé.

Sept tests d'orchestration ont été ajoutés : consommation unique/Beer, refus de cinq occurrences incompatibles et refus d'un faux hit au résidu annoncé nul mais au résidu nodal réel 0,5. Leur readback est simulé ; les preuves d'intersection réelle sont les rapports GPU ci-dessus. La validation CPU globale finale reste consignée séparément par le root.

Le défaut de position proche d'une face est corrigé ; ceci ne démontre pas une résolution générale des tangences, racines proches ou arêtes non orientables. Prototype toujours isolé, sans import dans le renderer produit, nouveau solveur, population complète, autre GPU, temporalité, p95/OOM ou déploiement.
