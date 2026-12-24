# Eau, mouvement et optique · audit du 24 décembre 2026

Base `dc00841c` de `fix/water-realism`. Essais locaux sous Linux, Chromium sans fenêtre, WebGPU matériel sur GTX 1070 (Vulkan). La carte était partagée. Les mesures portent sur les résultats numériques. Il faudra une carte libre pour mesurer le coût par image.

**Priorité proposée** — filmer et mesurer une même vague de sa libération à son retour contre la paroi. Le premier front prend de l'avance, puis l'amortissement dépend de la qualité. Pour une évolution visuelle indépendante, commencer par le reflet des objets vus sous la surface.

## Corrections réalisées

### Diffusion et temps simulé

Dans [MatterTransport](../../../src/next/liquid/apic/MatterTransport.ts), chaque échange de pigment et de sel utilisait 1/120 s, même quand un pas complet durait 1/60 s ou 1/240 s. Le contrôle de stabilité connaissait déjà le bon pas. [Un même calcul](../../../src/next/liquid/apic/matter.ts) fournit maintenant le coefficient D × Δt / Δx² au contrôle et au GPU. Il y a un échange par pas complet, indépendamment du nombre de sous-pas hydrodynamiques.

Pour isoler l'erreur, on immobilise les particules et on ajuste artificiellement D à chaque fréquence pour viser 10 % d'échange à la frontière entre deux colonnes en un pas. Sur 16 339 particules, on obtenait 5 %, 10 % et 20 % à 60, 120 et 240 Hz. Après correction on obtient 10 % dans les trois cas, à 2,4 × 10⁻⁸ près en concentration. Ce test amplifie la diffusion. Dans un bac brassé, le transport par le mouvement de l'eau domine et la différence visuelle peut être faible. Les coefficients du sel sont couverts par les tests unitaires. Le profil diffusif mesuré sur GPU est celui du colorant.

Le [test de diffusion](../../../src/next/dev/diffusionCheck.ts) distingue désormais la retenue entière, vérifiée exactement sur les deux mots de la somme, de la division flottante, qui peut donner 0,99999994 à saturation. La récupération des sommes brutes reste réservée au diagnostic. En Haute, 263 504 particules brassées pendant une seconde, restauration exacte et dérive relative maximale du pigment de 2,0 × 10⁻⁷.

La [barre de temps](../../../src/next/ui/TimeBar.ts) reçoit le pas du moteur. À 240 Hz, le premier pas peut maintenant être annulé et la commande recule d'un seul pas au lieu de deux. Le curseur et l'annonce vocale suivent aussi le changement de fréquence. Plusieurs bancs convertissent désormais les secondes à partir du pas actif. Les autres (`bowlCheck`, `solitaryCheck`, `rewindCheck`, `forcesCheck`, `materialCheck`, `fixedObstacleCheck`, `objectivesCheck`, `shapeStack`, `WaveBeach`) passent par `ticksFor(sim, secondes)` depuis la relecture ci-dessous.

### Verre, glace et réflexion interne

- Le [calcul de Fresnel](../../../src/next/render/core/water/03-geometry.wgsl) des liquides est partagé avec les deux faces des vitres et la coque du bocal. À incidence oblique, l'ancienne approximation sous-estimait particulièrement le retour verre → air. Les carrés de rapports éventuellement négatifs utilisent une multiplication, y compris pour la réflexion PBR à incidence normale.
- Lors d'une réflexion totale sur une paroi rectangulaire, le [trajet](../../../src/next/render/core/water/06-shading.wgsl) repart dans le bac, y compris pour la scène à plusieurs liquides. Le nombre d'intersections reste borné.
- En passant de l'eau à la glace, à 80° de la normale, la réfraction peut renvoyer un vecteur nul. Le normaliser produisait une direction invalide. Le rayon réfléchi est maintenant conservé avec transmission nulle. Même précaution si aucune sortie de la bille n'est trouvée dans le budget de rebonds.

[Sonde WGSL](../../../scripts/glass-optics-check.mjs) sur les fonctions du produit avec entrées contrôlées. Pour une vitre sèche d'indice 1,5, la part réfléchie calculée de face reste de 7,84 %. À 60°, elle passe de 10,74 à 17,04 %, et à 80° de 43,40 à 62,51 %. La sonde vérifie aussi la réflexion totale eau → vitre → air à 55° et la glace immergée. Il s'agit du modèle à deux faces 1 − (1 − R)², sans la série complète des réflexions internes. Référence pour chaque interface et l'angle critique dans [PBRT, chapitre 9.3](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission).

## Relecture et compléments (Claude, même jour)

Les six corrections ci-dessus sont validées, sur le code et sur la carte (GTX 1070). La relecture a trouvé trois défauts de plus, corrigés ici.

### Une ligne sur le verre à l'angle critique

La réflexion totale montrait désormais le bac, mais la réflexion partielle juste avant l'angle critique montrait encore la pièce : une coupure nette traversait la vitre. Le rayon de la caméra met maintenant de côté un seul reflet, suivi ensuite dans le bac par le même code (`partialReflection`, `mirrored`, [06-shading.wgsl](../../../src/next/render/core/water/06-shading.wgsl)). Le relais avec l'estimation par la pièce se fait entre 6 et 20 % de réflexion. Même loi exacte et même suivi pour la surface vue de dessous, le bocal, l'huile et les vues sans verre ; sous la surface, la part réfléchie était auparavant perdue.

Coût sur « Le bac au repos », vue d'angle : 2,72 ms par image avant l'audit, 3,3 ms après (deux passages) ; sur « Le galet et l'aquarium », 4,9 et 5,5 ms. Ouverture à froid sans cache de pilote : environ une seconde de plus sur 23 s (trois passages, machine partagée). « Le galet et l'aquarium » change peu : ses vitres suivaient déjà ce trajet.

### L'eau se tassait quand on penchait la gravité

Le cadran de gravité du menu Forces accepte tous les angles. Penchée de 45° d'un côté puis de l'autre, deux fois, l'eau d'un bac ordinaire se tassait. Part de l'eau dans des mailles à plus de deux fois leur contenu, et maille la plus pleine (8 particules semées) :

| | En ligne (`dc00841c`) | Corrigé |
| --- | --- | --- |
| Le bac au repos, penché | 35 %, 1 280 | 1,5 %, 23 |
| Le bac au repos, dix secondes après | 25 %, 1 489 | 0,6 %, 59 |
| Île, penchée | 49 %, 1 845 | 3,0 %, 37 |
| Île, dix secondes après | 19 %, 1 743 | 0,2 %, 19 |

Cause, par dichotomie : `251bdd4c` (13 décembre). Le plafond du bac y devient de l'air sous une gravité vers le bas, ce qui est juste pour des éclaboussures. Mais l'eau penchée s'appuie sur ce plafond, où les particules restent bloquées sans pression pour les repousser. Le plafond redevient solide au-delà de 20° (`OPEN_CEILING_LEAN`). Sous 20°, rien ne change, « Courant de densité » compris (17°).

### Le bocal rond s'entassait de nouveau

Le banc `bowl` était vert le 18 novembre et rouge en ligne : 1 720 particules dans une maille après le geste du visiteur, 26 avant. Cause, par dichotomie : `ecbff4b0` (11 décembre), qui applique la correction de densité après le déplacement des particules, alors qu'elle est calculée avant. Dans le bocal, elle repasse avant ; les particules superposées y sont aussi séparées, comme pour la fontaine. Banc vert à 120 et à 60 Hz, 31 particules au plus.

### Preuves

- Huit scènes (repos, balle, Eurêka, fontaine, île, rupture de barrage, vinaigrette, encre), brassées puis avancées de trois secondes : particules, pression et objets identiques au bit près à la version en ligne.
- Retours arrière (`rewind`, `calm-rewind`, `tuning-rewind`, `pulse-rewind`, `forces-rewind`), jets et diffusion : verts à 60 et 120 Hz (diffusion à 240 aussi).
- [`scripts/crowd-check.mjs`](../../../scripts/crowd-check.mjs) penche quatre scènes et échoue au-delà de 5 % d'eau entassée. La version en ligne y échoue.

### Ce que ces bancs montrent encore, non corrigé

- **Le bocal gagne de l'énergie tout seul.** Penché de 10° d'un côté puis de l'autre, puis laissé droit, son eau accélère : vitesse moyenne quadratique de 0,10 m/s après 5 s, 0,29 m/s après 30 s en ligne (0,24 ici, 0,24 le 10 décembre). Le bac ordinaire se calme (0,04 puis 0,02 m/s). Mesuré avec `?calm=0` ; dans l'application, la mise au calme l'arrête après 12 s sans geste. Cause non cherchée : glissement libre sur le verre ou correction de densité.
- **Bocal en Haute** (262 k) : plus d'amas, mais l'eau gonfle d'environ 4 % après le geste, pour 3 % admis.
- **Eurêka à 60 Hz** : +11,2 % de débordement, pour 10 % admis (+7,3 % à 120 Hz). Avec la correction de densité avant le déplacement, un essai donne +4,4 % à 120 Hz. Piste sérieuse, à requalifier avec les scènes à objets.
- **Vague solitaire à 60 Hz** : la plus petite des deux vagues est 18 % trop lente, pour 15 % admis (13 % à 120 Hz).
- **`fixed-obstacles`** échoue à 60 Hz sur la vitesse au repos. Il échouait déjà le 18 novembre ([bocal.md](bocal.md)).
- **Fontaine à vasques penchée** : un amas isolé de 500 particules environ, 2 % de l'eau.

### Amortissement : la Haute est la plus juste

L'audit laissait la question ouverte. Dans un bac lisse, une petite vague ne perd presque que par frottement visqueux dans la mince couche d'eau au contact des parois. Pour ce bac (60 cm, 18 cm d'eau, ν = 10⁻⁶ m²/s), ce calcul linéaire donne 96 à 97 % d'amplitude conservée sur 3 s, selon la largeur (20 à 40 cm). La Haute en garde 95,5 %, la Standard 85,6 %. C'est donc la Standard qui freine trop. Le calcul ignore la ligne de contact et les impuretés de surface, qui freinent un peu plus une eau réelle.

## Ce que les mesures disent du moteur

**Repos et flottabilité.** Sur le banc Standard à 66 034 particules, la dérive du niveau en dix secondes est de 0,0102 %, sans valeur non finie. L'erreur relative de flottabilité vaut 3,43 %, 1,18 % et 2,11 % pour les masses volumiques de 300, 600 et 900 kg/m³. Le solide à 2 700 kg/m³ coule. Les résultats de flottabilité et de répétabilité sont identiques avant et après correction. Les deux relectures déterministes, avec et sans objets, donnent zéro octet différent.

**Rupture de barrage.** Le [banc](../../../src/next/dev/apicCheck.ts) attribuait 1/120 s aux pas de 1/60 s en Haute. L'écart maximal affiché de 134,42 % provenait en grande partie de ce décalage. Les 13 positions à indices de pas communs sont identiques avant et après correction du chronométrage. La position retenue est le percentile 99,9 % des particules selon l'axe du front, depuis le mur initial. Largeur initiale 120 mm, hauteur 240 mm.

| À 100 ms simulées | Position | Écart à la table locale |
| --- | ---: | ---: |
| Référence interpolée | 183,0 mm | — |
| Standard, 65 255 particules | 206,3 mm | +12,71 % |
| Haute, 262 440 particules | 210,4 mm | +14,95 % |

C'est le pic observé sur les échantillons comparables. Les deux profils passent le seuil actuel de 15 % avec peu de marge en Haute. Ils dépassent la cible de 10 %. La [table du projet](../../../src/next/liquid/spike/scenes.ts) est interpolée. L'article de [Martin et Moyce, 1952, p. 315–317](https://www.math.ntu.edu.tw/~shyue/orch08/benchmarks/lowmach/broken-dam/91519.pdf#page=7) décrit un ajustement temporel à étalement fixé. Notre mesure démarre à la libération numérique, sans recalage. Il faut harmoniser ces conventions avant de conclure à une erreur physique de même ampleur.

En Haute, en ne changeant qu'un paramètre, le pic vaut 13,85 % avec quatre sous-pas au lieu de deux, 14,18 % avec un pas de 1/120 s, 14,95 % sans correction de densité et 14,94 % sans confinement de vorticité. Aucun essai n'atteint 10 %. Les réglages du solveur sont conservés.

**Ballottement.** Bac de 60 cm, profondeur de 18 cm, repos de 2 s puis inclinaison de 0,5 s. Période théorique linéaire de 1,022 s, contre 1,048 s en Standard et 1,049 s en Haute. Le rapport d'amplitude entre les fenêtres 3–6 s et 0–3 s est respectivement de 85,6 % et 95,5 %. Le changement de qualité modifie à la fois la grille, le pas et les paramètres de transfert. Cette mesure seule ne désigne pas le profil le plus fidèle ; voir la comparaison à la théorie plus haut. La mise au calme automatique du produit est inactive sur ce banc.

## Feuille de route proposée

| Ordre | Travail et bénéfice attendu | Critère de décision |
| --- | --- | --- |
| 1 · physique | Faire varier séparément résolution, pas et transfert APIC/FLIP. Enregistrer l'énergie avant et après la correction de densité et la projection. Tester une correction de pression limitée aux zones tassées. | Rapprocher la Standard des 96 à 97 % attendus sur 3 s, à période comparable. Vérifier le retour au repos sur quatre brassages, le volume déplacé par un rocher et un tassement inférieur à 1 %. La [pression seule](n2-pressure-density-2026-12.md) atteignait 4,85 % de tassement. |
| 2 · vague | Mesurer descente, front continu, montée sur le mur et rebond, aux mêmes temps physiques. Comparer plusieurs percentiles pour isoler les gouttes en tête. Reprendre le protocole de libération, puis tester le glissement près du mur. | Viser moins de 10 % sur le front après validation de la référence. Vérifier séparément les [pics de pression de Lobovský](lobovsky.md), les feuilles de thé et le repos. Le glissement libre global a déjà dégradé plusieurs cas. |
| 3 · réfraction | Fait à la relecture : un seul trajet réfléchi, pondéré, près de l'angle critique. Reste à le juger caméra en mouvement. | Faire tourner la caméra sous la surface devant une mire et un objet coloré. Vérifier la continuité de la luminance, l'absence de bande sombre et le coût GPU. |
| 4 · surface | Activer la [reconstruction anisotrope](r8-anisotropic-surface-2026-12.md) sur les crêtes et nappes minces. Évaluer séparément la [tension de surface](r6-r7-oil-capillarity-2026-12.md) sur une goutte oscillante. | Suivre l'épaisseur des nappes, la rupture des jets et la période de la goutte. La reconstruction doit préserver la masse simulée. L'ancien essai généralisé coûtait 2,31 ms sur les jets. |
| 5 · matériaux PBR | Exploiter les cartes de mouillage pour superposer une pellicule diélectrique à la pierre et au bois émergés. L'effet actuel repose surtout sur l'assombrissement et la rugosité. | Suivre le même rocher sec, immergé puis sorti de l'eau, au soleil et sous les LED. Éviter les doubles reflets et vérifier le séchage. |
| 6 · lumière et mélanges | Dévier la lumière directe selon la surface mobile et l'atténuer selon la distance traversée jusqu'au fond. Dans l'huile, chercher les traversées supplémentaires uniquement dans les cellules mixtes. | Vérifier le déplacement des caustiques sous une vague et les reflets dans une couche d'huile repliée. Mesurer aussi le coût du cas eau seule. |
| 7 · usage | Conserver une composition localement avec caméra et réglages. Afficher en mode expert le temps simulé par seconde réelle à côté des images par seconde. | Reprendre une expérience et son angle de vue, puis suivre séparément le mouvement de la caméra et celui de l'eau, y compris en portrait. |

## Reproduire et qualifier

Utiliser Portly pour le serveur et chaque tâche locale, puis attendre son état final. Commandes à exécuter dans les tâches, avec BASE égal à l'URL de développement gérée par Portly.

```sh
npm run verify
node scripts/glass-optics-check.mjs
node scripts/crowd-check.mjs --base="$BASE"
npm run liquid:suite -- --base "$BASE"
node scripts/liquid-spike.mjs 'scenario=rupture-barrage&profile=high&counts=262144' 180 output/dam-high.json --base "$BASE"
node scripts/liquid-spike.mjs 'scenario=slosh&profile=high&counts=262144' 300 output/slosh-high.json --base "$BASE"
node scripts/liquid-spike.mjs 'scenario=dye&counts=16384&quantum=60&seconds=0.5' 180 output/dye-60.json --base "$BASE"
```

Pour Standard, supprimer le profil Haute et demander 65 536 particules. Pour le colorant, répéter avec les valeurs 120 et 240. Pour le barrage en Haute, ajouter séparément à la requête `&substeps=4`, `&quantum=120`, `&density=0` ou `&vorticity=0`.

Vérification locale réussie, dont 1 047 tests dans 137 fichiers. Vite signale le paquet de shaders de 535,92 ko minifié, 155,97 ko compressé. Mesurer le démarrage à froid avant de le découper. Sur aquarium-table, calme, vinaigrette et bocal-rond, lecture de pixels variés et aucune erreur JavaScript ou GPU observée. La validation visuelle, le catalogue complet, le M4/Metal, la RTX 4080 et les téléphones restent à vérifier avant publication.
