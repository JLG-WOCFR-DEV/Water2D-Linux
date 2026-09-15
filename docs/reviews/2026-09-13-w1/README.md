# W1 — contacts et contour 2D corrigés localement

13 septembre 2026. **Le nuage porté au-dessus d’une balle retirée est supprimé dans les essais CPU et GPU.** La [calibration du contour et le rejeu progressif final](reconstruction.md) sont livrés localement ; [Q1](../2026-09-13-q1/README.md) les a rejoués sur Apple (paire jointive W0 toujours rouge). La barre de debug, Eau/Particules, le Splash, le piston et la poussée réglable sont également implémentés dans [I1](../2026-09-13-i1/README.md).

## Correctif local

- La contrainte liquide 2D devient unilatérale : `max(ρ/ρ0 − 1, 0)`. Un manque de voisins à la surface libre ne produit plus une pression attractive. Le gradient, epsilon, les diagnostics signés et l’oracle d’égalité restent inchangés ; la cohésion demeure un terme distinct. Références : [PBF, §4](https://mmacklin.com/pbf_sig_preprint.pdf), [Unified Particle Physics, contraintes unilatérales](https://mmacklin.com/uppfrta_preprint.pdf).
- Suppression du terme artificiel `SCORR_K=50`, devenu redondant avec cette formulation. Le conserver faisait échouer le contrôle CPU 30/60/120 Hz et provoquait des sorties de particules dans le retrait simple.
- Le contact eau/balle conserve la vitesse tangentielle. Le coefficient de friction des solides et le mélange systématique vers la vitesse de surface ne freinent plus artificiellement l’écoulement sur une balle.
- Les huit points de shape matching continuent d’orienter le corps mais leur seconde projection de l’eau est retirée. Leurs petits disques dépassaient la surface circulaire et créaient des bosses invisibles retenant des gouttes.
- Les corrections de densité GPU respectent la frontière des corps à chaque itération, comme sur CPU. Le bind group utilise huit buffers de stockage ; exécution vérifiée sur ce GPU, sans affirmation de qualification sur toutes les familles.

## Boucle de régression

`tests/waterWithdrawal2d.test.ts` reprend l’état sédimenté enregistré en W0, immerge une balle, la retire et attend deux secondes. Le code initial retient 19 particules (Portly `tmp_40ed2a43`, rouge). Pression unilatérale seule : 898/900 particules et contrôle 30 Hz rouge (`tmp_9b45a899`, confirmé `tmp_eab84949`). Sans SCORR : 900/900 mais quatre particules retenues (`tmp_c3663ed6`). Avec glissement : les onze assertions des trois fichiers ciblés passent (`tmp_72672b01`), puis 796 tests/111 fichiers, build et lint (`tmp_8c8f1c36`). Aucune tolérance CPU existante n’a été modifiée.

La comparaison GPU à **insertion progressive identique**, avant retrait du second contact, donne 484 pixels/3 particules sur la balle seule (`unilateral-slip-progressive.json`). Sans projection des huit points : zéro (`no-cluster-progressive.json`). La poche entre deux balles persiste : elle nécessite un test géométrique distinct.

## Une poche soutenue n’est pas un nuage suspendu

Le couple historique a 62 unités entre centres et des rayons de contact de 32 : le passage est fermé. Il forme une petite coupe. Deux contrôles supplémentaires ouvrent un passage de 26 unités : balles déjà espacées au retrait, puis balles écartées **après** formation de la poche. Dans le rapport final contenu, les deux contrôles se vident : zéro particule et zéro pixel liquide dans la couronne après deux secondes.

![Poche entre les balles jointives](contained-8.png)
![La poche se vide après écartement](contained-10.png)

Le gate W0 exigeait zéro liquide même dans cette coupe fermée. Il est **conservé**, avec ses rouges historiques ; il ne constitue pas à lui seul un oracle physique correct pour ce cas. Le nouveau gate exige toujours zéro rétention pour une balle seule et pour les deux cas avec drainage. Il ne plafonne jamais l’eau au niveau initial du bac.

## Compte actif et sorties du bac

Le bac W0 a un rebord ouvert. L’apparition instantanée de deux corps dans l’eau peut éjecter des gouttes. Le traceur diagnostique ajoute une écriture dans la branche de sortie existante, sans changer sa condition : `trace-instant.json` observe une particule à `(820,55 ; −170,75)` allant vers la droite à `706,37` unités/s, hors du domaine de largeur 640. Le compte actif est alors 899. Ce rapport explique cette sortie précise ; il ne prouve pas que toutes les sorties de tous les anciens essais sont expliquées.

Un second banc prolonge explicitement les parois latérales à `y = −2000`, au-dessus des trajectoires balistiques possibles à la vitesse plafonnée. La surface reste libre et les paramètres du liquide sont identiques. **Aucune particule n’est supprimée dans ses onze scénarios** (`contained-instant.json`) ; aucune pénétration mesurée, aucune erreur GPU, maximum huit particules par cellule. La densité intérieure moyenne dépasse la référence de 1,32 à 1,50 %, le volume occupé est distinct de `N × 11²`.

`scripts/water-contact-contained-gate.mjs` vérifie le compte constant, les valeurs finies, les contacts et le drainage. La borne globale de 5 % sur densité intérieure/volume est une **nouvelle borne d’ingénierie W1**, introduite pendant le diagnostic ; ce n’est ni une ancienne tolérance C5 ni une validation d’incompressibilité parfaite. Elle n’autorise pas un changement des assertions C5. Les maxima locaux restent disponibles dans les JSON et ne sont pas assimilés à cette moyenne.

## Limites et prochaine étape

La [passe finale de reconstruction](reconstruction.md) resserre le rayon standard de 27 à 18 et réduit l'aire apparente excessive, sans effacer la poche soutenue. Les onze cas progressifs ont été rejoués avec les parois prolongées et le rebord ouvert. Les performances sous charge, C8, les autres GPU, l'apparence intégrée avec les interactions et l’acceptation ergonomique humaine restent ouverts.

Les exports `projected-*` conservent les dix premiers scénarios GPU avant ajout du cas de libération. `contained-*.png` correspond aux onze scénarios conservatifs. Les comptes peuvent varier entre essais ouverts à cause de l’ordre d’accumulation GPU et des trajectoires d’éjection ; aucune promesse de déterminisme bit à bit.
