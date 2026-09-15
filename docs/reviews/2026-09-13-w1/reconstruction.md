# W1 — calibration du contour et rejeu final

13 septembre 2026. Le rayon standard du contour 2D passe de 27 à 18. La physique et le niveau de la surface ne sont pas plafonnés. Le réglage de laboratoire est renommé « Rayon du contour 2D » et indique son effet visuel. La migration des préférences remplace une seule fois l'ancienne valeur standard 27 par 18 ; les autres rayons sont conservés. Une valeur 27 choisie ensuite est conservée. Une ancienne préférence manuelle exactement égale à 27 est aussi migrée : l'ancien format ne permet pas de la distinguer du défaut.

## Mesure sur un même état physique

`reconstruction-progressive-r27.json` capture les variantes sans avancer la simulation entre les rayons. Après retrait simple, l'aire visible passe de près de 120 500 à 107 879 pixels, pour la référence `900 × 11² = 108 900`. Le rayon historique fait échouer le nouveau contrôle d'aire au repos : **+10,80 %**, Portly `tmp_78450682` (rouge attendu). Le rayon 18 reste sous 1 % d'écart dans ces états sédimentés. Cette aire inclut les débords du noyau de rendu et n'est pas une mesure exacte de volume physique.

Sur la paire jointive, les mêmes 13 particules donnent 1 071 pixels dans la couronne au rayon 18 contre environ 1 650 au rayon 27. La distance maximale d'un pixel de cette couronne au centre de particule le plus proche passe d'environ 22 à 13,88 unités. La poche soutenue demeure ; l'amplification visuelle diminue. Les contours ci-dessous viennent du même état, sans retouche.

![Contour historique, rayon 27](reconstruction-pair-contour-r27.png)
![Contour resserré, rayon 18](reconstruction-pair-contour-r18.png)

## Rejeu final, GPU Apple / metal-3

`reconstruction-progressive-r18.json` : onze cas avec parois prolongées, insertion progressive, **900/900 particules dans chaque cas**, aucune sortie tracée, aucune erreur GPU. Les contrôles existants de densité, volume occupé, pénétration et drainage passent, ainsi que le nouveau contrôle de reconstruction (`tmp_7ae0ab20`). Au repos : 107 930 pixels, soit **−0,89 %**. Après retrait simple : 107 910, soit **−0,91 %**. Aucune particule ni enveloppe persistante au-dessus de la balle seule, des balles écartées ou après libération de la poche.

`reconstruction-open-progressive-r18.json` rejoue les onze cas avec le rebord ouvert de W0 : **900 particules dans chaque cas**, aucune sortie tracée et aucune erreur GPU dans ce rejeu. Cela ne réinterprète pas les anciens essais d'insertion instantanée. La paire jointive conserve 12 particules dans sa coupe ; les deux contrôles avec ouverture se vident. Le verdict W0 zéro-couronne pour toute paire reste explicitement rouge et son ancien script est inchangé.

![Rendu final de la poche soutenue](reconstruction-final-2.png)
![Rendu final après ouverture de la poche](reconstruction-final-3.png)

Les autres captures sont `reconstruction-final-0.png` (repos) et `reconstruction-final-1.png` (retrait simple après deux secondes). L'enveloppe reste continue dans ces captures. Les détails de normales restent visibles dans le liquide ; cette calibration ne prétend pas constituer une validation esthétique générale de tous les réglages, éclaboussures ou niveaux de zoom.

## Validation et limites

- Build, lint, 53 tests ciblés : `tmp_d24e7f87`, vert. Suite complète : **805 tests / 113 fichiers**, `tmp_b70f5ade`, vert.
- Contrôle d'aire : `scripts/water-reconstruction-gate.mjs`, nouvelle borne d'ingénierie ±5 % sur deux états sédimentés sans objet immergé. Aucun seuil physique ou historique n'est affaibli.
- Les fichiers `reconstruction-source-sha256.txt` rattachent le rendu et ses preuves au code et au build local. Le rapport ne qualifie pas les performances sous charge, les autres familles GPU ni C8.

Le correctif borné W1 est livré localement : pression/contact, drainage et calibration du contour. L'acceptation intégrée des interactions et de l'apparence générale reste en Q1. La suite applicative est L3, les lampes du rendu Eau calme.
