# G29-2 — protocole

Dossier visuel pour Astra/Sol. Aucun correctif de shader, de physique, de stockage ou d’oracle C2.

## Bundle

Le `dist` servi est celui validé par G29-1 le 29 septembre 2026 (job CPU `tmp_7809a7dc`, 937 tests / 129 fichiers). Les empreintes sont revérifiées avant le preview. Cette mission ne relance pas la suite : aucun source applicatif n’a changé.

Preview Portly : `npm run preview -- --host 127.0.0.1 --port 4327 --strictPort`. Une seule page WebGPU à la fois. `scripts/water-realism-audit.mjs` n’est pas lancé : sans `--base` il démarre son propre Vite, et son chemin par défaut (selftest, preset historique `med`, pages séparées) n’est pas le passage produit Hybride → SSFR en pause.

## Commun

- Chromium Playwright headed, `--enable-unsafe-webgpu`, contexte vierge, viewport 1280×720, `deviceScaleFactor` 1.
- Scène produit par défaut : un canard, pas de lampe spot ajoutée, bac fermé. Les captures 05/06 du 25 septembre incluaient des lampes ; cette différence est consignée, pas compensée par un placement manuel.
- Pause avant chaque paire fixe. Caméra, viewport et DPR relus avant et après.
- Les calques d’interface sont masqués seulement le temps de la capture du canvas, puis rétablis. Une capture pleine page conserve l’interface.
- `setHeadless`, saturation GPU, oracle C2 et p95 : non exécutés.

## B25-2

`/?mode=3d&cameraangle=grazing&ambiance=nuit`. Le menu produit ouvre en Fluidité ; le select `#o_preset` passe à Détail pendant que l’eau tourne, puis pause. Ce n’est pas un nouveau défaut masqué par un preset plus flatteur : Détail est la qualité des captures 05/06.

Hybride, pause, puis `#o_renderer3d` → SSFR. Vues déjà présentes dans `#o_view` : finale, normales, profondeur filtrée, épaisseur, masque eau, ménisque de paroi, nappe de paroi. Puis une seule variable de reconstruction sur SSFR en pause : rayon maximal de lissage 16 → 8 → 16. Les deux autres réglages de reconstruction restent à leur valeur. Ensuite une courte reprise sur SSFR.

L’angle rasant à t ≈ 9,9 s montre une nappe encore fragmentée. Un complément, `complement-calme.mjs`, reprend la même qualité et la même nuit sur `cameraangle=oblique`, attend t ≥ 12 s, met en pause, puis bascule Hybride → SSFR. Vues gardées : finale, masque eau, et ménisque côté SSFR.

## B25-3

`/?mode=3d&cameraangle=oblique&ambiance=midi`, renderer hybride inchangé. Pause en Fluidité (réglage produit, pas le preset d’URL historique). Puis `#o_preset` → Détail sur la même page. Les deux images sont des témoins de budgets différents. Le nombre de particules doit rester celui du boot.
