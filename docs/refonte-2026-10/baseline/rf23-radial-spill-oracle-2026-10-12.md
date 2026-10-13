# RF-20/23 — oracle f64 3D, débordement et force radiale

12 octobre 2026. [Harnais borné](../../../scripts/rf23-radial-spill-oracle.ts), [oracle MPM](../../../tests/oracles/mpmReference.ts), sortie locale `output/refonte-w1/rf23-radial-spill/result.json` (SHA-256 `f9b3cabe…279108ce`). Job Portly `tmp_f5ed7de5`, code 0. Le script est SHA-256 `826d2be5…ed12f2b`.

Le cas utilise 27 particules SI sur une grille 3D à `dx=0,1 m`, un bac ouvert de `[0,5,1,5]³ m` dans un monde `[0 ; 2,4]³ m`, une vitesse initiale `(1,2 ; 1,2 ; 0) m/s`, une masse totale de `5,832 kg`, une loi volumique de module `1 000 Pa` et un répulseur de portée `0,8 m`, adoucissement `0,1 m`, accélération maximale `4 m/s²`. Pesanteur nulle pour isoler la force prescrite ; le champ agit aussi hors bac. Le transfert conserve deux canaux de part et d’autre des parois sous le rebord. Son impulsion et son travail sont enregistrés comme contributions **externes**, séparées de la réaction de paroi.

| Durée / pas | Masse finale monde | Dans / hors bac | Impulsion radiale x/y | Réaction paroi x | Résidu max par pas | Travail radial | Plage J |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0,2 s / 0,005 s | 5,832 kg | 1,944 / 3,888 kg | +0,1702 / +0,7206 kg·m/s | −6,2382 kg·m/s | 5,72×10⁻¹⁵ kg·m/s | 0,8950 J | 0,520–1,408 |
| 0,2 s / 0,0025 s | 5,832 kg | 1,944 / 3,888 kg | +0,1687 / +0,7157 kg·m/s | −6,3238 kg·m/s | 4,00×10⁻¹⁵ kg·m/s | 0,8789 J | 0,532–1,319 |

Dans les deux cas, les `3,888 kg` classés hors bac sont au-dessus du rebord. Le résidu total de quantité de mouvement, après somme du champ et des parois, reste sous `8,0×10⁻¹⁵ kg·m/s`. Le travail radial diffère de 1,84 % entre les pas ; ce n’est pas une preuve de convergence globale. Le classement de masse suit les **centres** des particules, pas un volume de surface reconstruit.

Une première exploration avec un seul point, module nul et 40 pas a dépassé `J∈[0,5,1,5]` ; le cas a été refusé. Avec 27 points, les modules 0 et 100 Pa ont encore atteint `J<0,3` avant 0,2 s, tandis que 1 000 Pa a tenu à deux pas. Ces échecs sont conservés dans le job exploratoire `tmp_abf1c514` ; ils interdisent de présenter ce cas comme une stabilité indépendante de la loi constitutive. Le prototype ne mesure ni énergie totale/dissipation, ni volume reconstruit, ni période de vague, ni corps mobiles. Il ne prouve aucune performance ni conformité du backend GPU, et ne passe pas RF-20/23 ou G-SOLVER.
