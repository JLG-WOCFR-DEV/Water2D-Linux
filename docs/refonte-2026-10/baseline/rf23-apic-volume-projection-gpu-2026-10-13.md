# RF-20/23 — projection volumique APIC bornée sur Metal

13 octobre 2026. Après l'[ablation du plateau](rf23-plateau-volume-ablation-2026-10-13.md),
un prototype GPU facultatif a été ajouté au [pilote RF-23](../../../src/next/mpm/exteriorGpuPilot3d.ts).
Il s'active dans le [harnais](../../../scripts/rf23-exterior-box-gpu.mjs) avec
`RF23_EXTERIOR_PROJECT_VOLUME=1` ; le trajet sans ce drapeau reste identique.

Après P2G, gravité et réaction nodale du plateau, le [shader de projection](../../../src/next/mpm/apicVolumeProjection3d.wgsl)
construit la divergence APIC `D u` sur les mêmes stencils et masses nodales,
retire les degrés de liberté normaux déjà bloqués par la paroi, puis résout
`(D M⁻¹ Dᵀ) λ = D u`. Il applique `u' = u − M⁻¹ Dᵀλ` avant G2P. Le système dense
est **borné à huit particules** et refuse un pivot quasi nul ou un flux
entrant réintroduit par la projection. La réaction nette est additionnée au
registre d'impulsion de paroi ; à topologie fixe et matrice définie positive,
la correction est orthogonale dans la métrique de masse.

Le liquide du pilote a une loi de pression purement volumétrique. Dans le
[G2P expérimental](../../../src/next/mpm/p2g3d.wgsl), `J` suit
`dJ/dt = J tr(C)` et `F` est stocké comme étirement isotrope de même
déterminant ; l'affine APIC garde le cisaillement instantané. Une variante
qui conservait toute l'histoire de `F` a maintenu `tr(C)≈0` sur une particule,
mais s'est mal conditionnée sur huit après l'impact, jusqu'au refus CPU
`deformation/J mismatch`. L'admission du mode volumétrique exige donc un
état initial isotrope ; elle refuse une transition silencieuse depuis un
checkpoint à cisaillement matériel.

| Trajet Metal avec le prototype | Sous-pas | Plus grand `|ΣV₀J/V₀−1|` | Plus grand `|tr(C)|` | Résidu max d'impulsion par pas |
| --- | ---: | ---: | ---: | ---: |
| Une particule (`tmp_0dec799e`) | 522 | `2,53×10⁻⁸` | `1,14×10⁻⁵ s⁻¹` | `1,83×10⁻⁵ kg·m/s` |
| Huit particules (`tmp_39090f54`) | 520 | `2,53×10⁻⁹` | `1,05×10⁻⁵ s⁻¹` | `6,18×10⁻⁵ kg·m/s` |

Les deux campagnes passent le seuil volontairement strict de `10⁻⁴` en
erreur relative de volume, la cadence 60/120 Hz, les bilans de masse et les
contrôles GPU/page. Le [bilan publié](rf23-published-material-balance-2026-10-13.md)
ferme désormais `0,0002 m³` sur un porteur et `0,000512 m³` sur huit, y compris
le partage bac/extérieur. Le trajet ordinaire à huit particules a été rejoué
sans l'option (`tmp_361f1e2a`) et comparé à la campagne précédente : résultat
physique strictement identique. Les bruts restent sous
`output/refonte-w1/rf23-volume-projection-final-{1,8}.json` (ignorés par Git).

Ce résultat qualifie **un prototype à 1/8 porteurs sur Apple Metal**, pas RF-23,
RF-20 ni G-SOLVER. Le calcul dense n'est pas dimensionné pour l'eau réelle ;
sa topologie nodale du plateau reste approchée. L'énergie des deux passes
nodales est mesurée ci-dessous ; le solveur doit encore être étendu aux
particules nombreuses, aux interfaces mobiles et aux corps. La conservation
du volume matériel ne prouve ni la forme de la surface, ni la convergence en
résolution, ni le réalisme des vagues et du débordement. Second GPU, backend
v2 et coût produit restent à qualifier.

L0 initial `tmp_b23c4424`, code 0 : lint, typage, 1 987 tests/265 fichiers,
build et 2 969 liens contrôlés sans nouvelle rupture. Le contrôle ciblé
`tmp_88bf1cb7`, code 0, vérifie aussi l'admission du seul état liquide
isotrope et le refus d'un couple `F/J` incohérent avant tout accès GPU.

## Énergie nodale des passes paroi et projection

Le pilote relève sur GPU, pour chaque slot massique, `½m|u|²` avant la paroi,
après la paroi et après la projection. Le solveur inscrit aussi `½(Du)ᵀλ`,
dissipation prédite par son système de masse. Le [contrôle indépendant](../../../scripts/rf23-projection-energy-audit.mjs)
additionne les échantillons f32 en f64 et compare chaque pas à cette identité,
avec une tolérance de huit arrondis f32 du niveau d'énergie observé.

| Trajet | Retrait paroi cumulé | Retrait projection cumulé | Plus grand écart identité | Injection apparente maximale |
| --- | ---: | ---: | ---: | ---: |
| Un porteur (`tmp_4e973118`, audit `tmp_4755e154`) | `0,3013195 J` | `0,0333371 J` | `1,75×10⁻⁷ J` | `1,75×10⁻⁷ J` |
| Huit porteurs (`tmp_0eb58e0a`, audit `tmp_32bf935b`) | `0,5288131 J` | `0,1853074 J` | `1,96×10⁻⁷ J` | `1,27×10⁻⁷ J` |

Les audits passent chaque sous-pas (522/520), sans gain d'énergie à la paroi.
Les infimes gains apparents de projection restent sous la tolérance f32 et
sont du même ordre que l'écart entre retrait mesuré et `½(Du)ᵀλ`.
Le plateau est statique : son travail mécanique est nul, tandis que sa
projection unilatérale dissipe de l'énergie cinétique. Ces nombres ne
comprennent pas encore les échanges de gravité, d'énergie de pression et de
transfert G2P dans un bilan complet eau–corps ; RF-20/G-SOLVER restent ouverts.

L0 final `tmp_f1174dd4`, code 0 : lint, typage, 1 987 tests/265 fichiers,
build et 2 972 liens contrôlés sans nouvelle rupture. Metal ordinaire huit
porteurs `tmp_ebd07ab5`, code 0, et comparaison stricte `tmp_24c6bec5`,
code 0 : le trajet sans projection garde ses résultats physiques antérieurs.
