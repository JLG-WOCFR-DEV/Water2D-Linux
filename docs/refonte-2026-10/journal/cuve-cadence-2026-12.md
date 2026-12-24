# K6 · La cadence de la cuve (24 décembre 2026)

![En haut la qualité basse, en bas Standard](cuve-cadence/basse-standard.jpg)

**Avec la lueur, l'image finale coûte un tiers de moins. La vitesse de l'eau, elle, dépend du solveur : sur la GTX 1070, la
qualité basse tient le temps réel, Standard non.** Le M4, cible de la fiche, n'est pas mesuré.

## Où partait le temps

Passe finale (`composite`), 1280 × 800 à pleine résolution, GTX 1070, cuve en train de déborder :

| Part | Coût |
| --- | ---: |
| Eau et verre, sans lueur | environ 10 ms |
| Étincelles | 5,2 ms |
| Lumière diffusée dans l'eau | 3,7 ms |
| Lueur | 2,0 ms |

Le calcul de l'excitation ne prend que 0,5 ms. L'idée de la fiche, une lueur en demi-résolution, n'aurait visé que les 2 ms
de la dernière ligne.

## Ce qui a changé

Seulement dans l'eau qui luit et dans la cuve ronde ; les autres scènes ne changent pas.

1. Un rayon à qui il reste moins de 2 % de sa lumière n'est plus suivi.
2. Le rayon miroir, qui coûte la moitié de la passe, s'arrête à 4 % et à quatre rebonds. Il ne cherche plus d'étincelles.
3. Les étincelles sont rangées par cases d'environ 6 mm au lieu de 3 : moitié moins de cases à visiter.
4. Dans l'eau qui luit, la lumière diffusée est lue une case sur trois : elle est très douce.

| Passe finale | Avant | Après |
| --- | ---: | ---: |
| Lueur, au repos | 12,2 ms | 10,4 ms |
| Lueur, débordement | 20,5 ms | 12,9 ms |
| De jour, débordement | 9,6 ms | 8,3 ms |

Écart d'image mesuré sur la même eau : 0,13 % pour le premier point, 0,03 % pour le quatrième, 0,17 % pour le rayon miroir.
Le rangement des étincelles a été jugé à l'œil.

## Pourquoi l'eau ne va pas plus vite en Standard

La vue fluide donne à l'image un budget fixe et ralentit l'eau quand le reste ne suffit pas. Le temps gagné sur l'image
devient donc de la finesse.

| Produit, lueur | Vitesse au repos | Vitesse agitée | Échelle de tracé, agitée |
| --- | ---: | ---: | ---: |
| Standard, avant | 67 % | 54 % | 0,65 |
| Standard, après | 67 % | 59 % | 0,78 |
| **Basse, après** | **100 %** | **99 %** | 0,68 |

Le solveur prend 6,2 ms par pas de 1/120 s, deux fois par image. Pistes mesurées, sans suite :

- grille plus serrée autour du verre et moins d'air au-dessus : 5 % ;
- étalement sur la table : rien ;
- deux itérations de pression en moins : 0,65 ms, mais l'eau change ;
- un niveau de plus dans la passe groupée du multigrille : déjà essayé en P11, sans gain.

La qualité basse passe le banc de la cuve (32 k, 10 s de repos, gestes, inclinaisons) : résidu 0, aucune perte, retour arrière
exact, 79,0 mm pour 80, 22 particules au plus dans une maille. La cuve n'impose donc plus Standard. Avec la lueur, la
différence se voit peu.

En Haute, l'eau va à 28 % au repos et 18 % agitée : hors de portée de cette carte.

## Reste

- Mesurer le M4, puis un téléphone.
- Choisir pour K7 la qualité à l'ouverture. Proposition : basse quand la carte ne tient pas Standard.
