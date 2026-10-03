# RT3 — revue du correctif produit et des tests

3 octobre 2026, Astra. Revue statique du diff contre `15c6317af476d93ead3e8fd2dbb0411f6d75d3e5`, des tests figés et du rapport rouge antérieur. Aucun runtime lancé par le reviewer.

**Avis source favorable pour la validation logicielle parent.** Aucun bloqueur concret identifié dans ce correctif borné. Le succès logiciel après correction, les maps réelles GPU et la recette UI restent à produire ; cet avis ne les anticipe pas.

| Fichier relu | SHA256 |
| --- | --- |
| `src/sim3d.ts` | `250513687e11ac0c24f4a95aca82adfe7b8d12c8ce1c50968aebe8688fb1df2c` |
| `tests/sim3dPassiveInk.test.ts` | `c6f509347d953b3cf44e3d5d32d3a2331948519384622811f17802aa4bed6940` |
| `tests/pausedScene3d.test.ts` | `b7ed5c0efd6943ce55e5b5730993426df06d5c5f54ebca7be64cdfeb351abe11` |

## Produit

Le helper de publication est appelé aux trois frontières finales : spawn, canonical après ses overrides/son corps d'impact, traction après son seed direct. Il écrit les stats0/5=N, les autres mots nuls, puis les colonnes de surface nulles. Niveau mesuré, erreurs de densité, streak et sélection de rendu hôte retrouvent l'état initial déclaré. Les écritures physiques existantes, le reset matière et ses révisions restent à leur place ; aucun await ou dispatch nouveau n'est ajouté au seed.

Les deux scratches hôte dédiés sont créés à la demande puis réutilisés :16 et256 u32, soit1 088B. Le scratch zéro du pas est distinct. Aucun buffer/texture/pipeline/staging GPU n'est créé par le correctif ; les WGSL et les formules physiques sont inchangés.

Le poll capture séparément l'admissibilité de copier corps/roches depuis le GPU et la recontrôle après map. Un domaine dirty au départ n'est pas copié ; s'il devient dirty avant livraison, ses anciennes valeurs ne sont pas republiées. Les domaines propres gardent leur comportement historique. Aucune écriture forcée de corps/roches au seed ne contourne leur autorité hôte.

La condition `u[7]>0` empêche d'adapter les itérations à partir d'un seed sans échantillons de densité. Les seuils et calculs de la branche avec échantillons sont inchangés. Les gardes génération/fermeture/lease restent avant `getMappedRange` ; le reset ne supprime pas la promesse de poll ni son état busy. Les invalidations M4 précédant l'attente de lease ne sont pas modifiées.

Ces gardes sont relues pour le périmètre du contrat : reset et sous-domaines qui restent dirty lors de la livraison. Elles ne constituent pas une nouvelle qualification générale de toutes les mutations d'objets, rebinds ou changements de renderer concurrents.

## Tests discriminants et rouge acquis

Les nouvelles paramétrisations développent **19 cas RT3 effectifs**. Elles utilisent les vraies méthodes Sim3D de seed/poll, une queue qui conserve les octets et de vraies promesses JavaScript retenues. Les kernels compute ne sont pas évalués dans cette fixture ; ces tests sont des preuves de publication/orchestration hôte, pas des preuves de transport GPU.

Le parent a exécuté le rouge `tmp_84db9801`, code1 :35 tests ciblés,19 verts et16 rouges, produit de référence inchangé. Les échecs couvrent notamment le census réduit OFF/ON, canonical/traction, adaptation sans échantillons, corps/roches dirty et admission de deux naissances après poll. [red-tests.json](red-tests.json) et [red-software-result.json](red-software-result.json) conservent ce résultat.

Les assertions ne se limitent pas à la présence du helper : elles confrontent les64 octets de stats et1 024 octets de colonnes, le census alive, les champs hôte et les octets physiques avant/après poll. Le test canonical impact conserve réellement le corps et sa vitesse initiale−720. Les41 polls sans simulation distinguent absence d'échantillons et adaptation historique ; un cas avec échantillon garde cette dernière branche.

Les lectures retenues testent le rejet d'un ancien poll OFF et d'un snapshot ON avant accès à la plage, puis la libération de l'état busy/lease et une lecture courante. Ce sont des maps simulées : la campagne GPU devra encore retenir des maps matériellement terminées. Les tests d'admission et de scratch arrêtent explicitement l'exécution avant les kernels et ne prétendent pas prouver leurs naissances.

Les tests antérieurs gardent leurs assertions. Le changement dans la fixture de scène en pause ajoute seulement les deux buffers désormais consommés par la vraie API de seed. Aucun oracle ou seuil numérique ancien n'est réécrit pour le correctif.

## Suite et limites

Le parent peut lancer lint/build/suite entière sur ce gel. Un succès logiciel autorisera seulement ensuite la revue et la campagne ciblée GPU/API OFF/ON600/12 000, avec poll avant pas, puis les deux parcours UI à pause prévus au plan. Aucun replay M5, nouveau support h28, G/O, autre solveur/GPU, FPS ou OOM n'est inclus.

Document GEL après rédaction. Le défaut reset→poll demeure « correctif préparé » tant que les nouvelles preuves après correction ne sont pas closes.
