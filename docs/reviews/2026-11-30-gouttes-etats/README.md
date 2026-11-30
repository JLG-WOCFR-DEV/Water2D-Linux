# Retombée selon l’état initial du bassin

[Bain stabilisé 1,5 s](bain-90.mp4) · [Bain stabilisé 2 s](bain-120.mp4)

Chaque film montre les positions GPU et la surface reconstruite des trois bassins. Le mouvement est ralenti six fois, puis douze fois avec un arrêt à 600 ms. Les points orange dépassent le 99ᵉ centile des hauteurs initiales de leur propre bain de plus de 16 unités, soit un espacement de particules. Le compte porte sur 6 000 particules et inclut les parties de nappe encore attachées.

| Stabilisation | Mesure | Aquarium précédent | Aquarium corrigé | Particles4All |
|---|---|---:|---:|---:|
| 1,5 s | Hauteur maximale de la crête | 83,38 | 83,35 | 86,29 |
| 1,5 s | Hauteur maximale de la pointe | 108,97 | 108,95 | 112,56 |
| 1,5 s | Particules hautes à 550 ms | 41 | 39 | 86 |
| 1,5 s | Particules hautes à 583 ms | 23 | 20 | 12 |
| 1,5 s | Particules hautes à 600 ms | 10 | 3 | 0 |
| 1,5 s | Particules hautes à 617 ms | 0 | 0 | 0 |
| 1,5 s | Hauteur de la pointe à 600 ms | 18,89 | 18,58 | 13,84 |
| 1,5 s | Retour durable après le sommet | 617 ms | 617 ms | 600 ms |
| 2 s | Hauteur maximale de la crête | 80,28 | 80,28 | 87,05 |
| 2 s | Hauteur maximale de la pointe | 105,34 | 105,34 | 113,14 |
| 2 s | Particules hautes à 550 ms | 30 | 31 | 96 |
| 2 s | Particules hautes à 583 ms | 17 | 9 | 23 |
| 2 s | Particules hautes à 600 ms | 1 | 2 | 2 |
| 2 s | Particules hautes à 617 ms | 0 | 0 | 0 |
| 2 s | Hauteur de la pointe à 600 ms | 18,10 | 16,53 | 16,65 |
| 2 s | Retour durable après le sommet | 617 ms | 617 ms | 617 ms |

Les maxima sont mesurés sur les 49 images, de 0 à 800 ms. La hauteur de crête est celle de la 30ᵉ particule la plus haute. La hauteur de pointe suit la particule la plus haute. Les hauteurs sont exprimées dans les unités de l’aquarium au-dessus du niveau de repos.

Le même réglage s’applique aux trois durées de stabilisation. L’orientation de chaque paire de particules module le relâchement du ressort qui tient la nappe pendant sa descente. Pour une paire verticale, la vitesse utilisée dans ce calcul est pondérée à 70 %, ce qui prolonge le rappel. Pour une paire horizontale, elle est prise à 100 %. Les deux extrémités de la paire utilisent le même poids.

Le rapprochement porte sur les dernières particules à 600 ms. Le bain stabilisé 1,5 s garde encore une image de retard sur la référence pour le retour de la dernière particule. Dans le bain stabilisé 2 s, le compte et la hauteur de la pointe sont proches à 600 ms, mais la nappe se dégarnit trop tôt à l’image précédente.

Les deux moteurs ont été exécutés sur la même GTX 1070 avec Chromium sans fenêtre. Pour chaque état, ils ont reçu le geste après le même nombre de ticks à 60 Hz. Le solveur Particles4All utilise sa géométrie de remplissage et son échelle propres. Les prises réutilisent le profil d’impulsion converti, le rendu SSFR et la configuration de la comparaison précédente. La référence historique du bain à 60 ticks avait, elle, été préchauffée 180 ticks. [Source Particles4All](https://github.com/matsuoka-601/Particles4All/tree/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0) · [Protocole du premier bain](../2026-11-30-gouttes-600ms/README.md).

[Mesures à 90 ticks](mesures-90.csv) · [Mesures à 120 ticks](mesures-120.csv)
