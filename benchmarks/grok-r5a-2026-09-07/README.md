# R5a — trajets 1 et 2, 7 septembre 2026

## Trajet 1 — air → hit immergé

Une seule Beer R3, avant tonemapping.
[Contrat](../../docs/reviews/2026-09-07-air-water-path-contract.md).

La nappe ne ré-atténue plus `sceneTex`. Fond et objet partagent
`heightfieldWaterRadiance`.

| Vue | Luma moyenne | Contraste voisin P95 | Écrêtement |
| --- | ---: | ---: | ---: |
| close | 0,716 | 0,033 | 0 |
| outside | 0,790 | 0,036 | 0 |

## Trajet 2 — eau → air (Snell / TIR)

Seuil `arcsin(1/1,33)`. Transmission = même scène que la réflexion
(corps + robinet), décalée vers l’air, sans seconde Beer aérienne.
[Contrat](../../docs/reviews/2026-09-07-snell-tir-contract.md).

| Vue | Luma moyenne | Écrêtement |
| --- | ---: | ---: |
| underwater | 0,403 | 0 |

```sh
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield \
  --angle close --angle outside --objects duck --companion-views \
  --output-dir benchmarks/grok-r5a-2026-09-07/gpu-duck
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield \
  --angle underwater --objects duck --companion-views \
  --output-dir benchmarks/grok-r5a-2026-09-07/gpu-duck-uw
```

Chromium 151, Vite `127.0.0.1:8000`. Diagnostic, pas clôture. Hors contrat :
caméra qui franchit la nappe, SSFR, caustiques. Du TSL : isolation des gouttes
et filtre monde, après R5a.
