# Heightfield — caustiques d’aire, 7 septembre 2026

Diagnostic GPU, pas une clôture d’angles R4b.

[Contrat](../../../docs/reviews/2026-09-07-heightfield-caustics-contract.md).
`fsCaustic` utilise le rapport d’aires Wallace, plus une constante.

| Vue | Frames | Erreur GPU |
| --- | ---: | --- |
| `hf-outside-duck` | 33 | 0 |
| `hf-close-duck` | 32 | 0 |
