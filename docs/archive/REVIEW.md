# Review code + UX/UI et roadmap par axe — 4 septembre 2026

> Revue historique. [ROADMAP.md](ROADMAP-2026-10-03.md) est l’unique plan actif ;
> la [critique du workspace](CODE-REVIEW-2026-09-05.md) contient les constats
> recontrôlés et [AI-WORKFLOW.md](../../AI-WORKFLOW.md) le choix modèle/effort.
> Les priorités et affirmations d’absence ci-dessous décrivent l’état ancien.

Ce document est la revue demandée (« lumières 2D décevantes, ergonomie floue,
3D de qualité moyenne ») et la feuille de route détaillée qui en découle. Il
complète [`ROADMAP.md`](ROADMAP-2026-10-03.md) (historique V1–V25, jalons V26–V34) et
[`VISUAL.md`](VISUAL.md) (audit visuel 3D) ; là où il les contredit, c'est
voulu et signalé (§0.3).

Méthode : lecture du code (TypeScript + WGSL), captures Playwright dans le
vrai Chromium 151 avec WebGPU sur GTX 1070 (`benchmarks/review-2026-09-04/`),
harnais long-run 3D (`?selftest&gpulongrun=…`), suite Vitest (410 tests),
et audits ciblés (SSFR, noyaux PBF 3D, physique/rendu 2D).

---

## 0. Résumé exécutif

### 0.1 Diagnostic en cinq phrases

1. **2D — lumière** : le modèle est un éclairage « plat » (soleil directionnel
   + ciel + lampes 1/r² à ombre binaire) plus un GI écran de 144 px de portée.
   Rien ne se réfracte, rien n'a de pénombre, les lampes ne rebondissent pas, la
   lumière ne forme pas de faisceau dans l'eau. Ce n'est pas un problème de
   réglage : c'est le modèle qui plafonne.
2. **2D — eau et physique** : l'eau était pâle et sans profondeur parce que
   l'absorption n'utilisait que l'épaisseur écran ; corrigé (absorption par
   profondeur sous la surface libre). Surtout, le solveur 2D **divisait Δp deux
   fois par r** (CPU et GPU) : la correction de densité était ~10× trop faible,
   la colonne d'eau se comprimait de 27 % au repos (+25 % de densité
   intérieure) et le fluide était « mou » ; corrigé (+1,5 % au repos, §5.1 bis). La
   boucle sautait aussi une image sur deux (test de cadence sans tolérance) :
   la physique tournait à ~0,67× du temps réel ; corrigé. L'échelle physique
   implicite (bassin de plusieurs mètres) reste le dernier facteur de lenteur
   (§4.1).
3. **3D — physique** : le fluide était collé par un seuil de sommeil fixe
   (16 px/s > g·dt) et amorti deux fois par sous-pas ; corrigé (§5.1). Le pas
   de relaxation `LAMBDA_EPS3 = 0,008` valait 4× Σ|∇C|² : chaque itération
   n'appliquait que 20 % du pas de Gauss-Newton ; ramené à 0,001, la
   surdensité intérieure au repos passe de +21 % à +9 % (§5.1). Le reste
   (≈ +8 %) vient de ρ₀ mesuré sur un réseau cubique (B1). Restent une échelle
   physique lente (même cause qu'en 2D), des parois « colle » et un s_corr /
   XSPH à recalibrer (§5.2).
4. **3D — rendu** : SSFR correct dans son principe mais posé dans un décor
   gris (IBL 8 bits, studio plâtre, cutaway) qui explique la moitié de
   l'impression « moyenne » ; l'immersion n'a pas de chemin de rendu dédié ;
   l'hybride bruitait (corrigé) ; les solides sont des empilements de sphères.
5. **Code / UX** : architecture saine (renderers modulaires, gates, bench),
   mais `main.ts`/`main3d.ts` (1 600 / 2 200 lignes) mélangent UI, boucle et
   persistance ; l'UI expose 14 réglages « Lumière » sans hiérarchie et
   persiste des états piégeux (« Seule source », caméra vol). Le geste
   principal — glisser dans l'eau pour l'agiter, promis par le HUD — **ne
   faisait rien** avec l'outil par défaut (« Sélectionner »), en 2D comme en
   3D ; corrigé (outil « Agiter » par défaut, clic sur un objet = sélection).

### 0.2 Ce qui a été corrigé pendant la review

| Zone | Correction | Preuve |
| --- | --- | --- |
| 2D GI | Texture GI échantillonnée à l'envers (V inversé) : l'assombrissement des rochers apparaissait en miroir vertical ; direction ciel du GI corrigée (y sim vers le bas). | `2d-avant-gi.png` → `2d-apres-gi.png` |
| 2D eau | Absorption Beer-Lambert par profondeur sous la surface (`surfDepth`, marche verticale dans le champ, ignore l'intérieur des rochers), nouveau réglage « Absorption en profondeur », couleur profonde retunée. | `2d-apres-defaut.png`, `2d-apres-lampes-solo.png` |
| 2D écume | Écume/whitewater désormais **éclairées** (`foamLit`) au lieu d'émettre du blanc : plus de bande blanche dans une scène lampe-solo. | `2d-apres-lampes-solo.png` |
| 2D anneaux | « Anneau de sel » autour des rochers au repos : sillage réduit à l'arrêt, ménisque aminci, caustique d'objet gatée par le réglage caustiques. | `2d-apres-gi.png` |
| 2D boucle | Plafond 30 fps matériel supprimé (60), rattrapage jusqu'à 2 pas physique/frame, auto-résolution relative au plafond (plus de spirale de sous-résolution). | `src/main.ts` |
| 2D/3D cadence | Test `acc ≥ 1/60` et `now − lastRun ≥ 1000/fps` sans tolérance : les horodatages rAF (16,6 / 16,7 ms) faisaient sauter une image sur deux → 40 fps affichés et physique 2D à ~0,67× du temps réel. Tolérance 8 % / 1,5 ms : 60 fps stables. | HUD 40 → 60 fps, `2d-apres-agiter.png` |
| 2D solveur | **Δp divisé deux fois par r** (`sim.ts`, `wgslComp.ts`) : ∇W_spiky contient déjà le 1/r. Mesure CPU au repos (3 200 p., 5 s) : densité intérieure +25 % → **+1,5 %**, colonne 253 → 313 px (spawn 345), vitesse résiduelle 106 → 9 px/s. Parité CPU/GPU conservée, 56 tests sim/wgsl verts. | `/tmp` script A/B, `2d-apres-defaut.png` (niveau d'eau plus haut) |
| 2D/3D cohésion | Noyau d'Akinci mal transcrit (`2v³ − 1` pour r ≤ h/2) : discontinu en r = h/2 et ≈ 13 au lieu de ≈ 0,9 pour les voisins directs (colle 14× trop forte en 2D). Forme exacte `2(h−r)³r³ − h⁶/64` normalisée, continue. | `sim.ts`, `wgslComp.ts`, `head.ts` |
| 3D solveur | `LAMBDA_EPS3` 0,008 → 0,001 (≈ ½ Σ|∇C|²) : surdensité intérieure post-projection 0,21 → 0,09 sur les 4 scènes long-run, toutes vertes (0 NaN, dérive 0, repos à 0). Balayage : 0,002 → 0,11 ; 0,0004 → 0,075 (rendement décroissant, reste = B1). | long-run V18 |
| 3D vorticité | η = ∇|ω| calculé comme produit composante à composante de deux vec3 ; remplacé par la différence des normes. L'amplitude reste inerte (pas de facteur volume, pas de dt) : calibrage en E-5. | `kernels.ts` |
| UX outil | Outil par défaut « Sélectionner » : glisser dans l'eau ne faisait rien (2D et 3D) alors que le HUD dit « Glissez pour agiter ». Défaut = « Agiter », un clic sur un objet le sélectionne et le saisit, pas d'agitation pendant une saisie. | `2d-apres-agiter.png` |
| UX lampes | Lampe fantôme : choisir l'outil lumière (ou le type Spot/Point) créait une source invisible en (W/2, 0,22 H) hors de la liste, qui survivait à la suppression de toutes les lampes et revenait au reboot (type persisté). `FX.spotMode` n'est plus piloté que par la liste. « Seule source » sans lampe n'éteint plus la scène. | `2d-apres-outil-lumiere.png` |
| 3D physique | Sommeil/amortissement/frottement exprimés en fonction de `dt` (`settleVelocity`), amortissement unique par sous-pas. Repos, dam-break, impact, rotation : 4/4 verts, 0 NaN, dérive de volume 0, énergie finale 0. | §5.1 |
| 3D hybride | Nappe échantillonnée en bilinéaire + normales par différences centrées au pas de grille : plus de grain « damier ». | `3d-avant-hybride.png` → `3d-apres-hybride.png` |
| 3D immersion | Couture verticale au centre de l'écran (hash des motes discontinu en x = 0) supprimée ; test « caméra immergée » basé sur le niveau d'eau estimé et non sur la boîte du bac ; pas de filtre borné en vol. | `3d-avant-immersion.png` → `3d-apres-immersion.png` |

### 0.3 Décisions qui changent par rapport à `ROADMAP.md`

- **La 2D n'est plus « stylisée, pas de refonte »**. La demande produit est
  explicite : lumières impressionnantes, GI/skybox, ombres réalistes. L'axe D
  (§4.2) devient un chantier P0 au même niveau que V31/V26 en 3D.
- **L'échelle physique** devient un jalon à part entière (2D et 3D) : c'est le
  levier de réalisme le moins cher et il n'était nulle part.
- **Les workflows GitHub Actions** (`.github/workflows/*.yml`, non versionnés)
  contredisent la règle « pas de GitHub Actions ». Recommandation : les
  supprimer et garder les scripts `npm run …` locaux comme seule CI (§1.4).

---

## 1. Revue du code

### 1.1 Ce qui est bien

- Séparation nette simulation / rendu / bootstrap ; renderers 3D derrière une
  interface (`fluidRenderer3d.ts`) avec switch sans reset.
- WGSL 3D découpé (`src/shaders/3d/{head,kernels,ssfrPass,shade}.ts`),
  uniform `Env3` typé, flags URL centralisés (`flags3d.ts`).
- Garde-fous GPU sérieux (`renderSafety.ts`, une frame en vol, resize différé,
  perte de device → pause), self-tests `window.__result`, bench déterministes,
  régression visuelle, long-run avec critères physiques.
- 410 tests Vitest, typage strict, ESLint/Prettier.

### 1.2 Dettes structurelles

| # | Constat | Coût | Correction |
| --- | --- | --- | --- |
| A1 | `main.ts` (1 592 l.) et `main3d.ts` (2 244 l.) mélangent boucle, UI, persistance, outils, gizmos, self-tests et bench. Une centaine de closures partagent un état mutable. | Toute modification UX touche un fichier géant ; impossible de tester la boucle sans DOM. | Extraire `loop2d.ts`/`loop3d.ts` (boucle + accumulateur), `tools2d.ts` (outils/gizmo), `selftest2d.ts`/`selftest3d.ts`, `bench3d.ts`. Cible : aucun fichier > 600 lignes. |
| A2 | `wgsl.ts` (1 283 l.) : un seul template string pour `shadeProgram`, structure `Fx` dupliquée dans `shadeProgram` et `giProgram`, `FX_SLOT`/`FX_SIZE` à maintenir à la main (le bug V-flip GI et le padding 144 o viennent de là). | Chaque nouveau réglage = 4 endroits à modifier. | Générer la struct WGSL depuis `FX_SLOT` (une source), découper en `src/shaders/2d/{common,field,shade,gi,foam}.ts` comme en 3D. |
| A3 | `tests/wgsl.test.ts` : 355 `toContain(...)` sur le texte des shaders. Ce sont des tests de présence de chaînes, pas de comportement ; ils cassent à chaque refactor sans détecter une régression physique. | Faux sentiment de couverture. | Remplacer progressivement par : (a) validation WGSL hors navigateur (`naga` via `wgsl_reflect`/`naga-cli` en dev-dependency, ou Tint via `dawn` node) ; (b) tests numériques des noyaux portés en TS (`poly6`, `spikyGrad`, `settleVelocity`) ; (c) golden tests GPU dans le runner Playwright existant. |
| A4 | Constantes physiques dispersées : `TUNE`/`TUNE3`, `CONSTS` WGSL, valeurs en dur (`0.96`, `2.5`, `0.85`) dans les kernels. | Réglage impossible à raisonner, pas d'unités. | Un module `physics3d.ts` documentant chaque constante avec son unité (px, px/s, s⁻¹) et une échelle (§4.1). |
| A5 | Persistance : `persist.ts` sauve scène, vue **et** réglages par mode, sans version ni migration. | Un réglage piégeux (« Seule source », caméra vol) survit au reload ; un changement de schéma casse silencieusement. | Versionner le blob (`{v:2,…}`), ne persister que scène + vue, remettre les réglages « dangereux » (solo, vol, cutaway) à zéro au démarrage. |
| A6 | `index.html` (452 l.) : panneau construit en HTML statique, `bindOpt` par id dans `main.ts`. | Ajout d'un réglage = HTML + id + bind + slot. | Table de réglages déclarative (`controls2d.ts`) → génération du DOM + binding + persistance + reset en un point. |
| A7 | Dépôt : la dernière commit date d'avant `src/shaders/`, `src/*3d.ts`, `benchmarks/` ; ~10 000 lignes non suivies. | Impossible de bissecter, `git stash` inutilisable (constaté pendant l'A/B). | Committer par lots thématiques (shaders, bench, docs), `.gitattributes` LFS ou hors-dépôt pour les PNG > 500 ko. |
| A8 | `.github/workflows/ci.yml` et `gpu-qualification.yml` : Actions payantes/interdites par la règle projet. | Coût, contradiction. | Supprimer ; documenter `npm run check` local (lint + tsc + vitest + smoke Playwright). |

### 1.3 Bugs et anomalies trouvés (hors ceux déjà corrigés)

| # | Fichier | Constat | Gravité |
| --- | --- | --- | --- |
| B1 | `src/shaders/3d/head.ts` `RHO0` | ρ₀ = somme poly6 sur un **réseau cubique** à S3 = 16, h = 28 (27 points). Un fluide PBF relaxé se range plus dense (proche hcp) ⇒ densité intérieure mesurée **+20 %** après projection (`densityPostProjectionInteriorMeanSigned` ≈ 0,21 au repos, baseline V18 : 0,165). | Physique : le fluide est comprimé par rapport à sa cible, la surface libre monte, les objets flottent « trop ». |
| B2 | `kernels.ts` `SCORR_K = 2`, `Δq = 0,25 h` | Macklin 2013 : k = 0,1, n = 4, Δq = 0,1–0,3 h. Le terme anti-clumping est 20× celui du papier : il fait office de tension de surface et interagit avec B1. | À qualifier en A/B (k ∈ {0,1 ; 0,5 ; 1 ; 2}). |
| B3 | `head.ts` `confineBox` | Parois par clamp de position + vitesse = Δx/dt ⇒ paroi parfaitement inélastique **et** collante (composante tangentielle amortie par `settleVelocity` au sol). Pas de particules fantômes ni de correction de densité près des murs ⇒ déficit de voisins ⇒ couche de surface surdense/adhérente. | Nappes de paroi (les « nappes verticales » 19 % de V26 sont en partie physiques). |
| B4 | `sim3d.ts` `boxMin/Max`, `TUNE3.grav = 1400` | 440 × 300 × 440 px, S3 = 16. Si le bac fait 3 m, une particule fait 11 cm ; si le bac fait 40 cm, g devrait valoir ≈ 10 800 px/s². Tout va 2,7× trop lentement pour un bac de table. | Réalisme (« gelée »). |
| B5 | `sim.ts` `TUNE.grav = 1500`, S = 11 | Même chose en 2D : un bac de 1 200 px ≈ 60 cm impliquerait g ≈ 20 000 px/s² ; la 2D tourne ~3,6× au ralenti. | Réalisme. |
| B6 | `wgsl.ts` `lightOccluded` | Ombre binaire segment/disque, rayon corps × 0,92 : pas de pénombre, l'eau n'occulte ni ne réfracte, une lampe dans l'eau éclaire l'air. | Qualité lumière 2D. |
| B7 | `wgsl.ts` `giProgram` | Portée 144 px, 12 directions × 12 pas max, bruit ré-ensemencé chaque frame (`P.time`) sans accumulation temporelle, les lampes n'émettent pas dans le GI, rochers/parois renvoient un gris fixe (pas d'albédo, pas de lumière directe reçue). | Le « GI » n'est qu'un AO teinté ciel. |
| B8 | `main.ts` auto-résolution | Seuils absolus 48/58 fps avec plafond 30 ⇒ descente continue à 40 % (corrigé, seuils relatifs au plafond). | Corrigé. |
| B9 | `render3d.ts` `_writeNrDir` | Pas de filtre calculé depuis la distance caméra→cible : en vol la cible est derrière la caméra ⇒ pas énormes ⇒ moiré. Borné maintenant (2 / 4 texels) ; la vraie correction est un pas par pixel depuis la profondeur locale. | Partiellement corrigé. |
| B10 | `shade.ts` immersion | Aucun chemin « caméra dans le fluide » : le SSFR ne rend que la face avant ; sous l'eau on voit le dos des ellipsoïdes, la nappe et le fond à travers un brouillard. | Rendu immersion inutilisable (voir §6.4). |
| B11 | `persist.ts` | Le mode vol (`flyEye`) est persisté : un utilisateur qui recharge se retrouve sous l'eau sans savoir pourquoi. (« Seule source » sans lampe n'éteint plus la scène — corrigé.) | UX. |
| B12 | `main3d.ts` `estimateWaterLevel3` | Niveau d'eau estimé depuis N × S3³ / aire du bac : faux dès qu'il y a un jet, une vidange ou des solides ; sert au test d'immersion. | À remplacer par une lecture GPU (max y des particules vivantes, réduction déjà disponible dans la télémétrie). |
| B13 | `wgsl.ts` `lightDir`, `fillAmt`, `tankCavity` | Le **soleil n'est jamais occulté** : rochers et corps ne projettent d'ombre que pour les lampes locales ; `tankCavity` n'a pas de borne haute, donc le verre n'occulte pas une lampe posée au-dessus de la cuve. | Qualité lumière 2D (préalable à D-2). |
| B14 | `wgsl.ts` `shadeProgram` | Occlusions et atténuations recalculées ~14× par pixel d'eau (`sceneBG` ×4 → `lightDir` → `lightAttOne` → `lightOccluded`, plus `fillAmt`, `sunShafts2`) ; boucles fixes sur `MAX_SOLID2` = 64 dans `objectCaustic2`/`wakeFoam2`. ≈ 6–8 kFLOP et ~450 lectures storage par pixel. | Perf : c'est le budget qui manquera pour l'axe D. Passer par une passe « lumière directe » (D-1/D-3). |
| B15 | `sim.ts`, `wgslComp.ts` | Parité CPU/GPU incomplète : le GPU ne projette que la cuve dans la boucle d'itérations et résout rochers/corps hors boucle (`kFinalize`) avec `vel *= 0.96` au contact ; le CPU projette tout à chaque itération. Rotationnel calculé après XSPH sur CPU, avant sur GPU. | Rochers « plus mous » sur GPU ; `?cpu` n'est plus un oracle exact. |
| B16 | `sim.ts` `K_POLY`, `K_SPKY`, `LAMBDA_EPS`, vorticité | Normalisations de noyau **3D** (315/64πh⁹, 45/πh⁶) en 2D : sans effet sur la contrainte (ρ₀ mesuré avec le même noyau) mais les constantes ne sont pas comparables à la littérature. `LAMBDA_EPS = 0,005` ≈ Σ|∇C|² : λ divisé par ~2. Vorticité `|ω|·ε·dt` négligeable : curseur sans effet. | Calibrage (E-5 étendu à la 2D). |
| B17 | `main.ts` souris | Vitesse souris = Δposition / `FRAME_DT` par évènement `pointermove` : dépend de la fréquence des évènements, pas du temps réel (souris 1 000 Hz → 16× trop fort). | Impulsion incohérente entre machines ; à mesurer en temps réel. |
| B18 | `persist.ts` vue 2D | Pan non borné persisté : une vue perdue survit au rechargement (seule issue : touche Z). | UX. |
| B19 | `kernels.ts` `kLambda` (PBF 3D) | λ non borné, aucune compensation de densité aux parois : une particule de paroi voit la moitié du support (ρ/ρ₀ = 0,84, λ = +15,8 ; en coin ≈ +40), Δp devient attractif → film mouillant qui grimpe. Le chemin IPBF fait le bon choix (`max(signedError, 0)`), pas le PBF. | Nappes de paroi (V26) ; contrainte unilatérale ou densité de paroi analytique (E-3). |
| B20 | `head.ts` `SCORR_K3 = 2`, `XSPH3 = 0,08` | s_corr 25× plus faible qu'en 2D (paires sous 8 px possibles → aspect laiteux) ; XSPH 5,4 % de mélange **par sous-pas** (11 %/frame, papier : 1 %) et dépendant du nombre de sous-pas. | À qualifier en A/B long-run (E-1). |
| B21 | `kernels.ts` émission, `sim3d.ts` poll | Colonne d'émission à `tapY` fixe ±3 px : ≈ 65 particules par cellule de 28 px > `MAX_CELL_CANDIDATES` = 64 → voisins tronqués, jet sur-comprimé puis explosé (spray laiteux sous le robinet). Poll asynchrone qui écrase `N` avec une valeur vieille de 1–3 frames pendant une émission. | Espacer les émissions d'au moins S le long du jet ; ne jamais réduire N depuis le poll. |
| B22 | `main.ts` `fx` init vs `index.html` | Valeurs initiales de `fx` (spec, sun, glitter, solidPts) différentes du HTML, masquées par `bindOpt` au boot. | Cosmétique ; à générer depuis une seule table (A6). |

### 1.4 Outillage recommandé (sans CI payante)

- `npm run check` = `eslint` + `tsc --noEmit` + `vitest run` + smoke Playwright
  3 modes (déjà scripté) ; un hook `pre-push` local via `simple-git-hooks`.
- Validation WGSL hors navigateur : `naga` (wasm) en dev-dependency ; un test
  qui compile **chaque** programme exporté. Aujourd'hui une faute WGSL n'est
  détectée qu'au lancement.
- Un script `npm run shots` (le `shoot.mjs` de cette review, à versionner dans
  `scripts/`) : scènes nommées → PNG dans `benchmarks/<date>/`, avec `clean`
  (localStorage vidé) et actions clavier/souris. C'est ce qui a permis de voir
  le V-flip GI et la couture d'immersion.

---

## 2. Revue UX / UI

### 2.1 Constats

| # | Constat | Effet |
| --- | --- | --- |
| U1 | Le groupe « Lumière » aligne 14 réglages sans hiérarchie : modèle GI, qualité GI, spéculaire, disque solaire, paillettes (ce sont des réglages **de surface**), soleil, ciel ×3, lampes, azimut/élévation, type, solo, cône. | Personne ne comprend ce qui pilote quoi ; « décevant » vient aussi de là. |
| U2 | Deux chemins pour créer une lampe : outil ampoule de la barre **et** touche L **et** le select « Type : Point (L : placer) ». Le select mélange la source globale (directionnelle) et le type de la prochaine lampe. | Ambiguïté source globale / lampes. |
| U3 | Aucune représentation de la direction du soleil (pas de gizmo, pas de disque visible dans le ciel), l'azimut est un slider 0–360. | On règle à l'aveugle. |
| U4 | « Seule source » coupe soleil + ciel ; persisté ⇒ scène noire au prochain lancement (désormais ignoré tant qu'aucune lampe n'existe). Caméra « vol » en 3D toujours persistée. | Piège. |
| U11 | Outil par défaut « Sélectionner » alors que le HUD dit « Glissez pour agiter » : le geste principal ne faisait rien en 2D ni en 3D (corrigé : défaut « Agiter », clic objet = sélection). Le select « Type » créait une lampe fantôme (corrigé). | Première impression : « ça ne marche pas ». |
| U5 | Pas d'onboarding : le HUD liste des raccourcis (L, O, H, C, Z, D, B, Suppr, Espace) sans les montrer ; les outils de la barre n'ont pas d'infobulle avec la touche. | Découvrabilité faible. |
| U6 | Le mode 2D n'a ni preset d'ambiance (« aquarium nuit », « piscine midi », « grotte ») ni bouton « scène de démo » : l'utilisateur part d'un bloc cyan sur du carrelage. | Première impression plate. |
| U7 | Le launcher présente trois cartes techniques (« Ellipsoïdes SSFR, vol, cutaway ») ; les libellés décrivent l'implémentation, pas l'expérience. | Marketing interne. |
| U8 | Panneau 3D : « Rendu 3D — SSFR », « Champ / sprites », « Curvature flow », « Netteté » : vocabulaire de renderer exposé à l'utilisateur. | Même cause qu'U1. |
| U9 | Inspecteur d'objet : bon (taille, couleur, direction, ouverture, supprimer) ; mais le gizmo de lampe ne montre pas le cône projeté ni l'ombre attendue. | Réglage à l'aveugle. |
| U10 | Barre d'outils sans état persistant clair : l'outil « rocher » reste actif après un placement ; touche O bascule. Le HUD change de texte mais la barre ne le reflète pas toujours. | Erreurs de manipulation. |

### 2.2 Roadmap UX (axe B)

| ID | Chantier | Détail | Effort | Critère de sortie |
| --- | --- | --- | ---: | --- |
| B-1 | **Panneau « Éclairage » en trois cartes** | *Ciel & soleil* (preset heure : aube/midi/soir/nuit → pilote skyDay/warmth/az/el/int ; un cadran azimut+élévation dessiné, pas deux sliders), *Lampes* (liste, + ajouter, couleur, intensité, cône ; aim au gizmo), *Rendu de surface* (spéculaire, paillettes, disque solaire, GI on/off + qualité). « Seule source » devient un bouton « Nuit : couper le ciel » **non persisté**. | 2 j-i | Un nouvel utilisateur place une lampe et règle le soleil sans lire le README (test à 3 personnes). |
| B-2 | **Gizmo lumière complet** | Lampe : cône projeté en overlay (2 segments + arc), poignée d'ouverture, poignée de direction ; soleil : flèche dans le ciel et ombre indicative d'un rocher. Overlay dessiné dans une passe 2D dédiée (pas dans le shade). | 2 j-i | Le cône visible correspond à ±2° au cône éclairé. |
| B-3 | **Presets de scène 2D** | 4 scènes : *Aquarium nuit* (2 lampes colorées, ciel éteint, GI), *Piscine midi* (soleil haut, caustiques), *Grotte* (lampe unique, brouillard), *Robinet* (jet, écume). Bouton dans le launcher et dans le panneau. | 1 j-i | Chaque preset charge en < 1 s avec objets, lumières et réglages. |
| B-4 | **Persistance saine** | Blob versionné ; scène + vue persistées ; réglages « dangereux » (solo, vol, cutaway, renderer) remis par défaut ; bouton « Réinitialiser tout » visible. | 0,5 j-i | Reload après solo/vol ⇒ scène visible. |
| B-5 | **Infobulles + raccourcis** | Chaque outil : icône + nom + touche ; panneau `?` listant les raccourcis ; HUD contextuel en une ligne max. | 0,5 j-i | 0 raccourci non documenté dans l'UI. |
| B-6 | **Vocabulaire produit** | Renommer les groupes 3D : « Qualité de l'eau » (netteté, lissage, LOD), « Décor » (bac fermé/cutaway, sol, ciel), « Caméra » (orbite/vol, FOV, vitesse). Les termes SSFR/curvature flow passent dans un mode « Avancé ». | 0,5 j-i | Aucun terme d'implémentation en dehors d'« Avancé ». |
| B-7 | **Launcher** | Cartes orientées expérience : « Bac 2D — jouer avec la lumière », « Piscine 3D », « Objets flottants 3D » ; vignette animée (WebM 3 s) par mode. | 1 j-i | — |
| B-8 | **Feedback d'état** | Barre d'outils reflète l'outil actif (ARIA pressed déjà là) + curseur dédié ; badge « pause », « GPU logiciel », « résolution 60 % ». | 0,5 j-i | — |

---

## 3. Axe C — 2D : rendu de l'eau

### 3.1 État après review

Surface : champ densité splatté → bilatéral → iso ; normales par gradient ;
Fresnel-Schlick ; réflexion ciel ; spéculaire ; écume/whitewater ; caustiques
projetées et d'objet ; absorption par épaisseur **et** désormais par
profondeur sous la surface (`surfDepth`). Le rendu reste sans réfraction du
fond, sans réflexion des objets, et l'eau est « épaisse » (iso 1,05, rayon
sprite 27 px pour S = 11) — les gouttes isolées deviennent des blobs.

### 3.2 Roadmap eau 2D (axe C)

| ID | Chantier | Approche | Fichiers | Effort | Critère |
| --- | --- | --- | --- | ---: | --- |
| C-1 | **Réfraction du fond** | Le fond (carrelage/rochers/parois) est déjà rendu en fonction analytique (`BG`, `sceneHit`). Échantillonner le fond à `p + n.xy · k · h` (décalage par normale × profondeur locale, IOR 1,33) au lieu de `p`. Coût nul. | `wgsl.ts` shade | 0,5 j-i | Le carrelage ondule visiblement sous les vagues ; pas de fuite hors bac (clamp au domaine). |
| C-2 | **Réflexion écran (SSR 2D)** | Pour un pixel de surface, marcher `reflect(-V, n)` dans l'image de la frame précédente (offTex) : objets, lampes et canards se reflètent sur l'eau. 16 pas, repli ciel. | shade + `renderer.ts` (feedback) | 1 j-i | Un canard se reflète ; coût < 0,4 ms à 1 280×720. |
| C-3 | **Échelle et gouttes** | Baisser le rayon sprite (27 → 20 px) et l'iso pour que les gouttes se séparent ; ajouter un « splash » sprite (particules de vitesse > seuil rendues en points nets) déjà partiellement présent via whitewater. Couplé à l'échelle physique (§4.1). | `main.ts` presets, `wgsl.ts` particles | 1 j-i | Dam break : gouttes distinctes, pas de blob. |
| C-4 | **Écume physique** | Aujourd'hui `foam` dérive du bruit + vitesse locale. Piloter par l'énergie : divergence négative (impact) et courbure de crête, advectée et amortie (0,4 s⁻¹). Réutiliser le whitewater 2D existant comme source. | `wgsl.ts` ww | 1 j-i | Écume seulement aux impacts et crêtes ; disparaît à l'arrêt. |
| C-5 | **Bulles** | Particules d'air émises aux impacts (ww.b déjà), montée avec traînée, éclatement en surface ; rendu comme petits cercles réfractants. | ww | 1 j-i | — |
| C-6 | **Ménisque et mouillage** | Ménisque de 2–4 px sur rochers/parois avec hauteur dépendant de la vitesse locale ; trace de mouillage qui sèche (déjà `wet`), à assombrir plutôt qu'éclaircir. | shade | 0,5 j-i | Plus d'anneau clair au repos. |
| C-7 | **Anticrénelage de silhouette** | L'iso est lue en pleine résolution mais le champ est à `resScale` : ajouter un `fwidth` sur la densité pour une transition 1 px et un dithering ordonné du bruit. | shade | 0,5 j-i | Silhouette lisse à 60 % de résolution. |

---

## 4. Axe D — 2D : lumière, GI, ombres (priorité produit n° 1)

### 4.1 Échelle physique d'abord

Le « sirop » vient de g. Avec S = 11 px et un bac ≈ 1 200 px, l'eau se
comporte comme dans un bassin de 6 m si on lit g = 1 500 px/s² comme 9,81 m/s².
Deux options :

1. **Froude** : multiplier g par k² et les vitesses par k (k ≈ 2–3) ; les
   constantes en s⁻¹ (sommeil, amortissement — désormais exprimées ainsi en
   3D, à faire en 2D) restent valides ; CFL impose k sous-pas de plus ou un dt
   plus petit. À 3 200 particules et 3,3 ms GPU/frame, 3–4 sous-pas tiennent
   dans 16 ms.
2. **Time-scale** : garder g et exécuter 2–3 pas physique par frame (déjà
   possible : `MAX_STEPS_PER_FRAME`). Visuellement équivalent, coûte le même
   nombre de pas, mais change le ressenti d'interaction (la souris « pousse »
   plus fort).

Recommandation : option 1 avec un réglage « Taille du bac » (30 cm / 1 m /
3 m) qui fixe g et les sous-pas ; défaut 1 m.

### 4.2 Modèle d'éclairage cible

Architecture en quatre passes, toutes en demi-résolution sauf la dernière :

1. **Champ de distance de scène** (`sdfTex`, R16F) : union des disques rochers,
   corps, parois du bac et **iso de l'eau** (signé : > 0 air, < 0 eau).
   Recalculé chaque frame par un shader plein écran (analytique pour les
   disques, lecture du champ densité pour l'eau). Tout le reste en dépend.
2. **Lumière directe avec pénombre** : pour chaque lampe (≤ 8) et le soleil,
   marche de sphère dans `sdfTex` du pixel vers la source ; pénombre par le
   rayon de la lampe (`k·d/t` classique IQ), **réfraction à l'interface** :
   quand la marche traverse l'iso de l'eau, dévier le rayon par Snell (IOR
   1,33) — c'est ce qui donne les faisceaux courbés et les caustiques
   réelles. Absorption Beer-Lambert sur la longueur parcourue dans l'eau.
   Sortie : `directTex` RGB16F (radiance incidente).
3. **GI par cascades de radiance** (Radiance Cascades, Sannikov 2023) : 4
   cascades, sondes 2D espacées ×2 par niveau, 4→16→64→256 directions, marche
   dans `sdfTex` avec `directTex` + émission des lampes comme radiance des
   surfaces et de **l'eau** (diffusion). Remplace le GI 144 px bruité par un
   GI plein écran sans bruit et sans accumulation temporelle. Coût mesuré dans
   les implémentations web : 1–2 ms à 1 080p.
4. **Composition** dans `shadeProgram` : `underC · (direct + gi)` avec
   diffusion volumique dans l'eau (le faisceau réfracté éclaire le volume :
   intégrer `directTex` le long de la profondeur sous surface déjà calculée
   par `surfDepth`), spéculaire par lampe (position réelle, pas `lightDir`
   moyen), réflexion SSR (C-2), sky dôme HDR (§4.3).

### 4.3 Skybox 2D

Un ciel procédural HDR (Preetham/Hosek simplifié 2D) piloté par l'heure :
dégradé zénith→horizon, disque solaire, halo, étoiles la nuit, réflexion
dans l'eau et dans le GI (les cascades voient le ciel comme radiance de
bordure). Un mode « intérieur » (aquarium) : plafond sombre, lampes seules.

### 4.4 Roadmap lumière 2D (axe D)

| ID | Chantier | Détail technique | Fichiers | Effort | Critère de sortie |
| --- | --- | --- | --- | ---: | --- |
| D-1 | **SDF de scène** | Passe `sdfProgram` demi-résolution : `min(disques, parois, iso eau signé)`. Exposer `sdfTex` aux passes suivantes. Vue debug. | `wgsl.ts`, `renderer.ts` | 1 j-i | Vue debug : distance correcte à ±1 px sur rochers, murs, surface. |
| D-2 | **Ombres douces** | Remplacer `lightOccluded` par une marche dans `sdfTex` avec pénombre (rayon de lampe réglable 2–20 px, soleil angulaire 0,5°–5°). Soleil : direction 2D issue de az/el (déjà), 24 pas max — aujourd'hui le soleil n'est **jamais** occulté (B13) et le verre de la cuve n'occulte pas une lampe posée au-dessus (`tankCavity` sans plafond). La passe `directProgram` calcule l'éclairage direct **une fois** par pixel : elle remplace les ~14 recalculs d'occlusion de `shadeProgram` (B14) et libère le budget. | shade → `directProgram` | 1,5 j-i | Pénombre continue ; un rocher projette une ombre douce du soleil sur le fond et **dans** l'eau ; coût `shade` ÷ 2. |
| D-3 | **Réfraction des faisceaux** | Dans la marche D-2, à la traversée de l'iso : normale = gradient du champ, Snell, poursuite dans l'eau avec Beer-Lambert. Les lampes au-dessus de l'eau forment un cône courbé, les lampes immergées un faisceau qui sort réfracté. | `directProgram` | 1,5 j-i | Faisceau visiblement dévié à l'interface (angle mesuré ±3° de Snell) ; extinction en profondeur. |
| D-4 | **Caustiques réelles** | Deux voies : (a) gratuite — la convergence des rayons réfractés de D-3 concentre `directTex` naturellement ; (b) précise — passe de photon splatting : 64 k rayons depuis chaque source, réfractés à la surface, accumulés additivement sur le fond (`causticTex`). Remplace `objectCaustic2`/caustiques décoratives. | nouvelle passe | 2 j-i | Caustiques corrélées aux vagues (mesure : corrélation temporelle avec la courbure de surface > 0,6). |
| D-5 | **Radiance Cascades** | 4 cascades (sondes 2 px → 16 px), rayons dans `sdfTex`, radiance des hits = `directTex` × albédo (rochers 0,25 gris, carrelage 0,7, eau : diffusion teintée) + émission lampes ; fusion bilinéaire entre cascades ; ciel comme condition de bord. Remplace `giProgram`. Qualité basse/moyenne/haute = nombre de cascades. | `giProgram` → `rcProgram` | 4 j-i | Pas de grain visible à qualité moyenne ; lumière d'une lampe rouge visible sur le mur d'en face ; coût ≤ 2 ms à 1 280×720 sur GTX 1070. |
| D-6 | **Diffusion volumique dans l'eau** | Intégrer `directTex` sur la colonne d'eau (déjà `surfDepth`) avec albédo de diffusion (0,32, 0,70, 0,86) ; « god rays » = variation latérale des faisceaux. | shade | 1 j-i | Le faisceau d'une lampe est visible **dans** l'eau, s'atténue avec la profondeur. |
| D-7 | **Spéculaire par lampe** | Boucle sur les lampes (position réelle) au lieu de `lightDir` moyen ; Blinn-Phong → GGX avec rugosité 0,05–0,2 selon écume ; reflet du disque solaire. | shade | 0,5 j-i | Chaque lampe a son reflet ; plus de « cône blanc » saturé. |
| D-8 | **Ciel HDR 2D** | `SKY()` → modèle zénith/horizon avec soleil (position az/el), halo, turbidité, heure ; nuit avec étoiles ; exposition ACES déjà présente. Réutilisé par D-5 comme bord. | shade/gi | 1 j-i | Le disque solaire se reflète dans l'eau à la bonne position ; aube et nuit distinctes. |
| D-9 | **Lampes immergées et colorées** | Placer une lampe sous l'eau : émission dans le volume (D-6), sortie réfractée (D-3), halo Mie. Couleur RGB déjà là. | inspecteur + `directProgram` | 0,5 j-i | Une lampe sous l'eau éclaire le fond et forme un cône vers le haut. |
| D-10 | **Ombres de l'eau sur le fond** | Le fond sous une vague reçoit moins/plus de lumière (D-3/D-4) ; les gouttes en vol projettent une ombre douce (D-2 sur l'iso). | — | inclus | — |
| D-11 | **Qualité/perf** | Toutes les passes lumière en demi-résolution avec upsampling guidé par `sdfTex` ; budget total lumière ≤ 4 ms sur GTX 1070 à 1 280×720 ; profil `?prof` par passe. | `renderer.ts` | 1 j-i | Budget tenu ; auto-résolution ne descend pas sous 80 % en scène « Aquarium nuit ». |

Effort axe D : **≈ 15 j-i**. Ordre : D-1 → D-2 → D-3 → D-6 → D-5 → D-8 → D-4 →
D-7/D-9/D-11. Après D-3 + D-6 (4 j-i), la scène lampe-solo a déjà des
faisceaux courbés dans l'eau et des ombres douces : c'est le premier lot
visible.

---

## 5. Axe E — 3D PBF : physique

### 5.1 Fait : sommeil et amortissement en fonction de dt

Avant : `if (speed < 16.0) vel = 0 ; else vel *= mix(0.93, 0.997, …)` dans
`kFinalize`, `kIpbfFinalizeDamped` **et** `kVCCApply` (double amortissement),
frottement sol `×0.82` par sous-pas. À 2 sous-pas, g·dt = 11,7 px/s < 16 : une
goutte au repos ne pouvait pas tomber sous la seule gravité ; le fluide
perdait 49 %/s de vitesse en vol libre.

Après (`head.ts` `settleVelocity`) : seuil `max(0,35·g·dt, 0,5)`,
amortissement `exp(−k·dt)` avec k ∈ [1,6 ; 0,12] s⁻¹ (fort sur le bruit
lent, quasi nul en vol), frottement sol `exp(−3·dt)`, un seul appel par
sous-pas. Résultats (1 500 pas à 1/120 s, 6 000 particules, GTX 1070) :

| Scène | Baseline (ancien) | Nouveau |
| --- | --- | --- |
| Repos — énergie cinétique par échantillon | 30,8 M pic, 0 dès l'échantillon 7 mais **rebonds sporadiques** (654, 404, 357) | 50,4 M pic, 0 dès l'échantillon 10, **strictement 0 ensuite** |
| Dam break — décroissance | 300 M → 0 en 9 échantillons (≈ 675 pas) | 302 M → 0 en 13 échantillons (≈ 975 pas) : le fluide balance ~30 % plus longtemps |
| Impact, rotation | — | 4/4 verts, 0 NaN, 0 particule hors domaine, dérive de volume 0 |
| Surdensité intérieure signée | +0,204 | +0,211 (inchangée : B1 est indépendant) |

**Relaxation CFM (`LAMBDA_EPS3`)** : 0,008 valait 4× Σ|∇C|² (≈ 2·10⁻³ px⁻²
pour une particule intérieure) : le pas Jacobi n'appliquait que
`s2/(s2+ε)` ≈ 20 % du pas de Gauss-Newton, d'où un fluide compressible malgré
3 itérations et le heavy-ball. Balayage sur les 4 scènes long-run (1 500 pas) :

| `LAMBDA_EPS3` | Surdensité intérieure (repos / dam / impact / rotation) | État |
| --- | --- | --- |
| 0,008 (avant) | 0,211 / 0,212 / 0,211 / 0,210 | 4/4 verts |
| 0,002 | 0,114 / 0,123 / 0,113 / 0,112 | 4/4 verts |
| **0,001 (retenu)** | 0,090 / 0,103 / 0,090 / 0,090 | 4/4 verts, repos à 0, dérive 0 |
| 0,0004 | 0,075 / 0,089 / 0,076 / 0,075 | 3/3 verts (4ᵉ scène : OOM GPU externe) |

Le reste (≈ +8 %) est le biais de ρ₀ (réseau cubique, B1) : E-1 le traite.

### 5.1 bis — Fait (2D) : Δp divisé deux fois par r

`sim.ts` et `wgslComp.ts` calculaient `c = −(λᵢ+λⱼ+s_corr)/ρ₀ · g / r` avec
`g = K_SPKY (h−r)²/r` déjà normalisé : Δp était divisé par r (5–26 px) alors que
le gradient de λ ne l'était pas. Mesure CPU (3 200 particules, dt = 1/120,
600 pas), particules à > h des parois et de la surface :

| | Avant | Après |
| --- | --- | --- |
| Densité intérieure signée (moyenne / p95) | +0,25 / +0,39 | **+0,014 / +0,036** |
| Hauteur de colonne (spawn 345 px) | 253 px (−27 %) | 310 px |
| Vitesse max après 5 s au repos | 106 px/s | 9 px/s |
| Plus proche voisin p1 / p50 (en S) | — | 0,745 / 1,03 (pas d'agrégats, `SCORR_K = 50` conservé) |

Dans l'application le niveau d'eau monte d'environ 60 px et la surface au repos
est plane ; le ressenti « mou » disparaît. Les constantes 2D restantes
(`LAMBDA_EPS = 0,005`, `SCORR_K = 50`, cohésion 45) ont été réglées autour du
bug : elles restent à re-qualifier (B16), mais aucune régression n'apparaît
dans les self-tests ni les captures (`2d-apres-*.png`).

### 5.2 Roadmap physique 3D (axe E)

| ID | Chantier | Détail | Fichiers | Effort | Critère de sortie |
| --- | --- | --- | --- | ---: | --- |
| E-1 | **Calibrer ρ₀, s_corr et XSPH** | Calculer ρ₀ sur un réseau **hcp** à S3 (ou mesurer la densité d'un bloc relaxé sans gravité et l'adopter) : c'est le ≈ +8 % restant après `LAMBDA_EPS3 = 0,001`. A/B `SCORR_K3` ∈ {2 ; 10 ; 20 ; 50} avec Δq = 0,2 h (B20 : aujourd'hui incapable d'empêcher deux particules sous 8 px) ; XSPH 0,08/sous-pas → c·dt·60 avec c ≈ 0,01–0,02 (B20). Publier `densityPostProjectionInteriorMeanSigned` au repos, dam break, impact. | `head.ts`, `kernels.ts`, harnais long-run | 2 j-i | Erreur intérieure signée dans ±3 % au repos ; pas de clumping (histogramme des distances au plus proche voisin : p5 ≥ 0,8 S3). |
| E-2 | **Échelle physique** | Réglage « Taille du bac » (30 cm / 1 m / 3 m) ⇒ g ∈ {≈ 10 800 ; 3 200 ; 1 400} px/s², sous-pas 4/3/2, `MAXSPD` proportionnel. Vérifier CFL : v_max·dt ≤ 0,5·S3. | `sim3d.ts`, presets | 1,5 j-i | Dam break 30 cm : front à ≈ √(2gh) ±10 % ; aucun tunneling (compte de voisins min > 3). |
| E-3 | **Parois** | Première marche : contrainte **unilatérale** `C = max(ρ/ρ₀ − 1, 0)` comme le chemin IPBF (B19 : λ = +15,8 sur une particule de paroi, Δp attractif → film qui grimpe), puis remplacer le clamp par une contrainte de densité de bord (Akinci 2012 : particules frontières fixes avec volume Ψ) **ou** correction de densité analytique (Band et al. 2018) ; frottement de Coulomb tangent réglable (0 = glissant). | `kernels.ts` densité, `confineBox` | 3 j-i | Nappes verticales V26 −50 % avec le même rendu ; couche de surface près des murs à ρ₀ ±5 %. |
| E-4 | **Tension de surface** | Noyau de cohésion désormais continu (Akinci 2013) mais amplitude inerte en 3D (`cohK = 6`, Δv ≈ 0,01 px/s/voisin, gate de vitesse `smoothstep(35, 140, |v|)` qui exclut justement les particules lentes). Passer à Akinci complet (cohésion + courbure) avec coefficient physique ~100× plus grand, sans gate ; couplée à E-2 (l'échelle change le nombre de Bond) et à E-3 (la contrainte unilatérale retire la tension artificielle des surfaces). | `kernels.ts` | 2 j-i | Goutte isolée sphérique ; filet de robinet qui se casse en gouttes à la bonne longueur (Rayleigh-Plateau qualitatif). |
| E-5 | **Viscosité et vorticité** | XSPH 0,08 fixe → viscosité artificielle dépendante de dt (Monaghan) ou XSPH avec c·dt ; un réglage « fluidité » (eau / huile / miel) explicite. Confinement de vorticité : formule η corrigée mais |ω| sans facteur volume (≈ 4·10⁻⁴ pour 1 rad/s) et force sans dt → inerte, et le gate whitewater `|ω|/100` ne déclenche jamais ; multiplier le rotationnel par 1/ρ₀, appliquer × dt, recalibrer ε et le seuil (2D aussi : B16). | `kernels.ts`, `wgslComp.ts` | 1,5 j-i | Rotation : vorticité conservée ±10 % sur 2 s à « eau » ; le curseur « vorticité » a un effet visible. |
| E-9 | **Émission et compteur** | Espacer les émissions d'au moins S3 le long du jet (débit ≤ v·A/S3³) ou émettre sur un disque plus large ; graine = compteur de sous-pas ; ne jamais réduire `N` depuis le poll asynchrone (B21). | `kernels.ts`, `sim3d.ts` | 1 j-i | Jet du robinet sans spray laiteux ; `emittedTotal` = particules vivantes + sorties. |
| E-6 | **Pas adaptatif par CFL** | Sous-pas = ceil(v_max·dt_frame / (0,4·S3)) borné [2, 6] ; v_max déjà en télémétrie. Remplace le choix manuel. | `sim3d.ts` | 1 j-i | Aucun tunneling à g = 10 800 ; coût moyen +≤ 30 %. |
| E-7 | **Niveau d'eau GPU** | Remplacer `estimateWaterLevel3` par une réduction max-y (ou histogramme y) des particules vivantes ; servir immersion (§6.4) et heightfield hybride. | `sim3d.ts`, `envUniform3d.ts` | 0,5 j-i | Erreur < S3 en jet/vidange. |
| E-8 | **Tests numériques** | Porter `settleVelocity`, `poly6`, `spikyGrad`, s_corr en TS et tester : conservation du repos, chute libre non freinée (> 0,9 g), symétrie des gradients. | `tests/` | 1 j-i | Remplace ≥ 50 `toContain`. |

---

## 6. Axe F — 3D : rendu (SSFR, environnement, immersion)

Les jalons V26–V34 de `ROADMAP.md` restent valides ; cette section les
précise, ajoute l'immersion et l'ordre.

### 6.1 Pourquoi « moyen » (constat visuel)

`3d-apres-pbf.png` : eau plausible, mais (1) fond gris uniforme sans horizon,
(2) carrelage plâtre à grain de bruit (`vnoise`), (3) armature de bac
opaque qui découpe la surface, (4) aucune réflexion du décor sur l'eau car il
n'y a rien à refléter, (5) face avant du bac invisible (cutaway) ⇒ l'eau
semble flotter, (6) lumière : trois soleils implicites, IBL 128×64 8 bits.

### 6.2 Roadmap rendu 3D (axe F)

| ID | Lien | Chantier | Détail | Effort | Critère |
| --- | --- | --- | --- | ---: | --- |
| F-1 | V31 | **Environnement HDR unique** | `ibl.ts` → cubemap `rgba16float` 256² procédural (Hosek-Wilkie ou Preetham : zénith, horizon, soleil, turbidité, heure) + préfiltrage GGX 5 mips pour la spéculaire ; `sunDir()` unique lu depuis `Env3`. Partagé SSFR/heightfield/billboards/objets. | 3 j-i | Même horizon dans les 3 renderers ; soleil > 4 linéaire avant ACES ; switch renderer sans saut de teinte. |
| F-2 | V33 | **Bac fermé par défaut, verre** | Verre : Fresnel + réflexion cubemap + réfraction du contenu (2 couches max), épaisseur visible sur les arêtes, armature fine. Cutaway devient `?cutaway`. | 2 j-i | La surface n'est plus « découpée » ; l'eau touche visiblement le verre (ménisque). |
| F-3 | V32 | **Sol et décor** | Carrelage PBR (albédo/normal/roughness procéduraux propres, sans `vnoise` sale), ombre de contact du bac (AO analytique), horizon (plan infini + brouillard) ou pièce. | 2 j-i | Aucun grain statique ; AO sous le bac. |
| F-4 | V27 | **Optique cohérente** | Profondeur arrière (back faces) pour l'épaisseur vraie ; réfraction bornée par la profondeur opaque ; Beer-Lambert spectral partagé ; Fresnel exact ; réflexion cubemap + SSR du décor. | 4 j-i | 0 fuite de réfraction sur pixels opaques ; énergie R+T ≤ 1. |
| F-5 | V27 | **Caustiques d'aire** | Passe 512² depuis la surface reconstruite (normales SSFR **ou** heightfield) : rayons réfractés vers le sol, densité `dA/dA'`, reçue par sol, parois, corps immergés. Remplace `projectedCaustics` décoratives. Même shader pour les deux voies. | 3 j-i | Caustiques corrélées à la surface ; p95 ≤ 1,5 ms. |
| F-6 | V26 | **Nappes et écume** | Stencil eau/paroi pour NR/CF (ne pas lisser à travers le verre), pas de filtre par pixel depuis la profondeur locale (corrige B9 proprement), classification agrégat/splash ; écume depuis le whitewater simulé, composite borné, éclairée (comme `foamLit` 2D). | 4 j-i | Nappes verticales −80 % vs V25 ; écume surexposée −50 %. |
| F-7 | V28 | **Objets** | Canard/balle/rocher : maillage visible (GLTF ou SDF lissé) séparé du proxy sphères ; PBR ; ligne d'eau et mouillage depuis l'immersion réelle ; ombre portée sur l'eau et le fond. | 4 j-i | Pose sim/rendu ≤ 0,5° ; aucune bosse de proxy visible. |
| F-8 | neuf | **Immersion (caméra dans l'eau)** | Voir §6.4. | 4 j-i | Vue sous l'eau lisible : surface vue du dessous avec Snell window et réflexion totale interne, fond net, brouillard spectral, god rays cohérents avec F-1. |
| F-9 | V30 | **Stabilité temporelle** | TAA légère sur le shade (rejet profondeur/normale), dithering bleu pour le bruit d'écume, hystérésis du LOD. | 2 j-i | Scintillement p95 −50 %. |
| F-10 | V34 | **Whitewater 3D** | Spray/écume/bulles rendus comme sprites éclairés par F-1 (pas blanc plat), bulles réfractantes sous la surface. | 2 j-i | — |
| F-11 | neuf | **Robinet et jet** | Le jet est invisible à la caméra par défaut (`3d-pour-lamp`) : rendre le filet comme tube SSFR fin (rayon min 0,6 S3), écume à l'impact, son visuel (rides sur heightfield). | 1,5 j-i | Jet visible à 6 000 particules. |

### 6.3 Ordre

F-1 → F-2 → F-3 (décor, 7 j-i : c'est le lot qui change le plus l'impression)
→ F-6 + F-4 (surface) → F-5 → F-8 → F-7 → F-9/F-10/F-11.

### 6.4 Immersion : chemin de rendu dédié (F-8)

Quand `camUnderwater` : 
1. Rendre la **face arrière** des ellipsoïdes (depth max) au lieu de la face
   avant : c'est la surface de sortie du fluide vue de l'intérieur ; les
   particules qui entourent la caméra sont culled (rayon < 2 S3).
2. Surface libre vue du dessous : normale inversée, **fenêtre de Snell**
   (angle critique 48,6° : au-delà, réflexion totale interne du fond et des
   objets ; en dessous, ciel comprimé et déformé).
3. Fond et parois : réfraction nulle (on est dans le milieu), brouillard
   spectral `exp(−σ·d)` avec σ = (0,45, 0,12, 0,06) m⁻¹ à l'échelle E-2,
   diffusion in-scatter du soleil (god rays par shadow-map de la surface :
   projection du masque de surface, 8 pas).
4. Particules en suspension (motes) déjà là, corrigées ; bulles F-10.
5. Transition : quand la caméra traverse la surface, fondu de 3 frames entre
   les deux chemins ; plan « lentille » avec gouttes optionnel.

---

## 7. Axe G — 3D PBF + Solides

### 7.1 État

Corps = grappes de sphères (`SOLID_PER_BODY`) avec shape matching
(`shapeMatch.ts`, `SHAPE_STIFF`), contacts fluide → solide par répulsion et
frottement `FLEX_MU`, flottabilité par coquille d'échantillons
(`buoyancy.ts`). Le couplage est unidirectionnel par étapes (le fluide pousse
le solide, le solide repousse le fluide) et non conservatif. Visuellement :
surface irrégulière (`3d-apres-solides.png`), corps rendus comme les sphères
du proxy.

### 7.2 Roadmap solides (axe G)

| ID | Chantier | Détail | Effort | Critère |
| --- | --- | --- | ---: | --- |
| G-1 | **Couplage conservatif** | Impulsions symétriques fluide↔solide dans la même passe (Δp appliqué à la particule et −Δp·m_f/m_s au corps, accumulé atomiquement), puis shape matching. Remplace « poussée après coup ». | 4 j-i | Scénario fermé : quantité de mouvement conservée à 2 % ; canard qui coule si ρ > 1. |
| G-2 | **Contacts solide-solide** | Coulomb (déjà `FLEX_MU`) + restitution, résolution en positions (XPBD) avec 2 itérations ; empilement de balles stable. | 3 j-i | Pile de 3 balles stable 60 s. |
| G-3 | **XPBD unifié** | Particules à phase/masse inverse ; contraintes densité (fluide), distance/shape (solide), contact ; compliance indépendante de dt. Prépare les déformables (`ROADMAP` P3). | 10 j-i | Même solveur pour eau + corps ; pas de reset au changement de mode. |
| G-4 | **Rendu des corps** | F-7 : mesh lissé ; ligne d'eau, mouillage, ombre ; le proxy sphères uniquement en debug. | inclus F-7 | — |
| G-5 | **Déformables** | Clusters chevauchants + volume ; canard « mou » comme démo. | 6 j-i | Volume ±2 % ; pas d'effondrement 60 s. |

---

## 8. Axe H — Heightfield et hybride

| ID | Chantier | Détail | Effort | Critère |
| --- | --- | --- | ---: | --- |
| H-1 | **Bac et décor Wallace** (V32) | Parois du domaine, ray-bassin, caustiques F-5, AO ; cubemap F-1. | 4 j-i | Parois visibles ; caustiques liées à l'azimut ; p95 ≤ 2 ms. |
| H-2 | **Hybride continu** (V29) | Nappe = basse fréquence du heightfield, PBF = local ; composition par masque vitesse/courbure/écart à la surface + hystérésis ; le heightfield est **piloté** par la hauteur PBF (E-7) et non par une estimation. | 6 j-i | Aucune couture sur 64 frames ; volume conservé. |
| H-3 | **Ondes physiques** | Dispersion (ondes de gravité + capillaires) au lieu de l'équation d'onde amortie simple : FFT spectrale 256² ou filtre de dispersion ; vent. | 3 j-i | Rides capillaires visibles, longues ondes plus lentes. |
| H-4 | **Objets sur nappe** | Sillage de Kelvin, dépression sous les corps, gouttes à l'impact via PBF. | 2 j-i | — |

---

## 9. Axe I — Performance

| ID | Chantier | Détail | Effort |
| --- | --- | --- | ---: |
| I-1 | Profil visible | Profil par passe dans l'UI (déjà `?prof`) : un mini graphe 2 s dans le HUD avancé. | 0,5 j-i |
| I-2 | Lumière 2D | Toutes les passes lumière en demi-résolution (D-11) ; budget lumière ≤ 4 ms. | inclus D |
| I-3 | Résolution dynamique 3D | Depth + thickness déjà en demi-résolution ; shade en résolution dynamique (0,7–1,0) pilotée par le temps GPU mesuré, pas par les fps. | 1 j-i |
| I-4 | Bench | Ajouter les scènes « Aquarium nuit » (2D) et « Immersion » (3D) au manifeste ; seuils p95. | 0,5 j-i |
| I-5 | Pas physique | 2 pas physique/frame sous 60 fps réel (fait pour le rattrapage ; à généraliser avec E-2/E-6). | inclus |

---

## 10. Ordre recommandé et charge

| Lot | Contenu | Effort | Ce que l'utilisateur voit |
| --- | --- | ---: | --- |
| **L1 — 2D lumière, première marche** | D-1, D-2, D-3, D-6, B-4, B-5 | 6 j-i | Faisceaux courbés dans l'eau, ombres douces des rochers, plus de piège au reload. |
| **L2 — 2D GI + ciel + UI** | D-5, D-8, D-7, B-1, B-2, B-3, §4.1 échelle | 9 j-i | GI sans grain, lampes colorées qui rebondissent, cadran soleil, presets de scène, eau vive. |
| **L3 — 3D décor** | F-1, F-2, F-3, E-2, E-7 | 9 j-i | Ciel HDR, bac en verre fermé, sol propre, eau à la bonne vitesse. |
| **L4 — 3D physique** | E-1, E-3, E-4, E-6, E-8 | 9 j-i | Densité juste, parois non collantes, gouttes rondes. |
| **L5 — 3D surface & optique** | F-6, F-4, F-5, F-11 | 12 j-i | Plus de nappes, caustiques vraies, jet visible. |
| **L6 — 3D immersion & objets** | F-8, F-7, G-1, G-2 | 15 j-i | Vue sous l'eau, canards en vrai mesh, couplage crédible. |
| **L7 — 2D eau** | C-1, C-2, C-3, C-4, C-7 | 4 j-i | Fond réfracté, reflets, gouttes, écume physique. |
| **L8 — dette code** | A1, A2, A3, A5, A6, A7, A8 | 8 j-i | — (rend L1–L7 moins chers ; A5/A8 à faire dès L1). |
| L9 — hybride, XPBD, déformables | H-2, H-3, G-3, G-5 | 25 j-i | Nappe + volume continus ; solides unifiés. |

Total L1–L8 : ≈ 72 j-i. L1 et L3 sont indépendants et peuvent démarrer en
parallèle ; L8 (A5, A8) doit précéder tout le reste d'une demi-journée.

---

## 11. Références utilisées

- Macklin & Müller, *Position Based Fluids*, 2013 — s_corr, vorticité, XSPH.
- Akinci et al., *Versatile Rigid-Fluid Coupling*, 2012 ; *Versatile Surface
  Tension and Adhesion*, 2013.
- Band et al., *Pressure Boundaries for Implicit Incompressible SPH*, 2018.
- Yu & Turk, *Reconstructing Surfaces of Particle-Based Fluids Using
  Anisotropic Kernels*, 2013.
- Truong & Yuksel, *A Narrow-Range Filter for Screen-Space Fluid Rendering*,
  2018 ; Imai et al., *Complex Refractions for Screen-Space Fluid Rendering*.
- Sannikov, *Radiance Cascades*, 2023 (GI 2D sans bruit) ; Inigo Quilez, soft
  shadows par sphere tracing.
- Hosek & Wilkie, *An Analytic Model for Full Spectral Sky-Dome Radiance*,
  2012 ; Preetham et al., 1999.
- Evan Wallace, *WebGL Water* ; Jean Timex, *webgpu-water*, *threejs-water*,
  *fluid* (SebLague port) — décor, caustiques d'aire, heightfield.
- Macklin et al., *Unified Particle Physics for Real-Time Applications*
  (Flex), 2014 ; Müller et al., *XPBD*, 2016.
