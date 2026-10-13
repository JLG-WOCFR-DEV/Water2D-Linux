# RF-23 — force radiale sur grille MPM 3D, prototype Metal

12 octobre 2026. [Paquet SI](../../../src/next/mpm/radialGridForce3d.ts), [shader](../../../src/next/mpm/radialGridForce3d.wgsl), [harnais GPU](../../../scripts/rf23-radial-grid-gpu.mjs). `SceneDoc4` complète est validée avant packing ; grille, nombre de champs, pas simulé et représentabilité f32 sont bornés. Le shader travaille sur deux canaux de masse/vitesse nodales : eau du bac/au-dessus du rebord et eau extérieure sous le rebord. Sa sortie contient la nouvelle vitesse et, pour chaque nœud, l'impulsion et le travail du champ prescrits comme **externes**. Les nœuds sans masse n'enregistrent aucun apport ; un statut signale les masses ou vitesses invalides.

Le smoke L1 `tmp_3e86ad65` sur Chrome/Apple Metal (`metal-3`, non fallback) compare un pas de `0,005 s` aux mêmes 28 particules de l'[oracle f64](rf23-radial-spill-oracle-2026-10-12.md) : 27 dans le bac et une dehors, 31 250 slots, 98 occupés. Le JSON local `output/refonte-w1/rf23-radial-grid-gpu/result.json` a SHA-256 `d4b30470…565334ab` ; capture diagnostique locale `output/refonte-w1/rf23-radial-grid-gpu/result.png` SHA-256 `c1aaa6b6…540f26e` (brut ignoré, non référence produit).

| Champ actif hors bac | Impulsion x/y GPU (kg·m/s) | Écart max à l'oracle | Travail GPU / oracle | Vitesse extérieure max modifiée |
| --- | ---: | ---: | ---: | ---: |
| Oui | +0,00719983 / +0,03274855 | 5,45×10⁻⁹ kg·m/s | 0,0461327007 / 0,0461327028 J | 0,00945 m/s |
| Non | +0,00540179 / +0,03174583 | 5,53×10⁻⁹ kg·m/s | 0,0446887924 / 0,0446887947 J | 0 m/s |

Le bilan indépendant issu de `masse × Δv` diffère du ledger GPU de moins de `1,4×10⁻⁷ kg·m/s` (arrondi f32) ; statut nul, zéro erreur GPU/page et zéro avertissement shader. Contrat CPU `tmp_4af23c23` : quatre tests et typage verts. Catalogue GPU `tmp_655bdabd`, code 0 : 57 modules, six cas, 2 972 fichiers historiques inchangés.

Cette preuve couvre **un pas de force sur la grille** et ses sorties, pas P2G/G2P 3D complet, pression, parois mobiles, corps, croissance, snapshots, stabilité multipas ni coût d'un backend. La capture visualise une tranche nodale de diagnostic, pas une surface d'eau. Le pas est fourni par l'appelant ; sa borne physique et la publication transactionnelle restent RF-20/23. Aucun critère G-SOLVER, G0 ou RF-23 n'est déclaré acquis par ce prototype.
