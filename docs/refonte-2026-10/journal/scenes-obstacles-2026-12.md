# Scènes à obstacles plus rapides, même eau · 30 décembre 2026

Branche `perf/scenes-obstacles`, depuis `modernisation/2026-12`. Lot 4 de l'audit du 30 décembre. Ni itération ni passage en moins :
l'eau est la même au bit près.

## Ce qui a changé

- **Densité entre les boîtes fixes** (`phiImages`, `apic3d.wgsl`) : une particule proche d'une paroi compte aussi par ses images dans
  cette paroi. La boîte la plus proche était recherchée pour chacune des 27 mailles voisines ; elle l'est une fois par particule. Les scènes
  sans boîte fixe gardent l'ancien chemin, le nouveau y changeait les derniers bits.
- **Pression** (`pressureMg.wgsl`) : le multigrille parcourt la grille par blocs de 4 × 4 × 4 mailles, sans division pour retrouver une
  maille, et ne lance que les mailles de la couleur traitée. L'ordre rouge puis noir ne change pas. `smoothLevelCompact`, réservé à la
  qualité Haute, disparaît : toutes les qualités ont le même programme.

## Mesures

GTX 1070, qualité Standard, `compare-builds.mjs --mode solver` : l'eau seule, sans dessin, les deux versions en alternance. La carte
servait aussi à un autre projet (99 % au départ) : seul l'écart entre les meilleures séries est retenu, pas les durées.

| Scène | Temps de calcul de l'eau |
| --- | --- |
| Fontaine à vasques | −15 % |
| Le siphon | −12 % |
| La vanne, Le moulin à eau | −11 % |
| L'écluse, L'île | −10 % |
| La crique | −7 % |
| Le bac au repos, Grand splash | −4 % et −2 %, dans le bruit |

Par programme, sur le moulin : transfert des particules 2,18 → 1,15 ms par pas en Standard, −44 % en Haute ; lissages de la pression
3,03 → 2,54 ms, −10 % en Haute.

**Même eau** : particules et objets identiques au bit près après 60 à 120 pas, un objet lâché et un coup donné, dans 18 expériences en
Standard et 4 en Haute (moulin, crique, grand splash, bac au repos).

## Essayé, non gardé

- Sauter les lectures de paroi des particules loin de toute boîte (`g2p`) : −3 à −5 % de ce programme au moulin et à l'écluse, +10 % à la crique.
- Restriction du multigrille par paquets de quatre : −12 % de ce programme, mais d'autres bits.
- Limiter l'extension de la pression au voisinage des roues : la zone à garder couvre presque toute la grille ; moins de passages
  changerait les forces sur les roues.
- Garder la géométrie fixe d'un pas à l'autre : pas essayé. `fixedGhostP2g` et `fixedGhostFaces` (environ 0,8 ms par pas au moulin)
  lisent les particules et les vitesses du moment ; seule la distance d'un point de la grille aux boîtes pourrait être gardée, avec
  une texture de plus, à refaire quand une vanne bouge.

## Contrôles

`tsc`, `oxlint`, 50 modules de shader, 1 233 tests. Sur la carte : ouverture, retour arrière, moulin, écluse, vanne, siphon, crique,
souffleur, canal d'essai, objets posés, objets contre les vitres. M4 et Safari non mesurés.
