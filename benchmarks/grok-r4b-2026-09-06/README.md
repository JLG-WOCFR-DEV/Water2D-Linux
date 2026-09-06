# R4b — iso-contour pixel, 6 septembre 2026

Hypothèse 1 (largeur) : remplacer la bande monde SDF par un iso-contour
`fwidth · 1,5` px sur la nappe, le diagnostic corps heightfield, et les
équivalents SSFR. La géométrie reste le SDF visible.

## GPU heightfield / close / canard

Même oracle R4a (tube 1,5 px, luminance 0,18, canvas natif). Chromium 151
Playwright, Vite `127.0.0.1:8000`, vue `bodyContact`.

| Campagne | Pixels allumés | Vrais positifs | Rappel | Précision |
| --- | ---: | ---: | ---: | ---: |
| R4a (bande monde) | 4750 | 542 | 100 % | **11,41 %** |
| R4b H1 (iso `fwidth`) | 2274 | 544 | 100 % | **23,92 %** |

Le masque a perdu environ la moitié de ses faux positifs. Le rappel GLB reste
100 % : l’hypothèse 2 (coupe mesh) n’est pas déclenchée par le critère
« rappel < 95 % ». La précision reste hors contrat. Prochaine mesure : balle
(sphère exacte) pour séparer largeur résiduelle et écart SDF/GLB.

## Reproduire

```sh
npm run bench:water-realism -- --base http://127.0.0.1:8000 --renderer heightfield --angle close --objects duck --ssfr-view bodyContact --plane-contact-oracle --companion-views --output-dir benchmarks/grok-r4b-2026-09-06/gpu-duck
```
