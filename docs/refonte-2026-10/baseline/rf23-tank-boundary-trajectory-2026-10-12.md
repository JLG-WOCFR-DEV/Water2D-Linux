# RF-20/23 — trajectoires selon la grille au rebord du bac

12 octobre 2026. Le [prototype APIC f64 à volume conservé](rf23-apic-volume-integrator-2026-10-12.md) garde `ΣV₀J/V₀≈1`, mais huit particules ne suivent pas la même trajectoire sur deux grilles. Ce contrôle conserve l'état initial, le pas `1,5 ms`, la durée `0,9 s`, la gravité, le plateau, le solveur et le domaine `3 m` ; seuls `dx=0,1 m`/30 cellules et `dx=0,075 m`/40 cellules changent. Le [harnais](../../../scripts/rf23-plateau-pressure-oracle.ts) enregistre positions, vitesses, classement dedans/dehors et réactions aux mêmes checkpoints. Le [comparateur](../../../scripts/rf23-trajectory-compare.mjs) vérifie les configurations, associe les particules dans leur ordre initial et calcule les distances RMS et maximales. Les résultats locaux ignorés gardent les empreintes SHA-256 des deux traces.

| Temps | Bac, bande nodale `1 dx` : distance RMS | Sans bac : distance RMS | Bac, bande expérimentale `0,5 dx` : distance RMS |
| --- | ---: | ---: | ---: |
| `0,15 s` | `0,01678 m` | `<10⁻¹⁵ m` | `0,00960 m` |
| `0,30 s` | `0,03419 m` | `<2×10⁻¹⁵ m` | `0,02042 m` |
| `0,45 s` | `0,05805 m` ; 2 canaux différents | `<2×10⁻¹⁵ m` | `0,03275 m` ; 0 canal différent |
| `0,60 s` | `0,11227 m` | `<2×10⁻¹⁵ m` | `0,04603 m` |
| `0,75 s` | `0,25202 m` | `0,02452 m` | `0,05272 m` |
| `0,90 s` | `0,36841 m` | `0,03497 m` | `0,17519 m` |

Avec le bac et la bande par défaut, la première paire de particules de la grille fine reste à `x=1,49999995 m` contre `x=1,55098 m` sur la grille grossière à `0,45 s`, pour une paroi à `x=1,5 m`. Elles sont classées dans le bac sur la grille fine, dehors sur la grossière. Leurs vitesses horizontales diffèrent déjà à `0,15 s` (`0,216` contre `0,328 m/s`), avant le premier effet du plateau. La grille fine cumule `1,280 kg·m/s` de réaction verticale du bac à `0,9 s`, la grossière `0,715 kg·m/s` ; le plateau cumule `2,206` contre `2,770 kg·m/s`. Le volume exact ne rend pas ces mouvements équivalents.

L'ablation **sans bac**, avec le même plateau et les mêmes particules, suit la même trajectoire à l'arrondi f64 près jusqu'à `0,60 s`. L'écart apparaît au voisinage de l'impact sur le plateau. Cela isole la frontière du bac comme cause de la divergence précoce, sans attribuer encore toute la différence à une passe précise. Dans l'oracle, le contact nodal et la projection cellulaire verrouillent les normales dans une bande `|x−paroi|≤dx` ; le support APIC et l'alignement des nœuds varient avec `dx`. Réduire **uniquement pour la sonde** la bande à `0,5 dx` diminue l'écart, mais laisse `17,5 cm` RMS à `0,9 s` et ne prouve ni l'imperméabilité ni une bonne pression. Ce n'est pas le réglage produit retenu.

Une troisième grille de `dx=0,06 m` et 50 cellules dans le même domaine garde le volume matériel à l'arrondi f64 près (`tmp_da87f2cf`, code 0). Avec la demi-bande, l'écart RMS `0,075→0,06 m` descend à `2,34 cm` contre `3,28 cm` pour `0,1→0,075 m` à `0,45 s`, mais **monte** à `27,6 cm` contre `17,5 cm` à `0,9 s` (`tmp_99ba2cf4`, code 0). La trajectoire de l'impact ne converge donc pas sur ces trois grilles ; la demi-bande reste une ablation, pas une correction.

Portly, codes 0 : trajets avec bac `tmp_5c0f4b53`/`tmp_ca7c8179`, comparaison `tmp_84edc59e` ; sans bac `tmp_651ac91e`/`tmp_59d2b8fd`, comparaison `tmp_9c21928d` ; demi-bande `tmp_d3b643ab`/`tmp_f4df1495`, comparaison `tmp_0b502ceb`. Le paramètre `tankWallBandFactor` est **opt-in dans l'oracle f64**, par défaut `1`; aucun shader ni backend produit n'a changé. La prochaine étape est une condition de paroi géométriquement située à la vraie face, avec flux et réaction cohérents entre le transfert, la pression et G2P ; la tester sur parois alignées et non alignées, plusieurs `dx` et populations adaptées à la maille. RF-20/23/31 et G-SOLVER/G0 restent ouverts.

L0 `tmp_ce4b2b6c`, code 0 : lint, typage, build, 1 743 tests/230 fichiers, paramètres exacts, 2 708 liens sans nouveau cassé, diff propre et roadmap à 120 lignes.
