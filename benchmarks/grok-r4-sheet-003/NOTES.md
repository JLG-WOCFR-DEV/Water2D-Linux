# R4a — nappe hybride, 5 septembre 2026

Preview dédié `http://127.0.0.1:4188` (pas 4179). Chromium `/usr/bin/chromium`, NVIDIA GTX 1070.
Bundle `dist/assets/main3d-BiZO91tE.js`. Défaut produit **toujours SSFR**.

## Contrat

- Hybride : si le hit SSFR est sur la nappe (ou derrière elle), la surface primaire est le ray-hit heightfield.
- Splash / jets / gouttes au-dessus de la nappe : SSFR.
- `sheetGap` = hauteur **au-dessus** de la surface, pas `|y|`. Sous l’eau et parois ≠ splash.
- Bande `max(22, ptR × 2,2)` (anisotropie). Écume de silhouette/crête gated sur la nappe.
- Oracle contact 95 % **non** abaissé.

## Captures (même preset `med`, 4000 part., `cameraangle=outside`)

| Fichier | Constat |
|---|---|
| `ssfr-outside.png` | Nappe encore granuleuse, billes, écume blanche. Défaut inchangé. |
| `hybrid-outside.png` / `-t1.png` | Nappe continue, carrelage lisible, silhouette nettement plus calme. Quelques gouttes SSFR hors nappe. |
| `hybrid-mask.png` | Rouge = nappe (heightfield). Vert = gouttes + liseré de paroi. Plus de bande verte verticale. |
| `hybrid-tap.png` | Jet et gouttes restent SSFR ; nappe hybride en dessous. |
| `heightfield-outside.png` | Référence plane ; toujours plus lisse que l’hybride. |

`REPORT.json` : 5/5 scènes `R3D_OK`, aucune erreur GPU.

## Pas R4 clos

Frange verre résiduelle, gouttes SSFR encore grosses, stabilité temporelle seulement qualitative (deux frames), défaut produit encore SSFR. Suite : qualifier avant de changer le défaut, puis R5 optique.
