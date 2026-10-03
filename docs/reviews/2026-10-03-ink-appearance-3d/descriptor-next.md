# M5 — prochaine extraction des proxies effectivement affichés

3 octobre 2026. Plan documentaire après le socle A/champ et la validation logicielle `tmp_f211f7c2`. Aucun descripteur GPU, index de proxies, pipeline supplémentaire ou rendu natif n'est créé dans cette mission. Les champs A/B n'ont pas encore de qualification GPU M5 ; une extraction correcte ne suffira pas à qualifier leur future union optique.

## Frontière et provenance

Le point d'extraction est dans la transaction de frame Render3D, après publication Sim/M4 et préparation réelle smooth/G/renderSelect, après choix du LOD et des paramètres Sph/ENV/guide, avant les passes depth/backDepth. Il faut prendre **les buffers effectivement attachés à `bgSph`**, et les arguments du draw réellement choisi. La source pleine CAP de concentration reste un second ensemble indépendant.

Les paramètres nommés conceptuellement `paramsRender3D` sont actuellement écrits dans `Render3D.frame` ; il n'existe pas de helper exporté de ce nom. Le prochain diff devra extraire la préparation existante dans un helper commun, avec ordre/arithmetic f32/uploads historiques conservés. `_sph16` et `sphBuf` contiennent exactement16 f32 : `[ptR, mode=0, lip=80, pad]`, bmin.xyz/tapX aux4..7, bmax.xyz/(tapZ−38) aux8..11, wallAdhesion bornée[0,1] à12 et padding13..15. `pad` est négatif en sélection surface et encode sinon le stride. `effectivePtR` utilisé par les filtres SSFR n'est pas le champ Sph.ptR utilisé par les ellipsoïdes : ne pas substituer l'un à l'autre.

Les dépendances supplémentaires sont ENV, son HF/waterY/bmin/bmax et le véritable waveState du guide (ou le dummy réellement bindé), R/caméra pour l'observation du raster, et l'identité renderer/allocation/options/heightfield ajoutée à celle du Sim. Le guide avance hors Sim : `geometryRevision` du borrow seul ne le couvre pas. `proxies.ready=false` refuse l'extraction ; un sync outBuf après reset ne répare pas de vieux smooth/G.

## Ensemble sélectionné et descripteur

Il faut reprendre `ssfrParticleLod`, le choix de `particleLod.mode` et les trois chemins du draw : surfaceIndirect ; indirect particules lorsque stride=1 ; sinon renderedCount explicite. Aucun N hôte ne remplace le compte indirect GPU pour recenser les instances du premier ou second chemin. En sélection surface, `renderCode(pi)=renderIndices[pi]`, sinon `pi*lodStride()`. ID=`code & 0x3fffffff`, bit0x80000000 surface, bit0x40000000 bulk ; le poids exact vient de `renderWeight`. **Une instance envoyée au draw n'est pas forcément affichée** : les deux fragments rejettent les codes sans bit surface lorsque surfaceSelection est actif.

Le futur extracteur devra produire un descripteur par instance candidate et un statut explicite absent/valide/invalide ; la certification définitive de sa contribution à l'image reste liée aux tests fragmentaires. Proposition à finaliser avant allocation :80 B par instance pour center.xyz/sc, G symétrique et propriétés voisin/isolation, extents/sourceSlot, code/poids/provenance/validité. Les paramètres globaux Sph et guide sont séparés, capturés avec leur identité exacte. Le format64 B d'`inkProxyProducer3d.ts` reste un inventaire préparatoire, pas un ledger/format adopté pour ces dépendances supplémentaires. Chaque option finale doit passer le budget32/64Mio avec M4 et tous les owners/stages/candidats retenus.

Reprendre les helpers et snippets **du `ellipsoidProgram` exact** : isolation, renderCode/renderWeight/lodScale, wallAdheredCenter, kernelG/kernelInverse, centre/sc et extents. Les exports actuels de provenance ne couvrent pas à eux seuls les en-têtes ENV/guide, `ISOLATED_DROP_WGSL` ou les fragments ; assembler uniquement leurs corps sélectionnés ne constitue pas le producteur complet.

La matrice G est reconstruite depuis les deux vec4 gdata32 B/slot ; nombre de voisins dans le second.w. Les équations à partager, sans approximation supplémentaire, sont :

- `dropScale=isolatedDropScale(neighborCount)`, `recR=max(Sph.ptR*lodScale(weight)*dropScale,1)` ; `sc=28/recR`.
- `center=wallAdheredCenter(parts[id].xyz,recR)` ; parts est le buffer lissé attaché, pas PV canonique.
- `G_effectif=kernelG(id)*sc` ; inversion et son fallback determinant1e−20 historiques préservés.
- Extents = longueurs des trois lignes de `kernelInverse(id)/max(sc,1e−4)` ; bounds centre±extents. Le quad écran ajoute un pad `max(e.x,e.y,1)*1,2` ; il faut qualifier séparément sa couverture raster, sans supposer qu'il prouve une bbox monde exhaustive.

Aucun champ c ni ID matière ne modifie ces équations. Le sourceSlot du proxy sert à vérifier sa provenance et son alive, jamais à choisir la concentration d'un unique porteur.

## Rejets et clips réels

Partager le code historique de **fs et fsBack** : rejet surfaceSelection/surface, centre sous−9000, discriminant≤0 ou A≤0, seuil t<0,002, puis clip bac. Le plafond y s'étend de lip lorsque le centre est à distanceXZ²<484 du tapX/(tapZ−38). Le premier fragment prend la racine proche ; si celle-ci est hors bac, il peut la remplacer par l'intersection sphBox avec la règle de seuil0,002, puis exige `dot(G*(p−center),G*(p−center))<=1,08`. Le fragment arrière prend la racine lointaine, la borne au tb.y et vérifie la même limite1,08. Cette acceptation de face ne se réduit pas à l'intersection ellipsoïde strict `q<=1` et ne doit pas être perdue dans la future union.

Le descripteur conserve également `bulkWallSupport` : source brute dans le guide, option/mode HF, codebulk lorsqu'il y a sélection, sinon voisinage>20 et proximité mur8. Le front exporte isolation et owner0 libre/1 clip solide/2 bulkWall. Il faut distinguer une face de clipping solide d'une interface eau-air et préserver la sémantique du guide ; aucune cap artificielle bulk ne devient une nouvelle interface Snell.

Un index de bounds devra être conservateur pour toutes les faces admises, notamment le facteur `sqrt(1,08)` autour de l'ellipsoïde avant intersection avec le bac étendu ; cette enveloppe n'autorise pas à intégrer toute la bbox comme liquide. Centres déplacés, anisotropie, LOD et ptR jusqu'à80 rendent l'index canonique h28 insuffisant. Les listes devront être exhaustives sans limite40/64. Choisir la structure, compter les occurrences de bbox/cellules et refuser le candidat avant allocation si elles dépassent la capacité/budget déclarés ; aucune troncature silencieuse.

## Option d'index à un lien par centre final, à évaluer

Une alternative au multi-lien bbox est un head par cellule et **un lien par descripteur**, classé sur son centre final adhéré/lissé. Une passe GPU réduit un reach conservateur maximal par axe à partir des vrais extents, avec enveloppe du clip1,08 et erreur d'arrondi bornée : `reachAxis >= sqrt(1,08)*extentAxis`. Le centre brut PV n'est pas la clef. Le reach et son identité appartiennent à la même publication des descripteurs ; un ancien maximum ne peut certifier un nouvel index.

Pour un point, la recherche visite toutes les cellules pouvant contenir un centre dans point±reach ; pour un segment, celles de la bbox du segment élargie de reach. Chaque candidat subit ensuite son propre test bbox puis la vraie quadratique/clip, pas un test liquide sur cette enveloppe. Avec une grille directe, chaque cellule n'est visitée qu'une fois ; si le choix final est un hash, les buckets issus de cette plage doivent être dédupliqués. Les listes vont au sentinel sans quota de voisins. Les intervalles des candidats seront ensuite unionnés sans double intégration des recouvrements ; leur stockage/tri ou algorithme de balayage doit avoir une capacité/budget et un refus explicites.

Avantage possible : cardinalité exactement CAPdescripteurs pour les liens, au lieu d'une somme variable d'occupations bbox. Coût possible : un seul proxy très étendu élargit les queries de tous les autres ; une liste exhaustive ou des parcours de cellules vides peuvent devenir très coûteux. Un reach GPU simplement observé n'est pas une borne certifiée de l'ellipsoïde : il faut traiter inversion dégénérée, NaN/overflow, arrondis des extents et domaines de clipping. Une borne refusée ne peut être clampée pour accélérer la query. Le compteur de cellules/candidats peut diagnosticer le coût mais ne doit pas tronquer un résultat déclaré complet.

Ledger candidat à chiffrer : descripteurs exacts + heads4Hproxy + links4Cproxy + réduction reach/census/état et staging de qualification, en plus de M4/AB/anciens owners. Domaine d'index des **centres finaux** et domaine de leurs bounds sont distincts du domaine de support A/B ; tout dépassement doit être déclaré avant consommation. Un reach reçu uniquement après GPU ne permet pas de promettre une nouvelle allocation sans préflight : prévoir un domaine/budget déjà admis et une certification GPU dans ce domaine, ou une transaction préparatoire validée avant publication. Les queries peuvent lire le reach certifié sur GPU sans map par frame après cette admission.

Aucune des deux structures n'est choisie ici. La prochaine étape concrète est l'acquisition des descripteurs effectifs, l'observation de leurs extents/reach et l'audit de leur support A/B, avec preuves et coût/budget déclarés. Elle ne clôt ni G ni O.

## Support de concentration et qualification suivante

La future union géométrique restera indépendante de c : champ Biso plus intervalles exacts/provenance des proxies admissibles. Sur chaque segment retenu, c doit provenir d'A/B interpolés depuis PV/alive/matière pleine CAP, avec les mêmes masquages solides. Le support est mesuré contre Bsupport1e−4 sur tout le segment selon les budgets contractuels ; un proxy dépassant ce support donne unresolved, jamais `c(own)`, c(surface), nearest-ID ou extension fantôme d'A/B. L'absence de support peut être réelle même pour un proxy historiquement affiché et doit rester visible dans la couverture utile.

La preuve suivante devra comparer descripteurs/roots/clips aux producteurs front/back réels, conserver leurs équations et images historiques, puis mesurer union/support et statut par composante/poids radiométrique/panache. Cas nécessaires : nominal/aniso, isolés et chaîne de gouttes, airborne tap, sélection>32k et bulk exclu du fragment, stride explicite, wallAdhesion, frontière/clip1,08, resetpaused dérivés invalides, croissance/rebind, changements guide/caméra/options. Rouge discriminant : substitution du slot canonique au centre lissé, omission du clip1,08, contamination de la géométrie par c et usage c(own). Les assertions et tolérances contractuelles restent inchangées.

Aucune Snell supplémentaire n'est inventée sur les frontières de l'union. La radiométrie O et la certification des contacts/continuations restent des étapes distinctes. Le consommateur legacy entier demeure disponible tant qu'un composant est non admis/non résolu, et c=0 conserve la branche historique exacte.
