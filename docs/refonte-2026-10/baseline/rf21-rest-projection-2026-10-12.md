# RF-21 — comparaison du repos GPU et d'une projection nodale f64

12 octobre 2026. **Prototype borné, sans changement du moteur produit ni du
shader MPM.** Le [harnais de comparaison](../../../scripts/rf21-rest-oracle-compare.ts)
rejoue la fixture SI 1/32 m, 50 kPa et 500 kg du [repos GPU](rf21-rest-gpu-2026-10-11.md)
dans l'[oracle MLS-MPM f64](../../../tests/oracles/mpmReference.ts). Même transfert
APIC, même pression volumique, même gravité, mêmes parois et pas de 1 ms :
seule la projection de pression optionnelle diffère. Le run GPU sert de
référence mesurée ; cette comparaison n'exclut pas d'autres écarts GPU.

La [projection](../../../tests/oracles/mpmNodalProjection.ts) impose une
divergence nulle aux cellules retenues par la masse bilinéaire des particules
(`ρ/ρ₀≥0,2`). Sa transposée pondérée par la masse applique les impulsions
aux mêmes nœuds. Aux plans fixes du bac, la vitesse normale est imposée à
zéro et la réaction de paroi inclut ce blocage ainsi que la composante de
pression écartée. Une première version qui bloquait la correction sans
annuler la vitesse normale avait fait diverger le solveur conjugué dès le
deuxième pas d'une perturbation tangentielle ; le [test sur 200 pas](../../../tests/mpmNodalProjection.test.ts)
vérifie désormais cette condition, le mouvement tangent et le bilan
d'impulsion. Le masque reste un **seuil de masse**, pas une surface libre SDF
ni une interface corps–eau. L'approche de projection MPM à surface libre de
[Zhang et al. (2017)](https://hub.hku.hk/bitstream/10722/242215/1/Content.pdf)
informe ce spike ; son traitement de surface et de modes parasites n'est
pas implémenté ici.

| Mesure | GPU actuel 5 s | Oracle f64 actuel 5 s | Oracle projeté 5 s | GPU actuel 60 s | Oracle projeté 60 s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Masse (kg) | 500 | 500 | 500 | 500 | 500 |
| Somme `V₀J` (m³) | 0,48531 | 0,48648 | 0,50000 | 0,49132 | 0,50000 |
| Surface candidate (m³) | 0,35455 | 0,33942 | 0,49927 | 0,21326 | 0,49927 |
| Centre de masse y (m) | 0,17613 | 0,16694 | 0,25000 | 0,11472 | 0,25000 |
| Aire signée de la maille (m²) | 0,31675* | 0,30113* | 0,45410 | 0,14753* | 0,45410 |
| Mailles inversées / 465 | 41 | 48 | 0 | 190 | 0 |

`*` Une maille inversée ôte à cette aire son interprétation de volume.
La reconstruction vaut 0,49927 m³ dès l'état initial, du fait de sa
discrétisation. À 2 s, l'oracle sans projection est proche du GPU actuel
(`0,46796` contre `0,47076 m³` reconstruits) ; à 5 s, les deux replient
la maille. L'effondrement ne se réduit donc pas à l'arithmétique GPU ou
à la seule étape de rendu, sans que cette comparaison prouve l'absence
de défaut GPU. Le cas projeté reste exactement au repos sur cette
fixture symétrique pendant 60 000 pas. Son résidu d'impulsion maximal
par pas est `4,44×10⁻¹⁵ kg·m/s` ; la gravité totale `−294 300 kg·m/s`
est compensée par la réaction des parois `+294 300 kg·m/s`.

Une [seconde sonde f64](../../../scripts/rf21-kick-study.ts) donne à ces
mêmes 512 particules une vitesse initiale horizontale uniforme de
`0,35 m/s` (impulsion déclarée de `175 kg·m/s`) puis suit 5 s de
ballottement. Elle mesure tous les 100 ms la hauteur moyenne des huit
particules supérieures à gauche et à droite. La projection ne fige pas
ce mouvement : la différence droite–gauche change de signe huit fois
entre `0,582` et `4,645 s`, soit une période observée d'environ `1,16 s`.
La [relation linéaire de surface libre](https://ocw.mit.edu/courses/2-20-marine-hydrodynamics-13-021-spring-2005/5d48a5937971d973fd8ca90c051a83f8_lecture20.pdf)
`ω²=gk tanh(kh)` avec `k=π/1 m`, `h=0,5 m` donne `T≈1,18 s` ; cet accord
est un contrôle provisoire sur une seule profondeur, pas une preuve de
convergence ni de réflexion correcte aux parois.
La [matrice profondeur/gravité](rf21-slosh-scaling-2026-10-12.md) étend
ensuite cette sonde à cinq configurations, toujours en f64 2D.

| Mesure après impulsion | Actuel 2 s | Projeté 2 s | Actuel 5 s | Projeté 5 s |
| --- | ---: | ---: | ---: | ---: |
| Surface candidate (m³) | 0,39801 | 0,49915 | 0,29022 | 0,49896 |
| Somme `V₀J` (m³) | 0,48188 | 0,50014 | 0,48759 | 0,50025 |
| Centre de masse y (m) | 0,20401 | 0,25161 | 0,14792 | 0,25069 |
| Mailles inversées / 465 | 1 | 0 | 90 | 0 |
| Étendue du rang supérieur y (m) | 0,320–0,444 | 0,432–0,549 | 0,073–0,317 | 0,441–0,533 |

La masse reste 500 kg et aucun centre ne sort du bac. Le résidu
d'impulsion par pas du cas projeté est au plus `1,35×10⁻¹³ kg·m/s`,
avec les réactions de paroi comptées comme forces externes. L'énergie
cinétique est `0,615 J` à 5 s contre `2,829 J` dans le cas actuel ;
cela n'établit pas encore une dissipation physiquement juste. Le
ballottement et les contacts nécessitent des références supplémentaires.

Bruts locaux ignorés : [oracle actuel 5 s](../../../output/refonte-w1/rf21-rest-gpu/oracle-5s.json),
[projection 5 s](../../../output/refonte-w1/rf21-rest-gpu/oracle-project-5s.json)
et [projection 60 s](../../../output/refonte-w1/rf21-rest-gpu/oracle-project-60s.json).
[Ballottement 5 s](../../../output/refonte-w1/rf21-rest-gpu/kick-5s.json).
Portly `tmp_da4bbf11`, `tmp_442b84d6`, `tmp_119ac126`,
`tmp_bf2f610d`, codes 0 ; test
ciblé `tmp_a180d502`, code 0. L0 final `tmp_a1146c86`, code 0 : lint,
typage, build, 1 617 tests/207 fichiers, paramètres, 2 296 liens contrôlés
sans nouveau cassé et `git diff --check`.
Les sorties ne sont pas une campagne L2.

**À faire avant sélection :** tester une surface libre explicitement définie,
les variations de profondeur/gravité, la réflexion et le travail du piston,
rupture, impacts et débordement ; mesurer le volume hors bac,
la stabilité d'un mouvement prolongé, la dissipation et le coût GPU ;
qualifier la discrétisation 3D, les corps et l'autre GPU. Le prototype
refuse à ce stade les particules extérieures sous le rebord. RF-20/21/23/24/31,
G0 et G-SOLVER restent ouverts ; le choix MPM/PBF n'est pas tranché.
