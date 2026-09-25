# R1 — Traction PBF dans le bac fermé

16 septembre 2026. Lot Grok après M9. Contrat : [traction-r1-v1](../../contracts/traction-r1-v1.md). Pas C8, pas d’Actions, pas de promotion IPBF.

## Cause

`confineBox` ouvrait un puits de 20 u au plafond autour du robinet **même robinet fermé**. La traction PBF 3/4 remplit le bac (spanX 432 = largeur intérieure, spanY 292) puis 1–4 particules passent par ce puits vers le pas 120 (budget 3) ou 24 (budget 4). `final.outsideDomain` pouvait revenir à 0 : l’oracle est `curve.domainConserved`.

Dump historique : [g14-traction-pbf-domain-dump.json](../2026-09-12-c8/g14-traction-pbf-domain-dump.json).

## Correctif

1. Bit `SIM3D_MODE_TAP_APERTURE` dans `P.mode` : ouvert seulement si `tap.on` ou `pour`.
2. `confineBox` n’ignore le plafond que si ce bit est levé.
3. Miroir CPU `confineParticle3` + tests du puits fermé / ouvert.

Pas de changement de seuils, de budget d’itérations, de domaine, ni de solveur par défaut.

## Acceptation

1. PBF 2, 3 et 4 : 3/3 runs, `domainConserved` sur toute la courbe, `outsideDomain` max 0.
2. Compte et finitude conservés.
3. CPU : packing, WGSL, miroir du puits.

Hors lot : pression négative / explosion du cube dans le bac (spanX 432, KE élevée), matrice solver, p95, autre GPU, IPBF promu, Actions.

## Preuves

CPU Portly `tmp_43d5a729` : lint ciblé, **43/43** (`confineBox3`, `gpuParams`, `wgsl`), puis **833/833** (117 fichiers), `tsc` + Vite build. Bundles `main-0AQ-hsOh.js`, `main3d-7mRYzEQd.js`.

GPU Chromium 153, `apple` / `metal-3`, headed, preview `Water2D/dev` :4186. Autres projets Portly **non arrêtés**.

| Budget | Job | Runs | Domaine | JSON |
| --- | --- | --- | --- | --- |
| PBF 3 (sonde 1 run) | `tmp_83028588` | 1/1 | conservé | [r1-pbf-3-probe.json](r1-pbf-3-probe.json) |
| PBF 2 / 3 / 4 | `tmp_b3e892d4` | 3/3 chacun | conservé | [r1-pbf-2.json](r1-pbf-2.json), [r1-pbf-3.json](r1-pbf-3.json), [r1-pbf-4.json](r1-pbf-4.json) |

Trois runs identiques par budget (graines différentes, même courbe) :

| Budget | `finalAxialStrain` | KE crête / particule | `maxSpeed` | spanX max | `outsideDomain` max |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 | 0,348 | 6 744 | 2 070 | 432 | 0 |
| 3 | 0,833 | 51 556 | 2 189 | 432 | 0 |
| 4 | 0,944 | 84 761 | 2 175 | 432 | 0 |

Le cube touche encore les parois confinées. Il ne sort plus.

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

Apple / Chromium 153 seulement. La traction reste violente à 3 et 4 itérations (énergie, agrégats) : ce lot ferme le bac, il ne qualifie pas une référence solver. Matrice solver, p95 isolé et GTX 1070 restent ouverts. IPBF clampé n’est pas rejoué ici (déjà vert G14).

## Prochain lot

R3 (Actions) reste interdit. Humain 4/5 ouvert. p95 isolé et autres GPU restent Codex / décision utilisateur. Reliquat Q1 résumé : [U2](../2026-09-16-u2-summary/README.md).
