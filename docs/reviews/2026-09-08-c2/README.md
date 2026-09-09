# C2 — contact et immersion, qualification locale

8 septembre 2026. Codex, modèle recommandé `gpt-6-astra`, effort `xhigh` pour ce lot. La grille de contact et les vues d'immersion sont acceptées dans le périmètre décrit ci-dessous. La qualification de débit et le checkpoint commun de passation restent C3/H1.

## Résultats observés

Production Chromium 151 headed, Apple/metal-3, 1280×720 DPR 1, PBF 6000 particules, seed `0x20260904`. Chauffe 60 + self-test 120 ticks ; canard et balle séparés ; vitesse initiale 0 ou vx=80 puis 30 ticks. Trois images consécutives par cas. Les **36 paires de poses** SSFR/hybride sont exactement identiques dans les entrées enregistrées ; le rendu est la variable comparée.

| Renderer / angle | Images | Rappel minimal | Précision minimale | Indéterminé |
| --- | ---: | ---: | ---: | ---: |
| SSFR proche | 12 | 98,30 % | 98,86 % | 0 |
| SSFR moyen | 12 | 97,84 % | 100 % | 0 |
| SSFR rasant | 12 | 99,97 % | 100 % | 0 |
| Hybride proche | 12 | 99,32 % | 99,61 % | 0 |
| Hybride moyen | 12 | 98,12 % | 100 % | 0 |
| Hybride rasant | 12 | 100 % | 100 % | 0 |

**24/24 cas, 72/72 images**, à 95 % de rappel et de précision, tube 1,5 pixel natif, seuil luminance 0,18, tout le canvas. Zéro erreur GPU/NaN dans les états contrôlés. Le replay hors GPU avec l'oracle final retrouve les **72 mêmes résultats, aucun score modifié**. Les 72 masques natifs sont conservés dans `masks/` ; le rapport compact garde résultats individuels, poses, santé et noms des bundles.

L'ancien détecteur de connexité reste publié : **15/72 images** n'ont pas une composante principale ≥95 %. La référence géométrique montre plusieurs arcs visibles séparés sur le canard concave. Le seuil historique n'a pas été baissé : il reste actif dans les runners sans `--screen-contact-oracle`. Sa limite est explicitée dans le [contrat](../../contracts/render-c2-v1.md).

## Correctifs et contre-épreuves

Le retrait expérimental du fallback de profondeur n'avait aucun effet : patch retiré. La correction retenue localise le franchissement dans l'espace écran par six bissections, au lieu d'interpoler une amplitude de profondeur à travers une discontinuité. Le rejet par plan tangent, non conservateur près des silhouettes, est supprimé ; les deux extrémités utilisent le premier hit du mesh visible.

L'hybride utilisait la profondeur des particules pour le matériau du corps tout en affichant la nappe calme. Le contact adopte maintenant la même sélection nappe/gouttes aériennes que l'image. Son oracle évalue directement la hauteur bilinéaire monde sur le mesh visible ; il ne copie pas les itérations du raycast GPU pour déterminer ce contact.

L'oracle a ses propres témoins : deux cercles disjoints de longueurs connues ; rejet de masques vide, plein, décalé, trop épais ; selle réellement indéterminée ; sphère/plan depuis profondeur float16 ; nappe plane avec profondeur SSFR volontairement différente puis absente. Le raffinement des silhouettes et des cellules ambiguës ne consulte jamais le masque candidat. La première grille d'essai avait deux cellules indéterminées, conservées dans l'archive ; leur version d'oracle n'est pas présentée comme verte.

## Lecture visuelle et choix de rendu

Les vues finales, profondeurs brutes/filtrées et sources de contact sont capturées sans avancer la simulation entre elles. La série air/eau avec les deux corps, canard lancé à vx=80, passe **4/4** : SSFR/hybride × extérieur/immersion. Les corps restent lisibles dans l'eau ; aucune double intégration d'absorption n'a été ajoutée. Les équations existantes Beer/Fresnel/Snell et leurs tests restent la référence ; quatre captures ne constituent pas une validation physique universelle de l'optique.

L'**hybride, déjà le défaut produit**, reste la référence visuelle du bassin calme : nappe continue, profondeur lisible, contact plus propre. SSFR pur reste utile dans le Laboratoire ; sa vue rasante présente encore une surface granuleuse et des marches visibles. Elle est qualifiée pour le contact géométrique, **pas comme référence de finition globale**. Heightfield reste le repli graphique simple, limité à une surface de type nappe ; sa preuve R4a close sur plan contrôlé est conservée, sans extension implicite à une surface arbitraire. Le débit du rendu de référence est décidé par C3.

La rotation de caméra, le resize et le switch en pause sont rejoués avec le smoke C3 : chaque action doit conserver les hashes physiques, produire une nouvelle image et laisser un historique cohérent. Les captures avant/après et après huit images de stabilisation figurent dans le rapport C3. Le mouvement contact de C2 couvre trois ticks consécutifs après la mise en vitesse ; il ne prouve pas l'absence de défaut sur toutes les trajectoires possibles.

## Périmètre de la preuve

SSFR : interface projetée entre mesh visible et champ de profondeur frontale fourni au renderer. Hybride : contact monde avec la nappe bilinéaire, repli profondeur pour les gouttes aériennes. Auto-occultation du corps prise en compte. L'exactitude physique de la surface fluide, les occultations externes par les parois et un oracle de contact immergé ne sont pas établis par cette grille. Les témoins d'immersion sont visuels et logiciels, distincts de l'oracle contact émergé.

## Reproduire

Passer les commandes via Portly, avec un preview de production existant. Sur cette machine, Node 22.23.2 et le Chromium Playwright 151 ont été utilisés pour le replay et les vues d'immersion ; la matrice initiale a utilisé Node 26.5.1. Aucun navigateur headless dans la preuve canonique.

```sh
node scripts/water-realism-audit.mjs --base http://127.0.0.1:5194 --output-dir benchmarks/2026-09-08-c2/contact-final --renderer ssfr --renderer hybrid --angle close --angle medium --angle grazing --waterline-matrix --sequence-frames 3 --screen-contact-oracle --companion-views --chromium "$CHROMIUM_BIN"
node scripts/water-realism-audit.mjs --base http://127.0.0.1:5194 --output-dir benchmarks/2026-09-08-c2/immersion-final --renderer ssfr --renderer hybrid --angle outside --angle underwater --objects both --object-speed 80 --motion-frames 30 --companion-views --chromium "$CHROMIUM_BIN"
node scripts/rescore-screen-contact.mjs benchmarks/2026-09-08-c2/contact-final "$PYTHON_WITH_PILLOW"
```

Preuves : `contact-final.json`, `immersion-final.json`, `rescore-v1.1.json`, `masks/`, captures finales et deux entrées complètes compressées. `manifest.json` épingle 278 artefacts de l'archive locale, dont le bundle réellement utilisé : `main3d-QRrBodOL.js`. Les essais rejetés et les 72 entrées complètes restent dans `benchmarks/2026-09-08-c2` ; seuls les témoins retenus sont copiés ici. Le manifeste H1 doit identifier séparément le bundle final après C3.
