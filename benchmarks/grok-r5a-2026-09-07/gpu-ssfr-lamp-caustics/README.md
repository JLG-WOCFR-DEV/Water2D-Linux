# SSFR — caustiques de lampes teintées, 8 septembre 2026

Diagnostic GPU, pas une clôture R8a scène visible ni R4b.

[Contrat](../../../docs/reviews/2026-09-08-lamp-caustics-contract.md).
`lampCaustics` sur fond et parois. Sans lampe : identité. Overlay `R3D_OK`.

| Vue | Frames | Erreur GPU | Lampes |
| --- | ---: | --- | --- |
| `ssfr-outside-identity` | 27 | 0 | aucune |
| `ssfr-outside-lamps` | 31 | 0 | cyan / orange |
| `ssfr-close-lamps` | 29 | 0 | cyan / orange |

Les lampes teintées sont injectées via `water2d.settings3d.scene` (pas de `?duck=` : la persistance n’est pas ignorée). Fill / IBL / heightfield Wallace hors de ce lot.
