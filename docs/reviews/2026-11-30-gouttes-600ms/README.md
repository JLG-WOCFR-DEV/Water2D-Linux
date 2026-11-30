# Les dernières gouttes à 600 ms

[Film des trois bassins au ralenti ×6, puis ×12 avec arrêt à 600 ms](aquarium.mp4) · [Mesures par image](mesures.csv)

Le film superpose un repère au niveau de repos augmenté de 16 unités, soit un espacement de particules. Les points orange dépassent ce repère. Le décompte inclut tout le bassin et les extrémités de nappe encore attachées. La rangée du bas montre la surface reconstruite par chaque moteur.

| Mesure | Aquarium précédent | Aquarium corrigé | Particles4All |
|---|---:|---:|---:|
| Hauteur maximale de la crête | 80,85 | 80,85 | 83,47 |
| Hauteur maximale de la pointe | 107,26 | 107,26 | 110,72 |
| Particules hautes à 550 ms | 37 | 37 | 94 |
| Particules hautes à 583 ms | 14 | 12 | 16 |
| Particules hautes à 600 ms | 5 | 2 | 2 |
| Particules hautes à 617 ms | 0 | 0 | 0 |
| Hauteur de la dernière particule à 600 ms | 18,02 | 17,09 | 16,87 |

Le niveau de repos est le 99ᵉ centile initial de chaque bac. La hauteur de crête suit la 30ᵉ particule la plus haute sur 6 000. La hauteur de pointe suit la plus haute. Les mesures de hauteur sont en unités Water2D.

Le solveur relâche plus progressivement la tension supplémentaire qui tient la nappe étirée. Le relâchement commence lorsque la vitesse de descente des voisines atteint √(gravité × espacement), contre 1,25 fois cette vitesse auparavant. Il s’achève au même seuil de 1,75. La gravité et l’impulsion de départ sont identiques dans les deux prises Water2D.

Le rejeu filmé avance image par image. Dans la recette de régression qui avance par lots, on mesure une particule haute à 600 ms sur le bain stabilisé 60 ticks. La télémétrie du niveau d’eau est synchronisée à la fin de chaque lot. Les deux cadences retrouvent zéro particule haute à 617 ms.

## Sensibilité à l’état initial

| Stabilisation avant le geste | Particules à 600 ms, avant → après | Particules à 617 ms, avant → après |
|---|---:|---:|
| 90 ticks | 13 → 10 | 0 → 0 |
| 120 ticks | 3 → 1 | 1 → 0 |

Le film utilise 60 ticks de stabilisation. Les deux autres prises rejouent le même geste dans Water2D. Seul le premier état dispose d’un film Particles4All apparié. La prise Water2D corrigée utilise la version compilée sous Chromium sur GTX 1070. Les colonnes témoins réutilisent la version précédente et la prise de référence archivée. Le profil d’impulsion de la référence est adapté aux unités du bac. [Conditions d’acquisition](../2026-11-29-giclures/aquarium-suite/README.md) · [Version de Particles4All](https://github.com/matsuoka-601/Particles4All/tree/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0).
