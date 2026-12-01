# Plan de corrections — bulles, planche et couronne (1er décembre 2026)

Ce plan corrige les défauts relevés sur le lâcher de la planche à 25° filmé à vitesse réelle : [film](/home/legoussejerome/Videos/Water2D/planche-inclinee-bulles-vitesse-reelle.mp4). Les lots s'enchaînent dans l'ordre, un seul à la fois, parce qu'ils touchent les mêmes noyaux et que les campagnes GPU sont séquentielles.

## Constat de départ

Mesuré sur le lâcher de référence : 6 000 particules, bain stabilisé 65 ticks, rendu hybride, planche (type 2) lâchée à 37 unités au-dessus de l'eau, `vy = −160`, `vz = 138`, roulis de 25°, GTX 1070.

| Défaut | Mesure | Origine |
|---|---|---|
| Les bulles sous le bord sortent de l'eau presque aussitôt | 0 à 100 ms sous l'eau (0 à 6 images) ; nées de 3,4 unités sous l'eau à 0,4 au-dessus | Émission unique au premier contact, à 3 à 7 unités sous le point le plus bas, dans le noyau des corps |
| Les bulles flottent en l'air | 11,6 à 17,0 unités au-dessus du niveau mesuré | `kWwStep3` : passage en bulle flottante quand il reste moins de 8 voisins dans un rayon de 28, puis maintien à 5 voisins. Lot bulles du 30 novembre |
| Les gouttes de la couronne ressemblent à des bulles de savon | Rayon jusqu'à 4,5 unités pour une planche de 77 unités ; visibles de 120 à 220 ms | `crownDropRadius` et le shader des gouttes |
| La couronne ressemble à du papier déchiré | Éclats anguleux, quelques images à vitesse réelle | Quads droits entre 32 points de bord |
| Aucun contrôle automatique ne protège la planche | — | Pas de smoke |
| Travail non commité, sans note de revue | 37 fichiers modifiés, 6 nouveaux | — |

Le niveau mesuré (`sim.measuredWaterLevel`) vaut la hauteur des centres des particules du dessus plus un demi-espacement (8 unités). C'est la surface physique de l'eau.

## Lot 0 — Base propre

Commiter tel quel le travail du 30 novembre et du 1er décembre (flotteurs, couronne, sillage, mousse latérale, bulles sous le bord). Vérifié avant commit : typecheck, lint, 1 309 tests (un ignoré), compilation, autotest GPU 3/3, navigation sur quatre scènes, smoke de la nappe.

## Lot 1 — Les bulles s'arrêtent à la vraie surface

**Fichier :** `src/shaders/3d/kernels.ts`, noyau `kWwStep3`.

**Changement :** estimer la surface locale à partir des voisins, le long de la verticale `up` : hauteur du voisin le plus haut plus `0,5 × S`. S'en servir pour deux décisions qui reposent aujourd'hui sur le nombre de voisins :
- une bulle sous l'eau devient flottante quand son sommet atteint cette surface ;
- une bulle flottante est rappelée vers cette surface, au lieu d'être maintenue à 5 voisins.

Les règles à zéro voisin (éclatement) et la transformation de l'écume en bulle ne changent pas. La vitesse de remontée, validée contre Clift, ne change pas.

**Critères, mesurés sur GPU** (robinet ouvert puis fermé, relevé tous les cinq ticks, comme le 30 novembre) :

| Mesure | Avant | Cible |
|---|---:|---:|
| Hauteur des bulles flottantes par rapport au niveau mesuré, médiane | +11 à +15 | entre −3 et +3 |
| Même mesure, 90ᵉ centile en valeur absolue | 14,4 | ≤ 6 |
| Bulles classées sous l'eau dont le sommet dépasse le niveau de plus de 4 unités | 8 % | ≤ 1 % |
| Durée de flottaison médiane avant éclatement | 0,53 s | entre 0,3 et 0,8 s |
| Valeurs non finies, bulles hors du bac, erreurs GPU ou console | 0 | 0 |

Vérifier aussi sans erreur les gravités inversée, inclinée et nulle, et la boule d'eau.

### Résultat du lot 1 — fait le 1er décembre

**Règle livrée** (`kWwStep3`, `src/bubblePhysics3d.ts`) : la surface locale est le voisin le plus haut le long de `up`, abaissé par une calotte sphérique de rayon 40 selon son écart horizontal, plus `0,5 × S`. Une bulle immergée devient flottante quand son sommet atteint cette surface (et qu'elle a au plus 22 voisins). Une bulle flottante est rappelée vers elle à 12 s⁻¹, au plus 60 unités/s, et suit le courant. Sans gravité, l'ancienne règle des voisins reste en place. Le sillage de la planche garde le voisin le plus haut sans calotte, donc son comportement ne change pas.

**Les critères d'origine mesuraient en partie la forme de l'eau.** Le niveau de référence est une médiane sur tout le bac. Pendant l'essai, le robinet remplit le bac (98,6 → 109,8) et soulève l'eau sous le jet, là où sont les bulles. Mesurée à la verticale de chaque bulle (particule la plus haute à moins de 12 unités horizontalement, plus un demi-espacement), l'eau y est à +4,4 à +6 unités au-dessus de ce niveau médian, avec ou sans correctif. Une bulle posée sur l'eau ne peut donc pas tenir le critère de ±3 autour du niveau global. Le voisin le plus haut surestimait aussi la surface locale de +2,5 unités en médiane, et de +6,5 au 90ᵉ centile sur les pentes. Parmi les calottes de 28 à 80, celle de 40 est la moins biaisée : −0,5 en médiane, +1,8 au 90ᵉ centile.

Mesures GPU (GTX 1070, SSFR, 6 000 particules, 90 ticks de repos, robinet 210 ticks puis fermé 90 ticks, relevé tous les cinq ticks) :

| Mesure | Avant (HEAD `0381e672`) | Après | Cible d'origine |
|---|---:|---:|---:|
| Bulles flottantes − niveau médian global, médiane | +13,9 | +4,4 | ±3 — **manquée** |
| Même mesure, 90ᵉ centile absolu | 18,8 | 9,2 | ≤ 6 — **manquée** |
| Immergées dont le sommet dépasse le niveau global de plus de 4 | 7,6 % | 1,6 % | ≤ 1 % — **manquée** |
| Bulles flottantes − surface locale, médiane | +9,4 | −0,6 | — |
| Même mesure, 10ᵉ / 90ᵉ centile | −0,6 / +13,1 | −2,1 / +2,4 | — |
| Même mesure, 90ᵉ centile absolu | 13,5 | 3,8 | — |
| Immergées dont le sommet dépasse la surface locale de plus de 4 | 4,4 % | 0,19 % | — |
| Durée de flottaison médiane | 0,63 s | 0,65 s | 0,3 à 0,8 s — tenue |
| Valeurs non finies, bulles hors du bac, erreurs | 0, 44 hors du bac, 0 | 0, 0, 0 | 0 — tenue |

Gravités inversée, inclinée, nulle et boule d'eau (`&gravity=…`, `&scene=waterball`) : aucune valeur non finie, aucune bulle hors du bac, aucune erreur. À l'image, en SSFR et en hybride, les bulles flottantes forment maintenant un radeau d'écume posé sur l'eau au lieu d'un nuage de points au-dessus.

Typecheck, lint, 1 313 tests (un ignoré) et compilation réussis. Autotest GPU 3/3, navigation sur quatre scènes et smoke de la nappe réussis (14,25 et 0,75, inchangés).

## Lot 2 — Des bulles pendant toute la plongée du bord

**Fichier :** `src/shaders/3d/kernels.ts`, branche planche du noyau des corps (émission actuelle : « A plunging edge briefly entrains air below the hull »).

**Changement :** émettre tant que le bord bas est sous l'eau et descend, et plus seulement au premier contact. Le débit suit la vitesse de descente et la longueur de bord immergée. Les bulles naissent le long du bord immergé, à sa profondeur, avec l'essentiel de sa vitesse. Le total par plongée passe de 6 à une fourchette de 20 à 40, sous les plafonds existants du réservoir (`MAX_WW_SPAWN`, capacité).

Ne pas ralentir la remontée pour tricher : la durée sous l'eau doit venir de la profondeur de naissance et de l'entraînement par l'eau.

**Critères, sur le lâcher de référence :**

| Mesure | Avant | Cible |
|---|---:|---:|
| Bulles émises par plongée | 5 à 6 | 20 à 40 |
| Bulles encore sous l'eau 150 ms après le premier contact | 0 | ≥ 5 |
| Durée médiane sous l'eau | 66 ms | ≥ 120 ms |
| Entrée à plat (roulis 0°) ou planche immobile | 0 bulle | 0 bulle |
| Roulis de −25° | — | Bulles du côté opposé, même nombre à ±30 % |

Livrer le film à vitesse réelle du même lâcher, avant et après.

### Résultat du lot 2 — fait le 1er décembre

**Règle livrée** (`kWwBody3`, branche planche) : après le premier contact, tant que le bord bas incliné (plus de 5°) est sous l'eau, il libère des bulles. Le débit vaut 1 500/s, pondéré par l'inclinaison et par la vitesse d'enfoncement (25 à 200 unités/s), avec 12 bulles au plus par pas. Chaque bulle naît sous le point d'appui le plus bas, donc plus profond à mesure que le bord s'enfonce, et garde 60 % de la vitesse du bord. Le burst du premier contact ne change pas. L'émission est factorisée dans `emitRailBubbles`. La vitesse de remontée ne change pas.

Le bord ne s'enfonce que pendant environ 2 pas après le contact, puis la planche se met à plat : c'est ce qui limite le total.

Mesures GPU (GTX 1070, hybride, 6 000 particules, lâcher de référence, graines 1 à 3) :

| Mesure | Avant | Après | Cible |
|---|---:|---:|---:|
| Bulles émises par plongée, roulis +25° (repos 65 ticks, x = 0) | 5 à 8 | 17 à 28 | 20 à 40 |
| Même chose, roulis −25° | 7 à 9 | 28 à 43 | 20 à 40 |
| Bulles encore sous l'eau 150 ms après le contact | 0 à 4 | 10 à 35 | ≥ 5 — tenue |
| Durée médiane sous l'eau | 0,10 à 0,15 s | 0,15 à 0,22 s | ≥ 0,12 s — tenue |
| Entrée à plat (roulis 0°) | 0, 0, 4 | 0, 0, 4 | 0 — **manquée sur une graine** |
| Planche posée immobile | 0, 0, 2 | 0, 0, 1 | 0 — **manquée sur une graine** |

Sur 24 lâchers (repos de 65 ou 95 ticks, x = −40, 0 ou +40), le total va de 16 à 46 bulles. Il est dans la fourchette 20 à 40 pour 14 lâchers sur 24. La moyenne vaut 29 à +25° et 34 à −25°, soit 19 % d'écart, dans les ±30 % du plan. Le côté qui produit le plus dépend de la position dans le bac (à x = +40, c'est +25° : 43 contre 23), pas du côté du bord.

Les bulles de l'entrée à plat et de la planche immobile viennent du burst du premier contact, inchangé par ce lot : le bain bouge encore, et la pente de l'eau donne au bord une inclinaison relative de plus de 5°.

Film : [`~/Videos/Water2D/planche-bulles-avant-apres-vitesse-reelle.mp4`](/home/legoussejerome/Videos/Water2D/planche-bulles-avant-apres-vitesse-reelle.mp4). À 150 ms, une grappe d'environ 25 bulles reste visible sous le bord, contre aucune avant.

Typecheck, lint, 1 315 tests (un ignoré) et compilation réussis. Autotest GPU 3/3, navigation sur quatre scènes et smoke de la nappe réussis.

## Lot 3 — Gouttes et couronne crédibles

**Fichiers :** `src/bubblePhysics3d.ts` (`crownDropRadius`), `src/shaders/3d/ssfrPass.ts` (dessin des gouttes et de la nappe).

**Changements :**
- gouttes : rayon de 0,5 à 2,2 unités au lieu de 0,65 à 4,5 ; étirement le long de la vitesse jusqu'à ×2 ; teinte d'eau plus dense au centre, pour ne plus lire une bulle de savon ;
- couronne : bord supérieur arrondi entre les secteurs, sans segments droits ni pointes.

**Critères :** rayon dessiné ≤ 2,2 unités ; au moins quatre tailles de gouttes par impact, comme aujourd'hui ; images fixes avant/après à +50 ms et +150 ms du lâcher de référence, pour le ballon et la planche. **Le jugement final est visuel et revient à l'utilisateur.**

### Résultat du lot 3 — fait le 1er décembre, jugement visuel à faire

Dessin seulement (`src/shaders/3d/ssfrPass.ts`, `src/bubblePhysics3d.ts`) : la simulation des gouttes et de la couronne ne change pas.

- **Gouttes :** nouveau rayon de dessin `crownDropDrawRadius`, de 0,5 à 2,2 unités en six tailles, au lieu de 0,65 à 4,5. Le rayon de freinage de la simulation ne change pas. Les gouttes s'étirent jusqu'à ×2 le long de leur vitesse (×1,25 avant). Elles sont dessinées comme des perles d'eau, plus denses au centre, avec un reflet de soleil et sans l'anneau clair qui les faisait passer pour des bulles de savon.
- **Couronne :** chaque point du bord est moyenné avec le suivant. Les dents isolées s'adoucissent, les grands lobes restent, et le bord reste fermé. Son sommet s'estompe de façon irrégulière au lieu d'une coupe droite. Les morceaux déchirés gardent un cinquième de leur hauteur, aux extrémités arrondies, au lieu de lamelles rectangulaires.
- **Conséquence :** le lissage abaisse un peu les pointes de la couronne. L'irrégularité des hauteurs demandée le 30 novembre est conservée, mais atténuée.

![Planche et ballon, avant et après, à +50 et +150 ms](docs/reviews/2026-12-01-planche-bulles/couronne-gouttes-avant-apres.jpg)

Typecheck, lint, 1 318 tests (un ignoré) et compilation réussis. Autotest GPU 3/3, navigation sur quatre scènes et smoke de la nappe réussis.

## Lot 4 — Smoke de la planche, note et bilan

- `scripts/board-drop-smoke.mjs`, sur le modèle de `scripts/sheet-breakup-smoke.mjs`, avec `scripts/webgpuLaunch.mjs` et refus d'un adaptateur logiciel. Il rejoue le lâcher de référence et vérifie :
  - la flottaison au repos après 2 s (hauteur, assiette, vitesse résiduelle) ;
  - la couronne au contact et la part de mousse partant de côté ;
  - les critères des lots 1 et 2.
- Les seuils viennent des valeurs mesurées, avec leurs marges. La note dit lesquelles et précise qu'ils ont été choisis en connaissant les résultats.
- Note `docs/reviews/2026-12-01-planche-bulles/README.md` : mesures, images, limites.
- Mise à jour de `BILAN-2026-11-30.md` : les flotteurs sont branchés.

## Règles pour chaque lot

- Portly pour tout : `portly temp '<commande>' --path <dossier> --timeout 30m`, puis `portly wait <id>`. Le serveur `Water2D/lan` (port 4484) sert `dist/` : recompiler avant chaque mesure GPU.
- Chromium sans fenêtre uniquement, sur le GPU matériel, avec les options de `scripts/webgpuLaunch.mjs`.
- Une seule campagne GPU à la fois.
- Les assertions numériques existantes sont conservées. Un test n'est modifié que si le comportement change volontairement, et le rapport le dit.
- Fin de lot : typecheck, lint, tests et compilation réussis, mesures avant/après rapportées, y compris celles qui manquent la cible.

## Résultat du lot 4 — fait le 1er décembre

- `scripts/board-drop-smoke.mjs` (`npm run bench:board-drop`) passe sur l'arbre actuel. Il échoue sur la compilation d'avant les corrections (`0381e672`) : 5 à 9 bulles sous le bord, bulles flottantes à +9,6 de l'eau, 5,0 % de bulles immergées qui dépassent.
- Note : [docs/reviews/2026-12-01-planche-bulles/README.md](docs/reviews/2026-12-01-planche-bulles/README.md), avec les seuils, les mesures qui les ont fixés, et les limites.
- `BILAN-2026-11-30.md` : les flotteurs sont notés comme branchés.

