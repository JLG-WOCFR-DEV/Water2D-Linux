# M5-P — revue du nominal acquis

3 octobre 2026. **Avis favorable borné à l'acquisition nominale des descripteurs réels**, aux populations600/12 000, en SSFR et hybride sur Apple Metal. Cette preuve ne clôt ni M5-P entier, ni G/O : aucune comparaison des fragments/raster, aucun support h28 réel et aucune image d'encre ne sont acquis dans ce scope. Le reviewer a lu les rapports, métadonnées, harnais/oracle et quelques bruts ; il n'a lancé aucun runtime ni recalculé la campagne.

## Preuves et provenance

- Oracle CPU indépendant : `tmp_43831613`, code0, douze mires. Ce sont des lois analytiques de référence, pas des descripteurs produit ni des fragments GPU.
- Logiciel après correction de syntaxe du nouveau compute : `tmp_35daa90a`, code0, lint/build et1 179 tests /155 fichiers. `proxy-software-copy-proof.json` relève1 331 fichiers, dont312 sources/tests identiques à la copie validée.
- GPU nominal : `tmp_dbc260d3`, code0 ; rapport `proxy-gpu-result.json` relu à l'empreinte `3a933e239f4f024bc90f06ba6cfc5f56c7dc40100c67112a5e4f2a46189bd0c0`. Quatre cas, huit observations, zéro erreur GPU/page, sources avant/après identiques. Chromium153.0.8010.12, adapter apple/metal-3 ; chaque cas utilise son device déclaré avec limite demandée10 storage. Ce fait ne qualifie pas un device de limite8 ni le futur fragment M5.
- Intégrité `tmp_7288d12d`, code0, consignée dans `proxy-final-evidence.json` :32 bruts /23 947 456 B,64 métadonnées et trois chaînes WGSL observées ; tailles et hashes vérifiés. Cette preuve d'archives est distincte de la comparaison numérique.

Le nouveau compute effectivement compilé a pour SHA `0b47cd5e6b26a55d5bfac675e164bc8414365194d8a047b53e14f0ebafae1753` (15 905 B). Le producteur ellipsoïde observé conserve `ed32ccc981e7be8267ae8d739645c2376b878071808e59fdd38301a23578794f` (10 163 B). Le lecteur storage diagnostique a son SHA propre `07c05979ca46e4f220a8f0e2b8eede782f7f9e5f3dd53f0425ee789affeb2f4d` (332 B). Les chaînes viennent des appels createShaderModule réellement interceptés, pas uniquement d'un export théorique.

Les adaptations host de source/guide/renderer et le nouveau compute ont leur attribution propre. Les preuves A/champ du checkpoint `9df7167` restent historiques, sans réattribution aux nouveaux fichiers host. Aucun noyau physique ni producteur historique front/back n'a été changé pour cette acquisition.

## Ce qui est effectivement comparé

Chaque cas prépare trois vrais sous-pas PBF et les dérivés anisotropes, exécute une frame sans extracteur, puis deux vraies frames Render3D clair/coloré sur le même snapshot physique arrêté. La capacité demeure12 000 dans les quatre cas. La source copiée contient PV/alive/matière canoniques pleine CAP, smooth/G/index effectivement bindés, état matière, compteurs, vrai draw et guide réel ou dummy. Les copies diagnostiques et le paquet sont encodés dans l'encoder de la frame avant les passes historiques ; la lecture officielle de descripteurs est ensuite comparée bit à bit au paquet brut de ce même encoder.

Tous les cas utilisent le draw indirect normal, kind1, stride1 : arguments GPU `[6,600,0,0]` ou `[6,12000,0,0]`. L'oracle compare les600 ou12 000 candidats sans sélection supplémentaire ; à600, il contrôle aussi les11 400 catégories hors draw de la queue CAP. Les huit diagnostics donnent flags0, candidats=valides=population, absent=invalid=surface=bulkWall=inverseUncertified=0. Cela ne teste donc pas encore les catégories surface/bulk/absent, les draws directs ou la sélection au-delà de32k.

| Cas | Candidats comparés à chaque observation | Erreur maximale des champs ordinaires | Erreur maximale des extents |
|---|---:|---:|---:|
| SSFR600 |600 |2,685e−6 |4,979e−6 |
| Hybride600 |600 |2,468e−6 |6,365e−6 |
| SSFR12 000 |12 000 |2,078e−5 |7,885e−6 |
| Hybride12 000 |12 000 |2,065e−5 |7,681e−6 |

Codes, slots, poids, indices et flags sont exacts. Les valeurs géométriques utilisent les tolérances contractuelles inchangées : `1e−4 +4e−6*max(1,abs(ref))`, ou `1e−4 +2e−5*max(1,abs(ref))` pour les extents. Le calcul f64 de l'inverse est indépendant du cofacteur WGSL. L'erreur maximale n'est ni une borne générale de floating-point ni une certification de bbox.

En hybride, le guide réel est copié (32 768 B), avec révision5 ; en SSFR, le dummy de16 B est celui réellement bindé. Ce nominal vérifie ces deux provenances, sans tester le changement de guide pendant une lecture ni la fraîcheur sous fermeture.

## Neutralité géométrique et couleur réelle

L'injection est une vraie commande M4 radius32/dose01=0,9, ancrée sur la position/ID d'un snapshot antérieur enregistré avant addInk. Add, flush et validation sont acquittés avant la seconde frame. Les quatre Q colorés mesurés sont respectivement3,2159728498 ;3,3034472279 ;4,6223786496 ;4,6559504990, contre zéro dans les états clairs. L'identité matière soumise passe3→4, tandis que physique/géométrie/producteur restent3.

Dans chacun des quatre couples, les20 mots de **tous** les enregistrements, queue CAP comprise, sont bit exacts clair/coloré ; seuls les tokens d'en-tête sont exclus de cette comparaison. Les cas indépendants ont leurs propres snapshots/jitters : aucune parité des trajectoires entre SSFR et hybride n'est revendiquée. Cette neutralité concerne les descripteurs, pas les pixels d'eau c=0 ni la radiance d'une image colorée.

Les copies uniformes Sph64/ENV128/R128 sont320 B **hôte**, issus des Float32Array réellement uploadés, avec un brut80u32 séparé préservant les bits et le signe de zéro. Ce ne sont pas des lectures GPU des uniforms historiques. La frame colorée utilise la shadow ENV connue après la frame claire ; cela ne qualifie pas tous les cas ENV=null inconnus ou invalidés.

La frame sans extracteur ne crée aucun buffer, module ou passe étiqueté `ink3d.proxy`. Cette preuve OFF concerne M5-P ; M4 et le renderer historique existent déjà dans la fixture.

## Mémoire observée et limites

M4 résident668 352 B ; owner proxy960 576 B, dont paquet960 256 B, contrôle256 B et diagnostic64 B. Total résident matière+proxy :1 628 928 B. Le staging de lecture du paquet ajoute960 256 B dans sa phase propre, soit2 589 184 B ; les320 B de paramètres hôte restent séparés.

L'archive même-frame emploie un stockage oracle et un staging de2 016 416 B en SSFR,2 049 168 B en hybride, plus160 B de contrôles de copie. Les réservations enregistrées avant première allocation donnent respectivement4 032 992 B et4 098 496 B supplémentaires simultanés, donc5 661 920 B et5 727 424 B avec matière+proxy. Cette phase est distincte de la lecture officielle ultérieure, après libération de la copie oracle. Les textures et buffers historiques du renderer/solveur ne sont pas présentés comme nouvelles allocations M5.

Aucun champ A/B ne coexiste dans ce nominal avec les proxies : le budget commun est respecté pour les ressources effectivement présentes, pas qualifié pour un futur assemblage complet. Ni transition avec owners retirés, ni croissance M5-P, ni PNG/capture native, ni OOM matériel ne sont démontrés ici.

Les enveloppes f64 calculées portent sur la matrice effective observée et `q<=1.08`. Le rapport laisse explicitement `rasterCertified=false`. Les reaches maximaux observés, jusqu'à environ28,0593 u, ne prouvent ni manque ni suffisance du support h28 : centres déplacés, interpolation nodale, clips, résidu f32 et admission des points doivent encore être traités dans le scope support. Aucun pourcentage de couverture ou de panache ne découle de ces enveloppes.

## Rouges conservés et jugement

Les trois rapports historiques sont des étapes de préparation échouées, non des acquisitions nominales complètes :

1. `proxy-gpu-result-history-1.json` : identifiant WGSL réservé `meta` dans le lecteur diagnostique du harnais ; module/pipeline rejeté. Correctif du lecteur uniquement.
2. `proxy-gpu-result-history-2.json` : points-virgules au lieu de virgules dans les membres de `ProxyControl`, dans le nouveau module proxy. La comparaison à `src/inkProxyGpu3d.ts.history-1` confirme une seule ligne grammaticale corrigée ; quatre vec4u, offsets0/16/32/48 et taille64 B inchangés. Le logiciel antérieur vert n'avait pas qualifié cette compilation WGSL.
3. `proxy-gpu-result-history-3.json` : commande du harnais utilisant `dose` au lieu de `dose01`, rejetée `invalid` par M4. La commande corrigée est enregistrée avant injection dans le nominal vert. Aucun seuil ni oracle numérique n'est assoupli.

L'avis favorable porte sur l'extraction nominale exhaustive, la provenance des entrées et la neutralité géométrique à l'injection. Restent ouverts : sélection/direct/growth-rebind, fautes et lifecycle matériels, vrais fragments/raster/clips, support h28 et éventuels rouges, union G, BVH/HF certifiés, Beer/O, app et images volumétriques. Aucun FPS/p95, autre GPU ou gain de fluidité n'est qualifié.

**GEL de cet avis nominal.** Les scopes suivants recevront leurs propres sources/manifeste/rapports ; le nominal acquis n'est pas un feu vert pour élargir sa portée.
