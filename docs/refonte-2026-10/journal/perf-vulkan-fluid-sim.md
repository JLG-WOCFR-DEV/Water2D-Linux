# Optimisations inspirées de vulkan-fluid-sim (8 décembre 2026)

Suite de l'analyse de `vulkan-fluid-sim` (démo sans licence : idées seulement, aucun code repris). Branche
`perf/vulkan-ideas`. Mesures sur GTX 1070, Chromium headless (Vulkan), 131 k particules ; le M4 reste à mesurer.

## Le banc

`apicCheck.html?scenario=throughput&counts=131072&scene=<id>` (idée « banc de régression headless ») : après 120 quanta
de chauffe, cinq lots de 60 quanta soumis un par un comme dans le produit, médiane en ms par quantum, temps d'encodage,
et l'empreinte SHA-256 de l'état final (particules, pression, objets). Deux passages donnent moins de 1 % d'écart et la
même empreinte : une optimisation qui garde l'empreinte laisse la simulation identique au bit près.

Le profil par lancement (`scenario=profile`) surestime les petits noyaux : chaque lancement y a sa passe et ses
horodatages, environ 5 µs de plus. Le multigrille y paraissait coûter 2,3 ms par quantum à Canard ; il en coûte environ
1,0 sans profilage. Recalé sur le banc, Canard (6,5 ms par quantum) : P2G 25 %, lissage multigrille 16 % (dont 0,7 ms de
coût de lancement, 240 lancements de 3 µs), G2P 15 %.

`?gpuProfile=1` horodate maintenant aussi les passes du rendu (`render.*`) : 1,7 à 2,8 ms par image, dont 1 à 2 ms de
composition. Le rendu ne limite donc pas la cadence sur ce GPU ; sauter les tuiles vides de l'écran n'a pas été fait.

## Gardé (identique au bit près)

- **Contacts des objets sur 64 voies** (`integrateBodies`, `shapeContacts.wgsl`) : un seul fil parcourait les 256
  échantillons de surface d'un objet pour chaque paroi et chaque paire, huit fois par pas ; une balle posée au fond
  coûtait 0,44 ms par pas en pure latence. Les échantillons sont répartis sur 64 voies ; des atomiques de groupe
  gardent le premier échantillon extrême de l'ordre séquentiel, la voie 0 écrit seule. Même empreinte.
- **Queue du multigrille en mémoire de groupe** (`tailCycle`) : les derniers niveaux (quelques centaines de mailles)
  sont chargés une fois dans 16 Ko de mémoire de groupe, traités derrière des barrières de groupe au lieu d'une
  cinquantaine de barrières sur la mémoire globale, et réécrits une fois. Même empreinte.

| Scène | Avant (ms/quantum) | Après | Gain |
| --- | --- | --- | --- |
| Grand splash | 8,42 | 7,49 | −11 % |
| Bois et pierre | 7,58 | 6,76 | −11 % |
| Fontaines croisées | 10,57 | 10,10 | −4 % |
| Canard | 6,52 | 6,27 | −4 % |
| Miel | 11,95 | 11,64 | −3 % |
| Satellite | 12,50 | 12,24 | −2 % |
| Île | 8,50 | 8,33 | −2 % |
| Lâcher une balle | 6,21 | 6,13 | −1 % |

Mesure alternée avant/après dans la même séance, même empreinte sur les huit scènes. `npm run verify` vert ; scénario
`shapes` d'apicCheck passé (flottaison et rotation des quatre formes).

## Essayé, abandonné

- **Un niveau de plus dans la queue** (32 Ko de mémoire de groupe) : même empreinte, aucun gain ; un seul groupe fait
  alors ce que faisaient les lancements économisés.
- **Coefficients de viscosité précalculés** (Miel) : aucun gain (11,68 → 11,65 ms) et empreinte changée, le compilateur
  ne fusionnant plus certaines multiplications-additions.

## Déjà en place avant cette campagne

Les idées de vulkan-fluid-sim se retrouvent pour la plupart dans le moteur : P2G par tuiles en mémoire de groupe avec
somme entière et vidage qui saute les zéros (P1), queue du multigrille fusionnée en un lancement (S1), particules sur
64 octets sans perte (P9), G2P dans l'ordre des blocs (O2).

## Ce qui reste

- **Lisseur par blocs en mémoire de groupe** sur les grands niveaux : environ 0,5 ms par quantum à gagner, mais le
  lisseur devient un Jacobi entre blocs (la physique change, les défis sont à repasser).
- **Atomiques agrégées par sous-groupes dans P2G** : fonction optionnelle de WebGPU, il faudra une voie de repli.
- Mesurer le gain sur le M4.
