# R4b — iso-contour pixel, 6 septembre 2026

Hypothèse 1 (largeur). `fwidth` sur la nappe 256² suit la maille, pas le
pixel. L’iso 1,5 px utilise la taille monde d’un pixel caméra, évaluée sur
le plan `y = waterLevel` (contrat R4a). Le diagnostic corps reste un iso
vertical `hit.y − waterLevel`. La géométrie reste le SDF visible.

## GPU heightfield / close

Même oracle R4a (tube 1,5 px, luminance 0,18, canvas natif). Chromium 151
Playwright, Vite `127.0.0.1:8000`, vue `bodyContact`. Relancer Vite après
chaque patch : le volume `/Volumes/Dev` ne notifie pas les shaders.

| Campagne | Objet | Allumés | VP | Rappel | Précision |
| --- | --- | ---: | ---: | ---: | ---: |
| R4a bande monde | canard | 4750 | 542 | 100 % | **11,41 %** |
| R4a bande monde | balle | 1194 | 379 | 100 % | **31,74 %** |
| H1 `fwidth` | canard | 2274 | 544 | 100 % | **23,92 %** |
| H1 pixel monde | canard | 711 | 502 | 100 % | **70,60 %** |
| H1 pixel monde | balle | 269 | 236 | 100 % | **87,73 %** |

La balle (sphère exacte) approche le contrat. Le canard reste loin : le SDF
lissé allume encore une nappe plus large que la coupe GLB, et le gate
« composante principale 88 % » signale une ligne fragmentée. L’hypothèse 2
est la coupe mesh, pas un nouvel élargissement.

Une tentative d’iso planaire SDF aussi sur le **corps** a fait retomber la
balle à 63,9 % ; revertée.

## Reproduire

Relancer Vite, puis :

```sh
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield --angle close --objects duck --ssfr-view bodyContact --plane-contact-oracle --companion-views --output-dir benchmarks/grok-r4b-2026-09-06/gpu-duck
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield --angle close --objects ball --ssfr-view bodyContact --plane-contact-oracle --companion-views --output-dir benchmarks/grok-r4b-2026-09-06/gpu-ball
```
