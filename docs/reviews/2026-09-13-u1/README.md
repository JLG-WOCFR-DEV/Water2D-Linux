# U1 — clarifier les parcours

15 septembre 2026. Correctif livré localement. **Q1 rejoué** ([preuves](../2026-09-13-q1/README.md)). **Acceptation humaine 4/5 : OPEN.**

## Cause et correction

L’accueil illustrait le bassin recommandé sans dire ce qui distingue une coupe, une visite 3D et l’eau qui pousse les objets. Calme ouvrait un robinet (G11) : le premier plan n’était pas au repos. « Options graphiques » mélangeait image, volume et physique.

U1 ne refait pas le chrome G16–G21. Il clarifie les libellés et les groupes :

- Accueil : phrase de comparaison des trois expériences ; titres C1 conservés (`Bassin 3D`, `Eau 2D`, `Eau + objets`).
- Calme : `tapOn: false`, drain 0, HUD « robinet fermé ». Écoulement inchangé (passage + robinet).
- Panneau : titre **Réglages** ; carte image/qualité ; groupe **Son** (volume hors reset graphique) ; **Laboratoire** pour la physique. IDs persistés (`o_preset`, `o_audioVol`, `o_tapOn`, `scene2dCalm`, …) inchangés.
- Inspecteur : hint lié à la sélection ; s’ouvre sur un objet choisi. Scène/fichiers restent dans `sceneIo`. Outils, lecture, Eau/Particules/Splash/poussée restent au premier niveau.

## Preuves

CPU Portly `tmp_0570eca4` : build, lint, **70/70 tests ciblés** (boot, scènes 2D, HUD, panneau, son, persistance).

UI Apple / Chromium, serveur `Water2D/dev :4186`, viewport fixé 1280×720 puis 360×800 DPR 1. [ui.json](ui.json).

| Contrôle | Observation |
| --- | --- |
| Accueil, trois expériences | [home-1280](home-1280.png) : coupe / bac à visiter / eau qui pousse |
| Calme au repos | [calm-1280](calm-1280.png) : Calme enfoncé, HUD robinet fermé, `o_tapOn=false` |
| Réglages vs Son vs Laboratoire | Même capture : carte image, groupe Son, Simple/Laboratoire |
| Inspecteur sur sélection | [inspector-1280](inspector-1280.png) : Canard 1, densité/taille |
| Mobile 360 | [calm-360](calm-360.png) : barre **119 px**, cibles **44 px**, outils/lecture présents |
| Popup poussée 320×520 | 240×381, `overflow: auto`, tient dans le viewport |

Build rattaché :

```text
dist/assets/main-C30tVWWp.js
dist/assets/main3d-D0pDdEqM.js
dist/assets/index-CH3Ei801.js
dist/assets/sceneLibraryBar-HO6MQpMf.js
```

Empreintes : [source-sha256.txt](source-sha256.txt). Job CPU `tmp_0570eca4`.

## Limites

Pas de test humain 4/5 : l’acceptation ergonomique reste **ouverte**. Les objets du preset Calme font encore bouger la surface ; le jet est coupé. La capture 360 garde les deux feuilles ouvertes depuis 1280 ; l’exclusivité compacte s’applique aux bascules suivantes. Pas d’autre GPU, pas de tactile matériel. Pas de commit. C8 inchangé.

## Prochain lot

**Q1 livré** sur Apple. Restent C8, G14, bibliothèque/capture et le test 4/5.
