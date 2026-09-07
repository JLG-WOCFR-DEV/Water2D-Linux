# SSFR — isolation des gouttes, 7 septembre 2026

Diagnostic GPU, pas une clôture d’angles R4b.

[Contrat](../../../docs/reviews/2026-09-07-ssfr-drop-isolation-contract.md).
NR/CF mixent vers le depth brut selon le canal G ; le filtre monde
reste hors lot.

```sh
# Vite : http://127.0.0.1:8000/
# Chromium Playwright local, --enable-unsafe-webgpu
```

| Vue | Frames | Erreur page |
| --- | ---: | --- |
| `ssfr-tap-outside` | 82 | 0 |
| `ssfr-tap-filteredDepth` | 83 | 0 |

Les deux captures : `R3D_OK`, robinet allumé, ~4 500 particules.
La profondeur filtrée visualise le champ après NR ; les gouttes du
filet restent des calottes distinctes au-dessus de la nappe.
