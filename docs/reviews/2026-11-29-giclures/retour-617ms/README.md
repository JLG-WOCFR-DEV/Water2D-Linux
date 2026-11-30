# Retour des dernières gouttes à 617 ms

[Film au ralenti ×6](aquarium.mp4) · [Mesures image par image](mesures.csv)

Un clic sur **Splash** soulève 6 000 particules. La rangée du haut projette leurs positions physiques avec la même caméra dans les trois colonnes. Les points orange dépassent le niveau de repos de leur bassin de plus d’un espacement (16 unités). La rangée du bas montre la surface rendue par chaque moteur. Le ralenti déroule 49 états consécutifs à 60 Hz, de 0 à 800 ms de simulation, puis reprend la fin de la retombée au ralenti ×12 avec un arrêt à 617 ms.

| Mesure | Aquarium précédent | Aquarium corrigé | Particles4All |
|---|---:|---:|---:|
| Hauteur maximale de la crête | 80,8 | 80,8 | 83,5 |
| Instant du sommet de la crête | 233 ms | 233 ms | 250 ms |
| Hauteur maximale de la particule la plus haute | 107,3 | 107,3 | 110,7 |
| Particules au-dessus du seuil à 550 ms | 37 | 37 | 94 |
| Particules au-dessus du seuil à 583 ms | 20 | 14 | 16 |
| Particules au-dessus du seuil à 600 ms | 11 | 5 | 2 |
| Particules au-dessus du seuil à 617 ms | 2 | 0 | 0 |
| Particules au-dessus du seuil à 633 ms | 0 | 0 | 0 |
| Hauteur de la dernière particule à 600 ms | 21,8 | 18,0 | 16,9 |
| Retour durable de toutes les particules sous le seuil | 633 ms | 617 ms | 617 ms |

Le niveau de repos est le 99ᵉ centile des hauteurs avant le geste. La hauteur de crête suit la 30ᵉ particule la plus haute, avec une seconde mesure sur la plus haute de toutes. Les hauteurs sont exprimées en unités du bac au-dessus du repos.

Quand une portion de nappe étirée redescend, le ressort et l’amortissement ajoutés au décollage peuvent prolonger sa présence au-dessus du bassin. Le solveur réduit ces deux termes entre voisines qui dépassent le niveau mesuré et redescendent ensemble en moyenne. Le poids croît progressivement entre un quart et un espacement au-dessus de l’eau, puis entre 1,25 et 1,75 fois √(gravité × espacement) pour la vitesse de descente. Les deux voisines utilisent la même pondération. La cohésion de base continue à agir. Ce réglage concerne l’aquarium en gravité verticale descendante.

La prise corrigée provient de la version compilée, exécutée sur GTX 1070 avec Chromium headless. Les prises témoins sont les enregistrements archivés de la version précédente et de Particles4All. Pour la référence, le profil d’impulsion est adapté aux unités du bassin et le liquide a été stabilisé trois secondes, contre une seconde dans Water2D. [Protocole de référence](../aquarium-suite/README.md) · [Source Particles4All épinglée](https://github.com/matsuoka-601/Particles4All/tree/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0).

Avec une stabilisation initiale de 90 ticks au lieu de 60, le nombre de particules hautes à 600 ms passe de 17 à 13, et à 617 ms de 11 à 0. La chronologie exacte dépend donc de l’état du bain.
