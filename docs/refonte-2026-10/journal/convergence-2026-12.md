# Étude de convergence 65 k → 262 k → 524 k (12 décembre 2026)

Question : quels écarts du solveur diminuent quand la maille rétrécit (discrétisation, une simulation fine les réduirait)
et lesquels n'en dépendent pas (défauts à corriger dans le code) ? Mesure seulement : solveur et rendu inchangés.
GTX 1070 / Vulkan, navigateur sans fenêtre ; non mesuré sur le M4.

Trois séries par banc :

- **physique constante** : quantum 1/120 s, 2 sous-pas, FLIP 0,7/0,5, seule la maille change ;
- **contrôle CFL** : 524 k avec 4 sous-pas ;
- **réglages produit** : 1/60 s, FLIP 0,2/0,15, ceux de Haute et d'Ultra.

Scripts jetables hors du dépôt : `apic-run.mjs` (bancs `apicCheck` existants) et `scene-conv.mjs`, qui importe le
solveur par le serveur Vite et lit `sim.snapshot()`.

## Résultats

| Banc | 65 k | 262 k | 524 k | 524 k, 4 sous-pas | Verdict |
| --- | --- | --- | --- | --- | --- |
| Lobovský, pic / médiane (capteurs 2 à 5) | 0,54 à 0,74 | 0,70 à 0,73 | 0,82 à 1,05 | 0,76 à 0,83 | converge avec la maille |
| Lobovský, arrivée t* (réf. 2,40 à 2,48) | 2,60 | 2,56 | 2,51 | 2,50 | converge |
| Martin & Moyce, écart max | 10,2 % | 13,5 % | 14,6 % | — | diverge : le front devance l'expérience |
| Eurêka, débordé / volume | +7,3 % | +6,4 % | −0,7 % | — | converge |
| Gros rocher, montée (8,9 mm) | +9,6 | +9,7 | +8,9 | — | converge (11 décembre) |
| Vases, niveau à 30 s (108 prévus) | 100,3 | 95,5 | 87,0 | 104,8 | **pas de pas de temps, pas de maille** |
| Torricelli, trou du bas v/√(2gh) | 0,45 | 0,50 | 0,51 | 0,62 | dépend du pas de temps |

- **Lobovský** : le capteur 1, à 3 mm du fond, reste à 0,47–0,56. Il est plus près du sol que la maille la plus fine.
- **Martin & Moyce** : à 524 k, le front court à 1,44 a contre 1,29 au même temps adimensionné. C'est l'avance connue des modèles
  numériques sur cette expérience (temps d'ouverture de la vanne) ; l'écart grandit avec la maille : biais de la
  référence, pas défaut du solveur.
- **Torricelli** : mesuré avec le plafond de la pompe levé (défaut 2). La moyenne de vx sur le premier centimètre sous-estime la vitesse du jet (bord du trou, contraction).
  Le 90ᵉ centile, lui, passe de 0,78 √(2gh) à 65 k à 1,03 à 524 k avec 4 sous-pas.

## Deux défauts trouvés

### 1. Eau avalée par les boîtes fixes quand une particule franchit trop de mailles par sous-pas

Vases communicants, niveau des branches à 30 s (108 mm prévus) :

| | 65 k | 262 k | 524 k |
| --- | --- | --- | --- |
| 1/120 s, 2 sous-pas | 100,3 | 95,5 | 87,0 |
| 1/120 s, 4 sous-pas | — | — | 104,8 |
| réglages produit (1/60 s, 2 sous-pas) | 97,7 | 46,1 | 30,9 |
| réglages produit avec 4 sous-pas | — | — | 103,0 |

À maille fixe en temps, affiner la maille aggrave l'entassement contre la cloison. Doubler les sous-pas le règle presque
(eau piégée en 30 s : 5,6 → 1,9 mm à 524 k). C'est un défaut de contact avec les boîtes fixes à grand nombre de CFL, pas un
manque de résolution. **Haute et Ultra, qu'on peut choisir sur les vases, perdent la moitié et les trois quarts de l'eau
visible.** Le bac sans boîte fixe (gros rocher) n'est pas touché. Les autres scènes à boîtes fixes (fontaines, Colladon,
Torricelli, canard sous le jet, bocal) restent à vérifier en Haute.

### 2. La pompe plafonne en particules, pas en litres

`PUMP_TICK_LIMIT = 256` particules par bec et par quantum (`materials.ts`). Le commentaire suppose que 0,5 L/s reste loin
du plafond à la maille la plus fine, ce qui ne tient qu'à 65 k : 0,5 L/s demande 154 particules par quantum à 6 mm, 617 à
3,8 mm et 1 234 à 3 mm. À 524 k, Torricelli ne reçoit que 0,31 L/s au lieu de 1,5, et le réservoir tombe de 166 à
78 mm. Plafond levé pour la mesure seulement (8 192, remis à 256 ensuite), la pompe rend 97 % du demandé. Toute scène à
bonde (fontaines, Colladon, canard sous le jet, Torricelli) pompe moins en Haute et en Ultra.

## Décision proposée

- **Pas de mode hors-ligne à 2–4 M** : les écarts qui convergent sont déjà petits à 524 k (Lobovský, Eurêka, rocher).
  Les grands écarts tiennent au pas de temps ou à deux défauts de code.
- **Corrections à faire, dans l'ordre :**
  1. Sous-pas selon la maille dans les scènes à boîtes fixes : fait, voir plus bas (7 en Haute, 8 en Ultra).
  2. `PUMP_TICK_LIMIT` en litres par seconde, ou mis à l'échelle de dx³.
  3. Vérifier les autres scènes à boîtes fixes en Haute après le point 1 (Colladon, fontaines croisées, canard sous le jet
     restent à passer).

## Correction 1 : sous-pas des scènes à boîtes fixes (12 décembre)

Mesure : part des particules dans une maille de plus de 16 particules (le double du repos) après 20 s, sans geste
(`scratchpad conv/fixed-trap.mjs`). Repères Standard : vases 8,1 %, Torricelli 2,3 %, fontaine à vasques 4,7 %,
aquarium qui déborde 23,5 %, plage 3,8 %, bocal 0 %.

Essais en Haute :

| Haute | vases | Torricelli | fontaine | déborde | plage | bocal | île |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2 sous-pas (avant) | 63,2 | 48,1 | 76,4 | 77,0 | 4,5 | 97,2 | 0 |
| 4 sous-pas | 2,1 | 12,8 | 37,8 | 25,5 | 0,3 | 1,3 | 0 |
| 8 sous-pas | — | 2,1 | 3,9 | — | — | — | — |
| 1/120 s en 2 sous-pas | — | 21,3 | 53,4 | — | — | — | — |

Ce qui compte est la longueur du sous-pas rapportée à la maille, pas la fréquence de la correction de densité (quantum
de 1/120 s : pire). Une vitesse limite fixe (1,35 m/s par maille) ne suffit pas à la fontaine, dont les becs vont plus
vite (25,8 % à 5 sous-pas).

**Règle retenue** (`fixedBoxSubsteps`, `ApicSim3d.ts`) : dans une scène à boîtes fixes, un sous-pas ne franchit jamais
plus de mailles qu'en Standard (1/240 s à 65 k). La maille suit la racine cubique du budget : 2 sous-pas en Basse et
Standard (inchangés), 7 en Haute, 8 en Ultra. Scènes sans boîte fixe : sous-pas du niveau.

| règle retenue | vases | Torricelli | fontaine | déborde | plage | bocal | île |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Haute (7), % tassé | 2,4 | 1,9 | 5,1 | 23,2 | 0,2 | 0,4 | 0 |
| Haute, ms par seconde simulée (avant) | 2 843 (1 557) | 3 692 (1 827) | 3 743 (2 738) | 5 808 (2 644) | 1 435 (473) | 2 717 (1 139) | 2 443 (779) |
| Ultra (8), % tassé | 2,7 | 0,9 | 2,1 | 22,4 | — | 0 | — |
| Ultra, ms par seconde simulée | 5 155 | 7 297 | 7 496 | 13 015 | — | 5 253 | — |

Toutes les scènes reviennent au niveau de Standard ou mieux. L'aquarium qui déborde reste à ~23 % comme en Standard
(défaut antérieur, à part). Coût en Haute sur la GTX 1070 : ×1,4 (fontaine) à ×3,1 (île, qui ne tassait pas). Ces scènes
étaient déjà sous le temps réel en Haute sur cette carte ; non mesuré sur le M4.
