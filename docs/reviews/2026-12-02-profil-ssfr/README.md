# Profil du rendu SSFR du 2 décembre

Chromium headless, Vulkan sur NVIDIA GTX 1070, bassin 3D PBF/SSFR de 1280 × 800, DPR 1. Les deux versions incluent les modifications locales de la lame. Le changement comparé concerne la réutilisation des ressources du post-traitement dans Render3D.

## Mesures par passe

Le fichier [passes.csv](passes.csv) contient les médianes et p95 des timestamps WebGPU. Pour chaque version, le harnais met le bassin en pause, coupe le robinet, retire les corps, réinitialise l'eau et avance de 24 images avant chaque scénario. Il enregistre 36 images à pas fixe pour chacun des trois cas.

- Calme avec 4 000 particules et aucun objet.
- Robinet ouvert au premier pas mesuré, de 4 000 à 4 144 particules.
- Planche inclinée à +25°, centre initial à 37 unités au-dessus du niveau mesuré, vitesse verticale −160 et horizontale +138, 4 000 particules.

Le compteur de créations de bind groups autour de chaque avance vaut cinq avant et zéro après sur les 108 images de chaque version. Les timestamps de simulation décrivent les passes disponibles du dernier sous-pas. Leur somme avec les passes de rendu ne donne pas la latence interactive. La passe GPU dominante est shade sur les trois scènes. Les petites différences de temps GPU entre versions ne constituent pas une accélération démontrée des shaders.

## Cadence interactive

Mesure distincte sur eau calme, sans timestamps, avec 30 images de chauffe et les 119 intervalles entre les 120 images terminées suivantes. Ordre des versions : avant, après, après, avant. Le premier passage avant a pu chevaucher la fin des tests logiciels.

| Passage | Version | Médiane (ms) | p95 (ms) |
|---|---|---:|---:|
| 1 | Avant | 51.2 | 62.6 |
| 2 | Après | 50.8 | 63.5 |
| 3 | Après | 50.8 | 61.6 |
| 4 | Avant | 50.8 | 59.3 |
