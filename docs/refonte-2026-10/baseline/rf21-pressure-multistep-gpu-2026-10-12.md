# RF-21 — chaîne de pression GPU multipas 2D

12 octobre 2026. **Prototype de recherche Apple Metal, hors backend produit.**
Le [harnais](../../../scripts/rf21-pressure-apply-gpu.mjs) enchaîne, pour chaque
pas de 1 ms, P2G → champ/RHS → CG → application → G2P sur candidat →
publication conditionnelle. Le pas suivant relit les particules publiées ;
une lecture de statut après soumission bloque la progression au premier refus.
Le code de sortie du harnais est alors non nul et son JSON conserve le pas
refusé. La [chaîne élémentaire](rf21-pressure-solve-gpu-2026-10-12.md)
décrit les quatre refus contrôlés et la comparaison GPU/f64 sur cinq états.

Fixture SI : bac fixe de 1×1 m, 512 particules et 500 kg dans un demi-bac,
grille 37×37, `dx=1/32 m`, gravité 9,81 m/s², pas 1 ms. Deux entrées : repos
et élan horizontal uniforme de 0,35 m/s. Le champ de pression dérive du
potentiel particulaire partagé avec la surface candidate. Les échantillons
ont lieu tous les 100 pas, plus quelques pas initiaux ; la comparaison f64
utilise les 51 points communs de l'[oracle projeté](rf21-rest-projection-2026-10-12.md).

| Mesure à 5 s | Repos GPU | Élan GPU | Élan f64 projeté |
| --- | ---: | ---: | ---: |
| Pas acceptés | 5 000/5 000 | 5 000/5 000 | 5 000/5 000 |
| Masse | 500 kg | 500 kg | 500 kg |
| Somme `V₀J` | 0,500000 m² | 0,500216 m² | 0,500254 m² |
| Aire reconstruite | 0,499268 m² | 0,498291 m² | 0,498962 m² |
| Centre de masse y | 0,250000 m | 0,250673 m | 0,250690 m |
| Différence de hauteur droite–gauche | 0 | 0,063572 m | 0,062769 m |
| Mailles matérielles inversées | 0 | 0 | 0 |

Au repos, les mesures finales sont identiques à l'état initial à la précision
des sorties. Sur l'élan GPU, l'aire reconstruite reste entre 0,498108 et
0,499817 m² sur les 57 points échantillonnés ; la somme `V₀J` entre
0,499999 et 0,500244 m². Les extrema de hauteur espacés d'environ
1,1–1,2 s indiquent un ballottement, compatible à cette cadence avec la
période f64 exploratoire ≈1,16 s. Sur les 51 points communs, l'écart maximal
GPU–f64 est de 1,243 mm sur la différence de hauteur, 0,000672 m² sur
l'aire reconstruite, 0,000057 m² sur `V₀J` et 0,033 mm sur le centre y.
Ces écarts sont observés, sans seuil d'acceptation préfixé ni preuve de
convergence spatiale.

L'élan a été répété dans un second processus : 5 000 pas acceptés,
57 échantillons **identiques bit à bit**, SHA-256 du JSON des échantillons
`acb2395bc422dc50a0b18aded554ede0ed5c0b4ea7d9f4267e19409fbcd22359`.
Les trois runs n'ont signalé aucune erreur GPU ou page. Portly repos
`tmp_090bce6b`, élan `tmp_d3afd133` et répétition `tmp_ff02cb05`, codes 0.
[Brut repos](../../../output/refonte-w1/rf21-pressure/gpu-rest-5000.json),
[élan](../../../output/refonte-w1/rf21-pressure/gpu-kick-5000.json) et
[répétition](../../../output/refonte-w1/rf21-pressure/gpu-kick-5000-repeat.json)
restent locaux et ignorés par Git.
L1 catalogue `tmp_7265d54e`, code 0 : 36 shaders compilés et 2 972
fichiers historiques protégés inchangés. L0 `tmp_ced56e7b`, code 0 : lint,
typage, 1 619 tests/207 fichiers et build ; paramètres exacts
`tmp_197738f4`, liens `tmp_29204009` : 2 357 vérifiés, zéro nouveau cassé ;
`git diff --check` propre. La roadmap compte 118 lignes.

Le cumul soumission→fin observé vaut 50,3 s au repos, 75,2 s pour le premier
élan et 56,1 s pour sa répétition. **Ce sont des temps mur non exclusifs**,
sur une machine partagée, avec synchronisation CPU par pas ; ils ne donnent
ni temps GPU par passe, ni FPS produit, ni budget 100 k. Le champ garde un
balayage `O(cellules × particules)` et un plafond de 4 096 particules ; le
CG encode 256 itérations par pas malgré une convergence plus rapide.

**Suite :** mesurer et accélérer le champ, réduire le coût de résolution,
tester résolution/profondeur/frontières/piston et interface corps–eau,
étendre à 3D et qualifier sur un second GPU. Une vague d'un seul bac fixe
ne prouve pas les crêtes, le débordement, la réflexion correcte ni la
dissipation physique. RF-20/21/23/24/31, G0 et G-SOLVER restent ouverts.
