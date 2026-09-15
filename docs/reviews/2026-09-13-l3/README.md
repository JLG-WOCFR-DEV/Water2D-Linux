# L3 — les lampes éclairent le rendu Eau calme

13 septembre 2026. Correctif livré localement ; placement/représentation L4, ambiance nocturne L5 et acceptation intégrée Q1 restent ouverts.

## Cause et correction

`HeightfieldRenderer3D.setLights()` était vide. Les lampes sauvegardées étaient présentes mais ne contribuaient à aucun fragment. Le rendu possède maintenant son buffer de lampes, avec compte borné et remise à zéro des entrées supprimées. Sa destruction libère ce buffer.

`src/localLights3d.ts` partage le calcul point/spot avec SSFR et Hybride : positions et directions monde, couleur du packing `light3d`, intensité, portée progressive `1 / (1 + (distance / 140)²)` et cône adouci de 55 à 100 % de son angle. Les lampes éteintes et les distances inférieures à deux unités sont ignorées avant les tests de visibilité. Le shader utilise les triplets RGB existants comme radiance linéaire ; aucun nouveau système d'unités photométriques n'est introduit.

Eau calme applique le diffus au carrelage et aux objets, le spéculaire à la surface d'eau, et l'éclairage aux éléments de décor et aux objets réfléchis. La sous-face de l'eau reçoit aussi le terme spéculaire. Les corps peuvent occulter partiellement une lampe située derrière eux ; seuls les hits avant la lampe sont retenus. Les contributions sont intégrées dans le parcours de rendu existant, sans pas de simulation supplémentaire.

La matrice de capacités autorise désormais la palette et l'inspecteur dans Eau calme. Le rendu Particules conserve son avertissement et les données des lampes.

## Reproduction puis vérification

Le banc [index.html](index.html) utilise le renderer de production, des buffers fixes et un temps constant : **aucun pas de simulation**. Il compare intensités 0/1/3, extinction, suppression et deux directions de spot, en rouge dominant.

`before.json` reproduit le défaut : **zéro pixel modifié** dans les trois scènes, sans erreur GPU. `after-release.json` est le rejeu final sur GPU Apple / metal-3 ; il vérifie aussi la compilation du shader SSFR/Hybride partagé.

| Contrôle | Preuve |
| --- | --- |
| Fond sans eau | Plus de 36 000 pixels modifiés dès l'intensité 1 ; augmentation à 3 |
| Balle visible | 201 pixels modifiés dans le disque de huit pixels centré sur sa surface projetée |
| Scène sous l'eau | Plus de 36 000 pixels modifiés dès l'intensité 1 |
| Reflet de lampe sur l'eau isolé | 3 933 pixels modifiés à 1, 7 479 à 3 ; décor masqué dans cette vue |
| Extinction et suppression | Retour exact à l'image sans contribution de lampe |
| Orientation du spot | Différence mesurée entre visée vers la scène et visée opposée |

La vue spéculaire 7 isole ici le terme local réellement ajouté au rendu ; elle ne remplace pas les captures finales. Le banc décale la balle pour dégager sa surface de la traverse : les essais où le disque mesurait le cadre sont conservés dans `body-occluded-roi.json` et `fixture-occluded.png`. Le premier spot vertical du contrôle spéculaire visait hors du reflet ; `specular-vertical-spot.json` conserve ce résultat, avant orientation explicite vers le centre de l'eau. Aucune borne d'acceptation n'a été abaissée.

![Lampe éteinte sur la balle visible](final-2.png)
![Lampe rouge, intensité 3](final-3.png)
![Lampe rouge sur la scène sous l'eau](final-5.png)

`final-0/1` : fond 0/3 ; `final-2/3` : balle 0/3 ; `final-4/5` : eau 0/3 ; `final-6/7` : reflet local isolé 0/3. Les premières captures `lamp-*` correspondent au banc antérieur avec la balle partiellement masquée.

## Intégration et validation logicielle

Dans l'application, la lampe enregistrée est sélectionnable et son intensité modifiable en Eau calme. Les captures `ui-zero.png` et `ui-three.png` montrent le réglage pendant la pause à **t = 7,38 s**. Le parcours Eau calme → Hybride → SSFR → Eau calme conserve les **6 000 particules**, la lampe et ce même temps. Aucune erreur console GPU observée ; `ui.json`, `ui-hybrid.png` et `ui-ssfr.png` conservent ces preuves.

- Build, lint et suite complète : **805 tests / 113 fichiers**, Portly `tmp_85af4c46`.
- Dernier build, lint et 28 tests ciblés après garde-fou des lampes éteintes : `tmp_fbb37eff`.
- `source-sha256.txt` rattache sources, diagnostic et bundle final aux preuves.

## Limites explicites

L3 livre l'éclairage local, pas une parité de toutes les techniques optiques. Les caustiques et faisceaux volumétriques des lampes SSFR ne sont pas reproduits dans Eau calme. Son occlusion locale traite les corps, pas les rochers ni tout le décor. Le nombre, la taille et le placement visuel des symboles de lampes relèvent de L4. L'ambiance « Nuit » conserve encore trop de lumière globale et relève de L5. Aucun résultat ici ne qualifie C8, le p95 isolé ou les autres familles GPU.
