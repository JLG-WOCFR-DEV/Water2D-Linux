# R4a — oracle du contact visible, 6 septembre 2026

**Oracle qualifié sur dix fixtures CPU : dix positifs acceptés, cinquante
contre-exemples rejetés. Les masques du rendu actuel restent hors contrat.**

Le [contrat v1](../../docs/reviews/2026-09-06-contact-contract.md) a été écrit
avant le patch et les captures : rappel et précision ≥95 %, tolérance de
1,5 pixel natif, luminance ≥0,18 et région égale à tout le canvas mono-corps.
Les seuils n’ont pas été ajustés au candidat. La [revue distincte](contract-review.md)
détaille indépendance, projection et limites numériques.

## Ce qui change

- La référence du canard vient des **22 556 triangles** du GLB visible épinglé,
  coupés par le plan d’eau. Le chargement vérifie taille et SHA-256. La balle
  utilise son cercle sphère/plan analytique. Aucun SDF de contact ou proxy de
  flottabilité ne définit le résultat attendu.
- L’occultation est calculée par rayons CPU ; des triangles externes peuvent
  être fournis en coordonnées monde. Les dimensions natives, les longueurs
  et les cas invalides sont vérifiés. Les petites courbes et les situations
  indéterminées ne passent pas silencieusement.
- Le comparateur compte les pixels allumés hors du tube attendu. Un masque
  blanc obtient encore 100 % de rappel, mais sa précision le fait échouer.
- `bench:contact-oracle` archive les témoins et leur verdict. Les positifs
  viennent d’une seconde méthode : première surface touchée par un rayon
  caméra, puis transition émergé/immergé recherchée par dichotomie. Cette
  méthode ne lit ni les segments ni les échantillons de l’oracle.
- `bench:water-realism --plane-contact-oracle` utilise cette référence,
  contrôle le SHA du GLB servi et vérifie que le diagnostic ne change ni le
  temps simulé ni le compte des particules. L’ancien reproducteur de revue
  fonctionne sur la nouvelle API ; ses résultats originaux restent archivés.

Aucun fichier applicatif `src/`, shader ou asset n’a été changé pendant R4a.
Les 17 fichiers de `dist/` sont identiques au package R13a, dont
`main3d-BS5T3qmJ.js`. Le [manifeste](manifest.json) contient les empreintes,
les fichiers suivis/non suivis et la comparaison des ressources servies.

## Preuves

| Vérification | Résultat |
| --- | --- |
| [Dix positifs](controls/REPORT.json), sphère puis GLB 3 orientations × 3 immersions | Rappel **97,60–100 %**, précision **100 %** |
| 5 attaques par fixture : vide, blanc, décalage X de 4 px, dilation disque 8 px, occulté seul | **50/50 rejetées** |
| Coupe de cube/triangles, arêtes communes, mur occultant, dimensions, seuils, contour minuscule | Tests numériques verts |
| [Suite complète](tests-final.log) | **567 tests / 72 fichiers**, 34,36 s, deux workers |
| [Build et TypeScript](build.log), [lint](lint.log) | Verts |
| [Canard GPU](gpu-duck/report.json), [balle GPU](gpu-ball/report.json) | Deux diagnostics achevés sans erreur GPU/page ; précision insuffisante |

Deux tests initiaux ont dépassé 5 s ; leurs logs sont conservés dans
[tests-first-attempt.log](tests-first-attempt.log). La boucle d’occultation
allouait des tableaux pour chaque rayon/triangle. Des produits scalaires
explicites ont supprimé ces allocations ; algorithme, seuils et délais
inchangés. Le passage ciblé puis la suite complète sont verts.

## Ce que le nouvel instrument révèle

Captures du bundle, Chromium **151.0.7922.173**, NVIDIA Pascal / GTX 1070,
1 280×720, DPR 1, heightfield, caméra `close`, 6 000 particules, seed fixe,
60 frames de chauffe + 120 frames de self-test. Le diagnostic aplatit
momentanément la nappe et restaure son buffer ; le temps physique reste à
3 s et le compte à 6 000. Ces observations ne sont pas un benchmark de FPS.

| Masque sur plan | Rappel | Précision | Pixels allumés / dans le tube | Ancien gate |
| --- | ---: | ---: | ---: | --- |
| Canard | 100 % | **11,41 %** | 4 750 / 542 | Accepté |
| Balle | 100 % | **31,74 %** | 1 194 / 379 | Accepté |

Les [overlays canard](gpu-duck/heightfield-close-duck-bodyContact-plane-frame000-overlay.png)
et [balle](gpu-ball/heightfield-close-ball-bodyContact-plane-frame000-overlay.png)
montrent une bande allumée beaucoup plus large que le tube du contrat.
Le positif CPU, l’overlay canard et la vue finale canard ont été inspectés.
Les PNG d’overlay sont de simples exports des SVG ; seuls les diagnostics
produit ont été capturés dans Chromium avec fenêtre réelle et WebGPU matériel.

Ces deux campagnes retournent intentionnellement **le code 1** pour signaler
le défaut mesuré. Elles ne deviennent pas vertes parce que les témoins de
l’oracle passent. La faible précision mesure ici l’étendue du masque par
rapport au contour défini ; elle ne mesure pas à elle seule la beauté de
l’eau ou la justesse de sa réfraction. Les corrections/qualifications du
masque et du rendu relèvent de R4b.

## Reproduire

```sh
npm test -- --maxWorkers=2
npm run lint
npm run build
npm run bench:contact-oracle -- /tmp/water-r4a/controls
npm run preview -- --host 127.0.0.1 --port 4200 --strictPort
```

Dans un autre terminal, séquentiellement :

```sh
npm run bench:water-realism -- --base http://127.0.0.1:4200 --renderer heightfield --angle close --objects duck --ssfr-view bodyContact --plane-contact-oracle --companion-views --output-dir /tmp/water-r4a/gpu-duck
npm run bench:water-realism -- --base http://127.0.0.1:4200 --renderer heightfield --angle close --objects ball --ssfr-view bodyContact --plane-contact-oracle --companion-views --output-dir /tmp/water-r4a/gpu-ball
```

## Limites et suite

Les neuf poses GLB sont des fixtures **CPU**, pas neuf captures du produit.
Les occluders externes sont testés avec un mur synthétique ; les maillages du
bassin et du robinet ne sont pas fournis aux deux captures. Celles-ci sont
étiquetées diagnostics, sans qualification globale de leurs occultations.
Vagues, caméra immergée, SSFR et réfraction restent hors de ce contrat.
L’acceptation repose sur un tube discret autour des échantillons ; voir
l’erratum de borne d’approximation dans la revue, sans changement des critères.

La clôture porte sur R4a. **Prochain ticket : R7a**, horloge commune PBF/guide,
puis R6a et R4b selon la roadmap. Sol/high est recommandé pour les contrats
numériques et la revue, Terra/medium pour l’intégration. Cette exécution est
restée dans la session courante, sans sous-agent ; tokens/coût non instrumentés.
Le workspace reste non commité, avec ses changements précédents préservés.
