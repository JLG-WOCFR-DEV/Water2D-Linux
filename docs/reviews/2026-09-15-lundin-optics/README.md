# O1 — Caustiques du bac

15 septembre 2026. Correctifs O1 et O2 livrés localement. Contrat O1/O2 respecté. Prochain lot visuel : **O3** (cadrage nage / fenêtre). C8, G14, bibliothèque/capture et l’humain 4/5 restent ouverts.

## Cause et correction

L5 a assombri ciel/sol. Les rubans du bac n’ont pas suivi. SSFR mélangeait un laplacien de depth (`projectedCaustics`) à la nappe. Le heightfield Wallace n’avait pas le fade nuit. `o_caustics` était caché en 3D.

Le facteur Lundin `1 + (sheet − 1) × amount × fade` multiplie le lit du hit. `fade` = `lightingSkyScale3D` si la clé > 0, sinon 0 (midi inchangé = 1). Amount 0 → identité. Sans nappe, sheet = 1. Clamps inchangés. `lampCaustics` RGB inchangé. Plus de `projectedCaustics`.

## Preuves

CPU Portly `tmp_4fff4d3f` : build, lint, **815/815 tests / 114 fichiers**.

GPU Apple / metal-3, banc [index.html](index.html), [`after.json`](after.json) `ok=true`, aucune erreur GPU. Fade midi **1**, nuit ≈ **0,052**. Bloom 0, TAA 0.

| Contrôle | Mesure |
| --- | ---: |
| SSFR sans nappe, amount 0 vs 1 | 0 px |
| HF creux, amount 0 vs 1 | 78 295 px |
| HF creux vs nappe plane | 9 020 px |
| HF midi → nuit (luminance bassin) | 164 → 72 |
| Pixels midi vs nuit | 307 200 |
| Lampe orange vs sans lampe | 42 017 px ; rouge 64 → 82 |
| Hybride creux, amount 0 vs 1 | 45 007 px |

Captures GPU : [ssfr 0](ssfr-amount-0.png) / [1](ssfr-amount-1.png) identiques ; [HF plane](hf-plane-midi-1.png) ; [creux 0](hf-dip-midi-0.png) / [1](hf-dip-midi-1.png) ; [nuit](hf-dip-nuit-1.png) / [lampe](hf-dip-nuit-lamp.png) ; [hybride 0](hybrid-dip-midi-0.png) / [1](hybrid-dip-midi-1.png).

Atelier Eau calme, pause L1, Laboratoire : slider `o_caustics` visible. [0](ui-caustics-0.png) fond quasi uniforme ; [1](ui-caustics-1.png) foyer sur le carrelage ; [Nuit](ui-caustics-nuit.png) sombre, pas des rubans de midi. Résumé « Bassin 3D, 1 objet, en pause. » Azimut 210°, élévation 12°, clé 0,20.

Build rattaché :

```text
dist/assets/main-G_LfQdG_.js
dist/assets/main3d-DnUqkZBT.js
dist/assets/index-Bl6tsAmW.js
dist/assets/sceneLibraryBar-DOHz7s2V.js
```

Empreintes : [source-sha256.txt](source-sha256.txt). Job CPU `tmp_4fff4d3f`.

## Limites

Le banc GPU est hors atelier (pas de bloom 0,6). `paneCaustic` verre HF (sinus) n’est pas dans O1. `objectCaustic` (anneaux d’occulteurs) inchangé. O3 non ouvert. Pas d’autre GPU, pas de tactile, pas de test humain. Pas de commit.

## Prochain lot

**O2 — speculaire solaire de nappe** livré ([o2.md](o2.md)). **O3 — cadrage nage / fenêtre** ([plan Lundin](../../../PLAN-LUNDIN-OPTICS-2026-09-15.md)). C8 inchangé.
