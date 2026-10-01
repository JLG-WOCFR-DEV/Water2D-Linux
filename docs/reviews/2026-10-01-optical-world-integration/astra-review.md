# R31-b — revue indépendante Astra

## Avis avant exécution GPU

Avis initial du 1er octobre, actualisé le 2 octobre 2026 avant checkpoint : **favorable au lancement de la campagne bornée**, après lecture du consommateur, de l'oracle et du harnais. Cet avis autorise la qualification ; il ne constitue pas son résultat. Aucun job CPU/GPU ou serveur lancé par le relecteur. Les jobs ciblés rapportés `tmp_9be8a438`, `tmp_186e8186` et `tmp_ffd28565` sont annoncés code 0, typecheck/lint et 25 tests ; ils n'ont pas été rejoués ici. La validation CPU globale et le checkpoint commit/push demandés par l'utilisateur sont coordonnés séparément par le parent. Aucune exécution GPU R31-b n'est revendiquée à cet état.

Sources lues (SHA-256) :

| Fichier | SHA-256 |
|---|---|
| `src/opticalWorldTransport.ts` | `73ce5bb09b4de8c7627740f92c2ef7df07f8a5fca1f29417caa10ea4fc6b8d3f` |
| `oracle.mjs` | `b91a5b6a9a99ba9f133e22c358c658847deabe2e6f3a96673ae4ce6517405a7b` |
| `browser-probe.mjs` | `1b83a8b808ca0336b3c00c061e5b261c28394007f14de497703b63d42719e9f9` |
| `probe.mjs` | `e2f9315cca8e046e2810f33e673379979785e89035d9050e730d0b3e9d4c3803` |

Les hashes transport `96b8d2…` et harnais `c867cd…` de l'avis initial sont remplacés après audit ciblé des ajouts : arrêt opaque immédiat si l'origine est dans un solide, refus des résultats complets non finis, mires opaque avant eau/départ solide/angle critique quantifié, et emploi du `gpuDeviceDescriptor(adapter)` existant. Ce descripteur demande au plus 16 storage buffers par stage, borné par la capacité annoncée ; il n'introduit aucune option de mesure ni modification d'une constante produit. Il est enregistré dans le rapport à venir. Oracle et lanceur sont inchangés.

## Points corrigés au cours de la revue

- La factory possède le champ reconstruit ou injecté ; aucun handle de reconstruction n'est publié. Rayons et paramètres sont copiés avant les attentes. Le snapshot de lecture copie les nœuds et conserve une grille figée. Destruction et réentrance sont gardées.
- La reprise utilise une interrogation GPU bilatérale, une seule frontière source compatible et des signes stricts aux extrémités. Le tube d'incertitude couvre les arrondis de centre, projection et seed. Le minimum de dérivée directionnelle est borné aux coins des sous-boîtes des cellules traversées, y compris les cellules voisines ; les marges dépendent des amplitudes nodales et du conditionnement des coordonnées. Les cas ambigus sont refusés.
- Les grilles B2 exigent minimum et pas exactement représentables en f32. Les directions primaires sont normalisées puis quantifiées. La correction de longueur du préfixe et les bornes géométrique/liquide sont consignées. L'avance réelle, ses marges, la borne du chemin et le receveur sont vérifiés avant publication du seed.
- La requête terminale arrondit la borne vers le haut en f32 pour ne pas laisser de queue non interrogée. La borne exacte reste prioritaire sur un événement reçu au-delà ; longueur d'eau et point terminal sont clippés à cette borne. Une limite de trajet avant le receveur ne produit pas de radiance complète.
- L'oracle CPU ne supprime plus tous les événements proches de zéro. Il isole une seule frontière source bilatéralement, vérifie normale/côté et utilise une dérivée scalaire non normalisée pour son budget d'erreur. Une ambiguïté retourne un refus.
- Un départ strictement dans le solide termine à l'origine avec radiance nulle et distance zéro. Le garde de finitude du consommateur couvre les résultats complets ; le harnais vérifie également les scalaires, points et directions de l'oracle. La mire critique vise la direction après quantification f32 : TIR complète ou refus explicite sont admis, sans prétendre représenter une égalité réelle exacte sur toutes les architectures.

## Indépendance et portée des preuves demandées

L'oracle des dix chemins lit une copie du champ réellement reconstruit par le GPU. Cela contrôle les intersections et le transport sur **les mêmes nœuds**, pas l'exactitude de la reconstruction particules→champ ; cette dernière relève des preuves R31-a. Ses intersections utilisent les slabs par cellule et Cardano de l'oracle R31-a, distincts du DDA et de la subdivision aux extrema du GPU. La direction réfractée est reconstruite par angles et loi des sinus. La reprise CPU vise ces rayons bien séparés ; elle n'est pas déclarée oracle universel des racines presque multiples.

Les mires analytiques contrôlent le chemin orchestré : lame plane oblique, longueur d'eau et destination, compensation des facteurs d'IOR, indices égaux, TIR suivie, départ dans l'eau, entrée exacte à zéro, opaque et refus près d'une interface ambiguë. La parité optique extrait les helpers WGSL réellement utilisés par le produit et distingue les IOR 1.33, 1.333 et 4/3.

Les gates exigent au moins une traversée PBF complète avec deux événements, une traversée de cavité et de deux amas avec quatre événements, et dix vues monde non vides. Les images B2 peuvent contenir des refus explicites ; leurs comptes et motifs doivent être conservés. Les gardes explicites de finitude ajoutées évitent de faire reposer l'acceptation sur les seules comparaisons `Math.abs(NaN) > tol` ; leurs résultats devront figurer dans la lecture du rapport.

B1 appelle les véritables renderers sur les snapshots figés et une HF réelle remise à zéro. Les écarts de masque et de normales sont des diagnostics ; les occlusions natives, l'orientation des normales et les modèles d'absorption différents interdisent de les présenter automatiquement comme erreurs du champ monde. L'acceptation visuelle et les résultats matériels restent à faire.

## Limites conservées

Prototype isolé, 512 particules au maximum, grille et nombre de requêtes bornés, orchestration CPU avec intersections GPU. Pas de bascule produit, de solveur nouveau, de qualification pleine population, de temporalité, de mesure p95, d'OOM matériel ou d'autres familles GPU. Le certificat et ses marges sont une politique conservatrice à éprouver sur ce domaine ; cette revue ne démontre pas une complétude générale IEEE de tous les champs trilineaires admissibles.
