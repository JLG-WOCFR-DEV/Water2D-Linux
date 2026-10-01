# Fond du bassin 2D — 30 septembre 2026

## Périmètre et cause reproduite

Image utilisateur : `/Users/legoussejerome/Desktop/Capture d’écran 2026-09-30 à 20.59.55.png`.
Rendu concerné : `src/wgsl.ts`, consommé par `Renderer` (`src/renderer.ts`). Les modifications locales antérieures d’allocation de `Renderer` sont préservées.

Le shader déduisait la normale et la courbure des différences de densité des splats, y compris leur extinction contre les parois solides. Une frontière eau-solide immobile obtenait ainsi la même normale inclinée qu’une frontière eau-air. Fresnel/ciel, réfraction avec dispersion RGB, caustiques et bloom répondaient alors à un bord qui n’était pas une surface libre. Cela reproduit les bandes cyan et la déformation du carrelage. Les amas blancs de whitewater sont un phénomène distinct, étudié dans le diagnostic commun ; cette sonde désactive l’écume et le whitewater, et ne démontre pas leur cause.

## Boucle rouge réelle

`src/diagnostics/basinContact2d.ts` dessine un champ de densité analytique fixe dans les textures du vrai `Renderer`. Aucun solveur, RNG, corps, whitewater ou avancement temporel. Le vrai `shadeProgram` produit le PNG. Une seconde sortie instrumente uniquement le résultat final pour lire les normales et la courbure effectivement utilisées par le shader. Pour les contrôles secs, elle force le calcul de ces grandeurs après le rejet du fond sec ; le PNG final garde le rejet d’origine.

Commande, via le serveur Portly sain `Water2D/dev` sur 4186 :

```sh
portly temp 'node docs/reviews/2026-09-30-water-audit/basin-probe.mjs red' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait tmp_66e48fba
```

Résultat avant correctif : code 1, `ok:false`, échecs `floor/left/corner`, aucune erreur GPU, adaptateur Apple `metal-3`, 5 secondes. Captures : `basin-red.json`, `basin-red.png`.

| Point | n.z avant | Laplacien avant | n.z après | Laplacien après |
|---|---:|---:|---:|---:|
| intérieur | 1 | 0 | 1 | 0 |
| fond | 0,6967285 | −0,0361328 | 1 | 0 |
| paroi gauche | 0,7154411 | −0,0429688 | 1 | 0 |
| coin | 0,6758024 | −0,0600586 | 1 | 0 |
| surface libre | 0,6967285 | −0,0361328 | 0,6967285 | −0,0361328 |

Le point fond passe de RGBA `[159,202,216,255]` à `[197,214,213,255]`. Surface libre : RGBA `[198,218,180,255]` identique ; intérieur `[185,214,213,255]` identique. Les bandes optiques et les raccords arrondis réfractés visibles dans le PNG rouge disparaissent du PNG vert.

## Correctif rendu

`tankOpticalUv2D` continue le champ optique depuis l’intérieur mouillé vers le support tronqué d’un splat contre un solide. Les différences premières, secondes et le bloom utilisent ce champ ; le terme central de courbure utilise aussi le champ optique pour éviter une fausse courbure due au mélange entre densités optique/brute.

La garde exige une densité intérieure supérieure à `iso+0,30` : une goutte isolée et une paroi sèche conservent leur frontière réelle. Le bord supérieur du bac reste ouvert ; le trou et une marge d’un support autour de celui-ci ne continuent pas le champ au fond. Les conversions emploient zoom/pan/centre et le rayon de splat réellement publié dans `Params`.

La densité brute, le masque de présence d’eau, la profondeur d’absorption, les buffers de particules, le solveur, la population et les coefficients physiques ne changent pas. Aucun clamp du carrelage réfracté n’est ajouté : après suppression de la fausse normale, la boucle passe avec ce seul correctif.

## Boucle verte réelle

```sh
portly temp 'node docs/reviews/2026-09-30-water-audit/basin-probe.mjs green' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait tmp_25aeb292
```

Code 0, `ok:true`, aucune erreur GPU, Apple `metal-3`, 3 secondes. Captures : `basin-green.json`, `basin-green.png`. Une tentative intermédiaire `tmp_7350d51a` a échoué par destruction du contexte lors d’un rechargement Vite, sans verdict shader. Le runner a été isolé de l’application et du client HMR ; la relance ci-dessus a réussi.

La version actuelle du runner ajoute les pixels immédiatement adjacents au solide et la matrice de régression réelle `matrix` : bac fermé, drain, bac désactivé, au-dessus du bord, goutte isolée avec/sans bac, zoom 0,75. Elle exige des normales plates uniquement sur les contacts solides mouillés, conserve celles des frontières ouvertes et compare exactement normale/courbure de la goutte avec/sans bac. Aucun test fondé uniquement sur une recherche de chaînes shader.

## Validation et limites

La première boucle rouge/verte et la matrice supplémentaire sont exécutées. Matrice : `tmp_71f7306a`, code 0, sept scènes, `dryIdentity:true`, aucune erreur GPU (voir `basin-matrix.json`). Les validations CPU/build sont séquencées par l’agent principal après les campagnes GPU. Le présent résultat est une exécution WebGPU sur Apple Metal et une vérification visuelle du bac synthétique. Il ne prouve ni l’ensemble des scènes dynamiques, ni les autres familles GPU, ni la capture utilisateur après correction, ni p95/OOM. Aucun commit, push ou déploiement.
