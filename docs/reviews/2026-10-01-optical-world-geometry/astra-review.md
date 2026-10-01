# Revue R31-a — contrat et première implémentation

1er octobre 2026, Astra. Lecture statique des trois fichiers `src/opticalWorldGeometry.ts`, `src/opticalWorldGeometryWgsl.ts` et `oracle.mjs`, avant première validation GPU. Aucun job CPU/GPU lancé par cette revue. Les constats décrivent la première version lue ; leur correction et leurs preuves doivent être consignées séparément.

## Blocants transmis à Sol et Codex

1. **Entrée DDA par face maximale vers l'intérieur.** Le code clampait l'indice à `n-2` avant décrément pour direction négative : origine à l'indice `n-1` devenait cellule `n-3`, sautant la dernière cellule. Faire le choix directionnel avant clamp ; mire avec première racine dans cette dernière cellule, pour les trois axes négatifs.
2. **Petit résidu assimilé à une racine.** `abs(poly)<=1e-6*max(1,coefficients)` acceptait une extrémité ou un extremum sans certificat. Champ `F=x+5e-7`, rayon dans la direction Y à x=0 : aucune racine, mais des événements étaient produits. Ajouter parallèles proches et extrema strictement positifs/négatifs proches de zéro ; rendre l'ambiguïté non résolue plutôt que fabriquer un hit. Cette même bande faisait classer comme `boundary` une origine réellement dans l'eau/l'air.
3. **Abandon de reconstruction et génération incohérente.** Le GPU était écrit en place avant le readback ; un abandon conservait l'ancien `fieldCpu/airBorder`, puis les rayons utilisaient le nouveau champ GPU. Invalider la génération pendant mutation et republier après succès, ou véritable double buffer. Faire les vérifications `fieldCpu/airBorder` sous la réservation de `trace`, pas avant son attente.
4. **Grille mutable conservée par référence.** Le `readonly` TypeScript ne figeait pas les tableaux : une mutation après création désynchronisait uniforms, échantillonnage CPU et tailles de copie. Copier/figer profondément les paramètres publiés.
5. **Oracle Cardano : discriminant avec epsilon absolu.** `(u-.49)(u-.5)(u-.51)` possède trois racines distinctes ; le discriminant déprimé vaut environ `-3,7e-14`, traité comme zéro par `1e-11`. Oracle analytique explicite et traitement relatif/conservatif nécessaires ; ne pas accepter un oracle qui fusionne ces trois racines.
6. **Frontière solide tangente et priorité de milieu.** Boîte `[-1,1]³`, rayon `(-2,1,0)+(1,0,0)t` longe une face sans entrer dans son intérieur : le premier code annonçait `air→solid`. Déclarer la tangence/l'ambiguïté au lieu d'inventer un milieu traversé. De plus, `worldSample` retournait air hors grille avant le test solide, contrairement au WGSL : préserver la même priorité ou contraindre explicitement le domaine des solides.
7. **Contrôle des intervalles absent de l'oracle comparatif.** La comparaison de longueur totale ne vérifiait ni nombre ni bornes des intervalles retournés par l'ABI TypeScript. Ajouter cette comparaison et l'identité somme des intervalles = longueur GPU, notamment pour départ immergé/proche de frontière et terminaison à `tMax`.

Durcissements bornés associés : vecteurs de dimension trois, coordonnées/pas représentables et non dégénérés en f32, `previousBytes` entier non négatif et fini, restrictions réelles du mode de diagnostic `injectedInterior` (rayons restant dans le domaine). L'anisotropie de la grille n'est pas en soi interdite : le noyau est isotrope et le contrat autorise trois pas monde déclarés.

## Éléments cohérents à la lecture

- La restriction algébrique cubique et le gradient analytique de l'interpolant trilinéaire sont cohérents ; pas de sphere tracing ni de normale écran.
- Construction nodale gather, alive séparé et normalisation sur réseau centré, sans modification du solveur.
- L'oracle a une indépendance algorithmique réelle : énumération slabs des cellules plutôt que DDA, coefficients obtenus par quatre évaluations, Cardano plutôt que découpage par dérivée/bisection. Les conventions de milieux partagées doivent toutefois être vérifiées par des cas analytiques explicites.
- Uniform de 96 octets et résultats de 544 octets concordent entre TypeScript et WGSL. Les cinq buffers storage, plan de mémoire explicite, limites d'adapter et création sous scopes AQ25 sont cohérents dans le périmètre lu.

La revue statique n'établit pas la validité d'exécution WebGPU ni l'acceptation visuelle. Le verdict final attend les corrections, les fixtures analytiques, le snapshot PBF réel, le rapport GPU et ses statuts non résolus explicites.

## Deuxième lecture après corrections initiales

Le déplacement du clamp DDA, la suppression de la bande de milieu et de l'acceptation par petit résidu seul, l'invalidation CPU avant reconstruction, les contrôles sous lease, la copie figée de grille, le discriminant relatif CPU, la priorité solide et la comparaison des intervalles sont présents dans la nouvelle version lue. La campagne CPU est orchestrée par Codex/Sol ; cette revue n'en lance aucune.

Contre-exemples supplémentaires transmis avant verdict global :

- **Seuil absolu de degré dans la dérivée GPU.** `F=1e-6*(x-.01)*(y-.03)+z`, rayon depuis zéro selon `(1,1,0)/sqrt(2)`, `tMax=.08`. Deux racines dans la première cellule et gradient Z égal à 1 ; la branche `abs(b)<1e-8` perd l'extremum et déclare à tort une requête complète sans racine. Normaliser le polynôme ou déclarer explicitement l'ambiguïté ; sa petite amplitude ne signifie pas absence de géométrie.
- **Fusion de racines distinctes proches de zéro.** `F=x*(y-2e-7)+z`, même rayon : zéro au départ, départ vers l'air, puis entrée positive près de `2.83e-7`. Le seuil de déduplication `pas*1e-5=6.25e-7` peut fusionner l'entrée positive avec zéro et inventer une entrée à zéro. L'oracle avait le même seuil, donc un cas analytique indépendant est requis. Une racine partagée entre cellules se déduplique ; deux racines distinctes de la même cellule ne doivent pas disparaître dans un résultat `complete`.
- **Échappement du mode diagnostic intérieur.** `injectedInterior:true` n'assure pas encore que le segment reste dans le domaine ; champ constant positif et rayon allant de x=0 à x=2 dans grille `[-1,1]³` peuvent compter de l'eau hors domaine. Refuser/déclarer non résolu ce segment non certifié.
- **Solide exactement à `tMax`.** Le test de pénétration fondé sur le midpoint tronqué à `end` rejette une entrée opaque à la borne finale, car ce midpoint est exactement sur la face. Certifier la nature de l'entrée sur l'intervalle slab non tronqué, puis conserver le hit si son t appartient à `[0,tMax]`.

Pour des cas numériquement ambigus, `unresolved` explicite est une sortie acceptable du prototype ; `complete` avec milieux ou racines inventés ne l'est pas. Ces réserves ne demandent ni remplacement du modèle ni branchement produit.

## Revue finale du candidat GPU `tmp_5db0bc0a`

**Avis favorable pour le prototype R31-a isolé, dans le périmètre exécuté.** Lecture finale du code et du rapport `gpu-result.json`, terminé à `2026-10-01T07:12:50.614Z`. Le job GPU orchestré par Sol est de code 0 ; aucun job CPU/GPU n'a été lancé par Astra. La suite CPU complète finale est orchestrée séparément par Codex et ne se déduit pas de cet avis.

Les SHA-256 courants lus correspondent exactement aux fichiers enregistrés avant/après campagne (`sourcesUnchanged: true`) :

| Fichier | SHA-256 |
| --- | --- |
| `src/opticalWorldGeometry.ts` | `4bfb04759288ba7b2ec2760b11cc63668864704e3d6d06eb6acf0e09ae05ef89` |
| `src/opticalWorldGeometryWgsl.ts` | `bcb4b7f296a87d6f0895b3d3c9e47a9244ccc8b1cda8b62a6a60e3654130dc44` |
| `oracle.mjs` | `717959656f78ec839e67097f5efc86308c0dc3c40ab4b380cef528dbdf0e94bf` |
| `probe.mjs` | `82b70db1a32b47500ab2d1c1a9016a70b7a89239aed425ab9ef50f4dee01f1d8` |

La dernière réserve reproduisait la tangence intérieure précédente avec normale géométrique définie : ajouter `+.125*z` ne change pas le polynôme du rayon à z=0. La garde fondée sur le seul gradient dégénéré était donc insuffisante. Le candidat final rejette aussi les discriminants quadratiques intérieurs ambigus par un seuil relatif aux termes du discriminant ; il ne transforme pas ce petit résidu en hit. La mire compagnon renvoie désormais `unresolved`, comme celle à gradient nul, sans publication de frontière ni longueur. Les trois racines rapprochées et le quadratique de faible amplitude restent résolus dans leurs mires respectives. La déduplication de face est maintenant limitée à deux cellules adjacentes et au même t dans la tolérance.

Les contrôles et contre-exemples ouverts pendant cette revue sont couverts dans le candidat : choix de cellule aux faces maximales, vrai départ à zéro et direction opposée, parallèle proche sans faux hit, degrés normalisés, trois racines, tangences définies/ambiguës, propriétaire opaque coïncident ou à `tMax`, rayon longeant une face solide, dépassement de capacité, absence de bord d'air et segment de diagnostic sortant du domaine. Les sorties non complètes exposent `firstBoundary:null`, aucune frontière ni intervalle consommable, et `waterLength:null`.

### Ce que les preuves établissent

- Apple Metal 3 : **50 rayons comparés à l'oracle**, sur cinq scènes en 33³ puis 65³, et **27 mires spécifiques**, tous conformes aux statuts et critères déclarés. Zéro erreur GPU/app dans le rapport.
- Construction des dix champs : erreur absolue maximale contre la somme CPU double **4,689200174823327e-7**, sous le seuil fixé de `3e-5`. La comparaison des intersections porte ensuite sur les nœuds GPU f32, afin de séparer reconstruction et parcours.
- Cavité synthétique : quatre traversées ordonnées et deux intervalles d'eau, ainsi qu'un départ dans la poche d'air. Deux amas détachés : deux intervalles distincts et zéro eau dans l'espace qui les sépare. Ces preuves utilisent le champ monde unique, indépendant des deux vues.
- **25 600 rayons de visualisation** terminent avec `complete` pour les deux scènes, vues dessus et dessous ; ils produisent les vues de longueur d'eau et de normales. Ces pixels ne sont pas chacun comparés à l'oracle CPU. Les coupes échantillonnent les valeurs lues du champ. L'examen visuel des images est consigné par Codex, séparément de cette revue numérique.
- Snapshot réellement produit par Sim3D PBF : **343 particules actives**, douze appels à `1/120`, puis copie de `pvBuf`/`aliveBuf`. Le centre de l'ensemble passe de y=128 à environ 120,44473. Les distances au point initial le plus proche et les bornes d'ensemble attestent un changement ; la différence par indice n'est pas assimilée à un déplacement physique, car le solveur réordonne les slots.
- Module champ/requêtes : **584 552 octets à 33³**, **2 494 056 octets à 65³**, buffers/staging explicites inclus. L'instance temporaire Sim3D conserve une capacité réelle de **12 000 slots**, malgré 343 actifs ; **2 535 824 octets** de buffers créés sont inventoriés séparément. Son device est détruit avant le device du prototype. Ces nombres ne comptent pas la mémoire opaque des pipelines/pilote et ne sont pas une borne mémoire globale.

### Limites qui restent ouvertes

Le résultat est une preuve de reconstruction et de requêtes optiques sur snapshots bornés, **pas une migration du rendu produit**. Ni SSFR ni HF ne consomment encore ce champ. La comparaison réelle de leurs images à positions identiques reste ouverte ; les vues du harnais ne sont pas présentées comme cette comparaison. Le modèle isotrope, le seuil 0,5, les pertes sous-maille et les variations 33³→65³ ne garantissent pas le volume physique exact. La paroi analytique et son noyau tronqué ne qualifient pas tous les contacts/assets ni un ménisque physique.

Les gardes d'arrondi sont conservatrices et testées dans ces mires, pas une démonstration de complétude IEEE pour tous les cubiques, tangences, échelles monde et incidences extrêmes. Une tangence intérieure ambiguë retourne volontairement `unresolved`. Les consommateurs futurs devront préserver ce statut et prévoir un repli explicite ; aucune interface partielle n'est utilisable comme certifiée. Le transport réfracté à plusieurs segments, les rebonds, la temporalité, les autres GPU et la population d'un aquarium complet restent à valider. Les intervalles testés autorisent Beer sur un segment droit ; ils ne prouvent pas un intégrateur optique complet.

Le cycle d'allocation a été relu et la fermeture du harnais observée par son déroulement ; perte matérielle de device, OOM, abandon/readback retardé et budgets globaux ne sont pas matériellement qualifiés ici. Aucun p95, solveur modifié, UI nouvelle ou bascule de renderer n'est validé par ce lot.
