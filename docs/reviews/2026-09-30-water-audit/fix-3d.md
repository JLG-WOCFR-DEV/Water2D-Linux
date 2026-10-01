# Correction 3D — 30 septembre 2026

Sol, après diagnostic Astra (`diagnostic-3d.md`). Aucun solveur, preset,
simulation, UI ni allocation de renderer modifié dans ce sous-lot.

## Défauts reproduits avant correction

Portly `tmp_9391db58`, sortie **1 attendue** :

- Fragment SSFR/hybride réel, scène opaque synthétique connue : œil
  `(200,50,0)`, rayon `(-1,0,0)`, nappe `y=100`, bassin
  `(-100,0,-100)…(100,200,100)`, opaque à `t=300`.
  Candidat SSFR `raw=sm=150`, supprimé sous la nappe : radiance sèche
  `(0.600000,0.500000,0.400000)` ; aucun candidat : radiance absorbée
  `(0.096765,0.243901,0.309229)`. Écart maximal **0,503235**.
  L'oracle Beer indépendant donne un trajet d'eau de 200 et une erreur
  **1,83e-8** pour le pixel sans candidat.
- Préfixe optique extrait exactement de `termRefract` exécuté en compute :
  les quatre angles `0/40/50/80°` depuis une caméra extérieure sous la
  nappe utilisent à tort `eta=1/1,33` ; une goutte aérienne vue dessous depuis
  une caméra immergée utilise à tort `eta=1,33`.
- `termRefract` réel avec mire de matériaux et intersections réelles :
  sphère émergée, premier hit à `y=140`, absente de la transmission ; un
  cadre à `y=180`, derrière la sphère, apparaît devant elle. Cadre à `y=120`
  déjà correctement prioritaire.

Preuve : `probe-3d-red.json`, SHA du shader
`3b5677f3612d9b6a468e393367ef9af939f34416c5e3521aa8b80fb7a6d7eb42`.
L'essai `tmp_1440c91a` a été interrompu par le rechargement Vite avant
résultat ; la fixture neutralise désormais le client HMR.

## Changements

Dans `src/shaders/3d/shade.ts` :

- `surfaceComposed` est publié uniquement lorsqu'un matériau liquide est
  réellement composé. Un candidat supprimé, occulté ou rejeté par
  `punchWall` ne neutralise plus l'absorption du trajet œil→opaque. Le
  fallback de nappe reste possible après un rejet de matériau particulaire.
- `resolveWaterInterface` observe le milieu **juste avant l'interface**,
  dans le volume du bac et sous la hauteur HF locale, indépendamment de la
  caméra et de la normale qui fait face au rayon. Il exige aussi une
  **sortie** vers l'air selon la normale géométrique du guide HF, non
  orientée face au rayon : une peau SSFR reconstruite sous le guide ne
  transforme ainsi plus une entrée descendante en sortie eau→air. Une
  goutte au-dessus de l'eau reste air→eau. La normale finale orientée,
  `eta`, `cosI`, `k` et le
  rayon sont résolus ensemble ; la même résolution alimente Fresnel et
  `termRefractResolved` après la dernière modification de normale.
- `camUnderwater` utilise `fond < y < hauteur locale`. Le plan appartient
  à l'air ; le fondu caméra reste réservé aux effets continus.
- `sceneHitCol` partage le parcours des corps, rochers et assets entre
  réflexion intérieure et transmission. Les opaques se concurrencent au
  premier hit ; seules les traces dans l'eau ajoutent les parois/fond du
  bassin. Le trajet réellement immergé est intégré, au lieu d'assimiler
  toute distance au premier hit à de l'eau.
- Une vraie sous-face reflète le bassin avec ses corps/rochers/assets,
  conserve la TIR, et transmet les corps émergés dans la fenêtre de Snell.
  `k<=0` n'ajoute plus de lumière transmise dans l'anneau. Le trajet
  incident est aussi absorbé lorsque l'œil est extérieur mais que le rayon
  traverse de l'eau avant cette interface.

## Complément écume borné

Autorisation root après les autres témoins verts. Compute du **vrai**
`cutPlaneFoam`, caméra `(-200,50,0)`, coupe active, bord `x=-100` :
Portly `tmp_d88264ea`, sortie **1 attendue**, montre `foam=1` au fond,
dans le volume et au-dessus de la surface. Preuve
`probe-3d-cut-foam-red.json`.

Le terme est désormais borné à la ligne d'eau HF locale : pleine
contribution jusqu'à 5 unités, fondu nul à 18 unités. Ces bornes reprennent
la bande de ménisque existante ; aucun bruit, énergie ni dynamique ajouté.
Ce témoin établit le défaut du terme, sans attribuer à lui seul tous les
liserés des captures utilisateur.

## Vérification finale sur GPU

Premier ensemble vert : Portly `tmp_db958af1`. La revue de vraie
application a ensuite révélé un trou de classement pour une peau SSFR
reconstruite sous le HF, non couvert par les premiers témoins.

Portly `tmp_9bd47cb9`, **sortie 1 attendue** : interface reconstruite
`world.y=95`, guide `y=100`, caméra dessus, rayon descendant, angles
`0/40/50/80°`. Les quatre cas avaient `eta=1,33`, et les deux derniers une
TIR erronée. Preuve : `probe-3d-reconstructed-top-red.json`.

Après ajout du test de sortie géométrique, Portly `tmp_22d60e01`,
**sortie 0**, Chromium headed fermé à la fin.
Adapter **Apple M1 Pro, Metal, non fallback** ; zéro erreur WebGPU.
Preuve complète : `probe-3d-green.json`, SHA du shader
`fea26f37215eaf3bbd19f2397b1c32f1b05d66c8619d4be3978f3e063741fdb4`.

| Témoin | Résultat |
| --- | --- |
| Candidat supprimé vs masque vide, trajet 200 | Pixels identiques ; erreur oracle 1,83e-8 |
| Opaque `t=125` avant candidat `t=150`, trajet 25 | Pixels identiques ; erreur oracle 2,94e-8 |
| 20 interfaces : dessus/dessus reconstruit sous le guide/dessous intérieur/dessous extérieur/goutte × 4 angles | Rayons, eta et k conformes ; TIR à 50/80° seulement eau→air |
| 6 seuils caméra : surface ±0,001 et exactement sur le plan, vagues 0/+10 | Sous le plan seulement, suit la vague locale |
| 3 transmissions : sphère seule, cadre avant, cadre derrière | Corps visible ; occlusion du premier hit correcte, erreur 1,20e-8 |
| 16 écumes de coupe : fond/volume/ligne/air, vagues 0/+10 | Zéro hors bande, ligne ±5 conservée, vague suivie |

Commande de reprise **sous Portly, en séquence GPU exclusive** :

```sh
portly temp 'node docs/reviews/2026-09-30-water-audit/probe-3d.mjs http://127.0.0.1:4186 docs/reviews/2026-09-30-water-audit/probe-3d-green.json' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait <job-id>
```

La fixture fragment conserve le vrai `fs` et ses décisions d'eau, remplace
seulement la scène opaque par une profondeur/radiance connue, puis omet
verre et tonemapping pour lire la radiance linéaire. Les témoins de
transmission conservent les vraies intersections sphère/BVH et remplacent
seulement les couleurs de matériau par des mires. Les oracles Snell,
Beer, sphère/plan et seuil strict sont calculés indépendamment côté JS.
Il ne s'agit pas d'une qualification des assets du canard, de tous les
parcours d'une scène agitée, d'une performance p95 ou d'une acceptation
visuelle produit. La capture de vraie application et la suite CPU restent
à l'orchestrateur.

## Limites conservées

L'intersection HF à trois itérations et la représentation AABB du trajet
volumique restent les approximations antérieures. Les témoins ne prouvent
pas la convergence d'une nappe fortement agitée ni une intersection rasante
arbitraire. Les vues debug peuvent encore représenter seulement les
candidats SSFR plutôt que toute la nappe composée en vue finale. Aucun
commit, push ou déploiement réalisé.

Le sens géométrique est celui de la surface libre du guide HF, ou du plan
horizontal lorsque ce guide est indisponible. Il ne constitue pas un modèle
de doubles interfaces verre/eau des parois ni une géométrie fermée pour
chaque noyau SSFR. À une paroi SSFR coupée, un point incident hors du bac
reste air→eau ; un rayon strictement horizontal ne devient pas une sortie
de surface libre. Les interfaces latérales fortement inclinées et leurs
indices ne sont pas qualifiées par ces témoins. Leur correction éventuelle
doit distinguer explicitement la frontière libre de la frontière de paroi,
plutôt que réutiliser la normale écran orientée comme preuve du milieu.
