# RF-24 — comparaison hydrostatique des flux de faces

12 octobre 2026. Le [cas rouge nodal](rf24-joint-hydrostatic-boundary-2026-10-12.md) fait descendre une bille neutre de `−0,020895 m/s` en un pas à `dx=1 cm`, malgré la conservation d'impulsion. Le [harnais f64](../../../scripts/rf24-face-flux-hydrostatic.mjs) reprend eau `1 000 kg/m³`, `g=9,81 m/s²`, `dt=1/120 s`, disque de rayon `0,12 m`, bac `0,8 × 0,64 m` à parois latérales/fond fixes et surface supérieure ouverte. Il place la pression dans les cellules humides, la vitesse normale sur les faces partagées et le corps dans les mêmes contraintes de divergence. La bille reçoit sa gravité une fois ; **aucune poussée d'Archimède séparée** n'est injectée.

Deux raccords sont comparés. « Substitution » utilise directement la vitesse du corps à une face eau–solide. « Contact réciproque » donne à cette face un degré de liberté fluide de demi-masse et contraint sa vitesse à celle du corps ; l'impulsion de contact sort de la même résolution que la pression. La frontière du disque est **rasterisée en cellules entières**, sans fraction de volume ni aire coupée. La masse « cercle » utilise `πr²ρ` ; la masse « raster » utilise le nombre de cellules solides fois `dx²ρ`. Cette seconde masse vérifie la cohérence du modèle discret, sans remplacer la masse du vrai cercle dans l'application.

| `dx` | Nodal, cercle neutre | Faces substituées, cercle neutre | Faces/contact, cercle neutre | Faces/contact, raster neutre |
| ---: | ---: | ---: | ---: | ---: |
| 4 cm | `−0,019142 m/s` | `+0,011549 m/s` | `+0,004069 m/s` | `−3,58×10⁻¹³ m/s` |
| 2 cm | `−0,016972 m/s` | `+0,003553 m/s` | `−0,000341 m/s` | `−3,38×10⁻¹³ m/s` |
| 1 cm | `−0,020895 m/s` | `+0,001628 m/s` | `−0,000356 m/s` | `−2,37×10⁻¹³ m/s` |

À `1 cm`, le contact sur faces donne `+0,023178 m/s` à la bille légère et `−0,025561 m/s` à la lourde. Quatre positions du disque, dont des décalages de `dx/4` sur chaque axe, gardent le **raster neutre** à `|v_y|<10⁻⁸ m/s` aux résolutions 2 et 1 cm. Pour la masse du cercle à `1 cm`, ces positions donnent `v_y` entre `−0,000356` et `+0,000130 m/s` : le volume rasterisé varie encore avec la position. Les assertions vérifient divergence `<10⁻⁸ s⁻¹`, glissement `<10⁻⁸ m/s`, résidus d'impulsion horizontale/verticale `<10⁻⁸ kg·m/s`, énergie non croissante après les forces externes, sens léger/lourd et repos neutre raster.

Portly `tmp_63b2e84d`, code 0 : deux sorties JSON octet pour octet identiques, SHA-256 `cfc8cdcbbc84e8cb2579e79d867a138c0325a4bae762a2fc5f32d22b6b635a59` pour `output/refonte-w1/rf24-face-flux-hydrostatic-a.json` (brut local ignoré). Le harnais redémarre de zéro à chaque résolution ; les nombres sont ceux d'un seul pas, pas un équilibre sur la durée.

**Décision :** le flux de faces avec contact réciproque est un candidat de discrétisation pour RF-24. Il démontre que la masse de la géométrie *qu'il résout* peut flotter sans force analytique supplémentaire ; il ne qualifie pas encore la flottabilité du disque géométrique. La prochaine étape est un prototype de fractions de volume/face conservatrices avec masse physique du cercle, puis un repos prolongé léger/neutre/lourd et un déplacement continu du corps. Ne pas porter le stencil actuel ou ce prototype directement sur GPU. RF-23/24, G-SOLVER et G0 restent ouverts.
