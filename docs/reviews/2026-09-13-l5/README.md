# L5 — ambiance nocturne cohérente

13 septembre 2026. Correctif livré localement. Prochain lot : U1 (parcours).

## Cause et correction

Nuit ne changeait que `sunAz/sunEl/keyI/fillI`. Le ciel IBL (`envColor`) gardait des albedos de jour : `sunHeight` à 12° reste ≈ 0,27, donc zénith et horizon restent clairs. Les corps Eau calme avaient un Lambert `0.16 + 0.78·NoL` **non multiplié par la clé** ; le sol SSFR/Hybride gardait `0.16` d’ambiance constante. Une lampe à 1 se noyait dans un studio trop lumineux.

L5 dérive une échelle de ciel `lightingSkyScale3D(sunEl, keyI)` : **midi (59°, clé 1) = 1**, nuit ≈ **0,052**. Elle multiplie l’atmosphère et le sol **avant** le disque solaire, qui reste `× clé` pour ne pas casser le HDR de midi. Les ambiances heightfield/studio et le sol SSFR sont `× keyI` : à midi `key=1` les formules sont identiques. Pas de nouvel HDR, pas d’exposition nocturne, pas de changement d’espace couleur. Les lampes locales L3 restent distinctes.

Les quatre sliders R8b sont inchangés. L’aide et les titres Midi/Nuit distinguent ciel/soleil et lampes du bassin.

## Preuves

CPU Portly `tmp_3c069d12` : build, lint, **28/28 tests ciblés** (IBL, ambiances, heightfield WGSL, HTML).

GPU Apple / metal-3, banc [index.html](index.html), [`after.json`](after.json) `ok=true`, aucune erreur GPU. Échelle ciel midi **1**, nuit **0,052**.

| Contrôle | Hybride | Eau calme |
| --- | ---: | ---: |
| Ciel midi → nuit (luminance 8-bit) | 183 → 39 | 216 → 62 |
| Bassin midi → nuit | 119 → 59 | 164 → 69 |
| Pixels midi vs nuit | 307 200 | 307 200 |
| Intensité 0 = sans lampe | 0 px | 0 |
| Lampe 1 / 3 (px changés vs sans lampe) | 138 058 / 193 430 | 40 867 / 45 944 |
| Blancs bassin à lampe 1 | 0 | 0 |
| Immergé midi vs nuit | 307 200 px | 307 200 px |
| Lampe 1 immergée | 199 757 px | 214 854 px |

SSFR sans particules coïncide avec Hybride (même studio/ciel). Avec 6000 particules, l’atelier Hybride en pause passe bien au ciel sombre, canard et nappe lisibles, lampe locale visible sans saturer ([ui-hybrid-midi](ui-hybrid-midi.png), [ui-hybrid-nuit](ui-hybrid-nuit.png), [lampe 1](ui-hybrid-nuit-lamp1.png)). Eau calme : [ui-heightfield-nuit](ui-heightfield-nuit.png). En pause : azimut 210°, élévation 12°, clé 0,20, fill 0,15 ; `o_ambiance3=nuit`.

Captures GPU : [hybrid midi](hybrid-overhead-midi.png) / [nuit](hybrid-overhead-nuit.png) / [lampe 1](hybrid-nuit-1.png) / [lampe 3](hybrid-nuit-3.png) ; [heightfield midi](heightfield-overhead-midi.png) / [nuit](heightfield-overhead-nuit.png) ; immergé [midi](heightfield-immersed-midi.png) / [nuit](heightfield-immersed-nuit.png) / [nuit+lampe](heightfield-immersed-nuit-1.png).

Build rattaché :

```text
dist/assets/main-Bd7su8RX.js
dist/assets/main3d-D_7isqlc.js
dist/assets/index-BAVmTYj2.js
dist/assets/sceneLibraryBar-dyiCgSEk.js
```

Empreintes : [source-sha256.txt](source-sha256.txt). Job CPU `tmp_3c069d12`.

## Limites

Sans particules, Hybride et SSFR produisent le même framebuffer studio. Le bloom de l’atelier (0,6) n’est pas dans le banc GPU (bloom=0, TAA=0). Pas de parité caustiques/faisceaux. Pas d’autre GPU, pas de tactile, pas de test humain. URL `?ambiance=` n’est pas réécrite au clic : le select et les sliders suivent le bouton. Suite CPU complète 805 tests non relancée. Pas de commit.

## Prochain lot

**U1, Q1, O1 et O2 livrés** ([U1](../2026-09-13-u1/README.md), [Q1](../2026-09-13-q1/README.md), [O1](../2026-09-15-lundin-optics/README.md), [O2](../2026-09-15-lundin-optics/o2.md)). Prochain lot visuel : **O3** ([plan Lundin](../../archive/PLAN-LUNDIN-OPTICS-2026-09-15.md)). C8 inchangé.
