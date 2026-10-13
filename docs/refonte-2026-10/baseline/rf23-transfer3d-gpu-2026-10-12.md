# RF-23 — transfert MPM 3D et champ radial, pas GPU borné

12 octobre 2026. Le [paquet SI](../../../src/next/mpm/transfer3d.ts), le [shader P2G/G2P](../../../src/next/mpm/p2g3d.wgsl) et le [harnais Metal](../../../scripts/rf23-transfer3d-gpu.mjs) enchaînent `clear → countOccupancy → p2g → normalize → radial → g2p` sur les mêmes slots à deux canaux que la [force radiale](rf23-radial-grid-gpu-2026-10-12.md). Le transfert conserve masse, vitesse, gradient APIC, volume au repos, `J` et déformation `F` en unités SI ; la pression volumétrique agit avant la force externe. Le paquet valide `SceneDoc4`, le support complet des stencils, le pas, les bornes f32, l'occupation maximale et la capacité des atomiques entiers. Une masse trop petite pour produire une unité entière est refusée.

Le smoke L1 tmp_335951fa sur Chrome/Apple Metal (metal-3, non fallback) compare un pas de 0,005 s à l'[oracle f64](../../../tests/oracles/mpmReference.ts) : 27 particules dans le bac, une à l'extérieur ; l'une a J=1,04, F=diag(1,04,1,1) et un gradient APIC non nul. Le champ répulsif agit aussi hors bac. Les parois ne touchent aucune particule pendant ce cas. Le statut GPU est 0, sans avertissement shader ni erreur GPU/page.

| Mesure | GPU | Oracle f64 / écart |
| --- | ---: | ---: |
| Masse particulaire totale | 6,048000157 kg | 6,048 kg ; écart 1,57×10⁻⁷ kg |
| Masse sur grille | 6,048001260 kg | 6,048 kg ; écart 1,26×10⁻⁶ kg |
| Masse hors bac | 0,216000006 kg | 0,216 kg |
| Erreur max position / vitesse | — | 1,16×10⁻⁷ m / 4,41×10⁻⁶ m/s |
| Erreur max J / F / gradient APIC | — | 6,27×10⁻⁷ / 5,58×10⁻⁷ / 1,04×10⁻⁴ s⁻¹ |
| Erreur max impulsion du champ / travail externe | — | 4,38×10⁻⁹ kg·m/s / 2,28×10⁻⁸ J |
| Résidu quantité de mouvement particules − impulsion externe | — | 9,92×10⁻⁶ kg·m/s max |

Le JSON et la capture diagnostique sont locaux et ignorés : output/refonte-w1/rf23-transfer3d/result.json (SHA-256 ed20b1f1a272dce5e3e90107ec19714c9ce4084743708a7b89fec4527495ffa5) et result.png dans le même dossier (f1c3d70d715c7493d6dbfb5a4d180d8d99d75fa3498a0e36db2eeecc589ec00c). Catalogue shaders tmp_f2feefa5, code 0 : 60 modules et six cas, historiques protégés inchangés. L0 et tests ciblés : [journal W1](../journal/W1.md).

Le [suivi multipas](rf23-transfer3d-multistep-gpu-2026-10-12.md) a depuis corrigé un support nodal sous-quantum découvert au deuxième pas ; le smoke d’un pas garde les mêmes valeurs et le même SHA-256 après correction.

**Décision : prototype retenu pour approfondissement, RF-23 non accepté.** Le cas est un pas sur 28 particules, sans contact paroi/corps, sous-pas de stabilité, émission/drain, débordement dynamique, surface, snapshot, publication transactionnelle ni preuve de coût. Il ne démontre pas la stabilité multipas ni G-SOLVER ; les réserves G0 et le backend v1 demeurent.
