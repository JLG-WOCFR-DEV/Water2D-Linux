# Les dernières particules de la crête

[Comparaison au ralenti ×6](aquarium.mp4) · [Mesures à chaque image](mesures.csv) · [Protocole des prises de référence](../retombee/README.md)

Chaque colonne montre 6 000 particules. En haut, les points orange dépassent le niveau de repos de leur propre bassin de plus de 16 unités, soit un espacement. Le trait indique ce seuil. En bas, chaque moteur affiche sa surface SSFR. Le film couvre 800 ms simulées en 49 prises consécutives à 60 Hz. Les deux prises Water2D proviennent de cette campagne. La troisième est la prise Particles4All archivée lors de la comparaison précédente, avec le même profil d’impulsion adapté aux unités du bac. [Source de référence](https://github.com/matsuoka-601/Particles4All/tree/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0).

| Mesure | Avant | Aquarium corrigé | Particles4All |
|---|---:|---:|---:|
| Hauteur maximale de la crête (30e particule la plus haute, unités au-dessus du repos) | 79,3 | 80,6 | 83,5 |
| Instant de ce maximum | 250 ms | 233 ms | 250 ms |
| Particules au-dessus du seuil à 600 ms | 25 | 11 | 2 |
| Hauteur de la particule la plus haute à 600 ms | 32,0 | 22,0 | 16,9 |
| Première image de retour de toutes les particules sous le seuil après le sommet | 667 ms | 633 ms | 617 ms |

Le niveau de repos est le 99e centile initial de chaque bassin. Le suivi par identifiant montre qu’avant correction les 25 particules hautes à 600 ms étaient toutes en train de descendre à l’image suivante. Les 6 000 particules appartenaient encore au même groupe au rayon de voisinage de 28 unités. La lecture du tampon des effets secondaires ne trouve aucune particule de type spray au-dessus du seuil à 600 ms dans les deux prises Water2D. L’écume et les bulles utilisent un tampon séparé et ne figurent pas dans les comptes du tableau.

Le solveur augmente progressivement le rappel entre voisines étirées dans l’aquarium. Le renfort commence à 1,12 espacement et atteint +70 % à 1,55 espacement, avant la décroissance à zéro au rayon du noyau. Le poids dépend de la distance commune aux deux particules. Un réglage plus raide faisait aussi retomber la crête entière trop tôt. Le geste, la gravité, la population et les réglages de rendu sont identiques dans les deux prises Water2D.

À 400 ms, les 121 particules hautes de l’aquarium corrigé sont reliées à la nappe. Un deuxième essai avec 90 ticks de stabilisation initiale au lieu de 60 donne 19 particules hautes à 600 ms contre 36 avant correction. Le temps de retour dépend donc de l’état initial. La recette de régression du dépôt vérifie le soulèvement, la connexion à 400 ms, le nombre de particules hautes à 600 ms et leur retour à 650 ms dans le scénario à 60 ticks. Elle échoue sur la version précédente.
