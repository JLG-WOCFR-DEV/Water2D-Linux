# R4b — contact heightfield close, 6 septembre 2026

Oracle R4a (tube 1,5 px, luminance 0,18, canvas natif). Chromium 151
Playwright, Vite `127.0.0.1:8000`, vue `bodyContact`. Relancer Vite après
un patch : le volume `/Volumes/Dev` ne notifie pas toujours les shaders.

## GPU heightfield / close

| Campagne | Objet | Allumés | VP | Rappel | Précision |
| --- | --- | ---: | ---: | ---: | ---: |
| R4a bande monde | canard | 4750 | 542 | 100 % | **11,41 %** |
| R4a bande monde | balle | 1194 | 379 | 100 % | **31,74 %** |
| H1 pixel monde | canard | 711 | 502 | 100 % | **70,60 %** |
| H1 pixel monde | balle | 269 | 236 | 100 % | **87,73 %** |
| H2 coupe mesh | canard | 359 | 354 | 100 % | **98,61 %** |
| H2 cercle 3D | balle | 244 | 235 | 100 % | **96,31 %** |

H2 : distance 3D à la coupe triangles/plan du GLB (canard) ou au cercle
sphère/plan (balle). Captures dans `gpu-duck-h2/` et `gpu-ball-h2/`.
SSFR et les autres angles restent hors de cette clôture close.

## Reproduire

```sh
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield --angle close --objects duck --ssfr-view bodyContact --plane-contact-oracle --companion-views --output-dir benchmarks/grok-r4b-2026-09-06/gpu-duck-h2
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield --angle close --objects ball --ssfr-view bodyContact --plane-contact-oracle --companion-views --output-dir benchmarks/grok-r4b-2026-09-06/gpu-ball-h2
```
