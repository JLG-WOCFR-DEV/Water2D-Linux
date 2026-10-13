# RF-21 — diagnostic de densité et rétroaction bornée (11 octobre 2026)

**Statut : prototype CPU exploratoire rejeté comme correction finale.** Aucun chemin WebGPU ou produit n'a été modifié. RF-21 et G-SOLVER restent ouverts.

## Protocole

- Oracle f64 MLS-MPM, 2D, 49 particules de masse 0,01 et aire au repos 0,01, grille `dx=0,1`, gravité nulle, module de compression 100, `dt=0,001`, 100 pas ; même état initial et ordre de calcul pour les variantes.
- Une grille régulière (`espacement x=0,1`) sert de témoin ; une grille comprimée en x (`0,085`) garde `J=1` au départ. Rapport de densité par particule : interpolation du splat de masse séparé par canal de paroi, divisée par sa densité au repos. Ce rapport **n'est pas** le volume occupé reconstruit.
- Rétroaction expérimentale seulement si `ρ/ρ₀>1,03` : cible `J=ρ₀/ρ`, relaxation `1−exp(−taux·dt)` pour trois taux (100, 300 et 1000 s⁻¹). Une cible hors borne `J∈[0,6 ; 1,5]` est rejetée sans mutation. Surface sous-dense laissée sans rétroaction directe.
- Script reproductible : `scripts/rf21-density-prototype.ts`. [Brut local ignoré](../../../output/refonte-w1/rf21-density/prototype.json), SHA-256 `be46cd9278bc428418bccaf55b3efa85d155072d916cf32a724d09b528ed703c` ; Portly `tmp_b1fc9e7a` code 0.

## Résultat

| Cas | Rapport central au pas 0 | Pas 20 | Pas 50 | Pas 100 |
| --- | ---: | ---: | ---: | ---: |
| Régulier | 1,0000 | 1,0000 | 1,0000 | 1,0000 |
| Comprimé sans correction | 1,1725 | 1,1725 | 1,1725 | 1,1725 |
| Comprimé, taux 100 | 1,1725 | 1,1124 | 0,8977 | 1,0955 |
| Comprimé, taux 300 | 1,1725 | 1,0771 | 0,8549 | 1,1305 |
| Comprimé, taux 1000 | 1,1725 | 1,0580 | 0,8443 | 1,1465 |

La rétroaction déclenche bien une réponse à une compression spatiale que le seul `J` initial ne voit pas. Elle dépasse toutefois la cible puis rebondit, même au taux le plus faible. La masse reste 0,49 et le résidu maximal de quantité de mouvement par pas est inférieur à `9×10⁻¹⁷` dans les trois variantes corrigées. Ces deux bilans ne suffisent pas à qualifier l'incompressibilité ni la stabilité de la surface.

Quatre tests ciblés vérifient la grille régulière et son bord libre, la réponse à la compression, le rejet de la borne `J` sans mutation, et la séparation des densités de part et d'autre d'une paroi avec réunion au-dessus du rebord. Le premier essai ciblé `tmp_fe76f9cd` a échoué sur une assertion incorrecte de `J` au bord : la pression intérieure y induit une déformation indirecte. Assertion rectifiée ; tests et typage ciblés `tmp_6ed84029`, code 0.

## Décision pour la suite

Ne pas porter cette rétroaction telle quelle sur le GPU. Étudier une correction de pression compatible avec surface libre et conditions aux parois, puis mesurer densité **et volume reconstruit** sur les scénarios RF-20 avant intégration. La [méthode de projection MPM incompressible](https://hub.hku.hk/bitstream/10722/242215/1/Content.pdf) fournit une base de comparaison pour les conditions de frontière ; aucun choix de solveur n'est acté par ce prototype. Le backend GPU actuel reste une loi d'état faiblement compressible fondée sur `J`.
