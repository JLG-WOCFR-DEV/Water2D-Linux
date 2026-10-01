# G29-2 — Surface et diagonales

29 septembre 2026. Dossier visuel pour Astra/Sol. Code applicatif en lecture seule. [Protocole](protocole.md). Aucun correctif, aucun commit.

Les captures du 25 septembre restent le symptôme attendu. Elles ne sont pas un oracle pixel à pixel : autre cadrage, autres lampes, autre fenêtre.

## Résultat

| Fiche | Statut | Observé |
| --- | --- | --- |
| B25-2 — eau calme, Hybride puis SSFR | **CONFIRMATION** | Même pause, même caméra, même viewport. SSFR déchiquette le contour, étend une frange cyan et laisse une pointe sous le bord avant. Le masque eau isole ce contour. |
| B25-2 — angle rasant et mouvement | **Autre état d’eau** | À t = 9,85 s la nappe est déjà fragmentée des deux côtés. Le masque SSFR est bien plus large et plus déchiqueté. Le mouvement qui suit garde un bord cyan irrégulier. |
| B25-2 — témoin rayon maximal 8 px | **Témoin** | Une seule variable, SSFR en pause. Le liseré et les lacunes restent. Aucune cause shader n’en est tirée. |
| B25-3 — diagonales du cadre | **CONFIRMATION** | Fluidité montre des escaliers marqués sur les longues diagonales. Détail les atténue, avec un autre budget d’image. 6 000 particules des deux côtés. |
| `setHeadless` | **NOT RUN** | Hors de ce dossier. |
| `scripts/water-realism-audit.mjs` | **NOT RUN** | Son chemin par défaut lance Vite et ne fait pas le passage produit en pause. |
| Oracle C2 | **NOT RUN** | Seuils inchangés. |
| Saturation GPU, OOM, p95 | **NOT RUN** | |

Aucun défaut d’interface retenu. G29-3 n’est pas ouvert. G29-4, G29-5 et G29-6 restent bloqués par leurs API. Les correctifs et l’A/B à budget égal restent Astra/Sol.

## Fiche B25-2

URL calme : `/?mode=3d&cameraangle=oblique&ambiance=nuit`. Select Qualité passé à Détail pendant la lecture, pause à t = 12,02 s, temps gelé au second relevé. Viewport 1280×720, DPR 1, bitmap 1280×720. Yaw 0,72, pitch −0,44, œil identique après la bascule (écarts 0). 6 000 particules, un canard, aucune lampe ajoutée. Transition `hybrid → ssfr`, même simulation, même buffer, compte conservé. Console vide.

| Vue | Fichier | Lecture |
| --- | --- | --- |
| Hybride, finale | [b25-2-calme-hybrid-final.png](captures/b25-2-calme-hybrid-final.png) | Nappe continue, bord net, canard posé. SHA-256 `266155ca3e801ed27f5b8733d692a7d81366a8ecded66f0e71b17189a2a383da` |
| SSFR, finale | [b25-2-calme-ssfr-final.png](captures/b25-2-calme-ssfr-final.png) | Même pose. Contour en marches, frange claire, pointe cyan sous le bord avant. SHA-256 `3c83cb7044f56eaf7e07f1a0f9f84ec9c57224871788954bba6604d7fee9fb06` |
| Hybride, masque eau | [b25-2-calme-hybrid-waterMask.png](captures/b25-2-calme-hybrid-waterMask.png) | Quadrilatère compact, trou du canard, montant avant en occlusion. |
| SSFR, masque eau | [b25-2-calme-ssfr-waterMask.png](captures/b25-2-calme-ssfr-waterMask.png) | Périmètre dentelé et pointe vers le bas. |
| SSFR, ménisque | [b25-2-calme-ssfr-foamMeniscus.png](captures/b25-2-calme-ssfr-foamMeniscus.png) | Liseré irrégulier et la même pointe. Pas une ligne de contact continue. |

La scène du 25 septembre (captures 05/06) avait des lampes, dont un spot, et un autre cadrage. Le symptôme apparaît ici sans ces lampes.

Angle rasant, URL `cameraangle=grazing`, même nuit et même Détail, pause à t = 9,85 s. La nappe est fragmentée en Hybride comme en SSFR : gouttes, trous, nappe contre la vitre. Le masque Hybride reste une bande trouée ; le masque SSFR couvre une masse dentelée beaucoup plus grande. Ce n’est pas la paire calme. Fichiers `b25-2-hybrid-*` et `b25-2-ssfr-*`.

Reprise SSFR, trois images à t = 10,28 s, 10,95 s et 11,55 s. La surface se reforme et le bord cyan reste irrégulier, avec des fragments. L’image `b25-2-ssfr-motion-2.png` contient l’infobulle native « Pause » : le pointeur était sur le bouton. Ce n’est pas un défaut d’interface.

Témoin de reconstruction, SSFR, pause, vue finale, scène rasante : `o_depthMaxRadiusPx` 16 → 8 → 16. Échelle de rayon restée à 1, lissage d’épaisseur resté à 1 passage, raccord paroi resté à 0,45. À 8 px le liseré et les lacunes sont toujours là. Image `b25-2-ssfr-radius8.png`.

## Fiche B25-3

URL : `/?mode=3d&cameraangle=oblique&ambiance=midi`. Hybride, pause à t = 1,05 s, temps encore gelé après le changement de preset. Le bitmap a suivi en pause (`resumedForResize` faux). Caméra immobile (écarts 0). Viewport 1280×720, DPR 1, adaptation automatique décochée. 6 000 particules des deux côtés. Aucune variable de reconstruction touchée : échelle 1, rayon max 16 px, épaisseur 1 passage.

| Témoin | Statut | Résolution interne | Bitmap | Flou | Courbure | TAA | DPR demandé | Champ enregistré |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Fluidité | Fluidité | `o_res` 50, `o_qual` 1 | 640×360 | `o_blur` 1 | `o_cf` 2 | 0,48 | plafond 1 | 640×360 |
| Détail | Détail | `o_res` 100, `o_qual` 1,5 | 1280×720 | `o_blur` 3 | `o_cf` 3 | 0,74 | plafond 1,5 | 640×360 |

La hauteur du bitmap Fluidité est 360. Le champ enregistré reste 640×360 quand l’affichage passe à 1280×720. Ces deux lignes sont les réglages effectifs lus via `__quality`. Elles changent ensemble avec le preset. Cette paire ne sépare pas l’antialiasing, le lissage et la résolution.

| Vue | Fichier | Lecture |
| --- | --- | --- |
| Fluidité | [b25-3-fluidite.png](captures/b25-3-fluidite.png) | Escaliers marqués sur les diagonales du cadre, sur les montants et sur la ligne d’eau. SHA-256 `0e7da08df73fca51f215f583d3480de24eb42dd03d78ffb3f25ce5dd436023d4` |
| Détail | [b25-3-detail.png](captures/b25-3-detail.png) | Les diagonales du cadre sont nettement plus lisses. La ligne d’eau l’est aussi, sans devenir un bord parfaitement continu. SHA-256 `418e03211bf0bb016d45af04d3db7341e1d1a81eae62dba006933b1537e5c17d` |

Des points clairs restent le long de la ligne d’eau dans les deux témoins. Ils sont visibles et non diagnostiqués.

## Bundle et navigateur

Le `dist` est celui de G29-1, construit le 29 septembre à 21:23. Empreintes revérifiées avant le preview, identiques. La suite CPU n’a pas été rejouée : `tmp_7809a7dc`, 937 tests / 129 fichiers, reste la validation de ce bundle. HEAD git `5592d99860740316452a19cdb8c7a524a9b10ad6` ne désigne pas le bundle à lui seul.

| Fichier | Octets | SHA-256 |
| --- | --- | --- |
| `dist/index.html` | 78 466 | `a864f8ce38bcf4becc202fccdbee8997bed654d7a277bc90bc4f1c273ac851e0` |
| `dist/assets/index-CBLDkeFm.js` | 69 219 | `c68f9bf350215705bbeb7da1b7c58ed5e364634ca0badf42762eec581146714e` |
| `dist/assets/main3d-bXqn-6ks.js` | 504 203 | `52208023e025bae033733b500b8a290bca0ceb7b14497c8eb2aca6828226b252` |
| `dist/assets/main-ColzcMIN.js` | 211 128 | `ae780e9fa26e124644babeac7f5bba83d852ce6a35d6a3dc68f796e270dc1a46` |
| `dist/assets/sceneLibraryBar-Dx6vvwrl.js` | 69 096 | `915d6354060334971d45b07267e45f9f16fbdaa4134b8864e36caa580e4fcf67` |

La page servie charge `index-CBLDkeFm.js`.

Preview Portly `tmp_29377a9e`, `http://127.0.0.1:4327`. Parcours `tmp_f534ef95`, exit 0, 25 s. Complément calme `tmp_7d75bf79`, exit 0, 18 s. Chromium Playwright 153.0.8010.12, headed, `--enable-unsafe-webgpu`, contexte vierge, une page à la fois. Adaptateur `__gpuAdapter.info` : vendor `apple`, architecture `metal-3`, device et description vides. Journaux machine : [resultats.json](resultats.json), [complement-calme.json](complement-calme.json).

Les calques d’interface sont masqués seulement pendant la capture du canvas, puis rétablis. Les pleines pages `*-page.png` gardent l’interface.

## Limites

Pas de placement de spot : la composition exacte des captures 05/06 n’est pas rejouée. Pas de cause shader proposée. Le témoin à 8 px n’est pas une correction. Détail et Fluidité ne sont pas un A/B à budget égal. L’oracle C2 n’a pas été exécuté. Aucune qualification OOM, p95 ou perte de device.
