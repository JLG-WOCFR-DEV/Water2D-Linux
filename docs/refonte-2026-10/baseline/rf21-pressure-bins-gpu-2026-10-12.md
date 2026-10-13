# RF-21 — index spatial GPU du champ de pression 2D

12 octobre 2026. **Prototype Apple Metal, hors backend produit.** Le
[shader](../../../src/next/mpm/nodalPressureBinned2d.wgsl) construit sur GPU
une liste de cellules pour chaque particule, puis prépare masque, champ,
masse et RHS de pression sans balayer toutes les particules dans chaque
cellule. Les quatre cellules possibles par axe couvrent le support `2dx`
du champ et le dépôt bilinéaire de masse. Chaque cellule trie ses indices
avant accumulation pour reproduire l'ordre arithmétique du
[balayage de référence](../../../src/next/mpm/nodalPressurePrepare2d.wgsl).
Les compteurs et indices partagent un seul buffer afin de rester sous la
limite portable de huit buffers de stockage par étage du projet.

La capacité est **128 indices par cellule**. Un dépassement réel, testé avec
512 particules coïncidentes, produit `status=512` et empêche la publication
de la grille. Ce refus est préférable à une liste tronquée qui aurait changé
silencieusement la surface et la pression. Le buffer de listes doit encore
être remplacé ou dimensionné différemment pour les amas denses et la 3D.

Le [harnais](../../../scripts/rf21-pressure-apply-gpu.mjs) utilise `--binned`
pour remplacer uniquement la préparation dans la chaîne GPU. Sur les cinq
états 2D existants (repos, impulsion, déformation, bord ondulé, demi-volume),
masque, RHS, masses et champ sont **identiques bit à bit** au balayage dans
chaque run. La pression, l'application et G2P satisfont les mêmes comparaisons
f64 et les quatre refus existants. Une vague de 5 000 pas conserve les
57 échantillons bit à bit identiques au [run précédent](rf21-pressure-multistep-gpu-2026-10-12.md),
SHA-256 `acb2395bc422dc50a0b18aded554ede0ed5c0b4ea7d9f4267e19409fbcd22359`.

| Préparation seule | 8 192 particules | 100 000 particules |
| --- | ---: | ---: |
| Grille nodale | 133×69 | 325×318 |
| Cellules | 8 976 | 102 708 |
| Entrées construites | 131 072 | 1 600 000 |
| Maximum observé par cellule | 16 | 25 |
| Buffer de listes | 4,63 Mo | 53,00 Mo |
| Cellules fluides | 8 192 | 100 000 |
| Erreur max du champ sur quatre cellules sondées | `2,37×10⁻¹⁰ m` | `3,39×10⁻¹⁰ m` |
| Erreur max de masse sur ces cellules | 0 | `1,49×10⁻⁷ kg` |

Les deux fixtures sont des nappes uniformes au repos ; les quatre sondes
incluent intérieur et extérieur. Chaque particule apporte 16 entrées, les
RHS sont nuls sur la grille immobile, les masques correspondent au calcul
direct et aucun statut ou erreur GPU/page n'a été relevé. Les deux runs
grande taille reproduisent exactement les mesures physiques ci-dessus.
La sonde 100 k valide la **construction du champ seule**, pas un pas MPM
complet à 100 k ni un fluide agité à cette densité.

Avec `timestamp-query` Metal, les deux observations par passe à 100 k sont :
effacement `0,006–0,008 ms`, distribution `0,385–0,454 ms`, préparation
`0,798–0,916 ms`, soit `1,19–1,38 ms` additionnés. Ce sont deux mesures
locales, sans qualification de reproductibilité ±10 % ni charge isolée.
Elles excluent P2G, CG, application, G2P, copie, rendu et contraintes du
backend. Le temps mur soumission→fin n'est pas une mesure GPU exclusive.

[Brut des cinq états et de la vague](../../../output/refonte-w1/rf21-pressure/gpu-binned-kick-5000.json),
[grand champ](../../../output/refonte-w1/rf21-pressure/gpu-binned-large-repeat.json)
et [répétition](../../../output/refonte-w1/rf21-pressure/gpu-binned-large-final.json)
sont locaux et ignorés par Git. Portly `tmp_0daba19c` (cinq états),
`tmp_b4106af1` (5 000 pas), `tmp_8f8e422b` et `tmp_06c24fee`
(grande taille), codes 0. Le premier essai de compilation a révélé neuf
buffers de stockage contre huit portables ; le regroupement en un buffer
a fait passer le catalogue `tmp_611bf105`, code 0, 39 compilations.
Après libération explicite des buffers entre grandes fixtures,
`tmp_ee19b0bc` confirme les mêmes observables, code 0. L1 final
`tmp_794f6d36`, code 0 : 39 shaders et 2 972 historiques protégés
inchangés. L0 final `tmp_14a0c0b1`, code 0 : lint, typage, build et
1 619 tests/207 fichiers ; paramètres `tmp_c1dabe9a` exacts, liens
`tmp_2570076c` : 2 367 vérifiés, zéro nouveau cassé ; `git diff --check`
propre, roadmap 119 lignes.

**Suite :** vérifier amas et voisinages non uniformes, mesurer le pas complet
à plus haute résolution, réduire le coût fixe des 256 itérations CG et
étendre le champ aux interfaces corps/eau et 3D. RF-21 et G-SOLVER restent
ouverts ; G0 conserve ses réserves.
