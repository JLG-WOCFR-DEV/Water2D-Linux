# Plan : une correction de densité qui ne donne plus d'énergie à l'eau

24 décembre 2026, version 2. Base `6bdae881` (`fix/water-realism`). Écrit par Claude, relu par Neon : **confirmé avec
corrections**, intégrées ici (voir la fin). Rien n'est codé. Suite de [Vagues et bocal](journal/vagues-bocal-2026-12-24.md),
[N2](journal/n2-pressure-density-2026-12.md) et [Lobovský](journal/lobovsky.md).

## Le but

L'eau se tasse en bougeant. Une fois par quantum, S4 (`densityRhs`, `densityShift`, `applyShift`) écarte les particules
sans toucher à leur vitesse. Ce déplacement soulève l'eau et nourrit les vagues. On le cache aujourd'hui par des
freins réglés à la main : `BOWL_DAMPING`, `SLOSH_DAMPING`, `SLOW_VISCOSITY`, `surfaceDensityShare`, un FLIP bas en Haute
et Ultra.

On veut retirer ces freins, garder le volume, et approcher l'amortissement théorique des vagues.

## Ce que les essais passés ont déjà tranché

| Piste | Résultat | Conséquence |
| --- | --- | --- |
| Déplacer avant ou après `g2p`, sous-relaxer | presque rien ne change (un seul brassage) | ne pas y revenir en premier |
| Ne plus corriger la couche de surface | calme, mais 25 % de hauteur perdue | la surface pompe **et** empêche le tassement |
| Références de densité justes, dans les deux sens | 0,2 à 0,4 % de perte, mais l'eau ne se calme plus | mieux mesurer ne suffit pas |
| Densité portée par la pression, 3 s⁻¹ (N2b) | environ 100 fois plus calme, −18,6 % de temps, mais 4,85 % de tassement | bon mécanisme ; la surface, lue trop peu dense, reste tassée |
| Pression et reste par S4 (N2c) | calme **ou** non tassé, jamais les deux | un seuil ne départage pas les deux rôles |
| Travail de S4 repris particule par particule | toute l'eau s'arrête en 2 s | le travail brut de S4 n'est pas le gain net |
| Avancer au second ordre, bocal | énergie potentielle perdue juste après le geste : 4,3 → 1,6 mJ | indice, pas une preuve sur la durée |

Ces essais traitent surtout le tassement une fois produit. **Aucun n'a cherché ce que l'avance des particules y ajoute.**

## L'hypothèse, et ses limites

`g2pParticle` (`apic3d.wgsl`) avance chaque particule par `x + v * P.sim.x`, où `v` est la vitesse **mélangée** : grille
plus part FLIP de l'historique de la particule. Seule la vitesse de la grille sort de la projection de pression. La part
FLIP ajoute un bruit propre à chaque particule, qui peut les entasser. Le pas d'Euler ajoute une erreur de second ordre.
La méthode FLIP d'origine (Zhu et Bridson, *Animating Sand as a Fluid*, 2005) garde la vitesse mélangée comme état, mais
avance les particules dans le champ de la grille.

Ce n'est pas la seule cause : le bocal s'emballait aussi à FLIP nul, et Haute (FLIP 0,2) perd encore 4,15 % à
3 s⁻¹. Il faut donc séparer le bruit FLIP, l'erreur d'Euler et la lecture de la grille près de la surface.

**Second suspect, trouvé pendant la relecture.** Près de la surface libre, des nœuds de la grille n'ont pas de valeur. Le
terme affine n'est alors plus centré : une eau qui monte d'un bloc est lue comme une eau qui se déforme (jusqu'à
−1,8 fois sa vitesse par maille, calcul sur le noyau quadratique). Le centrage existe déjà (`lever`), mais seulement
dans les scènes à boîtes fixes. L'erreur se trouve dans la couche même où la correction pompe. Effet réel non mesuré.

## Étapes

Chaque étape est un interrupteur de banc, coupé par défaut, identique au bit près quand il est coupé. Une seule chose
change à la fois.

### E0 · Rendre la mesure possible

1. **Capture par passe.** Dans le bocal, `applyShift` passe avant `g2p` : `particlesAfterG2p` et `particlesAfterShift` y
   sont identiques. Capturer juste avant et après `applyShift` dans les deux ordres, et à chaque sous-pas, pas seulement au
   dernier.
2. **Bilan** : `ΔEp(S4) = −Σ m g·Δx`, énergies cinétique et potentielle avant et après chaque passe.
3. **Interrupteurs** pour `BOWL_DAMPING`, `SLOSH_DAMPING` (des `const`) et `SLOW_VISCOSITY`, dans `benchTier.ts`.
4. **`scenario=energy`** : accepter `product-base` (ballottement) et contrôler l'enveloppe sur 30 s, pas seulement les deux
   dernières secondes.
5. **`scenario=crowd`** dans `apicCheck` : `crowd-check.mjs` ouvre l'atelier, qui ignore les options de banc.
6. **Mode pression** : retirer le bloc `if (pressureDensity)` inséré par erreur avant la viscosité (`ApicSim3d.ts`).
   Il ne sert que dans ce mode de banc, le produit n'est pas touché.
7. **Témoins** : bocal 10° et 40°, ballottement, `decay` graines 0 à 3, `compaction` 0,9 et 0,4 m/s, `aquarium-table`, en
   Standard et Haute, avec et sans freins.

**Sortie** : la somme des passes retrouve la variation totale à 5 % près. Sinon, corriger la mesure d'abord.

### E1 · Chercher la source

| Interrupteur | Valeur | Effet |
| --- | --- | --- |
| `advection` | `blend` | actuel, `v dt` |
| | `grid` | `u dt`, `u` lue avant le mélange FLIP |
| | `grid_rk2` | `u` relue au point milieu `x + u dt / 2`, repli sur `u` si une face manque |
| `affine` | `raw` / `centred` | terme affine centré partout, comme dans les scènes à boîtes fixes |

- La vitesse d'avance garde le plafond `P.solver.y`. `p.vel` garde la vitesse mélangée. Les contacts suivent le chemin
  réellement parcouru.
- Coder avant le repère `// [spill trace]` : `spillObserver.ts` reprend ce texte tout seul. Ajouter les options à
  `g2pConstants`.
- Le terme `C u dt² / 2` est écarté : `C` est justement faux près de la surface.
- Mesurer chaque variante sur `compaction`, S4 coupée (tendance seulement) **et** à `pressure=3 s⁻¹` avec
  `surfaceDensity=1`, en Standard et Haute ; et sur le bocal à 10° sans frein, 30 s.

| Résultat | Suite |
| --- | --- |
| `compaction` à 3 s⁻¹ ≤ 2 % (4,85 % aujourd'hui), ou le bocal ne grandit plus | passer à E2 avec la meilleure variante |
| Entre 2 et 2,5 % | un second essai à 5 s⁻¹, puis trancher |
| Plus de 2,5 % **et** le bocal grandit encore | hypothèse abandonnée, plan arrêté |

### E2 · La correction courante par la pression

- Meilleure variante d'E1, `densityMode=pressure` à 3 puis 5 s⁻¹. Elle doit tenir seule le tassement.
- S4 ne reste que pour les vrais amas, par la rampe `PACK_BAND` (0,25 à 0,75 d'excès). Elle ne peut pas rattraper un
  tassement de quelques pour cent : N2c dépassait déjà 1 % avec un seuil de 0,02.
- Rendre `setCalm` disponible dans ce mode, puis étendre aux objets et à plusieurs liquides, refusés aujourd'hui.
- La pression ajoutée atteint forcément les objets et la sonde, qui lisent la même pression. Critère chiffré : flottaison,
  Eurêka et sonde pas pires que le témoin d'E0, au repos comme agités.

### E3 · Rembourser le reste : suspendue

À rouvrir seulement si E0 montre un gain net mesurable sur l'énergie **totale**. L'énergie potentielle seule ne convient
pas : elle change à chaque vague, sans erreur. `g2p` occupe déjà ses huit tampons, et tout cumul devrait entrer dans l'état
du retour arrière.

### E4 · Retirer les freins, un par un

`BOWL_DAMPING`, `surfaceDensityShare`, `livelyFlipGain`, `SLOSH_DAMPING`, `SLOW_VISCOSITY`, puis le FLIP bas en Haute et
Ultra. Un frein reste si son retrait fait échouer un critère. `SLOSH_DAMPING` et `SLOW_VISCOSITY` se jugent sur
`aquarium-table` et `debordement`, les scènes où ils agissent. Le FLIP 0,7 / 0,5 de l'eau lente est un choix de
l'utilisateur : ne pas y toucher.

### E5 · Contrôler, puis faire juger

`npm run verify`, `liquid:suite` avant et après, les bancs du 24 décembre, `crowd-check`, retours arrière, débordement, les
41 expériences. Captures et réglages au verdict de l'utilisateur. Aucune mise en ligne sans son accord.

## Critères

| Mesure | Aujourd'hui | À atteindre |
| --- | --- | --- |
| Bocal penché de 10°, **sans** `BOWL_DAMPING` | 1,5 → 4,9 mm en 6 s | l'enveloppe ne grandit jamais sur 30 s |
| Ballottement en Standard, amplitude gardée sur 3 s | 91,3 % | 94 à 98 %, jamais plus de 100 % |
| `decay`, quatre graines, énergie médiane 40–60 s | témoin d'E0 | pas pire, médiane et pire cas |
| `compaction`, Standard | 0,76 % et −0,38 % (N2) | 1 % au plus, en valeur absolue |
| `compaction`, Haute | 1,48 % et 3,58 % (N2) | pas pire que le témoin d'E0 |
| Niveau après `decay`, même centile qu'au repos | témoin d'E0 | à 2 mm du repos |
| `aquarium-table`, repos puis galet | témoin d'E0 | se calme aussi vite, même éclaboussure |
| `scenario=crowd` | témoin d'E0 | pas pire |
| `throughput`, GPU libre, trois paires alternées | témoin d'E0 | pas plus de 5 % en plus |

Un bac brassé est chaotique : toute conclusion sur le calme demande les quatre graines.

## Règles d'arrêt

- Hypothèse abandonnée en E1, ou E2 hors critères : garder la version en ligne, écrire le journal, ne pas ajouter de frein.
  La suite serait alors la mesure de densité près de la surface et des parois.
- Un gain en Standard qui dégrade Haute reste limité à Standard.
- Aucune étape ne passe au produit sans tous les critères de sa qualité.

## Répartition

Claude code et mesure dans un dossier de travail séparé, `feat/densite-neutre`. Neon relit le résultat d'E1 avant E2. Une
seule campagne GPU à la fois. M4, RTX 4080 et téléphones : non mesurés tant qu'ils ne sont pas disponibles.

## Relecture de Neon (24 décembre)

Verdict : confirmé avec corrections. Points revérifiés dans le code par Claude avant d'être repris : capture nulle dans le
bocal et limitée au dernier sous-pas, bloc de pression en double, calme coupé hors `baseline`, `crowd-check` par l'atelier,
huit tampons dans `g2p`, texte repris par `spillObserver`, terme affine non centré (recalculé).

- **Changé** : E0 élargie, point milieu au lieu de `C u dt² / 2`, porte d'E1 jugée sous pression, en Haute et dans le bocal,
  rôle de `PACK_BAND` réduit, E3 suspendue, critères séparés par qualité.
- **Nuancé** : Neon cite 3,77 % pour le seuil de 0,02 en N2c ; c'est à la cadence 4. À la cadence 1, c'est 1,16 %. La conclusion
  tient.
- **Ajouté par Claude après sa relecture, non relu** : l'essai `affine=centred`.
