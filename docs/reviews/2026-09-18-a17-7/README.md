# A17-7 visuel — presets à état égal

18 septembre 2026. Sous-lot **visuel seulement**. Pas de p95, pas de changement de défaut, pas de solveur, pas de commit. Bundle A17-4/A17-6 `index-CH1oY_dB.js`.

## Cadre

Le bilan du 17 septembre voyait **Fluidité** avec un cadre en marches d’escalier. Comparer Fluidité / Équilibré / Détail à **même** caméra, éclairage midi, 6 000 particules, pause, auto-qualité **off**. Le sélecteur produit applique `VISUAL_QUALITY_3D` (lissage, CF, résolution, netteté, TAA), pas le compteur de particules.

Renderer de cette preuve : **hybrid** (défaut produit). Heightfield non rejoué.

## Mesures

| Preset | Sortie | Champ | blur / CF / TAA | Œil |
| --- | --- | --- | --- | --- |
| Fluidité | 640×360 | 640×360 | 1 / 2 / 0,48 | identique |
| Équilibré | 1280×720 | 640×360 | 2 / 3 / 0,68 | identique |
| Détail | 1280×720 | 640×360 | 3 / 3 / 0,74 | identique |

Particules 6 000 inchangées. Apple / metal-3, Chromium 153, 1280×720 DPR 1, `?mode=3d`.

## Grille

| Critère | Fluidité | Équilibré | Détail |
| --- | --- | --- | --- |
| Cadre du bac | **refusé** (aliasing net, surtout arêtes avant) | accepté pour cette vue | accepté, proche d’Équilibré |
| Silhouette du canard | lisible, plus douce | lisible | lisible |
| Contact eau / objet | canard posé ; mousse hybride présente | idem | idem |
| Transparence / nappe | nappe lisible, plus pixelisée | plus continue | écart faible vs Équilibré |

Nuit (Détail) : ciel sombre, canard et nappe lisibles, lune enfoncée ([04](captures/04-nuit.png)). **Accepté** comme observation L5, pas une nouvelle baseline.

Nage depuis l’orbite : mode `swim`, pad visible, **œil d’ensemble** ([05](captures/05-nage.png)) — contrat O3 (F hors de l’eau). Fenêtre de Snell **rejouée le 19 sept.** : [A17-7-snell](../2026-09-19-a17-7-snell/README.md).

## Décision

**Ne pas** promouvoir Équilibré ou Détail par défaut. Fluidité est le visuel de démarrage actuel (le HTML a `med` selected, le boot force `low`). L’écart Fluidité → Équilibré est surtout la résolution interne 0,5× vs 1× ; le coût n’est pas mesuré ici (p95 reporté). Détail n’apporte pas un saut de cadre comparable sur cette vue pausée.

Aucun changement de `o_pcount`, timestep, renderer par défaut ou solveur.

## Preuves

Preview `tmp_8d502a85` (arrêté). UI `tmp_43ea34f0`. [ui.json](ui.json).

[01-fluidite.png](captures/01-fluidite.png), [02-equilibre.png](captures/02-equilibre.png), [03-detail.png](captures/03-detail.png), [04-nuit.png](captures/04-nuit.png), [05-nage.png](captures/05-nage.png).

## Limites

Pas d’ultra, pas de 2D, pas de contact SSFR sous d’autres angles, pas d’agitation, pas de flottabilité multi-cadence. Pas de p95. Sessions A17-5 toujours OPEN.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| observation + décision de ne pas changer le défaut | n/a (pas de patch applicatif) | Chromium headed, Apple metal-3 | non | non |

## Suite

**Démarrage mesuré** ([A17-7-boot](../2026-09-18-a17-7-boot/README.md)) : ~0,25 s 2D / ~0,8 s 3D jusqu’à la première frame ; pas d’optimisation chunks. A17-7 numérique et p95 restent Codex ou conditionnels. Recrutement A17-5 toujours ouvert.
