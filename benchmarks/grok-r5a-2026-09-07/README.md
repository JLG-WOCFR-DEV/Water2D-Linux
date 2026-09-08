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

Diagnostic, pas clôture. Isolation SSFR des gouttes : [contrat](../../docs/reviews/2026-09-07-ssfr-drop-isolation-contract.md), captures tap [gpu-ssfr-isolation](gpu-ssfr-isolation/README.md). Filtre NR/CF monde : [contrat](../../docs/reviews/2026-09-07-ssfr-world-filter-contract.md). Caustiques d’aire heightfield : [contrat](../../docs/reviews/2026-09-07-heightfield-caustics-contract.md). Caustiques SSFR sans bruit : [contrat](../../docs/reviews/2026-09-08-ssfr-caustics-contract.md). Caustiques de lampes teintées : [contrat](../../docs/reviews/2026-09-08-lamp-caustics-contract.md), captures [gpu-ssfr-lamp-caustics](gpu-ssfr-lamp-caustics/README.md). Scène visible : [contrat](../../docs/reviews/2026-09-08-r8a-scene-visible-contract.md), captures [gpu-ssfr-scene-visible](gpu-ssfr-scene-visible/README.md). Auto-qualité R7b : [contrat](../../docs/reviews/2026-09-08-r7b-auto-quality-contract.md), compile [gpu-r7b-auto-quality](gpu-r7b-auto-quality/README.md). Ambiance midi/nuit : [contrat](../../docs/reviews/2026-09-08-r8b-lighting-ambiance-contract.md), captures [gpu-ssfr-ambiance](gpu-ssfr-ambiance/README.md).

## Trajet 3 — caméra qui franchit la nappe

La nappe se retourne à `y < waterY` dans le bac, sans décalage −0,25.
Le fondu 10 u des parois ne sert qu’au F0. [Contrat](../../docs/reviews/2026-09-07-camera-crossing-contract.md).
Oracle CPU seulement (état continu, pas un angle d’audit).
