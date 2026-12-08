# Optimisations inspirées de vulkan-fluid-sim (8 décembre 2026)

Suite de l'analyse de `vulkan-fluid-sim` (démo sans licence : idées seulement, aucun code repris). Branche
`perf/vulkan-ideas`. Mesures sur GTX 1070, Chromium headless (Vulkan), 131 k particules ; sur le M4, voir plus bas.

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

## Gardé (identique au bit près sous Vulkan ; sous Metal, voir « Sur le M4 »)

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

## Sur le M4 (8 décembre, Mac mini, Metal)

Une première série, GPU partagé avec d'autres projets, dérivait de 0,5 à 10 % d'une passe à l'autre : inutilisable. La
seconde a attendu un repos strict avant chaque scène (sous 5 % pendant 30 s, aucun navigateur étranger ; 1 % au plus
mesuré) et isolé les deux optimisations : A = banc seul (`2b2c5405`), C = contacts seuls (`effec4a3`), T = queue seule
(A plus le diff de `d2d8392c`), B = les deux. Ordre A C T B B T C A, deux passes par variante, écart entre passes de
0,02 à 0,13 ms.

| Scène | A (ms/quantum) | C | T | B |
| --- | --- | --- | --- | --- |
| Canard | 5,707 | −0,1 % | −0,9 % | −1,0 % |
| Grand splash | 6,670 | **−3,5 %** | −0,5 % | **−2,6 %** |
| Bois et pierre | 6,098 | **−1,8 %** | −0,2 % | **−1,9 %** |
| Lâcher une balle | 5,613 | −0,8 % | −0,8 % | −0,1 % |
| Fontaines croisées | 9,453 | +0,1 % | +1,0 % | +1,4 % |
| Satellite | 12,462 | +0,2 % | +1,0 % | +0,3 % |
| Île | 8,132 | +1,4 % | +0,9 % | +1,3 % |
| Miel | 10,362 | +0,5 % | −0,2 % | +0,1 % |

- **Empreintes** : T est identique à A sur les huit scènes. C (et donc B) diffère de A sur Grand splash, Bois et pierre et
  Lâcher une balle, les trois scènes où des objets touchent le fond ou se touchent ; chaque variante reste
  déterministe. Les contacts sur 64 voies ne sont donc identiques au bit près que sous Vulkan (GTX 1070) ; cause
  probable, non vérifiée : le compilateur Metal fusionne autrement les calculs du code réorganisé.
- **Temps** : les contacts gagnent sur les deux scènes où un objet repose (−0,24 et −0,11 ms) ; la queue du multigrille
  ne gagne rien de mesurable sur le M4 (peut-être +0,1 ms sur deux scènes), alors qu'elle donnait 2 à 4 % sur la 1070.
- **Décision de l'utilisateur** : les deux sont gardées. Les défis des trois scènes dont l'empreinte change sont
  requalifiés sur le M4.
- **Requalification (M4, GPU au repos strict, `b1c3279e` contre `2b2c5405`)** : les trois défis passent dans les cinq
  modes (3 étoiles en `full`, 0 ailleurs). Meilleure crête en `full` : Lâcher une balle identique au bit près, Bois et
  pierre +0,3 mm (33,9 cm pour un seuil de 32), Grand splash −4 mm (24,1 cm pour 9,5). Hors `full`, valeurs identiques
  (Bois et pierre : 10⁻⁷ m). À surveiller, déjà vrai avant : Grand splash laissé seul monte à 6,2 cm, 3 mm sous la
  première étoile.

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
