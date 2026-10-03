# M5-P — revue des acquisitions sélection et lifecycle

3 octobre 2026. **Avis favorable borné aux deux scopes effectivement exécutés sur Apple Metal.** La sélection, la croissance/reprise de l'acquisition et les refus/lifecycles ci-dessous complètent le nominal. Ils ne qualifient ni fragments, raster, support h28, union G, optique O ni image d'encre. Revue en lecture seule des sources/harnais, rapports et métadonnées ; aucun runtime ni recalcul de campagne lancé par le reviewer.

## Attribution des preuves

| Scope | Job parent, code final | Rapport au moment de cette revue | Archives |
|---|---|---|---|
| Sélection | `tmp_4897e273`, 0 | `proxy-gpu-result-history-6.json` | 2 cas, 5 observations, 20 bruts, 35 métadonnées |
| Fautes/lifecycle | `tmp_145e9707`, 0 | `proxy-gpu-result.json` | 16 cas, 44 bruts, 106 métadonnées |

Les deux rapports portent `sourcesUnchanged=true`, zéro erreur GPU et zéro erreur page, Chromium 153.0.8010.12. Le rapport sélection a le SHA `88416982a115894743be8b27da7e1a8ca34b685dabd55a3e09999c872fbb8110` ; celui du lifecycle `accf6a697188daf99221449aec8a854443ba6e58fadbaad022b9c1b5ec443d07`.

L'intégrité parent `tmp_4602ae99`, code 0, rapproche dans `proxy-final-evidence.json` les trois scopes acquis : 96 bruts / 100 704 208 B, 205 métadonnées et neuf archives de sources compilées, soit trois chaînes distinctes répétées sur les trois campagnes. Les tailles/hashes sont vérifiés par cette preuve d'archives, distincte de l'oracle numérique. Producteur historique ellipsoïde : `ed32ccc981e7be8267ae8d739645c2376b878071808e59fdd38301a23578794f` ; extracteur : `0b47cd5e6b26a55d5bfac675e164bc8414365194d8a047b53e14f0ebafae1753` ; lecteur storage diagnostique : `07c05979ca46e4f220a8f0e2b8eede782f7f9e5f3dd53f0425ee789affeb2f4d`.

Le nominal demeure attribué à `tmp_dbc260d3` et à `proxy-gpu-result-history-4.json`, selon son avis propre. Les sources antérieures du dispatcher/protocoles sont archivées ; le branchement lifecycle n'a pas rejoué ni réattribué ses résultats. Le logiciel 1 179 tests / 155 fichiers reste celui de `tmp_35daa90a`. Les preuves A/champ au checkpoint `9df7167`, M4 et autres lots restent historiques.

## Sélection et croissance observées

Le premier cas utilise 32 770 vivants réels, CAP 36 096, un vrai guide hybride et trois frames sans pas physique entre elles. PV/alive/matière canoniques pleine CAP sont bit exacts entre les trois choix de draw.

| Draw | Candidats | Valides | Absents | Catégories hors draw contrôlées |
|---|---:|---:|---:|---:|
| Surface indirect, kind2 | 20 606 | 18 872 | 1 734 | 15 490 |
| Indirect normal, kind1 | 32 770 | 32 770 | 0 | 3 326 |
| Direct stride4, kind0 | 8 193 | 8 193 | 0 | 27 903 |

Les arguments réels sont `[6,count,0,0]`. Le slot vivant 32 769 est présent dans la source et le draw normal. Les 1 734 absents sont tous corroborés par index/code/slot exacts, alive canonique égal à 1, absence des bits surface/weight4, voisins G > 20 et distances PV aux cinq parois historiques > 8. Il s'agit d'intérieurs candidats écartés par la règle fragmentaire ; aucune contribution raster n'en est déduite. Le rouge contrôlé interprétant stride4 comme stride1 échoue comme attendu sans mutation produit.

Le second cas observe 12 000 vivants à CAP 12 000, puis `growCapacity(36000)` publie CAP 36 096 en conservant 12 000 porteurs. L'ancien paquet devient non courant et sa lecture refuse `stale`. Après destruction du premier owner, rebind réel et trois pas supplémentaires, un nouveau owner acquiert toute la capacité ; l'époque matière reste 2, les révisions physique/géométrie passent 3→6. Cette observation ne constitue pas un replay de conservation M4 sur 600 pas.

Au total : 85 569 candidats comparés exhaustivement et 156 384 enregistrements de capacité contrôlés sur les cinq observations. Aucune différence entière de code/slot/poids/flags ; maxima ordinaires 3,6373e−5 et extents 9,1853e−6, dans les tolérances contractuelles inchangées. Les comptes inverse non certifiable sont nuls dans ces observations, sans certification générale de matrices ou de bounds.

Le premier essai sélection `tmp_7646daa8`, code 1, reste dans `proxy-gpu-result-history-5.json`. Son gate exigeait simultanément weight4 et absence de surface, alors que sampledWall implique surface dans `kRenderSelect`. Le reviewer n'avait pas détecté cette contradiction lors de la première revue statique. Le correctif remplace ce prédicat impossible par la corroboration source ci-dessus, maintient le minimum positif et impose l'égalité avec tout le census absent. Aucun résultat attendu n'a été fixé aux 1 783 absents de l'essai rouge ; aucun oracle ni tolérance n'a été assoupli.

## Fautes, budgets et lectures retenues

Les seize cas utilisent chacun un device frais et une fixture réelle de 600 porteurs à CAP 12 000. Les trois pas initiaux préparent ses dérivés ; ils ne qualifient ni temporalité longue ni performance.

- Le candidat dont le paquet reçoit volontairement `usage=0` est rejeté par les scopes WebGPU. Ses trois buffers sont détruits ; écritures et soumissions restent inchangées, M4 demeure sain. Il s'agit d'une faute de validation injectée, pas d'une OOM.
- Des fillers GPU réels de 31 925 508 B (résident) et 64 519 684 B (staging) placent respectivement l'admission candidat et la réserve du paquet complet 4 B au-delà de leur plafond. Les deux appels refusent `budget` avant toute allocation, écriture ou soumission supplémentaire. La lecture exhaustive est donc refusée avant même sa copie diagnostique. Cela vérifie l'admission instrumentée, pas une limite OOM matérielle.
- Les écritures contrôlées `alive[0]=2`, vertexCount indirect=7 et faute de l'état M4=1 produisent respectivement les flags persistants 1024, 4096 et 2048. Après effacement diagnostique du seul mot global de faute, le brut zéro ne délatche pas l'état hôte ; livraison et nouvelle admission refusent `faulted`. Ces sondes ne sont pas des corruptions naturelles observées.
- Dix lectures complètes de paquet ont effectivement achevé leur map native et archivé leurs 960 256 B avant que la livraison soit retenue. Invalidation owner, reset Sim, pas physique, rebind renderer, changement de guide, fermeture M4 et fermeture renderer refusent `stale`. Fermeture owner, abort et destruction volontaire du device refusent `aborted`. Aucun ancien succès n'est livré.

Les témoins de livraison maintiennent le nombre d'appels à `getMappedRange` à 1, celui du wrapper avant invalidation ; le produit ne lit pas les bytes après invalidation. Tous les stages sont détruits et les réservations retournent au résident. Pour fermeture owner et device, les 960 576 B propres restent déclarés pendant la map retenue puis tombent à zéro après nettoyage. Le cas device attend réellement `device.lost`, avec raison `destroyed` ; le buffer peut alors être déjà unmapped par le device. Ce n'est pas une panne matérielle spontanée.

La sonde invalidate-owner vérifie également une seconde lecture et une vraie frame sous la même lease : refus `busy` sans nouveaux buffers/write/submit. Les copies de paramètres Sph64/ENV128/R128 sont archivées en brut 320 B hôte, préservant les bits ; elles ne sont pas un readback des uniforms GPU. Les inventaires finaux vérifient les buffers proxy/oracle/filler détruits et leurs réservations nulles.

## Limites et suite

Avis favorable pour les acquisitions décrites, avec refus et provenance cohérents. Le reset, la croissance et les fermetures sont pilotés par le harnais sous lease ; aucune recette UI/application ni capture PNG native n'est acquise. Les budgets portent sur les ressources présentes et les fillers déclarés, sans coexistence d'un champ A/B, index G ou transport O complet.

Le scope suivant doit observer les vrais pipelines front/back et leurs cibles RGBA16F, distinguer la cellule de quantification fp16 du contrôle géométrique f32, puis auditer h28 seulement sur un point réellement admis ou une enveloppe spatiale complète. Ni une bbox extérieure, ni une valeur half décodée au centre, ni l'égalité après arrondi d'un rejeu ne constitue seule cette preuve. Restent ouverts : fragments/raster et couverture, support h28 et rouges éventuels, union G, Beer/O, image volumique, application, autres GPU, FPS/p95 et OOM matériel. Le contrat proxy et tous les anciens attendus restent inchangés.

**GEL de cet avis.** Aucun élargissement optique ne découle des deux scopes acquis.
