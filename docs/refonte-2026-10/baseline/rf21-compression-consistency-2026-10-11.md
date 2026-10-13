# RF-21 — distinguer compression physique et désaccord `J`–densité (11 octobre 2026)

**Statut : diagnostic CPU f64, aucun choix de correction GPU.** Ce contrôle complète le [prototype nodal](rf21-nodal-projection-2026-10-11.md) : son paquet rapproché avec `J=1` est volontairement incohérent, car une compression affine de x par 0,85 demande `J=0,85`. Les conclusions sur une loi d'état ne peuvent pas être généralisées de cet état seul.

**Rectification après mesure matérielle :** dans le cas dynamique EOS seul, la baisse de l'aire des disques et la hausse de densité du noyau reflètent surtout une [distribution anisotrope des particules](rf21-material-sampling-2026-10-11.md) ; les mailles matérielles conservent 99,59 % de leur aire. Elles ne prouvent pas une perte globale de volume. La projection à cible positive augmente au contraire cette aire d'environ 10 % avant son rejet.

## Protocole

Même harnais `scripts/rf21-nodal-study.ts` et mêmes 49 particules, `dx=0,1`, `dt=0,001`, masse/aire au repos 0,01, 1 000 pas, gravité nulle et `J∈[0,6 ; 1,5]`. Trois états sont comparés : (A) positions rapprochées à 0,085 et `J=1` ; (B) compression affine à 0,085 avec `J=0,85` ; (C) positions régulières, `J=1`, vitesses convergentes `vₓ=−2(x−1,2)` m/s. Modules numériques de compression 0/10/50/100, avec ou sans projection nodale. Le produit `J×(ρ/ρ₀)` est suivi pour détecter un désaccord matériel ; au bord, on compare aussi à son rapport initial pour tenir compte du support tronqué. L'aire est le proxy d'union de disques, pas un volume liquide qualifié.

| Scénario après 1 s, sauf rejet | Densité centrale `ρ/ρ₀` | Aire proxy | `J` max | Observation |
| --- | ---: | ---: | ---: | --- |
| Témoin régulier | 1,000 | 0,45045 | 1,000 | Immobile |
| A : rapproché `J=1`, EOS seul, module 100 | 1,172 | 0,41055 | 1,000 | Aucune force initiale, car `J` ne porte pas la compression spatiale |
| B : affine `J=0,85`, EOS seul, module 100 | 0,982 | 0,45070 | 1,011 | Stable ; aire voisine du témoin |
| B : affine, projection + EOS module 100 | 1,021 | 0,43270 | 1,013 | Stable, aire inférieure à EOS seul |
| C : convergent, EOS seul, module 100 | 1,268 | 0,27905 | 1,000 | Échantillonnage anisotrope malgré `J≈1` ; aire matérielle presque stable |
| C : convergent, projection + EOS module 100 | 1,005 au pas 281 | 0,41123 au pas 281 | 1,499 | **Rejet de `J` au pas 282** |

Dans B, les modules 10/50/100 restent bornés pendant 1 000 pas, avec et sans projection. Dans C, la projection seule est rejetée au pas 245 et les variantes modules 10/50/100 aux pas 247/259/282 ; l'EOS seul tient 1 000 pas pour ces trois modules mais laisse une densité centrale de noyau ≥1,238 et une aire de disques ≤0,2833. La projection modifie la distribution spatiale sans maintenir l'état de déformation dans ses bornes. Pour la particule 10 au bord libre juste avant le rejet du module 100, `J=1,499`, densité locale relative `0,760` et cible normalisée par le support initial `J≈1,295` : la divergence nodale/APIC et la densité de noyau ne décrivent plus la même déformation.

Une réconciliation exploratoire `J_cible=J_initial×ρ_initial/ρ_actuelle`, appliquée après chaque pas à 20/100/500 s⁻¹, est **rejetée** : les variantes module 100 franchissent encore la borne aux pas 252/493/480. Le transfert direct de `J` modifie en outre l'énergie élastique calculée sans travail associé (−0,70/−6,76/−4,06 unités cumulées), donc ne satisfait pas le bilan physique. Aucune de ces valeurs n'est un réglage produit.

Bruts locaux ignorés : [affine](../../../output/refonte-w1/rf21-nodal/affine-1000.json), SHA-256 `dcd1047eef000541e04ef1228313ba2159dd4be32df6b34527bc8d2d1407d3b9`, Portly `tmp_e1768632` ; [dynamique](../../../output/refonte-w1/rf21-nodal/dynamic-1000.json), SHA-256 `7952f73a7b2722f573fd17e9936512d501f5126694015710a7e963a6a916b8ff`, Portly `tmp_ccf2e86c` ; [réconciliation](../../../output/refonte-w1/rf21-nodal/reconciled-1000.json), SHA-256 `a8ec8126b7cd4e1a9db50a69ab7fc14dc79cfc429105035156842dc5241ab8f2`, Portly `tmp_fdd92e81`. Les jobs ont réussi parce que le harnais **enregistre** les rejets ; ils ne signifient pas que les candidats physiques passent.

## Suite expérimentale

Construire la classification du bord libre et la fraction de volume depuis le même état que la surface RF-31, puis comparer au volume **matériel** pour ne pas interpréter la densité de noyau comme une compression à corriger automatiquement. Mesurer séparément les modes nodaux que la divergence cellulaire ne voit pas : l'[étude iMPM de Zhang et al.](https://hub.hku.hk/bitstream/10722/242215/1/Content.pdf) signale ce risque pour une grille semi-décalée, mais il n'est **pas établi** que ce soit ici la cause dominante. Ajouter le bilan du travail de pression et des forces externes avant toute preuve RF-21 ou choix G-SOLVER. Un contrôle d'une seconde, homogène et sans paroi/corps ne couvre ni repos 60 s ni les sept scènes RF-20.
