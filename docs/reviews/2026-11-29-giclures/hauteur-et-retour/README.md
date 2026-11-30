# Hauteur et retombée du jet dans l’aquarium

[Film au ralenti ×6](aquarium.mp4) · [Mesures image par image](mesures.csv)

Un clic sur **Splash** soulève 6 000 particules. La rangée du haut projette leurs positions physiques avec la même caméra dans les trois colonnes. Les points orange dépassent le niveau de repos de leur bassin de plus d’un espacement (16 unités). La rangée du bas montre la surface rendue par chaque moteur. Le ralenti déroule 49 états consécutifs à 60 Hz, de 0 à 800 ms de simulation, puis reprend la fin de la retombée au ralenti ×12 avec un arrêt à 617 ms.

| Mesure | Aquarium précédent | Aquarium corrigé | Particles4All |
|---|---:|---:|---:|
| Hauteur maximale de la crête | 80,6 | 80,8 | 83,5 |
| Instant du sommet de la crête | 233 ms | 233 ms | 250 ms |
| Hauteur maximale de la particule la plus haute | 103,1 | 107,3 | 110,7 |
| Particules au-dessus du seuil à 550 ms | 33 | 37 | 94 |
| Particules au-dessus du seuil à 583 ms | 18 | 20 | 16 |
| Particules au-dessus du seuil à 600 ms | 11 | 11 | 2 |
| Particules au-dessus du seuil à 617 ms | 6 | 2 | 0 |
| Particules au-dessus du seuil à 633 ms | 0 | 0 | 0 |
| Hauteur de la dernière particule à 600 ms | 22,0 | 21,8 | 16,9 |
| Retour durable de toutes les particules sous le seuil | 633 ms | 633 ms | 617 ms |

Le niveau de repos est le 99ᵉ centile des hauteurs avant le geste. La hauteur de crête suit la 30ᵉ particule la plus haute, avec une seconde mesure sur la plus haute de toutes. Les hauteurs sont exprimées en unités du bac au-dessus du repos.

Dans le solveur de l’aquarium, le mélange de vitesses XSPH comporte un renfort pour les voisines en fort cisaillement. Quand deux particules se rapprochent, la projection de pression s’oppose déjà à leur compression. Le correctif réduit d’un quart le renfort appliqué à leur vitesse de rapprochement. Le poids de mélange est le même pour les deux voisines. Le geste, la gravité, la population et le rendu sont identiques dans les deux versions de Water2D.

La prise corrigée provient de la version compilée, exécutée sur GTX 1070 avec Chromium headless. Les prises témoins sont les enregistrements archivés de la version précédente et de Particles4All. Pour la référence, le profil d’impulsion est adapté aux unités du bassin et le liquide a été stabilisé trois secondes, contre une seconde dans Water2D. [Protocole de référence](../aquarium-suite/README.md) · [Source Particles4All épinglée](https://github.com/matsuoka-601/Particles4All/tree/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0).

Avec une stabilisation initiale de 90 ticks au lieu de 60, le nombre de particules hautes à 600 ms passe de 19 à 17, et à 617 ms de 9 à 11. La chronologie exacte dépend donc de l’état du bain.

Sur les neuf images de 500 à 633 ms du film, l’écart absolu moyen avec Particles4All passe de 40,7 à 35,9 particules. Le tampon des effets secondaires contient zéro particule de spray au-dessus du seuil à 600 et 617 ms dans les deux prises Water2D. À 400 ms, les 125 particules hautes de l’aquarium corrigé sont reliées au volume principal.

La recette GPU vérifie séparément le sommet de la nappe, celui d’une particule individuelle et le nombre restant à 617 ms. La version précédente échoue sur ce dernier contrôle. Un second essai en rendu hybride a conservé 12 000 particules à des positions finies dans le bassin aux instants contrôlés, jusqu’à trois secondes après le premier de trois gestes.
