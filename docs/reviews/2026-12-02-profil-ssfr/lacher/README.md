# Intersections, réfraction et reflets du lâcher de planche

Mesures des timestamps WebGPU sur une GTX 1070 (Pascal, Chromium headless avec Vulkan). Bassin PBF/SSFR de 1280 × 800, 4 000 particules, planche à +25°, robinet fermé. Paramètres repris du premier profilage de la planche. Après 24 pas de stabilisation, le centre de la planche est placé à 37 unités au-dessus du niveau d’eau mesuré, avec une vitesse verticale de −160 et horizontale de +138. Les 36 états sont espacés de 1/60 s.

À chaque état, le harnais joue la passe d’ombrage avec les mêmes textures de profondeur et d’épaisseur, la même caméra et les mêmes tampons de simulation. Il utilise deux textures de sortie de même format et de mêmes dimensions que celles du rendu normal. Les huit combinaisons des trois retraits et une variante à matériaux primaires simplifiés sont chronométrées deux fois chacune dans un ordre tournant. Le timestamp d’ombrage du rendu normal sert de contrôle. Le temps zéro correspond à la première présence de la lame dans le tampon d’écume.

| Masque | Travail retiré |
|---:|---|
| 0 | Passe complète, pipeline de production |
| 1 | Intersections du rayon caméra avec les objets, solides, rochers, cadre, robinet et décor d’atelier, et calcul du matériau aux points touchés |
| 2 | Couleur du rayon transmis à travers la surface, y compris les intersections empruntées par ce rayon. La loi de Snell et les termes qu’elle partage avec la réflexion restent évalués selon le besoin du shader |
| 4 | Réflexion de la scène à la surface, reflets directs du soleil et des lampes. Les reflets des matériaux opaques et du verre appartiennent à d’autres chemins |
| 3, 5, 6, 7 | Combinaisons des retraits précédents selon les bits du masque |
| 8 | Couleur constante aux intersections primaires du masque 1. La sélection des intersections, leur profondeur et la ligne de contact restent actives |

Le sol, la recherche de la surface libre et le verre du bac restent dans le chemin commun. Le retrait des intersections primaires peut modifier quels pixels composent l’eau. La différence entre masques 8 et 1 estime la part des intersections et du contact avec des matériaux simplifiés. Le compilateur peut réorganiser la passe selon le masque et les retraits peuvent se recouvrir. Ces deltas mesurent des chemins de rendu, avec les travaux partagés qu’ils déclenchent.

## Reproduction

À la racine du dépôt, après construction de `dist` avec Portly, lancer le harnais ci-dessous via une tâche Portly temporaire. Il ouvre un Chromium headless et sert les fichiers avec l’interception des requêtes Playwright. Le shader modifié existe dans la page de mesure.

```sh
node docs/reviews/2026-12-02-profil-ssfr/lacher/measure.mjs dist /tmp/ssfr-lacher.json
```

## Résultats

Chaque valeur est la médiane des différences appariées par état. La colonne « apparition de la lame » couvre les huit premières images à partir du premier état contenant la lame. Le rendu normal mesure 14,46 ms en médiane sur les 36 états. Le pipeline complet rejoué mesure 14,43 ms, avec un écart médian de 0,17 ms entre les deux répétitions par état.

| Terme | 36 images | Apparition de la lame |
|---|---:|---:|
| Intersections primaires et contact, avec matériaux simplifiés (8 − 1) | 6,86 ms | 6,96 ms |
| Évaluation des matériaux primaires (0 − 8) | 1,31 ms | 1,27 ms |
| Réfraction de l’eau (0 − 2) | 1,45 ms | 1,61 ms |
| Reflets de l’eau (0 − 4) | 1,55 ms | 1,57 ms |

Sur les 36 images, le retrait du chemin primaire complet réduit la médiane appariée de 8,17 ms. Retirer les trois chemins ensemble donne 12,00 ms, avec une interaction médiane de 0,69 ms par rapport à la somme des trois retraits individuels. La piste prioritaire est le chemin primaire des objets et du décor. Les durées portent sur une passe GPU d’un lâcher, sur un adaptateur.

[Mesures par image](images.csv) · [Timestamps bruts, SHA du WGSL et télémétrie](timestamps.json) · [Harnais](measure.mjs)
