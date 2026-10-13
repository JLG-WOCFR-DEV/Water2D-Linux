# RF-21/31 — même champ particulaire pour surface et masque de pression 2D

12 octobre 2026. **Prototype f64 borné ; aucun shader ni backend produit
modifié.** La [reconstruction 2D](../../../src/next/dev/particleSurface2d.ts)
expose maintenant son évaluateur de champ particulaire, et le
[solveur nodal expérimental](../../../tests/oracles/mpmNodalProjection.ts)
peut classer ses cellules fluides par le signe de ce **même évaluateur**.
Le raster de rendu et les requêtes aux centres des cellules MPM utilisent
les mêmes particules, rayon, support et noyau pondéré. Un test compare
exactement les valeurs retournées aux coordonnées de chaque échantillon
du raster. Il s'agit encore d'un potentiel de type Zhu–Bridson simplifié,
**pas d'une distance signée certifiée** ni de la surface RF-31 retenue.

Le mode antérieur classait le fluide par `ρ/ρ₀≥0,2` à partir d'une masse
bilinéaire. Le nouveau mode prend `champ<0` ; il conserve la masse comme
diagnostic et refuse une cellule déclarée fluide si son support MPM est
quasi nul. Le [harnais de ballottement](../../../scripts/rf21-kick-study.ts)
mesure les désaccords entre les deux masques au même pas. Ce couplage ne
normalise pas artificiellement le volume et ne crée pas de guide de surface
indépendant.

| Mesure, bac 1×0,5 m, 500 kg, élan 0,35 m/s | Masque masse | Champ partagé |
| --- | ---: | ---: |
| Repos 60 s : volume reconstruit (m³) | 0,49927 | 0,49927 |
| Repos 60 s : centre y / mailles inversées | 0,250 m / 0 | 0,250 m / 0 |
| Ballottement 5 s : volume reconstruit (m³) | 0,49896 | 0,49829 |
| Ballottement 5 s : période gauche/droite (s) | 1,16086 | 1,16160 |
| Ballottement 5 s : mailles inversées | 0 | 0 |
| Cellules fluides à 5 s sur la trajectoire du champ partagé | 520 | 510 |

À 5 s, les masques diffèrent sur dix cellules, et le maximum observé
sur 5 000 pas est 17. Le cas à champ partagé termine sans refus, garde
500 kg, n'a aucun centre hors bac et clôt le bilan d'impulsion par pas
à `1,32×10⁻¹³ kg·m/s` au plus. La sonde de repos répète la stabilité
du cas symétrique pendant 60 000 pas avec un résidu maximal de
`4,44×10⁻¹⁵ kg·m/s`. Le [test de goutte libre](../../../tests/mpmNodalProjection.test.ts)
fait aussi tomber un paquet détaché pendant 100 pas sous `−9,81 m/s²` :
son déplacement vertical moyen rejoint `½gt²` à 0,001 m près, sans
paroi ni impulsion interne ajoutée. Cela vérifie que le masque partagé
ne bloque pas toute masse isolée ; ce n'est pas encore un test de
fragmentation, d'impact ou de débordement.

Bruts locaux ignorés : [repos 60 s](../../../output/refonte-w1/rf21-rest-gpu/oracle-field-60s.json),
[ballottement 5 s](../../../output/refonte-w1/rf21-rest-gpu/slosh-field-h05-5s.json).
Portly `tmp_3d785c85`, `tmp_c57ca5f6`, `tmp_1d355709` et tests ciblés
`tmp_1c35abc0`, codes 0. Le coût f64 de la requête de champ à chaque
pas, la résolution 3D, les interfaces avec corps et monde extérieur,
la pression GPU et la qualification RF-31 restent ouverts. Le contrat
de surface v1 n'est pas modifié ; RF-20/21/31, G0 et G-SOLVER ne sont
pas acquis.

L0 `tmp_142e0db5`, code 0 : lint, typage, build, 1 619 tests/
207 fichiers, paramètres, 2 318 liens sans nouveau cassé et
`git diff --check`. Aucun changement de shader dans ce lot ; L1
n'est pas déclenché.
