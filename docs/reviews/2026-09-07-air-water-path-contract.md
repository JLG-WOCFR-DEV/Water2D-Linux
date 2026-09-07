# R5a — contrat v1, trajet air → hit immergé

Critères écrits avant modification du shader, 7 septembre 2026.

Un seul trajet optique dans ce lot. Snell complet, TIR, caustiques, caméra
immergée, SSFR et surface agitée restent hors contrat.

## Trajet

Œil **dans l’air**. Hit **dans le volume d’eau** (fond, objet, robinet).
Le rayon peut entrer par la surface libre ou par une paroi. Le chord
immergé est `immersedPathLength3D` (R3) : nappe plane, AABB du bac, dessus
ouvert.

La radiance linéaire du hit, avant tonemapping, est

`waterRadianceLinear3D(radianceHit, chord, opticsScale)`.

Une seule intégration. Appliquer deux fois l’atténuation, ou une seconde
Beer en espace display avec d’autres coefficients, est un échec.

## Cas gelés

Même bac et nappe que R3 : `min (−220, 0, −220)`, `max (220, 300, 220)`,
`waterY = 150`. Radiance de hit `(1, 1, 1)` sauf mention contraire.

| Cas | Œil | Hit | Chord attendu |
| --- | --- | --- | ---: |
| Hors eau | `(0, 200, 400)` | `(0, 200, 300)` | 0 |
| Nappe → fond, vertical | `(0, 200, 0)` | `(0, 0, 0)` | 150 |
| Paroi → fond | `(400, 80, 0)` | `(0, 2, 0)` | > 200 |
| Même hit, deux entrées | nappe `(0, 200, 0)` et paroi `(400, 80, 0)` vers `(0, 80, 0)` | chacun a le chord R3 de son œil, pas celui de l’autre | — |

À chord nul, la radiance est l’identité. Le rouge s’atténue plus que le
bleu. Le fond et l’objet partagent les coefficients R3
`σ = (0,010 ; 0,0048 ; 0,0022)` et la diffusion
`(0,018 ; 0,085 ; 0,145)`.

## Shader heightfield

La prépasse scène (`fsBottom`, `fsBody`, `fsTap`) intègre déjà ce chord
puis applique le tonemapping. `fsWater`, vu de l’air, ne doit pas
ré-atténuer `sceneTex`. Distorsion d’UV et mix Fresnel restent permis.

SSFR n’est pas modifié dans ce lot.

## Preuve

Tests CPU du composeur et câblage WGSL. Capture GPU close/outside
heightfield + canard : diagnostic, pas encore qualification de tous les
angles. Si le protocole de mesure change, versionner ce fichier avant
d’élargir le trajet.
