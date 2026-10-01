# Caméra qui remonte au passage sous l'eau — diagnostic du 30 septembre

Le symptôme utilisateur précisé est une caméra qui monte au lieu de
continuer à descendre. L'image à l'approche de la sortie de l'eau est un
second sujet, optique, non validé par le correctif de contrôle ci-dessous.
Référence historique :
[contrat de franchissement du 7 septembre](../2026-09-07-camera-crossing-contract.md).
Ce contrat distingue le milieu optique du fondu de paroi ; il n'autorise
pas de modifier automatiquement le regard utilisateur.

## Boucle rouge exécutée avant modification du produit

`tests/cameraCrossing3d.test.ts` exécute les véritables blocs de
`applyCameraMode` et de déplacement de la boucle `main3d.ts` via le harnais
`tests/helpers/cameraApplication3dHarness.ts`. TypeScript les transpile
sans lancer le renderer. `camBasis`, `SwimMotion3D`, collisions, intégration
de vitesse et conversion de mode sont les fonctions réelles ; seuls les
callbacks DOM/rendu sont neutralisés. Si ces blocs sont déplacés, le harnais
échoue explicitement au lieu de tester une copie périmée.

**Portly `tmp_259b4c65`, code 1** : deux échecs, conservation du regard au
franchissement et entrée Nager déjà immergée. **`tmp_b8ace7b2`, code 1** :
trois échecs après ajout du symptôme exact sur le déplacement.

```sh
portly temp 'npm test -- tests/cameraCrossing3d.test.ts' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```

Œil initial `(30,160,70)`, yaw `2,4`, pitch `-1,1`, eau à `150`,
`KeyW` maintenu et pas de temps `1/60`. À la frame 19, malgré Avancer
toujours maintenu, la hauteur remonte de **135,26733266** à
**135,35791519**. Le franchissement réécrit le regard : pitch devient
`+0,36`, donc la composante verticale souhaitée de la marche avant devient
positive. L'inertie amortie retarde de quelques frames le changement du
signe de vitesse ; elle ne cause pas l'inversion.

## Hypothèses classées et cause établie

1. Recadrage automatique d'immersion : yaw/pitch changent même sans GPU.
   Prédiction vérifiée par les callbacks applicatifs réels.
2. Base de caméra qui retourne : right/up devraient changer au passage
   pour une pose fixe. `camBasis` ne dépend ni du niveau d'eau ni du milieu ;
   les contrôles sont bornés avant les pôles.
3. Inversion apparente de réfraction : image modifiée avec pose intacte.
   Cette hypothèse ne peut expliquer la remontée réelle `flyEye.y` rouge
   sans GPU ; elle reste pertinente au second symptôme visuel.

La cause se trouve dans les appels automatiques à `aimUnderwaterSnell3D`
dans l'entrée Nager et le premier passage sous la nappe. Cette fonction
visait le centre du bassin et imposait le pitch `0,36`. L'action volontaire
Recentrer immergé et le preset de visite sous-marine sont distincts.

La scène utilisateur est sauvegardée avant toute modification `main3d`
susceptible de déclencher HMR. Aucun reset, solveur ou shader de surface
n'est inclus dans ce correctif de caméra.

## Correctif de contrôle et validation

Les deux recadrages automatiques sont retirés. Recentrer immergé et la
visite sous-marine volontaire gardent leur cadrage. Les textes Nager
décrivent maintenant le déplacement libre et Q/E, sans promettre un ciel
automatiquement placé au centre.

`tmp_7e887173`, code 0 : lint, build et 30 tests ciblés dans cinq fichiers.
Le parcours réel `tmp_b49f40bf`, code 0, est consigné dans
`qa-camera-r30-after-camera.json` : PBF et Flex, chacun en SSFR et hybride,
avec descente par W, remontée Q, bascule orbite/nage et physique en pause.
La hauteur descend effectivement, la direction du regard reste constante,
les bascules conservent la pose et aucune erreur GPU/app n'est signalée.
Cette suite ciblée ne remplace pas la suite CPU complète finale.

La première suite complète `tmp_bd431f0f` a passé lint/build et 951 tests
sur 952 ; son seul échec était l'assertion de texte WGSL restée sur
`abs(f) <= 0.02`. Elle est actualisée vers la tolérance résolue, sans
modifier le produit ni les oracles numériques GPU. La répétition finale
est justifiée par cet échec de contrôle structurel devenu obsolète.
**Validation complète finale : `tmp_cb57c092`, code 0**, lint, build et
**952 tests dans 135 fichiers**. Le shader produit reste figé au SHA de
la dernière campagne GPU. `git diff --check` est propre et aucune
instrumentation `[DEBUG-…]` n'est laissée dans les fichiers de ce correctif.

## Sortie proche : rouge optique indépendant, 1er octobre

La sonde `probe-surface-r30.mjs` accepte l'argument `proximity` et exécute
le véritable fragment, le solveur HF et le callsite optique primaire. Les
mires contrôlent une nappe plane puis affine, l'œil des deux côtés à
0,001 / 0,01 / 0,05 / 0,079 / 0,081 / 0,1 / 1 unité, les directions vers
la nappe et opposées, les incidences 0 / 40 / 50 / 80 degrés et un opaque
avant/après l'interface. Les références analytiques utilisent les entrées
converties en f32 ; le critère de distance est
`max(5e-5, 1e-4*abs(t attendu))`, propre à ces mires à l'échelle 100.
Les normales, IOR, discriminant de Snell et couverture sont réellement lus
sur GPU ; le masque seul n'est pas l'oracle optique.

`tmp_01e566a3`, code 1, `surface-r30-proximity-red5.json` : 78 échecs sur
235 cas sur le shader antérieur `0f1cb85e…`, sans erreur GPU. Le départ de
recherche à 0,08 saute de vraies interfaces proches ; la tolérance absolue
0,02 accepte aussi un début d'intervalle sans racine, notamment un rayon
parallèle. Le consommateur rejetait ensuite précisément les hits à 0,08.
Ce défaut géométrique explique une disparition d'interface à pose fixe ;
il est distinct de la remontée réelle de caméra et ne prouve pas que toute
apparence inhabituelle de réfraction soit un bug.

Le solveur commence désormais à zéro et cherche un véritable encadrement
de signes. Il réévalue le patch bilinéaire dans la cellule traversée,
avec terme quadratique, puis affine au plus huit fois par sécante protégée.
Seize intervalles et au plus 25 évaluations restent la borne explicite.
Le résidu près de l'œil est calculé localement, avec tolérance adaptée au
résidu initial et un plancher lié à l'échelle des termes f32 ; aucune bande
d'exclusion positive ne remplace 0,08. Un résultat non résolu reste invalide.
Le facteur quatre epsilons est un plancher heuristique local, pas une
borne IEEE démontrée pour toute entrée ou toute échelle.

À l'origine exactement sur l'interface, la convention est air : une
dérivée vers l'eau certifie l'entrée à t=0, le départ vers l'air et la
tangente ne fabriquent pas d'interface nulle. Sur une arête, le sens du
rayon choisit la cellule de départ. Cette entrée certifiée atteint aussi
le callsite optique : un échantillon incident décalé dans la cellule
voisine ne peut lui attribuer eau→air ni produire une TIR artificielle.

`tmp_a74ea82f`, code 1, `surface-r30-proximity-edge-red.json`, révèle deux
racines bilinéaires insuffisamment précises et l'entrée nulle perdue à
l'arête. `tmp_7521ad73`, code 1,
`surface-r30-proximity-edge-medium-red.json`, isole ensuite le mauvais IOR
à cette même entrée ; une tentative de tolérance trop stricte y provoque
également huit misses par arrondi f32 sur grille réelle. Ce sont des étapes
de diagnostic conservées, pas des preuves d'un défaut du backend Metal.

`tmp_b1c3d78a`, code 0, `surface-r30-proximity-edge-green.json` : 261 cas
proches passent, dont sept mires de radiance incident Beer, deux vrais
patchs bilinéaires avec terme croisé, l'arête directionnelle et seize cas
de grille 128 / largeur 440 autour des nœuds 37 et 61. Pour ces derniers,
le résidu indépendant `hit.y-base-hfHeightAt(hit.xz)` est inférieur à
1e-4 ; les deux représentations algébriques ne sont pas déclarées bit
identiques. SHA shader :
`371c7a06c7cd48bc8237432e0cf2b990e7fc602269b88fdafcd687fb2e22aafe`.
Les sondes précédentes des calottes rejetées, Beer conservé, gouttes/jets,
producers et filtres restent vertes dans ce même rapport.

La dernière campagne figée `tmp_79c4bf19`, code 0, rejoue ces oracles dans
`surface-r30-proximity-final2.json`, les quatre parcours applicatifs dans
`qa-camera-r30-after-final-optics.json` (28 captures d'approche dans
`camera-r30-after-final-optics-captures/`) et les vingt interfaces optiques
antérieures dans `optics-r30-proximity-final2.json`. Tous les verdicts
passent, sans erreur app/GPU ; les contextes de campagne sont fermés.
Les rapports shader portent tous le SHA final ci-dessus. L'écart RGB
maximal des sept témoins Beer proches est environ 7,40e-8. La relecture
statique et numérique Astra est favorable dans le périmètre décrit.

## Limites conservées

Les sources primaires, conventions et la matrice détaillée figurent dans
[`RECONSTRUIRE-3D.md`, §9–10](RECONSTRUIRE-3D.md). La recherche bornée ne
garantit pas toutes les racines multiples d'un intervalle ni toutes les
tangences. Les seuils de contact corps en aval à 0,4 restent hors de ce
correctif. Le fondu de paroi et le trajet volumique estimé au niveau moyen,
le verre, la dispersion et l'anneau stylisé ne sont pas refondus.

Les captures applicatives d'approche sont indexées sur le niveau moyen
estimé ; leurs ±0,1 ne certifient pas le côté de la vraie HF locale. Elles
complètent les mires à pose et surface contrôlées, sans les remplacer.
Une qualification globale de tout le rendu sous-marin, de toutes les
familles GPU et de la performance reste distincte de ce correctif ciblé.
