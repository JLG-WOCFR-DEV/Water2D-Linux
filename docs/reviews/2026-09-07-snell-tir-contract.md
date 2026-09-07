# R5a — contrat v1, trajet eau → air (fenêtre de Snell / TIR)

Critères écrits avant modification du shader, 7 septembre 2026.

Un seul trajet : œil **dans l’eau**, hit de la **surface libre** vers l’air.
Caustiques, caméra qui franchit la nappe, SSFR et surface agitée restent
hors contrat. Le trajet 1 (air → hit immergé) n’est pas rouvert.

## Optique

IOR `1,33`. Angle critique eau→air : `arcsin(1 / IOR)` ≈ 48,75° depuis
la normale. Équivalent : `cos θ < sqrt(1 − 1/IOR²)` ⇒ réflexion interne
totale, Fresnel = 1.

Sous l’angle critique : transmission de Snell. La scène **en l’air**
(ciel, robinet, canard/balle émergés) est la même que la réflexion de
scène, **sans** seconde Beer sur le segment aérien. Le chord œil→surface
reste `immersedPathLength3D` et s’intègre une fois, avant tonemapping.

En TIR : le fond et les objets **dans l’eau** via la réflexion, avec
Beer sur le segment immergé du rebond, comme déjà pour le damier.

## Cas gelés

| Cas | `cos θ` (N·V) | Attendu |
| --- | ---: | --- |
| Regard vertical | 1 | pas de TIR |
| Rasance | 0 | TIR |
| Seuil IOR 1,33 | `sqrt(1 − 1/1,33²)` | frontière ; au-dessous = TIR |
| IOR 1 | tout `cos θ ≥ 0` | jamais de TIR |

## Shader heightfield

La transmission ne se limite plus au robinet (`sceneAssetSurface`).
Même requête de scène que la réflexion, départ décalé **vers l’air**,
`underwater = false` sur ce segment.

SSFR n’est pas modifié dans ce lot.

## Preuve

Oracle CPU du seuil TIR et câblage WGSL. Capture GPU `underwater`
heightfield + canard : diagnostic. Versionner ce fichier avant d’élargir.
