# Vue fluide · 23 décembre 2026

Demande de l'utilisateur, d'après une idée de Granularity (idée seule : le code, GPL-3.0, n'a pas été repris). Quand la
carte ne peut pas simuler et dessiner en 1/60 s, l'image attendait jusqu'à quatre quanta et la caméra tombait à 20 images
par seconde. Désormais l'eau ralentit et la vue reste fluide.

## Ce qui change

- **Caméra immobile** : un lot de quanta tient dans deux rafraîchissements (33 ms) au lieu de 50 ms ou plus.
- **Caméra en mouvement** : le lot est encodé en morceaux, envoyés sur plusieurs images. À chaque rafraîchissement, la
  dernière eau terminée est redessinée depuis la place actuelle de la caméra.
- **Résolution adaptative** : dans ce mode, elle suit le coût des pixels, pas le retard de l'eau.
- **Scènes qui tiennent 60 images par seconde** : rien ne change. Le mode s'active après une demi-seconde trop lente due à
  la carte et se coupe quand la scène tient de nouveau. Une scène juste à la limite garde ses lots entiers.
- `?smooth=0` rend l'ancien comportement, pour comparer.

## Où c'est écrit

- `src/next/liquid/smoothView.ts` : décisions, à partir des seules durées mesurées.
- `src/next/liquid/apic/stepQueue.ts` : file d'envoi du solveur. Un geste ou un réglage demandé pendant qu'un lot attend
  s'applique après son dernier morceau, comme si le lot était parti entier ; une relecture envoie d'abord ce qui attend.
- `ApicSim3d.holdQuanta` : coupe le lot aux étapes du solveur, mêmes calculs dans le même ordre.
- `WaterRenderer.buildWater` : tout ce que l'image tire des particules, à part de la vue. La vue tenue garde sa copie des
  objets et de la flaque.

## Mesures (GTX 1070, eau vive, passages troublés par un autre programme écartés)

| Scène | | Images/s avant | Images/s après | Vitesse de l'eau avant | après |
| --- | --- | --- | --- | --- | --- |
| L'aquarium qui déborde, 1280 × 720 | immobile | 20 | 35 | 0,67 | 0,58 |
| | on tourne | 20 | 60 | 0,67 | 0,36 |
| L'aquarium qui déborde, 1920 × 1080 | immobile | 20 | 31–34 | 0,66 | 0,52–0,57 |
| | on tourne | 18–20 | 60 | 0,61–0,67 | 0,38–0,40 |
| Aquarium aux galets, qualité Haute | immobile | 15 | 26 | 0,51 | 0,44 |
| | on tourne | 16 | 60 | 0,54 | 0,31 |
| Fontaine à vasques | immobile | 30 | 32 | 0,84 | 0,77 |
| | on tourne | 32 | 60 | 0,84 | 0,36 |
| Le canard sous le jet | les deux | 58–59 | 59 | 0,99 | 0,99 |
| Grand splash, Haute | les deux | 59 | 58–59 | 0,98–0,99 | 0,98 |

Vitesse de l'eau : 1 = temps réel. Pendant qu'on tourne, l'eau se renouvelle 19 fois par seconde (Haute) à 30 fois
(Standard) dans l'aquarium. Fontaine : mesurée avant les derniers réglages de seuil.

## Vérifications

- `node scripts/smooth-view-check.mjs` : lot entier, lot en morceaux avec gestes entre deux, et retour arrière demandé en
  plein lot donnent la même eau au bit près ; la vue tenue est l'image de l'eau terminée, à l'octet près. Le contrôle a
  trouvé un défaut, corrigé : l'eau versée pendant un lot effaçait les gouttes isolées de la vue tenue.
- Huit scènes comparées au commit `0b80d09e` : mêmes bits du solveur, images égales à un niveau près sur 12 valeurs au plus.
- `tests/nextSmoothView.test.ts` ; `npm run verify` : 1 038 tests.
- Page réelle : objet ajouté, saisi et lâché, pause, pas à pas, retour arrière, capture, gravité, ralenti, sans erreur GPU.

## Limites

- L'eau change de vitesse quand on commence ou cesse de tourner. À juger par l'utilisateur.
- Pigments et huile : la vue tenue lit la texture du solveur, en avance d'un lot au plus (248 octets sur 256 000 dans
  la vinaigrette).
- Non mesuré sur le M4 ni sur la RTX 4080.
