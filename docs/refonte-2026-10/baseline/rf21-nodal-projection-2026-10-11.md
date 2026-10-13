# RF-21 — projection de densité raccordée à l'oracle MPM 2D (11 octobre 2026)

**Statut : prototype CPU f64 utile, couplage non qualifié.** Aucun changement GPU ou moteur produit. RF-20/21 et G-SOLVER restent ouverts. Les échecs de ce rapport partent d'une géométrie comprimée avec `J=1`, donc d'un état initial incohérent ; voir le [contrôle affine et dynamique complémentaire](rf21-compression-consistency-2026-10-11.md) avant d'en tirer une conclusion générale.

## Méthode et protocole

`tests/oracles/mpmNodalProjection.ts` projette les vitesses **des nœuds APIC existants**. La divergence de chaque cellule active est contrainte par la transposée pondérée par la masse du même opérateur ; les forces nodales de pression sont opposées et leur impulsion totale est mesurée. Une masse bilinéaire issue des **mêmes particules** classe provisoirement les cellules fluides. Au-dessus de `ρ/ρ₀=1,03`, la divergence cible vaut `0,1(ρ/ρ₀−1)/dt`. La surface est donc un **seuil de masse**, pas un SDF ni la construction RF-31 ; les cellules sous ce seuil ne participent pas à la pression. Le prototype n'accepte que le fluide homogène 2D sans paroi et refuse de cumuler cette projection avec l'ancienne rétroaction locale sur `J`.

**Ajout du 12 octobre :** le [repos à parois fixes](rf21-rest-projection-2026-10-12.md)
étend l'oracle 2D aux murs et utilise une cible de divergence nulle. La
limite « sans paroi » décrit les essais initiaux ci-dessus ; le monde
extérieur, les obstacles et les corps restent exclus de cette extension.

Étude reproductible : 49 particules, masse et aire au repos 0,01 chacune, grille `dx=0,1`, `dt=0,001`, gravité nulle, 1 000 pas (=1 s), `J∈[0,6 ; 1,5]`. Le témoin régulier a un espacement x de 0,1 ; la compression le réduit à 0,085 en conservant `J=1` initialement. Trois seuils de masque sont comparés (0,2/0,45/0,6) et la projection avec les modules numériques de compression 0/10/50/100. L'aire est mesurée indépendamment par `tests/oracles/particleAreaProxy2d.ts` : union voxelisée de disques d'aire individuelle égale à l'aire nominale, à maille 0,005. C'est un **proxy géométrique**, qui dépend des recouvrements et des trous, pas une surface liquide qualifiée ni une preuve de conservation du volume.

| Cas après 1 s, sauf échec indiqué | Densité centrale `ρ/ρ₀` | Aire union de disques | `J` min–max | Masse max écartée du masque |
| --- | ---: | ---: | ---: | ---: |
| Régulier, projection | 1,0000 | 0,45045 | 1–1 | 2,04 % |
| Comprimé, sans projection, même avec loi d'état | 1,1725 | 0,41055 | 1–1 | — |
| Comprimé, projection seule, seuil 0,2 | 1,0303 | 0,44260 | 1,058–1,157 | 4,77 % |
| Comprimé, projection seule, seuil 0,45 | 1,0302 | 0,44293 | 1,058–1,159 | 9,17 % |
| Comprimé, projection seule, seuil 0,6 | 1,0302 | 0,44285 | 1,043–1,161 | 16,46 % |
| Comprimé, projection + module 10 | 1,0391 | 0,44450 | 1,003–1,180 | 9,77 % |
| Projection + module 50 | **rejet au pas 597** | 0,44043 au pas 596 | max 1,4996 au pas 596 | 8,65 % |
| Projection + module 100 | **rejet au pas 329** | 0,44025 au pas 328 | max 1,4931 au pas 328 | 8,49 % |

Sur la projection seule au seuil 0,45, l'aire proxy progresse de 7,89 % face à l'état comprimé initial ; elle reste 1,67 % sous le témoin géométrique régulier et 9,61 % sous l'aire nominale constante de 0,49. La densité centrale et `J` donnent encore des lectures divergentes (1,030 contre jusqu'à 1,159). Le résidu d'impulsion totale reste ≤ `1,18×10⁻¹⁶`, l'écart maximal de masse de la grille de cellules ≤ `4,44×10⁻¹⁶` et l'erreur de divergence après projection ≤ `5,46×10⁻⁹ s⁻¹` pour le cas projeté. La première correction augmente l'énergie cinétique de grille de 0,838 unité du prototype : il manque un compte de stockage/travail de cette énergie. Le contrôle à 1 s n'est pas le repos RF-20 de 60 s.

Les [bruts locaux ignorés](../../../output/refonte-w1/rf21-nodal/study-1000.json) portent SHA-256 `80606dc5bd1095c81da251193c65ca8af45cd98c9affebdbe461561611df63d9` ; Portly `tmp_acc2c75e`, code 0. Le script conserve les pas de rejet, plutôt que d'assouplir `J`. Sept tests ciblés et typage `tmp_55df5d3b`, code 0 : première impulsion, conservation de masse, aire indépendante, 1 000 pas répétés octet pour octet, bornes et rejets de combinaisons non supportées.

## Décision de raccordement

Ne pas porter cette combinaison au GPU sur la foi du seul paquet initialement incohérent. Une compression affine avec `J=0,85` reste stable, tandis qu'une compression créée par des vitesses convergentes expose un autre désaccord densité/`J` ; les deux figurent dans le [contrôle complémentaire](rf21-compression-consistency-2026-10-11.md). Revoir la relation entre déformation, densité spatiale et pression ; classer le bord libre à partir du même champ physique que le rendu, inclure parois/corps et leur impulsion, puis comptabiliser le travail de pression. La [projection MAC indépendante](rf21-pressure-projection-2026-10-11.md) a vérifié les conditions air/solide et le rebord, mais sa transposition vers cette grille nodale avec parois n'est pas acquise. Après ces corrections, requalifier volume reconstruit, repos long, sept scènes RF-20 et coût/déterminisme GPU avant G-SOLVER.
