# R4b — frange et splash aérien, 5 septembre 2026

Preview `http://127.0.0.1:4188` (pas 4179). Bundle `dist/assets/main3d-Cme1fav8.js`.
Défaut produit **toujours SSFR**.

## Contrat ajouté

- Splash SSFR seulement si le hit est **plus proche que la nappe** et **au-dessus** de la surface (`hybridAirborneSplash`).
- Sinon la nappe (y compris paroi / derrière / liseré).
- Si le ray heightfield rate mais le hit SSFR n’est pas aérien : on n’affiche plus les particules (repli nappe / volume).
- Écume de ménisque gated sur la nappe ; mix blanc 0,42 → ~0,12.
- Épaisseur Beer géométrique nappe → fond.

## Captures `med` 4000 part.

| Vue | Constat |
|---|---|
| `ssfr-outside` / `ssfr-front` | Toujours granuleux. |
| `hybrid-outside` | Nappe continue, carrelage lisible, plus de scie au verre. |
| `hybrid-front` | Ligne d’eau droite, nettement plus propre que SSFR. |
| `hybrid-mask` | Rouge = nappe. Vert = gouttes aériennes. Plus de bande verte de paroi. |
| `hybrid-foamMeniscus` | Quasi noir (écume de liseré éteinte). |
| `hybrid-tap` | Jet SSFR, nappe hybride. |
| `hybrid-outside-t1` | Nappe stable entre deux frames. |

8/8 scènes GPU OK, `R3D_OK`.

## Pas R4 clos

Défaut encore SSFR. Gouttes SSFR encore grosses. Frange verre résiduelle (Fresnel). Stabilité temporelle qualitative. Oracle contact 95 % non rejoué. Ne pas basculer le défaut tant que ces points ne sont pas qualifiés.
