# R31-a — premier champ optique en espace monde

Le prototype isolé produit une géométrie traversable depuis un snapshot de particules : même champ pour classifier air/eau, trouver les frontières, calculer les normales et sommer les intervalles d'eau. **Il n'est pas branché aux renderers du produit.** Le PBF, SSFR, HF, la caméra et la page utilisateur restent sur leurs chemins existants.

Contrat : [optical-world-geometry-r31.md](../../contracts/optical-world-geometry-r31.md). Implémentation : [propriétaire et API](../../../src/opticalWorldGeometry.ts), [construction et trace WGSL](../../../src/opticalWorldGeometryWgsl.ts). Harnais autonome : [probe.html](probe.html), [probe.mjs](probe.mjs), [oracle CPU indépendant](oracle.mjs).

## Preuve acquise sur ce passage

GPU réel identifié **Apple / metal-3**, Chromium Playwright avec WebGPU. Le job Portly `tmp_5db0bc0a` termine avec code **0**. [Rapport GPU complet](gpu-result.json) : cinq snapshots × deux grilles, **50 rayons comparés à l'oracle**, **27 mires ciblées**, aucune erreur GPU ou de page. Les quatre vues de diagnostic utilisent **25 600 rayons** supplémentaires : tous `complete`, aucun `unresolved`, `overflow` ou `invalidInput`. Elles ne sont pas chacune confrontées à l'oracle CPU.

Les hashes SHA-256 des modules, du harnais, de l'oracle, des sources Sim3D et du contrat sont pris avant le navigateur et après sa fermeture ; `sourcesUnchanged: true`. Chaque snapshot possède son hash, ses positions, son alive et son domaine dans le rapport. Ces preuves sont celles des sources hashées, pas d'un bundle produit promu.

![Longueurs GPU depuis dessus/dessous et coupe du même champ](geometry-proof.png)

La poche d'air fermée reste vide dans la coupe et les deux amas restent séparés. Les deux vues colorent la **longueur totale d'eau du rayon droit**, avec la même géométrie ; ce sont des diagnostics, sans réfraction, matériau de verre ou composition du renderer aquarium.

![Normales monde au premier hit](geometry-normals.png)

La normale vient du gradient du même interpolant trilinéaire, orienté eau→air. La capture utilise les mêmes rayons que les vues de longueur, sans nouveau champ lié à la caméra.

## Modèle et scènes

Champ nodal f32, gather isotrope dans un ordre fixé, noyau `max(1-r²/28²,0)³`, espacement de référence 16, seuil **0,5**. La normalisation réseau CPU vaut `3,3339424899489174`, arrondie f32 dans les uniforms. Le champ est une occupation, **pas une distance signée**. Pas de sphere tracing. Le GPU parcourt les cellules par DDA, restreint leur interpolant en un polynôme cubique, découpe selon sa dérivée et raffine par 24 bissections bornées.

| Snapshot | Particules actives | Pas 33³ → 65³, unités monde | Longueur du rayon X, 33³ → 65³ |
| --- | ---: | --- | --- |
| Réservoir compact | 125 | 5 → 2,5 sur chaque axe | 80,36724 → 80,35817 |
| Coque avec poche d'air | 316 | 5 → 2,5 sur chaque axe | 64,70892 → 64,67432 |
| Deux amas détachés | 54 | (7; 4; 4) → (3,5; 2; 2) | 96,50138 → 96,65685 |
| Paroi opaque entre amas | 54 | (5; 4; 4) → (2,5; 2; 2) | 44,12263 → 43,98934, arrêt à l'opaque |
| Snapshot Sim3D PBF | 343 | (6; 7; 6) → (3; 3,5; 3) | 116,32896 → 116,29091 |

Au centre de la coque, le rayon X sur 65³ traverse exactement deux intervalles d'eau : `[22,83142;55,16858]` et `[102,83142;135,16858]`. La poche d'air de **47,66284 unités** entre eux n'ajoute aucune longueur Beer. Pour `sigmaA=(0,01;0,02;0,03)` en inverse des unités monde, la transmission du trajet droit vaut environ `(0,52375;0,27431;0,14367)`. Un rayon issu du centre de la poche commence en air ; un départ dans l'eau conserve son segment jusqu'à la sortie.

La construction est comparée à une somme CPU double indépendante utilisant les mêmes positions f32, le même alive, le même noyau et une visibilité analytique par solide. L'erreur absolue maximale des nœuds sur les dix reconstructions est **4,68921 × 10⁻⁷** ; le seuil fixé avant campagne est `3 × 10⁻⁵`. Le rapport garde aussi les erreurs relatives, mal conditionnées près de `F=0`.

L'oracle d'intersection utilise les **nœuds GPU lus**, énumère les cellules par intersections slabs, reconstitue les polynômes par quatre évaluations indépendantes et résout par Cardano/quadratique en double. Il compare événements, milieux, normales, intervalles et somme des longueurs. Les seuils initiaux sont conservés : `delta t <= 1e-4*max(1,pasMax)`, produit scalaire des normales `>=0,999`, `delta longueur <=5e-4*max(1,pasMax)`.

La comparaison 33³/65³ quantifie un changement de discrétisation sur les mêmes snapshots. **Elle ne prouve pas la convergence vers le noyau continu**, ni une erreur de volume physique. Les deux amas de la mire ont ici la même taille : le second est une goutte détachée résolue, pas une preuve du maintien du spray individuel sous-maille.

## Snapshot PBF réel

Le harnais crée un device distinct, initialise 343 particules déterministes dans le bac existant, exécute **12 appels `step(1/120,false,false)`** du Sim3D PBF inchangé, puis copie `pvBuf` et `aliveBuf` après achèvement de la queue. Gravité 1400, trois itérations, support 28, espacement 16, boîte Sim3D `[-220;0;-220]→[220;300;220]`, plancher actif, aucune émission, aucun corps, ni Flex/IPBF/anisotropie. Les paramètres sont enregistrés dans le rapport.

La capacité physique réellement allouée est **12 000**, car `fitParticleCapacity3D` garde son minimum produit même quand 512 est demandé. Le harnais ne modifie pas cette API. Tous les buffers Sim3D et le staging du snapshot totalisent **2 535 824 octets demandés**, relevés à la création ; cette phase est séparée de l'empreinte du module. Le device Sim3D est détruit et sa perte observée avant la création du device prototype. Taille des pipelines et surcoûts du pilote restent inconnus.

`gridReorder` permute les slots : le delta entre indices initiaux et finaux **ne mesure pas un déplacement Lagrangien**. La preuve de changement de l'ensemble est le centroïde `(0;128;0)→(≈0;120,44473;≈0)`, les bornes finales `[-49,69365;70,75945;-49,69365]→[49,69369;170,11809;49,69366]`, et la distance au point initial le plus proche (moyenne **7,29044**, maximum **10,66492**). Cela établit un snapshot issu du solveur réellement exécuté ; aucune qualification générale de sa densité, de sa conservation ou de ses contacts n'en découle.

## Cas difficiles et limites explicites

Mires vertes : origine exactement zéro vers l'eau/vers l'air, départ dans l'eau, parallèle, faces max -X/-Y/-Z avec racine dans la dernière cellule, deux faces nodales éloignées, trois racines dans une cellule, trois racines rapprochées résolues, quadratique d'amplitude faible avec normale définie, tangence à une face avec normale définie, opaque prioritaire à une interface coïncidente et à `tMax`, rayon rasant la boîte sans entrée.

La géométrie du solide est une boîte opaque analytique. Sa frontière possède le hit, avec milieu incident et absorption conservés. Le noyau ne contribue pas à travers son intérieur. Ce modèle tronque la densité près de la paroi ; il ne représente ni mouillage physique, ni ménisque, ni verre, ni tous les assets.

Les cas indécidables rendent **`unresolved`**, avec `waterLength=null`, aucun premier hit ni intervalle certifié : intervalle identiquement nul, gradient nul, paire de racines distinctes trop rapprochées pour ce certificat, tangence intérieure quadratique proche d'une racine double dans l'erreur f32, même avec normale monde définie. Une borne relative du discriminant évite les deux fausses racines que l'arrondi pouvait créer autour de cette tangence. Cela n'est **pas une qualification de toutes les tangences cubiques ou racines multiples**.

Les extrema strictement positifs/négatifs à `±5e-7` et le rayon parallèle proche `F=x+5e-7` n'inventent aucune frontière. Le dépassement de 16 événements rend `overflow`, jamais un trajet tronqué réussi. Le manque de couche d'air au bord rend `unresolved`. Les champs injectés réservés aux mires ne peuvent contourner ce bord que pour un segment entièrement intérieur. Entrées non finies/non représentables en f32 ou direction nulle rendent `invalidInput` ; certaines configurations invalides sont rejetées avant allocation.

## Ressources et cycle

Toutes les ressources GPU explicites du module et le staging de snapshot passent par `checkedRenderTargetAllocation3D`. Les candidats restent locaux jusqu'aux scopes mémoire/validation, sont détruits à l'échec et lors de l'abandon. Les limites d'adapter et le dispatch sont contrôlés avant création. Le module a sa réservation FIFO `GpuExclusive3D`, détruit/unmap ses ressources à la fermeture ou à la perte du device, copie ses entrées CPU avant attente et invalide le champ publié dès le début d'une reconstruction. Les champs GPU/CPU ne peuvent pas rester issus de générations différentes après un readback abandonné.

| Buffer | Octets à 33³ | Octets à 65³ |
| --- | ---: | ---: |
| Uniforms | 96 | 96 |
| Positions, 512 vec4f | 8 192 | 8 192 |
| Alive, 512 u32 | 2 048 | 2 048 |
| Champ f32 | 143 748 | 1 098 500 |
| Rayons, 256 × 32 octets | 8 192 | 8 192 |
| Résultats, 256 × 544 octets | 139 264 | 139 264 |
| Lecture champ | 143 748 | 1 098 500 |
| Lecture résultats | 139 264 | 139 264 |
| **Total ressources explicites** | **584 552** | **2 494 056** |

Plafonds propres : **16 Mio candidat / 32 Mio ancien+candidat**. Les ressources sont fixes pendant la vie du module : aucune texture de diagnostic GPU, aucun tableau de triangles et aucune allocation GPU par batch. Les images utilisent canvas 2D et des batches bornés de 256 rayons. Les copies CPU bornées de positions/alive (10 240 octets), du champ (jusqu'à 1 098 500 octets chacune) et des résultats (jusqu'à 139 264 octets) sont distinctes de cette comptabilité GPU ; ce n'est pas une borne globale sur le heap du harnais ni sur la mémoire libre du matériel.

Les plafonds AQ25 de cibles redimensionnables 384/768 Mio conservent leur périmètre et ne sont pas transformés en plafond global. Le gather `nœuds×particules` est borné à **512 particules**, 33³/65³ nœuds, 192 cellules/rayon, 16 événements et 24 raffinements. Il ne représente pas la population complète d'un aquarium interactif.

## Validation et réserves de livraison

- CPU ciblé `tmp_37746a3e`, puis `tmp_b5d6bbb8` et `tmp_17d21c68` : code 0, typecheck/lint et six tests numériques ciblés. **CPU global final `tmp_24f166a2`, code 0 : lint/build et 958 tests / 136 fichiers**. `git diff --check` termine aussi avec code 0.
- GPU final de cette révision `tmp_5db0bc0a` : code 0, données et hashes dans [gpu-result.json](gpu-result.json).
- Premiers rouges conservés : [adapter consommé](gpu-result-red-1.json), [compilation WGSL](gpu-result-red-2.json), [oracle origine solide / tangence mal conditionnée](gpu-result-red-3.json). [Premier vert](gpu-result-green-1.json) et ses captures sont archivés avant la mire supplémentaire de tangence intérieure ; il n'est pas présenté comme la révision finale.

**Comparaison avec les vrais renderers SSFR/HF sur ces positions figées non exécutée.** Les images ci-dessus ne la remplacent pas. Temporalité, coût interactif, autres GPU, conservation du volume, extraction de maillage, anisotropie, binnings, spray sous-maille, contacts complexes, verre, radiométrie et rebonds restent ouverts. Aucune campagne p95/OOM, aucune Action, aucun commit/push ni déploiement. La [revue finale Astra](astra-review.md) est favorable au prototype isolé et vérifie les hashes du candidat `tmp_5db0bc0a`. **Tous les jobs de ce lot sont terminés ; aucun agent ne lance de campagne supplémentaire.**

Voir aussi le [plan d’intégration suivant](integration-next.md) et l’[inventaire des consommateurs](consumer-map.md) préparés par Codex.

Suite : un connecteur borné de snapshot et un consommateur optique expérimental commun, après le contrat d'intégration et la comparaison sur état figé décrits dans le plan. Le prototype donne maintenant un objet géométrique réel à comparer ; il ne constitue pas encore le nouveau rendu aquarium.
