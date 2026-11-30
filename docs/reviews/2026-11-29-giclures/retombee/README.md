# Retombée du jet de l’aquarium

[Film au ralenti ×6](aquarium.mp4) · [Mesures des trois trajectoires](mesures.csv) · [Conditions de comparaison](../aquarium-suite/README.md)

Les 49 images couvrent les 800 premières millisecondes après un clic sur **Splash**, avec 6 000 particules. La rangée supérieure projette les positions physiques avec la même caméra. La rangée inférieure montre le rendu SSFR propre à chaque application. La colonne centrale a été enregistrée sur la GTX 1070 sous Chromium headless avec le nouveau solveur. Les deux prises témoins sont celles du lot précédent, y compris celle de [Particles4All](https://github.com/matsuoka-601/Particles4All/tree/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0).

Pour tenir compte des différences de remplissage, le niveau de repos est la hauteur du 99e centile initial de chaque bassin. À chaque tick, on suit la 30e particule la plus haute et on soustrait ce niveau. Le retour est le premier tick après le sommet où cette hauteur est inférieure à 16 unités (un espacement de particules) et le reste jusqu’à la fin du film.

| Mesure | Version précédente | Aquarium corrigé | Particles4All |
|---|---:|---:|---:|
| Instant du sommet | 417 ms | 250 ms | 250 ms |
| Hauteur au sommet | 147,2 | 79,3 | 83,5 |
| Hauteur à 600 ms | 124,4 | 15,0 | 11,8 |
| Retour sous un espacement | Après 800 ms | 600 ms | 583 ms |
| Particules à plus d’un espacement à 600 ms | 69 | 25 | 2 |

Le jet corrigé conserve une queue un peu plus fournie que celui de référence à 600 ms. À 400 ms, les 153 particules au-dessus du niveau de repos augmenté de 16 unités sont toutes reliées au volume principal dans le nouvel aquarium. Le CSV fournit également la connectivité calculée au seuil historique fixe pour pouvoir recouper la campagne précédente.

Le changement de solveur renforce l’échange local de vitesse XSPH entre voisines en fort cisaillement dans le bac. Le poids dépend de leur vitesse relative, décroît spatialement avec le noyau du solveur et est plafonné par sous-pas. La gravité, la force et la géométrie du geste sont identiques pour les deux versions de Water2D. Le test de régression du dépôt vérifie le soulèvement à 200 ms, la connexion de la nappe à 400 ms et la retombée à 600 ms. Un essai distinct à 12 000 particules, en rendu hybride, a contrôlé le nombre, les bornes et la finitude des positions après trois impulsions jusqu’à trois secondes.
