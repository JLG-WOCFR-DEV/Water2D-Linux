# G1 — avis final borné sur le composant géométrique monde

3 octobre 2026. Revue Astra des sources et des rapports archivés, sans exécution par le reviewer. **Avis favorable dans le périmètre décrit ci-dessous ; condition de consolidation levée par le parent sous `tmp_aa927810`, code réel 0.** Aucun scope technique suivant n’est ouvert par cet avis ; le checkpoint est suivi de la pause demandée par l’utilisateur.

## Résultat de consolidation ajouté par le parent

**ACQUISE.** La reprise exacte CPU `tmp_aa927810` termine avec le code réel0 : [rapport](consolidation-result.json),98 paquets/builds/queries rejoués indépendamment,993 artefacts vérifiés dont436 bruts/271 466 592B,319sources/tests et37inputs gelés conformes. Aucun GPU ni pas physique n'est exécuté dans ce contrôle. Le premier job `tmp_a48c2de6` est devenu introuvable, PTY manquant et sans rapport final : aucun code de succès ou échec numérique ne lui est attribué ([reprise](consolidation-resume.json)). Le texte de revue ci-dessous conserve l'état de sa rédaction avant consolidation et ses formulations conditionnelles ; la condition est maintenant satisfaite. Sa [version initiale exacte](../../../output/playwright/ink-geometry-world/reviewer-original.md.source) est conservée sous SHA `fd40d43a4f4eee838537a1f023fc91e5c0425f44c035c055f1a0784ca15f02f4`. Aucune conclusion de périmètre n'est élargie.

## Périmètre réellement acquis

G1 construit un index GPU exhaustif des proxies du draw effectivement publié, puis répond à des requêtes monde par des unions d’intervalles de leur volume mathématique q≤1, avec les clips déclarés. Son autorité est le produit réel exact des valeurs f32 publiées G/sc. Les endpoints complets sont encadrés ; les indécisions et épuisements restent typés et non consommables. Ce composant est accessible par un owner produit transactionnel et une interface shader, sans lecture hôte par frame nécessaire à son calcul.

Il ne représente pas encore tout le liquide. La branche raster 1<q≤1,08, le raccord owner1/owner2, le bulk et le guide HF, les opaques et leur visibilité ne sont pas résolus par cette union. Les statuts globaux restent `liquidStatus: unresolved` et `visibilityStatus: not-evaluated`. Aucun rayon historique, gagnant back MAX, Snell, Beer, concentration, image ou panache n’est qualifié ici. Le manque de composition h28 constaté précédemment reste ouvert ; aucun nouveau rayon de noyau n’a été choisi.

Le shader source final `src/inkGeometryWgsl3d.ts` porte le SHA `5bc692c5a713349db21480255c98950813f6fc31dfa60a8530c229f7d02c93cd`. Le logiciel `tmp_7d4df095`, code 0, est consigné dans `software-result-1791028876634.json` : lint, typecheck, build, 1 228 tests / 158 fichiers, 319 empreintes sources/tests et 37 inputs stables. Les 40 références pures déjà acquises sont réutilisées sous contrôle exact de leurs inputs et de leur rapport, sans leur attribuer une nouvelle exécution.

Les trois rapports matériels sélectionnés ont le même rapport logiciel et conservent sources/inputs inchangés et zéro erreur GPU/page :

| Scope | Job parent | Rapport immuable |
|---|---|---|
| Fixtures | `tmp_1c85774f`, code 0 | `gpu-result-fixtures-2026-10-03T12-02-05-297Z-3688253f-e861-40cb-a064-54c54e3acf91.json` |
| Nominal | `tmp_23ea7ac4`, code 0 | `gpu-result-nominal-2026-10-03T12-02-33-423Z-5f0d7093-e1fb-42b1-8a80-297df5e77f81.json` |
| Croissance | `tmp_2b7a4e0a`, succès déclaré par le parent et JSON vert | `gpu-result-growth-2026-10-03T12-07-16-190Z-c6bfc521-f79c-476a-a8a0-236c505bf72f.json` |

Les inventaires de ces rapports totalisent 436 bruts, 384 métadonnées et 12 archives WGSL ; ce dernier nombre ne signifie pas douze chaînes différentes. La vérification indépendante de toutes leurs tailles et empreintes relève de la consolidation encore attendue.

## Fixtures et utilité nominale

Les 29 cas synthétiques utilisent les noyaux partagés réels. Les minima prédéclarés sont satisfaits, notamment sphère, anisotropie, recouvrement transitif, deux poches dans les deux sens, clips, tail32769, stride et voisinage dense129. Le test q1,08 ne transforme pas ce cap raster en volume q≤1. Les quatre épuisements réduits produisent les refus attendus : nodes/leaves/components `budget`, roots `roots`. Le résultat partiel conservé par l’épuisement components ne devient pas consommable.

Les tangences, quasi-tangences, le petit gap positif et le contact symbolique restent refusés dans leurs sorties matérielles ; rayon de lèvre exactement22 reste `unresolved/lip`, matrices singulières et cas subnormal concernés `unsupported/matrix`. Un comparateur vert sur ces cas qualifie le refus explicite, pas une résolution de leur géométrie.

Le nominal comporte quatre devices frais Apple Metal, 600/12 000 vivants réels × SSFR/hybride, avec ptR15/32 et états clairs/injectés : 16 observations, chacune évaluée aux budgets nominal et doublé. Pour **un budget**, les 328 requêtes cumulées donnent 150 complètes, dont 118 non vides, et 178 refusées : 166 `roots`, 12 `ordering`. Les 32 autres complètes sont vides. Le budget doublé donne les mêmes comptes et statuts ; les sorties complètes comparées ont topologies compatibles, endpoints et longueurs dont les enclosures s’intersectent, chacun confronté séparément à la référence indépendante.

| Population / renderer | ptR15 utiles / déclarées | ptR32 utiles / déclarées |
|---|---:|---:|
| 600 SSFR | 14/20 | 8/20 |
| 600 hybride | 11/16 | 11/20 |
| 12 000 SSFR | 4/22 | **0/22** |
| 12 000 hybride | 11/22 | **0/22** |

Cette table vaut pour chacun des états clair/injecté et chacun des budgets ; ces répétitions sur la même géométrie ne constituent pas des trajectoires indépendantes. **À 12 000 et ptR32, aucune requête complète n’est acquise**, dans les deux renderers : 20 refus de racines et deux d’ordre par observation. Le minimum utile par couple est atteint grâce à ptR15 uniquement. Le doublement des budgets ne supprime pas ces indécisions numériques. Ce taux de refus est une limite importante pour le futur consommateur optique, pas une preuve de couverture générale.

Huit paires claire/encre conservent bit exactement PV/alive/parts/G/index/wave/draw, descripteurs, clips et nœuds d’index ainsi que la déclaration des requêtes, tandis que Q passe de zéro à une valeur positive. Les vitesses ne sont pas archivées. Aucun endpoint complet du nominal ne porte le bit de rôle guide4 ; sa présence dans une mire synthétique ne qualifie pas son raccord dans le vrai nominal hybride. L’absence de ressources et de passes G par défaut est contrôlée dans la recette ; aucune neutralité pixel ou capture applicative nouvelle n’est revendiquée.

## Croissance et tail

La vraie transaction passe de CAP12 000 à36 096, en conservant 12 000 vivants et l’époque matière. Les groupes candidats sont préparés sous les scopes de Sim ; le premier preflight courant réussit sans reprepare après adoption. L’absence d’allocation dans le commit repose sur la revue statique, le rapport indique explicitement que ce compteur n’est pas instrumenté. Les anciens owners restent vivants lors de la vérification de l’ancien handle, qui refuse `stale`, puis sont détruits.

Les préfixes pleine ancienne CAP PV/alive/matière/parts/G/index sont bit exacts avant/après croissance, avant le reset distinct. Q vaut **0 puis0** : cette recette ne prouve pas la conservation d’une charge colorée non nulle pendant croissance. Les vitesses ne sont pas archivées.

Un reset distinct suivi de trois pas produit 32 770 vivants. Les draws réels sélectionné, normal et stride4 comportent respectivement 20 356, 32 770 et8 193 instances, avec données canoniques invariantes entre ces trois observations. Les requêtes donnent respectivement 10/22, 5/22 et8/22 intervalles non vides complets, identiques en comptes au budget doublé. Le slot32769 est vivant et présent dans le paquet normal et l’index ; **aucun endpoint complet n’est attribué à pi32769**. Le flag `tailQueriesUseful` exprime l’utilité des requêtes de ces scènes, sans promettre un intervalle complet du porteur tail lui-même.

## Mémoire et nettoyage

Les maxima ci-dessous sont reconstruits à partir des plans, tailles réellement archivées et ordre de vie des ressources. Les simples `reservationSamples` de H omettent l’owner proxy, ajouté séparément lors de l’admission ; leurs maxima seuls ne sont pas le total commun.

| Phase la plus chargée | Résident commun | Pic simultané commun |
|---|---:|---:|
| Nominal hybride, CAP12 000 | 10 858 736 B | 16 925 632 B |
| Growth/tail, CAP36 096 | 28 207 616 B | 48 436 704 B |

Au pic tail, le résident comprend M4 1 927 360 B, proxy2 888 256 B, G nominal8 139 360 B, G doublé9 187 936 B, copie source et contrôles6 064 704 B. Coexistent les deux stages de paquets14 164 544 B et le stage source6 064 544 B. Les stages internes des requêtes arrivent après destruction de la copie source et libération du stage paquet correspondant : 22×16 448 B ou22×32 832 B ne dépassent pas ce pic. Les stages DI permanents sont déjà inclus dans les plans résidents. L’admission conservatrice de la transaction ancien+candidat est17 649 856 B, inférieure au pic ultérieur de mesure.

Ces comptes restent sous32/64 Mio communs et8/16 Mio matière. Les ressources physiques Sim, le renderer, les copies hôte et la mémoire pilote restent séparés. Ce calcul est une borne de ressources logiques de la recette ; il ne constitue ni une mesure pilote ni une preuve d’OOM matériel.

Les buffers privés G/g1 et les copies d’oracle examinés sont détruits, les réservations privées reviennent à zéro. Les buffers historiques de Sim gérés par le device ne doivent pas être présentés comme des destructions individuelles instrumentées lorsqu’ils ne le sont pas. La croissance acquiert le refus d’une publication périmée après adoption ; elle ne constitue pas une nouvelle campagne exhaustive de lifecycle GPU, de maps retenues, d’abort ou de perte matérielle. Les tests logiciels ne remplacent pas cette qualification.

## Conclusion bornée

Sous réserve de la consolidation, le checkpoint est favorable comme **composant produit de requêtes monde sur les volumes q≤1 des proxies publiés**, avec index exhaustif, refus conservateurs, indépendance à l’encre sur snapshots et croissance transactionnelle dans les cas observés. Les rouges logiciels et matériels, la sonde instrumentée distincte et le premier vert fixtures restent archivés sous leurs propres SHA ; aucun résultat ancien n’est réattribué à la version finale.

L’objectif de panache volumique M5 n’est pas atteint. Couverture numérique insuffisante à12k/ptR32, liquide complet, raccord guide/opaques, visibilité, composition h28 complète, back/rayons natifs, Beer et radiométrie O, image/app, temporalité, autres GPU et performance restent ouverts. Aucun gain FPS, p95, huile/sang actif ou déploiement n’est déduit. Après mise à jour du statut de consolidation par le parent, aucun travail technique suivant n’est engagé par le reviewer.
