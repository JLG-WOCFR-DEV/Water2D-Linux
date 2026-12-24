# Vagues : le bocal qui s'emballe, la Standard qui freine (24 décembre 2026)

Suite de l'[audit du même jour](audit-eau-optique-2026-12-24.md), demandée par l'utilisateur. GTX 1070, 65 536 particules
sauf mention. Rien n'est mesuré sur le M4, la RTX 4080 ou un téléphone. Verdict visuel : à l'utilisateur.

## La cause commune

La correction de densité écarte les particules trop serrées. Elle les déplace sans toucher à leur vitesse : quand elle
les soulève, elle donne de l'énergie que rien ne reprend. Près de la surface elle n'agit que dans un sens. Son effet
s'ajoute à la vague avec un pas de retard et la nourrit.

En Standard, le transfert entre particules et grille freine trop. Les deux défauts se compensaient en partie : retirer
l'un sans l'autre donne une eau qui s'emballe ou une eau qui s'éteint.

## Bocal rond

Nouveau banc `scenario=energy` (`apicCheck`) : pesanteur penchée une seconde, puis eau laissée seule. Il lit l'énergie
et le balancement du centre de l'eau, et échoue si le balancement finit plus large qu'il n'a commencé.

| Essai, inclinaison de 10° | Balancement du centre, première puis sixième seconde |
| --- | --- |
| Avant | 1,5 puis 4,9 mm ; la vague se met ensuite à tourner |
| Sans correction près de la surface | 0,5 puis 0,1 mm |
| Frottement de 0,5 par seconde (retenu) | 1,3 puis 0,8 mm ; 0,2 mm à dix secondes |

- **Écartés** : FLIP nul et poussée des mailles bondées coupée (l'emballement reste) ; confinement de vorticité et
  traitement du verre dans les transferts, essayés sur un tourbillon lancé à la main, qui s'amortit de toute façon ;
  correction dosée de 12 à 100 % (la vague s'éteint ou grossit, jamais
  neutre) ; travail de la correction repris particule par particule (toute l'eau s'arrête en deux secondes).
- **Retenu** : `BOWL_DAMPING`, comme `SLOSH_DAMPING` entre les vitres de l'aquarium. À 0,35 l'énergie des plus petites
  vagues remontait encore. C'est une compensation, pas une loi : le frottement réel sur le verre, estimé par la couche
  limite, est de l'ordre de 0,06 par seconde. Le bocal se calme donc plus vite qu'un vrai.
- **Piste non retenue ici** : avancer les particules au second ordre (`x += v dt + C v dt²/2`) réduit la perte de volume
  de 4,3 à 1,6 mJ juste après le geste. À reprendre pour tous les bacs.

## Amortissement en Standard

Ballottement du bac de 60 cm, amplitude gardée entre les fenêtres 0–3 s et 3–6 s. Théorie : 96 à 97 %.

| Réglage | Amplitude gardée | Eau remuée, laissée seule |
| --- | --- | --- |
| Avant (FLIP 0,7 / 0,5) | 85,6 % | un brassage sur deux se remet à bouillonner après 26 s, niveau +11 mm |
| FLIP 0,8 / 0,7 | 94,1 % | ne se calme jamais, niveau +10 mm |
| FLIP 0,85 / 0,85 | 100,8 % | non essayé |
| Un seul sous-pas | 102,6 % | non essayé |
| **Retenu** | **91,3 %** | calme sur trois brassages, 26 s |

- **Eau rapide seulement** (`livelyFlipGain` 1,25) : le FLIP monte à 0,875 entre 0,075 et 0,3 m/s. L'eau lente garde
  le 0,7 / 0,5 choisi par l'utilisateur le 18 octobre.
- **Pas vers une vitre proche, ni pesanteur penchée de plus de 20°** : sans cela, `crowd-check` retrouvait 9 % de l'eau
  du « bac au repos » dans des mailles trop pleines après un aller-retour à 45°, jusqu'à 1 268 particules dans une.
  Coupé dans l'eau tassée, le renfort laissait le défaut ; coupé près des vitres dans toutes les directions, il éteignait
  la vague (80,6 %).
- **Correction de surface à 60 %** (`surfaceDensityShare`) : c'est elle qui entretenait le bouillonnement. Elle redevient
  entière sur un excès fort (de 0,25 à 0,75 fois la densité de repos).
- **Portée** : Standard et Basse, bacs sans boîte fixe. Haute, Ultra, bocal, aquariums vitrés, fontaine, île et vases :
  inchangés par ce réglage.
- **Prix** : avant la mise au calme, l'eau remuée se tasse un peu plus, 171 mm contre 174 (centile de niveau).
- **Reste** : la moitié de l'écart à la théorie. Aller plus loin demande une correction de densité qui ne crée pas
  d'énergie, pas un autre réglage.

## Contrôles

Avec le réglage final, sur la GTX 1070 en Standard : retours arrière (`rewind`, `calm-rewind`, `tuning-rewind`,
`forces-rewind`, `pulse-rewind`), bocal (`bowl`, `energy`), formes, miel, objectifs, vague solitaire et jets passent.
`crowd-check` passe sur ses quatre scènes ; « Le bac au repos » redressé : 0,9 % de l'eau, 65 particules au plus par maille.
Eurêka : 3,5 % d'écart au volume attendu, contre 5,4 % avant. Coût : 4,06 ms par pas contre 4,13, soit rien de mesurable.

`stack` (pile d'objets) échoue, à l'identique avec l'ancien réglage. Non traité.

`npm run verify` : 1 047 tests.

Atelier : `workshop-ui-check`, `time-travel-check`, `spill-flight-check` et `spill-transfer-check` passent.

`artifact-check` ouvre désormais trois expériences à la fois (`--parallel`), avec les mêmes chargements et contrôles.
