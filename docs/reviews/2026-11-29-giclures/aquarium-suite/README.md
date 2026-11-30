# Tenue de la nappe de l’aquarium

[Film au ralenti ×6](aquarium.mp4) · [Mesures par tick](mesures.csv) · [Protocole initial](../nappes/README.md)

Les trois colonnes montrent la version précédente de Water2D, la version corrigée et Particles4All. Les points du haut proviennent des positions GPU dans la même projection orthographique. En bas, chaque application reconstruit sa propre surface SSFR. Le film suit 49 états consécutifs, de 0 à 800 ms de temps simulé, enregistrés sur une GTX 1070 avec Chromium sans fenêtre.

| Temps après le splash | Version précédente, attachées / crête | Aquarium corrigé | Particles4All |
|---|---:|---:|---:|
| 200 ms | 94 / 156 | 159 / 161 | 231 / 231 |
| 400 ms | 31 / 149 | 117 / 120 | 245 / 245 |
| 600 ms | 0 / 108 | 58 / 61 | 2 / 2 |

La crête comprend les particules au-delà du niveau de référence augmenté d’un espacement. Le niveau de référence Water2D reste le 99e centile initial du premier protocole, commun aux deux versions. Particles4All utilise celui de son bassin stabilisé pour cette prise. La connexion au volume principal utilise un rayon de 28 unités dans les trois cas. À 400 ms, 117 particules de la nouvelle crête ont aussi deux voisines dans des directions non colinéaires et sont attachées au bain. Les trois autres sont isolées. Au même instant, le point le plus haut est à 289 unités, contre 296 dans la version précédente et 245 chez Particles4All. Les niveaux au repos diffèrent. À trois secondes, les trois bains ont retrouvé un groupe unique.

Les deux versions de Water2D utilisent les mêmes 6 000 particules, la même graine, le même geste et les mêmes paramètres de rendu. La correction ajuste l’amortissement de la vitesse relative en extension et la force de rappel entre voisines étirées dans le bassin. Le réglage retenu (raideur 480, taux d’amortissement 40, plafond par paire 0,22 avant pondération) a maintenu la nappe tout en laissant partir des gouttes. L’essai à raideur 920 et plafond 0,17 gardait toutes les particules attachées à 400 ms. L’ancien réglage de la scène Water Ball reste sélectionné pour sa population sphérique. Le contrôle de régression exerce les deux scènes, puis impose une crête d’au moins 65 particules, attachée à plus de 75 % à 400 ms dans l’aquarium.

La référence exécute le solveur publié avec les paramètres de cohésion et d’itération du profil *small*, une gravité et un rayon d’impulsion convertis aux unités du bac, sans corps solide mobile. L’eau de référence se stabilise trois secondes avant le splash, celle de Water2D une seconde. Les positions, le déclenchement et le temps de lecture sont indépendants de la vitesse du lecteur vidéo. Le rendu SSFR de référence utilise l’environnement HDR livré avec le dépôt. Cette comparaison porte sur un geste et une géométrie de bac. [Sources Particles4All](https://github.com/matsuoka-601/Particles4All/tree/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0).
