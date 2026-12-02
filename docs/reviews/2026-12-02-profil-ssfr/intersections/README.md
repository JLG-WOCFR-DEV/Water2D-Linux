# Accélération des intersections des maillages

La traversée du BVH calcule les intervalles des trois axes ensemble. Les axes parallèles au rayon sont repérés une fois par rayon. Une origine extérieure à une boîte sur un axe parallèle écarte cette boîte. Pour les autres axes, on conserve la division directe et le même intervalle de recherche. Le calcul de la normale, de la rugosité et de la couleur a lieu après la traversée, sur le triangle gagnant.

## Lâcher de planche à +25°

GTX 1070, adaptateur matériel Pascal, rendu SSFR à 1280 × 800. 4 000 particules, robinet fermé, même scène que le profilage précédent. Chaque état de simulation alimente les deux shaders. Quatre passes par version et par état, dans un ordre tournant, avec les mêmes entrées et les mêmes formats de sortie. Les temps ci-dessous résument les médianes de ces répétitions par état.

| Mesure de la passe shade | Avant | Après |
|---|---:|---:|
| Médiane sur les 36 images | 14,40 ms | 10,57 ms |
| p95 sur les 36 images | 17,08 ms | 13,28 ms |
| Médiane sur les huit premières images de lame | 14,28 ms | 10,38 ms |

Le gain médian apparié sur le lâcher est de 3,87 ms. Le p95 porte sur l’échantillon du lâcher et les durées couvrent la passe d’ombrage GPU.

Les sorties couleur et profondeur opaque concordent bit à bit pour chacun des 36 états, soit 36 864 000 pixels comparés pour chaque sortie. La profondeur opaque sert au masquage de l’écume. Les captures finales concordent aussi pour quatre images du lâcher et pour trois vues du même état (face, côté, sous l’eau), avec l’historique temporel initialisé de la même façon pour chaque capture.

## Reproduction

Après construction de `dist` avec Portly, lancer le harnais dans une tâche Portly temporaire depuis la racine du dépôt. Le shader de référence reconstruit dans la page porte le même SHA-256 que celui du profilage précédent.

```sh
node docs/reviews/2026-12-02-profil-ssfr/intersections/compare.mjs dist /tmp/intersections.json docs/reviews/2026-12-02-profil-ssfr/intersections/before.wgsl
```

[Mesures et contrôles par image](mesures.json) · [Harnais](compare.mjs) · [Extrait WGSL de référence](before.wgsl)

## Contrôles d’intégration

Compilation et comparaison SSFR par le job Portly `tmp_7bdb1544`. Autotest GPU hybride avec canard et rocher réussi. Le premier autotest heightfield, limité à trois images, s’est arrêté avant le déplacement du canard. Le scénario heightfield de 90 images observe le déplacement et passe avec les mêmes shaders (`tmp_45ee6b64`).
