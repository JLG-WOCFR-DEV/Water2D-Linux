# RF-20/23 — projection APIC Gram/CG bornée sur Metal

13 octobre 2026. Suite du [prototype dense 1/8](rf23-apic-volume-projection-gpu-2026-10-13.md).
Le [shader](../../../src/next/mpm/apicVolumeProjection3d.wgsl) assemble
`A = D M⁻¹ Dᵀ` et `b = D u` sur les masses et les degrés de liberté du même
transfert APIC, puis résout `Aλ=b` par gradient conjugué préconditionné par
la diagonale. La correction `u' = u − M⁻¹ Dᵀλ` et son impulsion de paroi gardent
le chemin existant. Le solveur dense reste l'oracle pour 1/8 porteurs ; le CG
est opt-in au-delà de huit et l'admission est bornée à **64 porteurs**. Il
refuse une diagonale invalide, un pas CG non positif ou un résidu final au-delà
de `max(10⁻⁸, 10⁻¹⁰‖b‖²)` en norme carrée, après au plus 128 itérations.

Les layouts WebGPU séparent assemblage, résolution et mesure pour rester sous
la limite de buffers de stockage par passe. Toutes les lanes traversent les
mêmes barrières de réduction ; une barrière finale empêche qu'une réduction
réécrive la somme avant que toutes les lanes l'aient lue. Une relance avant
cette correction a échoué de façon intermittente sur 64 particules. Les deux
runs finaux de 100 sous-pas à 64 ont ensuite produit des traces de volume,
d'énergie et de route **identiques**.

Le [harnais Metal](../../../scripts/rf23-exterior-box-gpu.mjs) emploie un bac
détaché pour 27/64 porteurs. La [suite dense](rf23-rf31-dense-route-and-field-2026-10-13.md)
porte ensuite le trajet complet à 27 et le champ local à 100 000 porteurs ;
le trajet complet à 64 est encore refusé à la frontière du monde. Les contrôles sans projection mesurent le
plancher d'erreur du transfert f32. L'[audit indépendant](../../../scripts/rf23-cg-projection-audit.mjs)
compare chaque sous-pas au témoin, vérifie le volume `ΣV₀J`, `tr(C)`, le
résidu CG, la non-injection d'énergie nodale et l'identité `ΔE=½bᵀλ`.

| Metal, 100 sous-pas | Dérive volumique max | `|tr(C)|` max | Résidu CG max | Itérations max | Écart énergie max | Résidu impulsion projeté / témoin |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 27 porteurs (`tmp_152cd9ac`, audit `tmp_18a296f7`) | `1,32×10⁻⁸` | `5,45×10⁻⁵ s⁻¹` | `9,98×10⁻⁵ s⁻¹` | 28 | `2,94×10⁻⁸ J` | `1,35×10⁻⁴ / 1,46×10⁻⁴ kg·m/s` |
| 64 porteurs (`tmp_7647b556`/`tmp_62bd2aaa`, audit `tmp_f7929858`) | `2,52×10⁻⁹` | `4,10×10⁻⁵ s⁻¹` | `9,96×10⁻⁵ s⁻¹` | 79 | `3,39×10⁻⁸ J` | `2,36×10⁻⁴ / 2,34×10⁻⁴ kg·m/s` |

Les témoins sont `tmp_320d5f31` (27) et `tmp_365159d5` (64), les audits
d'énergie nodale `tmp_2d36511c`/`tmp_3ff463e8`. Les bruts ignorés par Git
sont dans `output/rf23-cg-grid{27,64}-control100-final*.json` et les témoins
`output/rf23-grid{27,64}-control100-unprojected.json`. Les trajets complets
1/8 ont été rejoués avec le nouveau shader et restent verts (`tmp_b19e1a2e`,
`tmp_75ce80d2`).

Ce résultat prouve seulement ce prototype sur Apple Metal, dans ce bac
isolé et pour 100 pas. L'assemblage/stockage dense en `N²`, le produit
matrice-vecteur, les 128 itérations uniformes et l'application par slot ne
conviennent pas encore à l'échelle produit. Le résidu d'impulsion absolu du
transfert croît déjà sans projection ; il est ici comparé au témoin, sans
prétendre une conservation exacte. Contact de plateau en nuage dense,
rebord/débordement, surface, corps, second GPU, budget de performance et
intégration backend v2 restent ouverts. RF-20/23, G-SOLVER, G-RENDER et G0
ne sont pas acquis.
