# Nappe trop dégarnie avant 583 ms

[Bain stabilisé 1,5 s](bain-90.mp4) · [Bain stabilisé 2 s](bain-120.mp4) · [Mesures à 90 ticks](mesures-90.csv) · [Mesures à 120 ticks](mesures-120.csv)

Les films reprennent le protocole de [la comparaison précédente](../2026-11-30-gouttes-etats/README.md) : même geste, 6 000 particules, GTX 1070, Chromium sans fenêtre, un tick à 60 Hz par image. Le mouvement est ralenti six fois, puis douze fois avec un arrêt à 600 ms. Les points orange dépassent de plus de 16 unités le 99ᵉ centile des hauteurs initiales de leur propre bain.

## Diagnostic

Notre nappe portait environ moitié moins de particules que Particles4All pendant toute la retombée, et pas seulement à 583 ms. À 550 ms, Particles4All montre un dôme large sur presque toute la surface, alors que l’aquarium ne formait qu’une bosse centrale étroite.

Le compte exact à 583 ms d’un seul état est chaotique. Sur 16 durées de stabilisation, de 1 à 3,3 s, l’aquarium précédent allait de 0 à 21 particules hautes à cet instant. Un réglage ajusté sur le seul bain à 2 s aurait été du réglage sur du bruit. Les variantes ont donc été jugées sur des moyennes, d’abord sur 8 états, puis sur 16 pour le choix final. Aucun état n’a été gardé à part pour une validation indépendante du réglage retenu.

Les réglages de relâchement seuls déplacent la retombée dans le temps sans la rendre plus nette : chaque particule gagnée à 583 ms en ajoutait environ une demie à 600 ms. Il a fallu augmenter la quantité d’eau soulevée.

## Changements

- **Impulsion du splash** (`src/main3d.ts`) : le rayon dans l’aquarium passe de 88 à 96,8 unités, soit ×1,1. La force (880) et l’impulsion de la boule d’eau ne changent pas.
- **Retombée de la nappe** (`src/shaders/3d/kernels.ts`), avec un poids toujours identique aux deux extrémités de chaque paire :
  - le relâchement du ressort commence dès 0,5 √(g·espacement) et s’achève à 1,25, au lieu de 1 et 1,75 ;
  - la pondération angulaire de la vitesse de descente passe de 30 % à 90 % pour les paires verticales ;
  - une paire relâchée perd aussi sa cohésion de base, mais rien n’est relâché près de la ligne d’eau ni en dessous ;
  - la moitié du mélange XSPH supplémentaire est relâchée entre voisines exposées qui retombent.

## Moyenne sur 16 états du bain

| Particules hautes | 400 ms | 550 ms | 567 ms | 583 ms | 600 ms | 617 ms | Crête | Pointe |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Aquarium précédent | 119 | 32 | 22 | 9,0 | 1,7 | 0,1 | 79,9 | 106,4 |
| Aquarium corrigé | 186 | 62 | 38 | 15,2 | 1,4 | 0 | 90,7 | 113,9 |
| Particles4All, 3 états | 240 | 92 | 60 | 17 | 1,3 | 0 | 85,6 | 112,1 |

Les 16 états vont de 60 à 200 ticks de stabilisation. La référence Particles4All n’existe que pour 60, 90 et 120 ticks. La crête est la 30ᵉ particule la plus haute, la pointe la plus haute ; les maxima sont pris de 200 à 300 ms.

## États filmés

| Bain | Version | 550 ms | 567 ms | 583 ms | 600 ms | 617 ms | Crête | Pointe |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1,5 s | Précédent | 39 | 30 | 20 | 3 | 0 | 83,35 | 108,95 |
| 1,5 s | Corrigé | 70 | 45 | 22 | 0 | 0 | 90,36 | 114,97 |
| 1,5 s | Particles4All | 86 | 56 | 12 | 0 | 0 | 86,29 | 112,56 |
| 2 s | Précédent | 31 | 20 | 9 | 2 | 0 | 80,28 | 105,34 |
| 2 s | Corrigé | 48 | 25 | **4** | 0 | 0 | 90,00 | 114,03 |
| 2 s | Particles4All | 96 | 66 | 23 | 2 | 0 | 87,05 | 113,14 |

Pour les états filmés, la crête et la pointe sont les maxima des 49 images, de 0 à 800 ms.

**Le bain à 2 s ne se rapproche pas de la référence à 583 ms : il passe de 9 à 4 particules hautes, contre 23.** Cet état est le plus bas des 16 avec ce réglage, qui va de 4 à 25. À 550 et 567 ms, la nappe est en revanche plus fournie qu’avant dans les deux bains filmés.

Au ralenti, les 23 particules hautes de Particles4All à 583 ms ne forment pas une nappe. Elles se répartissent sur presque toute la largeur du bassin, juste au-dessus du seuil : c’est la surface entière, encore légèrement soulevée. Dans l’aquarium corrigé, cette surface est déjà redescendue sous le seuil.

## Écarts restants

- **Crête trop haute** : 90,7 en moyenne, contre environ 85,6. Le réglage précédent était trop bas d’environ 5,7.
- **Retour à 600 ms** : les bains à 1 s et 2 s n’ont plus de particule haute à 600 ms, contre 2 pour Particles4All. `scripts/sheet-breakup-smoke.mjs` imposait 1 à 3 particules par bain, sur un seul tirage d’une grandeur chaotique. Il compare désormais des moyennes sur 8 bains (60 à 180 ticks) à celles de Particles4All : de 10,2 à 23,8 particules hautes à 583 ms (17 ± 40 %), et de 0,25 à 3 à 600 ms. Le réglage retenu donne 14,25 et 0,75. L’ancienne nappe dégarnie (8,75 à 583 ms) et les variantes à traîne longue échouent. Les planchers de crête et de pointe des trois bains historiques, ainsi que l’absence de particule au-dessus du seuil de 617 à 800 ms, restent vérifiés bain par bain.
- **Surface soulevée** : le dôme large de Particles4All, à 550 ms et encore visible à 583 ms, reste plus fourni que le nôtre.

## Vérifications

- `npm run typecheck`, `npm run lint`, `npm test` et `npm run build` réussis : 1 279 tests réussis, un ignoré.
- Toutes les mesures ont été prises sur la version compilée servie par Portly, sous Chromium sans fenêtre, sur l’adaptateur NVIDIA réel.
- Le niveau d’eau utilisé pour placer l’impulsion est identique dans les trois bains filmés (97,99, 98,10 et 98,23). Il n’explique donc pas l’écart d’un état à l’autre.
