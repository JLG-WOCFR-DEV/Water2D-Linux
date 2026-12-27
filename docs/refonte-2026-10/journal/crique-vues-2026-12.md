# La crique et les vues de débogage · 27 décembre 2026

Branche `feat/crique`, au-dessus de `feat/immersion`. À juger en local, pas en ligne. Demande de l'utilisateur d'après
[Intertidal](https://github.com/jeantimex/Intertidal) (jeantimex, MIT) : le code a été lu, pas lancé, et rien n'en est copié.

## Ce qu'Intertidal nous apprend

| Idée | Chez nous |
| --- | --- |
| Cinq vues du même instant et une barre de comparaison | Fait : quatre vues dans le menu Vue, barre qui garde l'eau normale à gauche |
| Un seul champ de distance pour l'eau et pour l'image de la roche | Fait : `liquid/apic/rockField.ts`, lu par le solveur et par le rendu |
| L'écume naît de la violence du choc | Fait : `churn`, `08-splashes.wgsl` |
| L'écume en radeau dure plus longtemps que l'écume isolée | Fait : `foamCoverAt` ; seul, l'effet est presque invisible |
| Roche mouillée qui sèche | Fait : film sur un treillis de 96 × 36 × 64, 14 s |
| L'écume d'un choc dur descend sous l'eau en bulles ; l'eau mince et rapide jette de grosses gouttes | À essayer, voir la feuille de route |
| Houle imposée par vagues espacées, plus lentes et plus hautes | À essayer dans la crique |
| 3 millions de particules à demi-vitesse | Écarté : hors de portée du temps réel ici |

Leur documentation annonce environ 12 % de particules coincées dans les creux de la roche. C'est la raison du premier contrôle.

## Vues de débogage

Menu Vue, « Vues de débogage » : Argile (la forme seule), Particules (celles du solveur, puis gouttes, écume et bulles),
Maillage (les mailles du solveur), Mouillage. « Comparer avec l'eau » pose une barre à glisser, aussi au clavier (2 %, 10 % avec
Maj) ; elle marche avec les anciennes vues, pression comprise. Code : `17-inspect.wgsl`, `ui/ViewDivider.ts`. Les pipelines ne se
compilent qu'à la première vue. Regarder une vue ne change pas un bit de l'eau.

**Défauts trouvés grâce à elles, corrigés**

- Dans toutes les scènes à batteur, l'eau était dessinée arrondie, sans toucher la plaque : le lissage de la densité y mêlait
  le vide de derrière. La plaque compte maintenant comme une paroi.
- Dans la crique, l'eau s'entassait au pied des falaises, jusqu'à 56 particules dans une maille qui en tient 8 : la correction de
  densité saute les mailles ouvertes à moins d'un vingtième. Ces particules sont maintenant écartées de la roche et des vitres
  (`applyShift`), et deux fentes de la roche où elle restait pincée sont bouchées. Il reste des pointes
  passagères : 29 particules au plus en Standard, 53 en Haute (174 avant). Le contrôle refuse au-delà de 60. Corriger ces mailles par la pression empirait les choses (109), essai retiré.

## La crique (`crique`, 46ᵉ expérience)

`content/scenes/coveScene.ts` : bac de 1 × 0,66 m, 13 cm d'eau, une vague toutes les 1,25 s, dix blocs de roche fondus ensemble, une
ravine et une vasque. La roche se décrit en quelques nombres (`world.rock`, `liquid/rock.ts`), sans fichier. Fond de sable. Elle
ne descend pas en Légère : la ravine n'y ferait que deux mailles. La boîte réglable y est refusée.

## Vitesse

La crique passait 6,9 ms par image à déplacer ses particules, contre 1 ms ailleurs : avec un batteur, chaque particule refaisait
elle-même le miroir de la vitesse contre l'obstacle. Il est maintenant calculé une fois par nœud, comme sans batteur
(`fixedGhostFaces.wave`). Même eau au bit près dans la crique et sur la plage, qui en profite aussi.

| GTX 1070, Standard, 1280 × 800, carte libre | avant | après |
| --- | --- | --- |
| Calcul de l'eau, par image de 1/60 s | 15,1 ms | 9,8 ms |
| Dessin | 9,7 ms | 9,5 ms |

Soit environ 50 images/s d'après les temps du GPU. M4 et Safari non mesurés.

## Écume

`churn` : l'écume naît là où l'eau est à la fois rapide et cisaillée près de la surface, réglée pour donner autant d'écume en
Standard qu'en Haute. Après 6 s : crique de 600 à 7 200 points en Standard ; grand splash de 760 à 2 450 au plus après 3 s.
Le bac au repos et la plage sans vague restent à zéro. Réglages à l'œil, pas mesurés sur de l'eau réelle.

## Contrôle

`node scripts/cove-check.mjs --base=http://127.0.0.1:<port> [--tier=high]` : douze secondes de vagues sans eau dans la roche ni
perte, retour arrière au bit près, quatre vues distinctes, gauche de la barre identique à l'eau normale.

## Reste

- Ouverture : la roche se calcule en 0,5 s en Standard, 1,4 s en Haute, plus autant pour les fractions de mailles.
- Une liaison GPU manquante laisse l'application sur « chargement » sans rien dire (vu pendant ce travail) : il faut l'afficher.
