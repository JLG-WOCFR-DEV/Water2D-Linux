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

- L'eau changeait de vitesse quand on commençait ou cessait de tourner : corrigé, voir « Une seule vitesse ».
- Pigments et huile : la vue tenue lit la texture du solveur, en avance d'un lot au plus (248 octets sur 256 000 dans
  la vinaigrette).
- Non mesuré sur le M4 ni sur la RTX 4080.

## Une seule vitesse · 24 décembre 2026

L'eau changeait de vitesse quand on tournait la vue. Le tableau ci-dessus date d'avant cette correction.

### Causes

1. **Le temps de la carte est partagé.** Immobile : 30 images par seconde. En tournant : 60, dont la moitié ne montre que
   la dernière eau. Ces vues prenaient environ 190 ms par seconde au calcul de l'eau.
2. **Un lot partait sans être compté.** Sept fois par seconde, la lecture des objets attendait sa réponse, puis demandait
   celle de l'eau débordée. Un nouveau lot attendait déjà : cette seconde lecture l'envoyait d'un coup. Son temps était mis
   sur le compte de l'image, estimée à 9,7 ms pour 6 réelles, et l'eau recevait moins que ce que la carte pouvait donner.
3. **La carte se vidait entre deux images** : jusqu'à 20 % du temps perdu, caché en partie par le défaut précédent.

### Corrections

- Les deux lectures sont demandées ensemble, entre deux lots (`pollBodies`).
- La file de la carte garde 5 ms d'avance sur l'image suivante (`QUEUE_MS`, `fillQueue`).
- L'eau joue à **une seule vitesse**, celle que la carte tient en tournant (`SmoothView.speed`). Elle s'ajuste en une
  seconde et demie environ, sans à-coup.
- En tournant, l'image est tracée à 80 % de sa taille ; elle redevient nette dès l'arrêt. Avant, la résolution baissée en
  tournant remontait par paliers, en plusieurs secondes.
- Un calcul reçu par une carte au repos dure jusqu'à un tiers de plus : ce surcoût n'est plus pris pour le prix de l'eau.
- Une scène à qui un peu moins de pixels suffit pour tenir 60 images par seconde garde ses lots entiers (canard sous le jet).

### Vitesse de l'eau (GTX 1070, 1280 × 720, 1 = temps réel)

| Scène | Avant, immobile | Avant, on tourne | Après, immobile | Après, on tourne |
| --- | --- | --- | --- | --- |
| Le galet et l'aquarium | 0,76 | 0,60 | 0,66 | 0,64 |
| L'aquarium qui déborde | 0,55 | 0,40 | 0,43 | 0,46 |
| Fontaine à vasques | 0,77 | 0,36 | 0,61 | 0,59 |
| Le canard sous le jet | 0,99 | 0,99 | 1 | 1 |

L'eau est donc un peu plus lente à l'arrêt : c'est le prix d'une vitesse constante.

### Vérifications

- `node scripts/water-speed-check.mjs` : vitesses comparées à 12 % près, et aucun lot envoyé sans être compté.
- `smooth-view-check` : mêmes bits qu'avant dans les aquariums, vue tenue identique à l'octet près.
- `npm run verify` : 1 041 tests ; `workshop-ui-check` ; page réelle avec gestes, pause, retour arrière, sans erreur GPU.
- Non mesuré sur le M4 ni sur la RTX 4080.
