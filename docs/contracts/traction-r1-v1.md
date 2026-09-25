# R1 — domaine fermé hors robinet v1

16 septembre 2026. Cause : `confineBox` laissait un puits de 20 u au plafond autour du robinet **même robinet fermé**. Traction PBF 3/4 remplit le bac (spanX 432, spanY 292) puis 1–4 particules passent par ce puits ; `final.outsideDomain` peut revenir à 0. Oracle : `curve.domainConserved`, pas l’échantillon final.

## Règle

Le plafond se ferme dès que ni le robinet ni le verseau n’émettent. `P.mode` bit 1 (`SIM3D_MODE_TAP_APERTURE`) : ouvert seulement si `tap.on` ou `pour`. XZ et le plancher restent clampés. Marge 4 u, lèvre 12 u, rayon 20 u inchangés **quand** l’ouverture est active.

Ne pas promouvoir IPBF, ne pas baisser le budget d’itérations, ne pas élargir le domaine, ne pas assouplir l’oracle.

## Preuves

Logiciel : `tests/confineBox3.test.ts`, packing `gpuParams`, source WGSL. GPU Apple : [revue du 16 septembre](../reviews/2026-09-16-r1-traction/README.md).
