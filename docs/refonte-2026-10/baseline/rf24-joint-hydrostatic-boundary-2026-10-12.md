# RF-24 — frontière solide et défaut hydrostatique du solveur conjoint

12 octobre 2026. Prototype f64 borné, un pas `1/120 s`, eau `1 000 kg/m³`, gravité `9,81 m/s²`, disque `r=0,12 m` extrudé sur `1 m`. Trois densités relatives (`0,5`, `1`, `2`) sont testées dans un bassin à fond et côtés imperméables, surface supérieure libre. La masse nodale et la vitesse après gravité sont fournies au [solveur conjoint](../../../src/next/mpm/jointBodyProjection2d.ts) ; **aucune force de flottabilité analytique n'est ajoutée**. Le [harnais](../../../scripts/rf24-hydrostatic-joint.ts) varie seulement le pas de grille.

Le solveur accepte désormais des vitesses normales imposées aux nœuds de paroi, comptabilise leurs impulsions comme externes, et substitue la vitesse du corps aux nœuds intérieurs dans les cellules de pression coupées. Deux [régressions](../../../tests/nextJointBodyProjection2d.test.ts) vérifient les cellules coupées, la vitesse de paroi, la contre-impulsion interne et les refus géométriques. Ces changements établissent un chemin de couplage ; ils ne constituent pas une condition immergée complète.

| `dx` | Cellules coupées | Bille légère `v_y` | Neutre `v_y` | Lourde `v_y` | Résidu d'impulsion maximal |
| ---: | ---: | ---: | ---: | ---: | ---: |
| `4 cm` | 4 | `−0,002929 m/s` | `−0,019142 m/s` | `−0,037391 m/s` | `3,3×10⁻¹⁴ kg·m/s` |
| `2 cm` | 20 | `+0,001484 m/s` | `−0,016972 m/s` | `−0,036874 m/s` | `6,6×10⁻¹⁴ kg·m/s` |
| `1 cm` | 36 | `−0,001393 m/s` | `−0,020895 m/s` | `−0,040780 m/s` | `8,0×10⁻¹⁴ kg·m/s` |

À `1 cm`, le corps neutre subit `3,698283 kg·m/s` de poids pendant le pas mais ne reçoit que `2,753025 kg·m/s` d'impulsion interne verticale, soit un déficit de `25,6 %`. La valeur neutre devrait rester nulle même avec masse ajoutée ; son erreur ne diminue pas avec ces trois résolutions. La bille légère ne monte pas de façon stable. En revanche, contraintes de divergence/contact/paroi restent à `≤9,5×10⁻¹⁰ s⁻¹` ou m/s selon le canal, et l'impulsion corps+eau se ferme **après** retrait de la réaction des parois. Cette conservation seule ne valide donc pas la poussée. Le comparateur d'Archimède sans masse ajoutée dans les JSON est un repère quasi statique, pas une cible exacte du transitoire.

Portly `tmp_da6613fe`, code 0 : cinq tests ciblés, typage/lint, trois harnais. Bruts locaux ignorés et SHA-256 : `output/refonte-w1/rf24-hydrostatic-final-4cm.json` (`75568e086572eee3715606fde74789c502963dfb89c4f3c922b8fcbce2ce5d11`), `output/refonte-w1/rf24-hydrostatic-final-2cm.json` (`91a13626f0264a2d1ca6246a522239e7814a8fe2ce5ea0ba8e9e8b8e69f38803`), `output/refonte-w1/rf24-hydrostatic-final-1cm.json` (`1ca3ae1613731ce046bd95a79a4d9b760924aa57d00848fb08a539c10c79fd4c`). L0 global est consigné dans [W1](../journal/W1.md).

**Décision de prototype : refus de généralisation.** Il faut reprendre la géométrie de flux/volume des cellules coupées et le raccord pression–surface–corps, puis refaire le repos neutre et les densités légère/lourde à plusieurs résolutions avant portage GPU. Le modèle nodal actuel possède en outre des parités de pression découplées ([diagnostic RF-21](rf21-pressure-parity-gpu-2026-10-12.md)) ; cette piste doit être comparée à un flux de faces conservatif, sans attribuer le déficit mesuré à une seule cause avant expérience. Ni flottabilité RF-24, ni G-SOLVER, ni backend RF-23 ne sont acquis.
