# Réalisme, deuxième partie : fiches d'exécution pour Opus (R15 à R24)

16 décembre 2026. Base : `252cf918` sur `fix/water-realism`. Suite de la [première feuille de route](roadmap-realisme-2026-12.md)
(R0, R6 à R14), dont les vagues 1 à 3 sont codées. Les chemins courts partent de `src/next/`. Les noms marqués
« à créer » n'existent pas encore. Un seuil chiffré sert à juger un essai : il peut échouer, et l'échec s'écrit.

## Ce qu'une contre-vérification a trouvé

Avant d'écrire ces fiches, les livraisons de la vague 3 ont été remesurées (GTX 1070, Vulkan, 65 k). Plusieurs
conclusions étaient fausses ou incomplètes.

| Sujet | Ce qui était dit | Ce qui est mesuré | Fiche |
| --- | --- | --- | --- |
| Gouttes qui coulent (R13) | « Un couloir sur trois porte une goutte qui descend » | Aucune ne descend entre 2 et 9 s. Le départ est calculé depuis le pixel dessiné, donc la goutte n'a pas de position | R17 |
| Séchage des vitres (R13) | « Une vingtaine de secondes » | La moitié des perles restent à 25 s, les dernières partent à 70 s. Elles disparaissent d'un coup | R17 |
| Poches d'air (R12) | « Les poches d'air enfermées deviennent des bulles » | 260 creux retenus sur 304 communiquent avec l'air libre. À 1,5 s, les 18 sont des creux ouverts vers le haut | R18 |
| TAA par vitesse (R9, en ligne) | Coût nul, pas d'erreur | Les arêtes immobiles scintillent environ deux fois plus (trois passages, forte dispersion) | R16 |
| « Eau collée en gros blocs » | Attribuée au solveur et à la reconstruction de surface | Une couche du rendu (R4, `screenJets`) en fabrique sur quatre scènes regardées sur cinq. Elle soude les gouttes éparses en plaques devant une fenêtre et les rend **invisibles** devant un mur | R19 |
| Arêtes du verre | — | Pointillés sur les montants, avec ou sans TAA, avec ou sans R9 | R22 |
| R7, R8, R10 | Faits | Codés et mesurés, mais **coupés** : ils attendent le Mac depuis le 15 décembre | R20 |
| Bande brune du ménisque (R13) | Reflet réel, gardé | Confirmé : une pente de 0,04 dévie le rayon réfracté de 7 mm sur 18 cm d'eau, il touche la vitre. Bande de 7 à 9 mm | — |
| +23 % de bulles, +19 % d'écume (R12) | Un seul passage | Tient sur quatre passages de chaque (650–726 contre 844–913 bulles) | R18 |

Leçon pour la suite : le banc mesurait que quelque chose avait changé, pas que le bon phénomène était là. Et une image qui
surprend se démonte couche par couche avant d'accuser le solveur. Chaque fiche porte donc une **preuve du phénomène**,
distincte de la preuve de non-régression.

## Ordre

| Ordre | Fiche | Pourquoi à ce rang | Taille | Dépend de |
| --- | --- | --- | --- | --- |
| 1 | **R19** · Gouttes et jets | Correspond à « l'eau collée en gros bloc ». **Fait le 16 décembre** | Petite | — |
| 2 | **R15** · Banc déterministe | Sans lui, R16 et R18 ne se jugent pas : le scintillement varie de 1 à 15 d'un passage à l'autre. **Fait le 16 décembre** | Moyenne | — |
| 3 | **R16** · TAA : arêtes immobiles | Régression en ligne probable, sur toutes les expériences. **Fait le 16 décembre** | Petite | R15 |
| 4 | **R22** · Pointillés du verre | Visible sur presque toutes les scènes, au premier regard. **Fait le 16 décembre** | Petite | — |
| 5 | **R17** · Vitres mouillées v2 | Effet en ligne dont la moitié ne marche pas | Moyenne | — |
| 6 | **R18** · Vraies poches d'air | Effet en ligne au mauvais endroit | Moyenne à grande | R15 |
| 7 | **R20** · Passage M4 | Débloque trois chantiers déjà écrits | Petite en code, accès au Mac | R15 |
| 8 | **R23** · Vidéos de référence | Seul juge du « naturel ». Dépend de l'utilisateur, à demander dès maintenant | Petite | — |
| 9 | **R21** · Lames fines | Recherche, avec arrêt prévu. À rejuger après R19, qui change l'aspect des lames déchirées | Grande | R19, R20 |
| 10 | **R24** · Son des impacts | Facultatif | Petite | R18 |

R19, R15 et R22 peuvent partir en parallèle : ils touchent des fonctions différentes. R16 et R22 portent tous deux sur les
arêtes : ne pas les mesurer dans le même commit.

## Règles communes

1. **Interrupteur d'abord.** Champ public de `WaterRenderer`, valeur par défaut = image actuelle, ajouté à
   `scripts/realism-bench.mjs`. Passage au produit par décision de l'utilisateur.
2. **Place dans l'uniforme.** `F.calmLevel.w` porte déjà trois réglages empaquetés (1 vitres, 2 poches, 8 × pente en
   millièmes). Ne plus rien y ajouter : R17 crée un `vec4f realism` en fin de structure `Frame`
   (`render/core/water/00-bindings.wgsl`), écrit après `calmLevel` dans `writeFrame`, et y déplace ces trois réglages.
3. **Liaisons.** La plus haute utilisée est 65. Le composite est près de la limite de 9 tampons de stockage par étage
   (`liquid/gpu.ts:32`) : y lire une texture, ou agrandir un tampon déjà lié, comme R13 l'a fait avec `wetMap`.
4. **Nouveau pipeline de calcul.** Trois listes à tenir dans `WaterRenderer.create` : le type (vers la ligne 400), la
   déstructuration et l'appel `compute('…')`, dans **le même ordre**. Une erreur d'ordre compile sans message.
5. **Temps simulé.** Toute évolution utilise `F.diffuse.x` (0 en pause) et s'efface avec `clearTemporal`.
6. **Mesure.** Quatre passages au moins par mode. Donner les quatre valeurs, pas seulement la moyenne.
7. **Images.** Gros plan et vue par défaut. Un effet jugé seulement en gros plan ne vaut que pour le gros plan.
8. **Les défis ne bloquent plus rien** (décision de l'utilisateur, 16 décembre). Une correction qui améliore l'eau ne
   s'arrête pas parce qu'un défi est à requalifier. Le mode Défi lui-même est retiré le même jour, à sa demande.

---

## R15 · Un banc qui donne deux fois le même résultat

> **Fait le 16 décembre** ([journal](journal/R15-banc-deterministe.md)) : `--exact`, `--repeat`, `--flicker` et
> `--preset=reference`. Sur `rupture-barrage@1.5`, quatre passages donnent les mêmes 1 396 bulles et 2 382 flocons
> d'écume. Le scintillement de la table sur `calme` est identique d'un passage à l'autre. Il a fallu aussi un tirage par
> particule à sa naissance : le rayon et la durée de vie suivaient la case de l'anneau. En ligne (version 34).

**Constat.** `WaterRenderer.ts:1039` tire le hasard des embruns de `frameIndex * 7919`. Le nombre d'images dépend de la
cadence : le même instant simulé donne 650 à 726 bulles. Le retour arrière ne rejoue pas non plus les mêmes embruns.

**À faire**

1. Ajouter `simTick` (à créer) à `WaterRenderer`, écrit par `runtime.renderFrame` à côté de `stepSeconds`
   (`liquid/runtime.ts:820`), avec la valeur de `sim.completedTicks`. Remplacer la graine par `(simTick * 7919) % 1_000_003`.
   La deuxième capture du runtime (vers la ligne 1807) met `stepSeconds` à 0 : elle n'émet rien, la graine est indifférente.
2. Dans le banc, option `--exact` : pause dès l'ouverture, puis tout l'avancement par `runtime.step()`, un quantum par
   image. `dt` par image devient constant, ce dont dépendent les tirages `hash1(seed) >= rate * dt`.
   Attendre le changement de `status().simSeconds` entre deux pas, comme le fait déjà la boucle de gel.
3. Option `--repeat=N` : `N` passages par mode, les valeurs brutes et la médiane dans `results.json`.
4. Métrique `flicker` : caméra fixe, dix captures pendant que l'eau vit, étendue max − min par pixel en niveaux de gris,
   nombre de pixels au-delà de 10/255. La donner par masque : `verre`, `table`, `eau`. Construire les masques depuis
   `sceneDepth` (profondeur opaque et profondeur d'eau), pas avec des bandes horizontales de l'image.
5. Cas nommés (`--preset=reference`) : les douze séquences de R0, avec caméra, instant et geste. Les gestes passent par
   `runtime`, pas par la souris : une position de pointeur dépend de la mise en page.

**Pièges.** `atomicAdd` sur l'anneau donne un ordre différent à chaque passage : comparer des nombres, jamais des
positions ni des empreintes. Le rayon d'une bulle dépend de sa place dans l'anneau.

**Critère.** `rupture-barrage@1.5`, quatre passages `--exact` : bulles et écume à ± 1 %. Scintillement `table` sur
`calme`, quatre passages : dispersion sous 15 %. Si le second échoue, la gigue du TAA dépend encore de `frameIndex` :
la remettre à zéro au gel.

---

## R16 · TAA : ne plus jeter l'historique des arêtes immobiles

> **Fait le 16 décembre** ([journal](journal/R16-taa-aretes.md)) : le correctif ci-dessous, mesuré au banc de R15. Sur
> `calme`, le verre et l'eau reviennent exactement au niveau d'avant R9 (268 et 414 pixels, contre 599 et 762) ; en gros
> plan sur un montant, 685 → 203 et 852 → 348. La table ne dépendait pas du TAA. Pas de traînée, caméra en orbite ;
> coût nul. Les deux autres pistes n'aident pas. Pas encore en ligne.

**Constat.** Pixels qui varient de plus de 10/255, `calme`, caméra fixe, trois passages :

| | Verre | Eau | Table |
| --- | --- | --- | --- |
| Avant R9 (`fluidVelocityTaa = false`) | 6, 93, 26 | 337, 1 836, 469 | 54, 294, 50 |
| R9, en ligne | 98, 56, 138 | 1 365, 1 196, 1 955 | 297, 258, 377 |
| Correctif essayé ci-dessous | 30, 73, 74 | 936, 943, 938 | 180, 116, 113 |

La dispersion est forte : l'écart est probable, pas prouvé.

**Cause probable.** `taa.wgsl` rejette l'historique si le milieu ou la profondeur du pixel change. La gigue déplace chaque contour
d'une fraction de pixel : sur une arête, le pixel tombe d'un côté puis de l'autre, et l'historique part à chaque image.
C'est l'anti-crénelage lui-même qui est coupé, là où il sert.

**Correctif essayé** (dans `taaFs`, à la place de `mediumMismatch || depthJump`). Il compile sans erreur et ramène la
table au niveau d'avant R9, mais il n'est pas dans le code :

```wgsl
// The jitter moves every silhouette by a fraction of a pixel: history is stale only when nothing in the 3x3
// around the pixel matches its medium and depth.
let prevIsWater = prevSigned < 0.0;
let prevDepth = abs(prevSigned);
let size = vec2i(textureDimensions(sceneDepth));
let here = vec2i(in.uv * vec2f(size));
var fits = false;
for (var dy = -1; dy <= 1; dy++) { for (var dx = -1; dx <= 1; dx++) {
  let near = shownDepth(clamp(here + vec2i(dx, dy), vec2i(0), size - 1));
  let depth = min(near.x, 50.0);
  fits = fits || ((near.y > 0.5) == prevIsWater && abs(prevDepth - depth) <= max(0.035, 0.07 * depth));
} }
if (!fits) { return vec4f(now.colour, outAlpha); }
```

**À faire ensuite**

1. Le refaire avec le banc de R15 avant toute conclusion : les trois passages se recouvrent.
2. Le verre et l'eau restent au-dessus d'avant R9. Essayer, dans cet ordre, une seule variable à la fois :
   reprojeter avec la profondeur la plus proche du voisinage 3×3 (la méthode usuelle pour les contours fins) ; relever le
   seuil de vitesse de `smoothstep(0.05, 1.4, speed)` à 0,15 m/s, car l'eau calme non amortie dépasse 0,05 m/s.
3. `textureLoad(history, …)` lit une profondeur qui a pu être écrite par un autre contour. Ne pas l'interpoler : une
   moyenne entre −0,9 et +1,4 ne veut rien dire.

**Preuve du phénomène.** Gros plan ×4 d'un montant et de la ligne d'eau : plus de marches d'escalier.
**Non-régression.** `grand-splash@0.6` et `jets-torricelli@2`, caméra en orbite : pas de traînée derrière les gouttes.
Coût ≤ +0,2 ms. Le gel en pause doit toujours tomber à 0 soumission par seconde (`tests/nextPauseGate.test.ts`).

---

## R22 · Les pointillés sur les arêtes du verre

![Pointillés clairs et sombres le long des montants](revue/2026-12-16/aretes-verre.jpg)

> **Fait le 16 décembre** ([journal](journal/R22-aretes-du-verre.md)) : le chanfrein de 1 mm, plus fin qu'un pixel,
> envoyait un pixel sur deux en réflexion totale. Il n'est plus dessiné que s'il couvre plusieurs pixels. Le long des
> montants et des traverses, les pointillés ont disparu ; il reste des pixels isolés aux croisements avec la ligne
> d'eau et dans l'écume. Coût dans le bruit. En ligne (version 33).

**Constat.** `vagues@4`, vue par défaut : tirets clairs sous la traverse du fond, points sombres le long du montant
avant. Présents avec `taa = false` et avant R9 : c'est le tracé, pas le lissage.

**Trouver la cause d'abord.** Le chemin suspect est l'entrée de caméra (`06-shading.wgsl`, fonction `cameraEntry`), au
passage entre `frameAtPoint` (montant, test à bord franc, `03-geometry.wgsl:33`) et la vitre (`throughPane`, normale
biseautée sur `F.glass.y`).

1. Vue de mise au point temporaire : une couleur unie par branche de `cameraEntry` (dehors, montant sans intérieur,
   montant avec intérieur, vitre, dessus), puis une couleur pour `pane.reflectance >= 1.0`.
2. Superposer aux pointillés. Hypothèses à départager :
   - un rayon touche le montant mais manque la boîte intérieure (`inner.y <= max(inner.x, 0.0)`), et renvoie `outside` ;
   - la normale biseautée passe en réflexion totale sur une ligne d'un pixel ;
   - `point + direction * 1e-4` retombe du mauvais côté d'une face à distance rasante.
3. Corriger la branche fautive. Si c'est un bord franc entre deux branches justes, calculer une couverture : distance à
   l'arête divisée par l'empreinte du pixel (formule déjà écrite dans `meniscusNormal`), et mélanger les deux couleurs.

**Critère.** Sur `vagues`, `calme`, `grand-splash`, image unique sans TAA : aucun pixel isolé le long d'un montant, soit
aucun pixel qui diffère de plus de 25/255 de ses deux voisins dans la direction de l'arête. Surcoût ≤ 0,1 ms.

---

## R19 · Des gouttes qui restent des gouttes

> **Fait le 16 décembre** ([journal](journal/R19-gouttes-et-jets.md)) : points 1 à 5 et le reste de Torricelli. La
> pompe partage au prorata, la scène a deux becs, dessinés (`world.pipes`), et le haut des filets de buse rejoint leur
> surface lisse. Les gouttes isolées sont des lentilles (point 4), leur moyenne sous 3 pixels, avec le filé d'une pose.
> Trouvé et corrigé en route : tout versement apparaissait un pas de temps trop loin de sa buse. En ligne, sauf cette
> dernière correction.

![Rupture de barrage à 0,7 s : en ligne à gauche, essai à droite](revue/2026-12-16/r19-gerbe-avant-apres.jpg)
![Torricelli à 2 s : en ligne à gauche, essai à droite](revue/2026-12-16/r19-torricelli-avant-apres.jpg)

**Constat** (GTX 1070, 65 k, sans TAA, image figée). La couche R4 (`screenJets`, `11-jets.wgsl`) dessine toutes les
particules détachées de la surface comme une seule nappe lissée en espace écran.

- `rupture-barrage@0.7` : toute la gerbe de gouttes est invisible devant le mur et forme une
  plaque brune devant la fenêtre.
- `grand-splash@0.6` : la colonne de gouttes qui remonte de l'impact a disparu.
- `fontaine-vasques@3` : le rideau qui tombe des vasques est invisible ; leurs bords portent des boursouflures.
- `jets-torricelli@2` : au troisième bec, 36 particules font une plaque trouée de 38 × 84 pixels. La densité dessinée n'y
  dépasse pas 7 % : il n'y a pas d'eau à cet endroit, seulement des gouttes.

**Comment c'est établi.** Dix couches du rendu coupées une à une sur la même image figée : la plaque ne change nettement
qu'avec `screenJets` (13 % d'écart dans la zone, contre 0,5 % au plus pour les neuf autres).

**Deux causes**

1. `selectJetParticles` prend **toute** goutte détachée. Le lissage de l'épaisseur, large d'une goutte, aplatit la normale
   des gouttes isolées. Sans relief, il n'y a ni réfraction ni reflet : elles deviennent transparentes.
2. `jetShadeFs` double la déviation de la face avant (`-v + 2·(entrant + v)`). C'est juste pour une goutte ronde. Une lame
   plate, aux faces parallèles, ne doit rien dévier, mais ici elle dévie tout rayon qui n'est pas au centre de l'écran. La
   plaque montre donc le mur à la place de la fenêtre.

**Correctif essayé.** [r19-gouttes-et-jets.patch](revue/2026-12-16/r19-gouttes-et-jets.patch), applicable sur `252cf918`
par `git apply`, sans erreur WebGPU sur les cinq scènes. Le code livré n'est pas modifié.

- La surface jointe ne sert plus qu'aux particules proches d'un **jet connu** (trajectoires de `F.jets`). Toutes les autres
  redeviennent des capsules individuelles (`dropletVs`, le dessin D1). Un fondu complémentaire évite qu'une goutte saute d'un dessin à
  l'autre.
- La face arrière est le miroir de la face avant par rapport au plan de l'écran, avec une vraie deuxième réfraction.

![Canard et fontaine : le jet de la buse reste une tige de verre](revue/2026-12-16/r19-canard-fontaine-avant-apres.jpg)

**Essais écartés.** La réfraction corrigée seule : la plaque s'éclaircit, les gouttes restent soudées. Le tri par densité
locale (`drop.crowd` entre 0,6 et 0,95) : le jet du canard perd sa tige de verre et la partie dense de la gerbe garde des éclats bruns. Un
jet fin et une gerbe ont la même densité : seul le fait de venir d'une buse les distingue.

**À faire pour livrer**

1. **Sortir le calcul du sommet.** Dans l'essai, chaque sommet parcourt 4 jets × 24 segments, pour les 65 k particules.
   Faire le tri une seule fois dans `selectJetParticles`, qui écrit deux listes compactes (jets, gouttes), chacune avec
   son tirage indirect. Un tirage indexé prend 5 mots et `jetDraw` n'en a que 3 de libres (`[5..7]`) : l'agrandir de 48 à
   80 octets, avec `jetDrawDefaults` et la copie de remise à zéro.
2. **Gravité non uniforme.** Quand `F.gravity.w > 0`, la trajectoire est dans `J.points`, pas dans la parabole de
   l'essai. Reprendre la boucle de `curvedJetGlow` (`06-shading.wgsl:1191`).
3. **Jets verticaux.** `litJets` (`liquid/runtime.ts:1733`) écarte les versements à moins de 10° de la verticale, parce
   qu'éclairés ils faisaient une tache blanche. Ne pas les y remettre : ajouter une liste `streams` (à créer), tous les
   émetteurs actifs, qui ne sert qu'à la forme. Le robinet et les becs de Torricelli en ont besoin.
4. **Les gouttes D1.** Elles redeviennent visibles partout, et leur dessin date d'octobre : reflets seuls, « éclats ». Leur
   donner la réfraction des perles de R13 (image renversée de la pièce, bord sombre) au-dessus de 3 pixels de rayon ; en
   dessous, garder un point dont l'éclat moyen est celui de la goutte, pour que le lointain ne pétille pas.
5. **Nettoyage.** Le `if (!jetTiles)` de `WaterRenderer.ts` devient un bloc nu dans l'essai. `?jets=0` doit continuer à donner
   tout en D1.

**Reste de Torricelli**, une fois ce qui précède livré :

- Les deux premiers becs ont 335 particules en l'air, le troisième 24 à 36. Ensemble, ils demandent 1,5 L/s alors que
  0,95 L/s circule : la pompe sert les deux premiers et affame le dernier. Soit demander 0,32 kg/s à chacun, soit
  retirer `bec-3`. Les deux changent la physique : repasser les niveaux et les vitesses des trois jets.
- Le cœur des deux filets culmine à 53 % de densité pour un seuil à 50 %. Le tube apparaît et disparaît par tronçons. La liste
  `streams` du point 3 doit suffire, la surface jointe couvrant les manques.
- Les becs (`y = 0,23 m`) ne sont pas dessinés : le filet commence dans le vide. Dessiner une buse par émetteur
  de scène. `setNozzles` existe, mais le menu Forces l'appelle et effacerait celles de la scène : réunir les deux listes,
  quatre au plus.

**Preuve du phénomène.** Sur image figée, projeter les particules détachées (`runtime.screenPoint` ; **retirer 3 mailles**
de bordure aux positions de `snapshot()`). À l'emplacement d'au moins 80 % d'entre elles, l'image doit différer de la même
image sans gouttes. Aujourd'hui, sur `rupture-barrage@0.7`, on n'en voit à l'œil aucune devant le mur : noter la valeur avant.
**Non-régression.** `canard-jet`, `fontaine-colladon`, `fontaines-croisees` : jets jugés identiques à l'œil ; `calme` et
`canard` identiques au pixel près ; aucun scintillement de gouttes en mouvement avec le TAA, à vérifier en clip, car l'essai
n'a été regardé que figé et sans TAA ; coût ≤ +0,3 ms sur `rupture-barrage@0.7`. Le coût de l'essai n'a pas été mesuré.

---

## R17 · Vitres mouillées, deuxième version

![Les mêmes perles à 2, 4, 6 et 9 s](revue/2026-12-16/perles-2-4-6-9s.jpg)
![À 0,55 s, le semis est déjà complet](revue/2026-12-16/perles-055s.jpg)

**Constat.** De près, chaque perle est belle : image renversée, bord fin. L'ensemble trahit le procédé : semis
régulier apparu d'un coup dès le retrait, aucune coulure, perles qui s'éteignent d'une image à l'autre, les mêmes aux mêmes
places après chaque vague, et rien sur les vitres du fond.

**Principe.** Garder les perles fixes sans état. Donner un vrai état aux gouttes qui coulent : une par couloir, donc une
seule lecture par pixel.

**Données.** Agrandir `wetMap` (même tampon, mêmes liaisons 54 et 55) :

```
[ 8 objets × 512 ][ 4 vitres × 96 × 64 film ][ 4 vitres × 128 couloirs × 4 flottants : yTête, yDépart, rayon, vitesse ]
```

`rayon = 0` : couloir vide. Les hauteurs sont en mètres depuis le fond. `WET_MAP_TEXELS` suit.

**Film.** Ajouter une génération, pour que les perles changent de place à chaque passage de l'eau : stocker
`g + 0,999 × film`, avec `g` entier de 0 à 63, augmenté de 1 quand un texel sec (film < 0,9) est retouché. `g` entre dans
`glassHash`. `glassFilm` interpole les parties fractionnaires seulement, et prend `g` au texel le plus proche.

**Perles.** Remplacer la probabilité qui baisse (disparition brusque) par une vie propre à chaque perle :

- naissance à `0,3 + 1,2 × h.w` s après le retrait, rayon qui monte en 0,4 s ; avant, un film continu : ondulation de
  normale de 0,02 à 0,05, sans perle ;
- rayon initial tiré d'une loi décroissante, `r₀ = 0,4 mm × (1 − u)^(−0,5)`, borné à 2,4 mm : beaucoup de petites, peu
  de grosses ;
- évaporation en D² : `r² = r₀² − k·t`, avec `k` tel qu'une perle de 1 mm dure 40 s. La perle rétrécit jusqu'à zéro.
  Remplacer aussi le seuil `film < 0.02`, atteint à 70 s, par ces durées ;
- deux grilles superposées (3 et 7 mm) avec une gigue sur toute la maille. Une perle de 2,4 mm dans une maille de 3 mm
  déborde : garder la lecture 3×3, et borner le rayon à une maille et demie.

**Coulures.** Nouvelle entrée `updateGlassRuns` (à créer), une invocation par couloir :

```
si rayon == 0 :
  chercher le texel le plus haut du couloir dont le film a entre 0,3 et 1,5 s
  s'il existe et hash(couloir, génération) < 0,35 :
    yDépart = yTête = sa hauteur ; rayon = 1,3 à 1,9 mm ; vitesse = 0
sinon :
  // une goutte n'avance que si son poids l'emporte sur l'accrochage (rayon critique ≈ 1,2 mm)
  cible = 0,05 m/s × ((rayon / 1,9 mm)² − 0,4)     // ≤ 0 : arrêtée
  cible ×= 0,4 + 1,2 × bruit(yTête / 6 mm, couloir) // avance par à-coups
  vitesse += (cible − vitesse) × (1 − exp(−dt / 0,08 s))
  yTête −= max(vitesse, 0) × dt
  rayon += ce qu'elle avale : perles du couloir entre l'ancienne et la nouvelle tête
  rayon −= ce qu'elle laisse en traînée : 3 % par centimètre
  si film(yTête) > 0,995 (elle rejoint l'eau) ou yTête < 0 : rayon = 0
```

Au dessin, lire le couloir du pixel et ses deux voisins : tête en forme de goutte (rayon × 1,3 en hauteur), traînée de
largeur 0,7 × rayon entre tête et départ, semée de perles de 0,3 mm, qui s'évapore en 6 s. Les perles fixes situées dans
la traînée ne sont pas dessinées.

**Vitres du fond et de côté.** Elles sont vues de l'intérieur : sorties `throughPane(p, …)` de `traceInterior`
(`06-shading.wgsl:951`) et du chemin huile (`:1054`), quand `!inWater`. Écrire `wetGlassExit` (à créer) sur le modèle de
`wetGlassEntry`, avec l'ordre des milieux inversé : air → calotte → verre → air.

**Quand ne pas l'afficher.** Aujourd'hui, seuls le bocal et le diorama sont exclus. Ajouter : viscosité du liquide au moins
dix fois celle de l'eau (le miel laisse un film épais, pas des perles), gravité non verticale ou nulle (`gravite-inversee`,
`goutte-apesanteur`, bac tournant). Pour ces dernières, garder les perles et couper les coulures.

**Pièges**

- `updateGlassRuns` lit le film que `updateWetness` écrit : deux dispatches distincts, jamais le même.
- Parcourir 64 texels par couloir suffit. Ne pas lire toute la carte.
- À 30 images par seconde, une goutte à 5 cm/s avance de 1,7 mm par image, plus que son rayon : intégrer ce qu'elle
  avale sur le segment parcouru, pas au point d'arrivée.
- Le TAA ne sait pas qu'une coulure bouge. Si elle traîne, écrire une profondeur ou un masque, pas baisser le poids partout.

**Preuve du phénomène**, par relecture de `wetMap` sur `rupture-barrage` de 1 à 10 s : au moins cinq coulures par grande
vitre mouillée ; vitesse médiane entre 1 et 6 cm/s ; hauteurs de tête qui ne remontent jamais. Aucune perle de plus de
0,4 mm de rayon ne disparaît entre deux images. **Non-régression** : `calme` identique au pixel près, film vide après un
retour arrière, coût ≤ +0,25 ms en gros plan sur la vitre.

---

## R18 · Des bulles là où l'air a vraiment été enfermé

**Constat.** Le détecteur (`closedPocket`, `08-splashes.wgsl`) lit la densité floutée du rendu et accepte un côté ouvert
sur six. Sur `rupture-barrage` :

| Instant | Voxels retenus | dont reliés au ciel | Ouverts vers le haut | Poches du solveur (≥ 2 mailles) |
| --- | --- | --- | --- | --- |
| 0,9 s | 136 | 136 | 47 | 5 poches, 52,4 mL |
| 1,0 s | 101 | 57 | 48 | 2 poches, 18,3 mL |
| 1,1 s | 49 | 49 | 24 | 5 poches, 57,3 mL |
| 1,5 s | 18 | 18 | 18 | 2 poches, 2,1 mL |

L'air enfermé existe et se lit sur la grille du solveur (`cellType`, `phi`). Référence : `detectAirPockets`
(`dev/airPocketsDiag.ts`), déjà testé.

**Idée centrale.** Ne pas émettre tant que la poche existe : émettre quand elle **se referme**. Une maille qui était de
l'air enfermé et devient de l'eau a avalé cet air. Le nombre de bulles se déduit du volume, sans débit à régler.

**À faire**

1. `ApicSim3d.airMaskBuffers()` (à créer) : donne `cellType` et `phi` en lecture. Aucune écriture : la physique reste
   identique au bit près.
2. `render/core/airPockets.ts` et `airPockets.wgsl` (à créer), sur le modèle de `liquid/apic/pressureExport.ts`. Module
   séparé : ses liaisons ne comptent pas dans celles de l'eau. Deux tampons `u32` par maille, `air` et `airPrev`.
3. Passes, une fois par image quand `stepSeconds > 0` et que les embruns sont actifs :

```
classer   solide si cellType ≥ 2 ; liquide si cellType == 1 ou phi < 0 ; sinon AIR
semer     couche du haut : AIR → CIEL
balayer   3 tours × (y, x, z) : une invocation par ligne de mailles, aller puis retour ;
          une maille AIR dont la précédente est CIEL devient CIEL
filtrer   AIR sans voisin AIR (6 voisins) → BRUIT       // 72 à 79 % des poches d'une maille
émettre   si airPrev == AIR et maille liquide maintenant :
            n = min(0,5 × dx³ / MEAN_BUBBLE_VOLUME + hasard, 32)
            n bulles dans la maille, vitesse du fluide
copier    air → airPrev
```

   Le balayage par lignes propage le ciel d'un bord à l'autre en une passe, sans course : deux invocations ne touchent
   jamais la même maille. Ne pas garder l'étiquette CIEL d'une image à l'autre : une poche qui vient de se fermer
   resterait reliée au ciel.
4. Une poche qui rejoint le ciel passe de AIR à CIEL : elle éclate, elle n'émet rien. Rien de spécial à écrire.
5. Supprimer `closedPocket` et les constantes `POCKET_*`. `airPockets` garde son nom et commande la nouvelle passe.
6. Taille des bulles : `bubbleRadius(slot)` suit la place dans l'anneau. Laisser tel quel : la loi va déjà de 0,35 à 2,2 mm.

**Ordre de grandeur.** À 65 k sur ce bac, une maille vaut 0,35 mL, soit 25 bulles pour un volume entier et 13 avec le
facteur 0,5. Cinquante millilitres avalés donneraient 1 800 bulles, à comparer aux 3 000 présentes à 0,9 s. Dans `calme`
(maille de 17,4 mm), le plafond de 32 domine : noter combien de fois il est atteint.

**Pièges.** `WaterRenderer` change de scène : les tampons suivent les dimensions du solveur. En bac fermé ou sans gravité,
« le haut » n'existe pas : couper la passe quand `heightSurfaceSupported` est faux. Les faces fermées entre deux mailles
d'air (cloison mince) sont ignorées ici, alors que la référence en tient compte : comparer sur `vases-communicants`.

**Preuve du phénomène.** Comparer les mailles AIR du GPU à celles de `detectAirPockets` sur les quatre instants du
tableau : au moins 95 % de mailles communes. Puis le barycentre des bulles émises entre 0,9 et 1,3 s : à moins de deux
mailles d'une poche de la référence, pour au moins 90 % d'entre elles. **Non-régression** : 0 bulle sur `calme` et
`plage`, empreinte du solveur identique, coût ≤ 0,4 ms à 65 k et ≤ 0,8 ms à 262 k.

---

## R20 · Faire passer R7, R8 et R10 sur le Mac

**Constat.** La tension superficielle équilibrée (R7) atteint toutes ses cibles sur GTX 1070 : pression de Laplace à 96 %
au lieu de 52 %, période de la goutte à +7 % au lieu de +48 %, et 8 % de calcul en moins. Elle est coupée parce que
personne ne l'a lancée sur le M4. C'est le meilleur rapport entre gain et travail de toute la liste.

**Préparer le passage (Linux)**

1. Aucun paramètre d'URL n'active ces options : `resolveBenchTier` (`dev/benchTier.ts`) ne connaît ni
   `surfaceTensionBalanced`, ni `surfaceTensionNormalSmoothing`, ni `wallSlipFactor`. Les ajouter (`?balanced=1`,
   `?smoothNormals=1`, `?wallSlip=0.35`), avec leurs tests et leur trace dans `overrides`.
2. Même chose pour le produit en développement, à côté de `?band=1` (`liquid/runtime.ts:488`).
3. `scripts/m4-pass.mjs` (à créer) : enchaîne les bancs ci-dessous, une ligne par cas, reprend où il s'est arrêté, écrit un
   JSON par banc et un tableau final. Navigateur sans fenêtre, verrou GPU, GPU au repos exigé pour les cadences.

| Option | Bancs | Passe si |
| --- | --- | --- |
| R7 `balanced` + lissage | `capillaryDiag` (goutte, 3 rayons), `fontaine-colladon`, `miel`, `vinaigrette`, défis à goutte | Laplace ± 10 %, période ± 10 %, défis à trois étoiles, débit ≤ +2 % |
| R8 `anisotropicSurface` | `realism-bench` sur les douze cas, `pace-table --compare` | −5 % de cadence au plus ; trous ≤ référence + 2 ; choix de l'utilisateur sur images |
| R10 `wallSlipFactor = 0,35` | `lobovsky`, Martin & Moyce, `feuilles-the`, `plage`, `decay` sur `stirSeed=0…3`, 24 défis | Tous dans leur bande ; un seul échec garde 0 |

**Ce qu'il faut savoir sur R8.** La bande d'interface diminue de 13 à 45 % selon la scène, mais à la distance par défaut les
images avec et sans se ressemblent beaucoup. Sur Torricelli, les composantes passent de 4 à 2 et les trous de 1 à 6. Le
présenter comme un choix d'image, pas comme un gain acquis.

**Déroulé sur le Mac.** Une option à la fois, jamais deux ensemble avant que chacune soit passée seule. Après chaque
activation : `npm run verify`, 24 défis, commit séparé. R7 change les bits du solveur : régénérer les empreintes de
référence dans le même commit, et le dire.

---

## R23 · Filmer de la vraie eau

Rien dans le dépôt ne montre à quoi l'eau **devrait** ressembler dans ces bacs. Toutes les décisions d'image se prennent de
mémoire. Quatre clips de téléphone suffiraient. Demander à l'utilisateur, avec ce protocole :

- un bac transparent de 30 à 60 cm, fond uni, une fenêtre ou une lampe sur le côté, téléphone posé, 120 ou 240 images par
  seconde, une règle collée sur la vitre, mise au point et exposition bloquées ;
- **A.** Soulever un côté du bac de 3 cm et reposer : vague contre la vitre, puis 30 s sans toucher (perles, coulures).
- **B.** Verser un litre d'un pichet, 20 cm de haut (filet, bulles, écume, et leur durée).
- **C.** Lâcher un galet de 5 cm (cavité, couronne, rebond).
- **D.** Gros plan fixe de 10 s sur la ligne d'eau contre le verre (ménisque).

À en tirer, dans `docs/refonte-2026-10/reference-eau.md` (à créer) : délai d'apparition des perles, leur nombre par cm²,
vitesse des coulures, durée de l'écume, taille et nombre des bulles, épaisseur du trait de ménisque. Ces nombres
remplacent les choix « à l'œil » de R17 et R18. Les clips restent hors du dépôt. Sans eux, les fiches avancent, mais
leurs constantes restent marquées « choix visuel ».

---

## R21 · Lames fines : mesurer avant de construire

**Préalable.** Refaire les captures après R19 : une partie de la « déchirure » vient de la nappe de gouttes soudées, pas de la
lame.

**Ce que l'on sait.** R11-A (étirer les noyaux) n'a rien changé. Les trous fermés sont rares, 6 à 10 voxels entre 0,7 et
1,1 s : le défaut est un **bord déchiqueté**, pas une passoire. Reboucher des trous n'apporterait donc presque rien.

**Étape 1, une demi-journée au plus.** `rupture-barrage@0.55` et `@0.7`, quatre réglages : Standard, Standard + Surface
fine, Haute, Ultra. Mesurer la longueur du contour de la lame vue de face, rapportée à celle de son enveloppe lissée.

- Si Haute divise la déchirure par deux : la réponse est la résolution. Écrire la conclusion, proposer Haute par défaut
  sur cette scène si la cadence suit, et **fermer R21**.
- Sinon, étape 2.

**Étape 2, particules de rendu.** Pour chaque particule de faible densité (0,05 à 0,45), chercher dans la grille du
solveur ses voisines à moins de 2 mailles. Si au moins trois sont presque coplanaires et de vitesse proche (écart sous
0,3 m/s), ajouter un dépôt au milieu de chaque paire, de poids 0,5, dans `anisoAcc` uniquement. Plafond fixe de 32 k dépôts.
Interdits : relier deux filets de Torricelli, relier une goutte à la surface (composantes jamais en baisse sur
`grand-splash`), toucher au volume affiché de l'eau calme.

**Arrêt.** Si la déchirure ne baisse pas d'un tiers après un essai, ranger et documenter, comme R11-A.

---

## R24 · Entendre l'impact (facultatif)

`ui/bubbleSound.ts` fait déjà sonner les bulles qui crèvent, à leur fréquence de Minnaert, dans « Écume et bulles ».
L'étendre aux poches de R18 : une poche avalée de volume V sonne à `3,26 / r`, avec `r = (3V / 4π)^(1/3)`. Cinquante
millilitres donnent environ 140 Hz, le « ploc » grave d'une vague ; les bulles fines font le pétillement. Coupé par
défaut, une seule commande, au plus douze sons à la fois, et silence en pause comme au retour arrière.

---

## À faire trancher par l'utilisateur

1. **En attendant R17 et R18** : laisser en ligne les vitres et les bulles actuelles, ou les couper ? Conseil : garder les
   perles, qui sont bonnes de près, et couper `airPockets`, qui met des bulles au mauvais endroit.
2. **R16** : publier le correctif dès qu'il est confirmé au banc, sans attendre le reste. Conseil : oui.
3. **R19** : les gouttes redeviennent visibles partout. L'image des éclaboussures change beaucoup : à regarder en mouvement
   avant publication.
4. **R23** : les quatre clips peuvent-ils être filmés ?
5. **R20** : quand le Mac est-il libre une demi-journée ?
