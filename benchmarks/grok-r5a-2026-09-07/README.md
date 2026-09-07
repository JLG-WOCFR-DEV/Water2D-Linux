# R5a — trajet 1, 7 septembre 2026

Œil dans l’air, hit dans l’eau : une seule Beer R3, avant tonemapping.
[Contrat v1](../../docs/reviews/2026-09-07-air-water-path-contract.md).

La nappe heightfield ne ré-atténue plus `sceneTex` (ancienne Beer display
σ = 0,0080 / 0,0036 / 0,0015). Fond et objet partagent
`heightfieldWaterRadiance`.

## GPU heightfield / canard

Chromium 151 Playwright, Vite `127.0.0.1:8000`, vue `final`. 2/2 OK.

| Vue | Luma moyenne | Contraste voisin P95 | Écrêtement |
| --- | ---: | ---: | ---: |
| close | 0,716 | 0,033 | 0 |
| outside | 0,790 | 0,036 | 0 |

```sh
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield \
  --angle close --angle outside --objects duck --companion-views \
  --output-dir benchmarks/grok-r5a-2026-09-07/gpu-duck
```

Diagnostic, pas clôture du ticket. Hors contrat : TIR, caméra immergée, SSFR.
