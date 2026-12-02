# Rayons primaires du cadre et du robinet en raster

La passe `shade` du rendu SSFR prenait 10,6 ms sur 12 ms de rendu GPU, d'après [le profil du 2 décembre](../2026-12-02-atelier-cadence/README.md). Pour chaque pixel, son rayon primaire parcourait le BVH du cadre puis celui du robinet. Une passe raster dessine maintenant ces deux maillages avant `shade`, qui lit le résultat au lieu de les parcourir.

Toutes les mesures ont été prises sur une GTX 1070, avec Chromium sans fenêtre et Vulkan, en 1 280 × 800, sur le lâcher de la planche à +25° (4 000 particules).

## Ce qui change

- **`src/sceneRaster3d.ts`.** Le vertex shader lit les triangles du cadre et du robinet directement dans le tampon partagé de `SceneAsset3D`. Il les place avec les mêmes transformations et les mêmes règles de visibilité que `tankAssetSurface` et `tapSurface`. La projection ajoute la gigue TAA que `shade` retire de ses rayons : chaque point tombe ainsi sur le pixel dont le rayon le touche.
- **Trois cibles, à la résolution de `shade` :**
  - `rgba32float` : distance le long du rayon, type, rugosité, métal ;
  - `rgba16float` : normale tournée vers la caméra, sélection ;
  - `rgba8unorm-srgb` : couleur, texture appliquée.

  La profondeur est un `depth32float` inversé.
- **`shade` (variante `rasterPrimary`).** Le rayon primaire garde le plus proche entre le raster et la géométrie analytique déjà touchée (sol, estrade, studio, corps, rochers). La réfraction et la réflexion parcourent toujours le BVH.
- **`Render3D`.** Les cibles entrent dans la transaction de redimensionnement et dans le budget des cibles redimensionnables (+32 octets par pixel, soit 33 Mo en 1 280 × 800). Le SSFR et l'hybride en profitent tous les deux. Le paramètre `?primaryraster=0` rétablit le parcours BVH pour comparer.

## Gain

Quatre passages alternés (BVH, raster, raster, BVH), 36 images chacun, timestamps WebGPU par passe. [Mesures](passes-ab.json) · [Harnais](ab.mjs)

| Médiane | BVH | Raster |
|---|---:|---:|
| Passe `shade` | 10,53 et 10,64 ms | 6,21 et 6,15 ms |
| Passe raster | — | 0,20 ms |
| Rendu GPU complet (somme des passes) | 11,99 et 12,09 ms | 7,86 et 7,80 ms |
| Même somme, 95ᵉ centile | 14,84 et 15,04 ms | 11,19 et 11,30 ms |

En hybride, `shade` passe de 11,28 à 6,71 ms. Avec le bac invisible, où seul le robinet reste, de 6,18 à 5,05 ms.

Cadence interactive avec une cible de 60 images/s, mesurée avec le harnais de cadence du 2 décembre, qui inclut le solveur, le rendu et l'attente de fin de file. [Mesures](cadence-60.json) · [Harnais](cadence.mjs)

| | BVH | Raster |
|---|---:|---:|
| Durée de lot, médiane | 19,2 et 19,6 ms | 12,6 et 12,3 ms |
| Durée de lot, 95ᵉ centile | 21,0 et 22,0 ms | 15,6 et 15,1 ms |
| Intervalle entre images, médiane | 33,8 et 34,0 ms | 16,6 et 16,4 ms |
| Images pour 36 pas de simulation | 19 | 36 et 35 |

Avec le BVH, le lot dépassait 16,7 ms et l'application ne rendait qu'une image pour deux pas, soit 30 images/s. Avec le raster, elle en rend une par pas, soit 60 images/s. L'écart au 95ᵉ centile de l'intervalle (20,5 et 23,7 ms) reste à examiner.

## Fidélité

![Même vue, BVH à gauche, raster à droite](bvh-raster-meme-vue.png)

Pour une comparaison exacte, le harnais [meme-etat.mjs](meme-etat.mjs) rend sur le même état, dans la même image, le shader raster et le shader BVH. Il refait la passe raster juste avant et relit les pixels avant le TAA. Sur quatre caméras et six états chacune, 0,001 à 0,8 % des pixels diffèrent de plus de 5/255. [Mesures](meme-etat.json)

Ces écarts se concentrent sur les montants verticaux du cadre. Le maillage y a des faces confondues de deux matériaux, que les deux méthodes départagent au gré des arrondis. Le moucheté qui en résulte est même plus marqué avec le BVH (à droite) :

![Montant avant droit, raster à gauche, BVH à droite](montant-raster-bvh.png)

Une profondeur `depth32float` inversée ne change rien à cet écart : ces faces sont vraiment confondues. La correction appartient à l'asset `tank`.

Bac invisible (en haut) et rendu hybride (en bas), BVH à gauche, raster à droite : le robinet reste visible sans le cadre, comme avant.

![Bac invisible et rendu hybride](bac-invisible-et-hybride.png)

## Vérifications

- Typecheck, lint, 1 333 tests (un ignoré) et compilation réussis. `tests/sceneRaster3d.test.ts` couvre les règles de visibilité, la projection, la variante de `shade`, le paramètre d'URL, le budget et l'ordre des dessins.
- Autotest GPU 3/3, navigation sur quatre scènes (dont l'hybride), smoke de la nappe (14,25 et 0,75, inchangés) et smoke de la planche réussis.
- Le smoke de la nappe déclenche maintenant le splash par le DOM. La barre compacte, modifiée dans le même arbre local, range ce bouton derrière « Plus » à 600 × 440.

## Suite possible

- **Corps flottants.** Le canard, la planche et le ballon sont encore intersectés analytiquement pour chaque pixel. Les passer dans la même passe raster est la prochaine piste de gain sur les rayons primaires.
- **Rayons secondaires.** La réfraction et la réflexion des pixels d'eau parcourent encore le BVH. Les ramener au G-buffer ou à la demi-résolution relève d'une autre mesure.
- **Faces confondues des montants.** À corriger dans l'asset `tank`.
- **Rendu heightfield.** Il a sa propre traversée et ne bénéficie pas de ce changement.
