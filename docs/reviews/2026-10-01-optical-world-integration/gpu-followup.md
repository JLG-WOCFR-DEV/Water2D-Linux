# R31-b — campagne du 2 octobre, correctifs et captures

Le composant transmis expérimental B2 et la comparaison B1 sont exécutés sur Apple Metal. Résultat favorable pour ce prototype isolé, pas qualification du renderer produit à pleine population. Les snapshots R31-a sont réutilisés sans simulation : cavité 316 porteurs, deux amas 54, PBF 343 après les douze pas déjà archivés. Le checkpoint `91afbd7` a été poussé avant la première campagne.

## Exécution et critères

| Preuve | Portly | Verdict |
| --- | --- | --- |
| Première campagne, sources initiales | `tmp_d60e2a3b` | Rouge : continuation 45° et source de l'oracle CPU ; `gpu-result-red-1.json` |
| Sonde des quatre reprises à 45° | `tmp_dbfa4eae` | Traversée suivie d'une occurrence tangentielle aval, à environ 3×10⁻¹¹ ; signes et tube monotone certifiés |
| Régressions oracle CPU cavité/deux amas/PBF et deux vrais zéros | `tmp_a01596c7` | Six trajets complets ; seconde racine refusée |
| Seconde campagne | `tmp_67d21536` | JSON rouge malgré code superviseur 0 : sortie PBF décalée ; `gpu-result-red-2.json`. Aucun succès déduit de ce seul code |
| Sonde PBF, champ nodal réel et interpolation indépendante | `tmp_99e62d89` | Résidu du mauvais hit GPU −0,025855, CPU ≈−1,7×10⁻¹⁴ ; cause DDA confirmée |
| Tests géométrie/transport | `tmp_33499f8a` | 38 tests réussis ; typecheck rouge sur une annotation du test, corrigée ensuite |
| Typecheck après correction d'annotation | `tmp_e319b4c5` | Code 0 |
| Régressions primaires sur nouvelle source WGSL | `tmp_520d28f6` | 77 cas verts, code 0, sources figées, zéro erreur |
| Campagne R31-b finale | `tmp_628198f8` | JSON vert et code 0, sources figées, zéro erreur GPU/page |

Le premier lancement du nouveau harnais de régression (`tmp_9a4919fc`) a échoué sur un appel inexistant `snapshotField`, avant vérification des cas ; il a été remplacé par la valeur réellement retournée par `reconstruct`. Les erreurs de préparation de harnais ne sont pas des preuves matérielles rouges du correctif.

Le lanceur R31-b échoue désormais explicitement après sauvegarde d'un rapport rouge. La cause de l'incohérence superviseur/code observée au deuxième passage n'est pas établie ; l'acceptation exige toujours le contenu du rapport, ses oracles, ses erreurs et ses hashes, en plus du statut Portly.

## Trois corrections démontrées

**Départ DDA près d'une face.** `floor(start)` choisissait déjà la cellule correcte juste sous une face, puis une règle de proximité décrémentait une deuxième fois pour une direction négative. Le seed PBF avait `start.z=15,999999046`, cellule 15 devenue 14. La restriction polynomiale utilisait les nœuds du mauvais voxel et donnait une sortie environ 0,43 unité trop loin. La sélection négative utilise maintenant `ceil(start)-1`, conservant le bon côté à une coordonnée exactement entière. Le shader géométrique a changé : ses preuves historiques ne sont pas attribuées au nouveau SHA.

**Résidu avant optique.** Le wrapper contrôlait auparavant la source lors de la continuation, après Snell/Beer. Il pouvait retrouver une frontière 0,4288 unité avant le hit déjà consommé. Un contrôle indépendant de la valeur nodale au hit, borné par le gradient global et le budget de coordonnées f32, refuse désormais un hit manifestement incohérent avant toute loi, absorption ou distance ajoutée. Un test de faux readback au résidu polynomial nul vérifie ce refus et l'absence d'effets optiques préalables.

**Représentation de la source et référence CPU.** Le query f32 peut produire une traversée puis une tangence aval représentant la même racine sur une face. Leur consommation exige les signes stricts, la monotonie sur tout le tube, les normales/milieux concordants et le bracket source ; une autre traversée, une normale discordante, une tangence incidente ou une seconde racine séparée restent refusées. Le journal compte `sourceOccurrences` (2 sur la sortie à 45°), sans événement optique ajouté. L'oracle CPU isole indépendamment la racine par bisection scalaire et bornes de pentes des arêtes des cellules ; son seed certifié dépasse le plancher de coefficients Cardano R31-a. Les tolérances de comparaison demeurent inchangées. L'oracle géométrique R31-a et ses snapshots sont inchangés.

## B1 — comparaison réelle, à paramètres déclarés

[Planche finale](comparison-final.png), [masques](comparison-mask.png), [normales](comparison-normal.png). Dix poses à 192², chacune SSFR et hybride réels : dessus, dessous et rasante sur les trois snapshots, plus intérieur de la cavité. Les mêmes positions, translations, caméras et paramètres sont enregistrés. HF remise à zéro via l'API produit et estimation volumique déclarée ; aucun ajustement au champ monde.

Lecture visuelle des captures :

- SSFR conserve les amas détachés et une couverture intérieure pleine, mais ses contours restent liés aux splats/au filtrage écran ; les normales diffèrent de l'interpolant monde.
- HF représente un niveau de surface et ajoute une couverture plane liée à son reset volumique, même pour des amas suspendus. Depuis la cavité ou par dessous, elle ne représente pas la succession complète des volumes eau/air.
- Le champ monde révèle la poche intérieure par la longueur liquide, conserve les deux amas séparés et donne des contours arrondis dépendant du champ nodal. Il est un diagnostic géométrique, sans verre/éclairage de beauté natif.
- Les montants opaques de l'aquarium masquent les captures natives ; le champ monde sans ces montants reste visible. Les IoU ne sont donc pas des seuils de conformité produit : ils mêlent occlusion, représentation, rayon de splat et lissage. Exemple cavité au-dessus : 0,723 SSFR et 0,691 hybride ; amas au-dessus : 0,497 et 0,228. Aucune conclusion FPS ou convergence vers une surface continue n'en découle.

La colonne monde de la planche finale est une longueur liquide colorée, pas un beauty render. Les trois colonnes ne constituent pas une égalité radiométrique : IOR, Beer natif artistique, occlusion et termes exclus sont consignés.

## B2 — chemins suivis et statuts explicites

[Planche de transmission](transmission.png). 19 mires : couches planes 0/30/45°, IOR égaux, sigma nul, receveur noir, TIR suivie, origine eau/frontière, limites, invalides, opaques et ambiguïtés. Elles réussissent leurs critères ; critique, tangences et racines proches gardent les refus attendus. Dix chemins cavité/deux amas/PBF ont des oracles distincts sur les vrais nœuds GPU ; 18 cas de parité utilisent les helpers WGSL produits avec IOR exactement déclaré.

| Image 96² | Complets | Limite de chemin | Continuation refusée |
| --- | ---: | ---: | ---: |
| Cavité au-dessus | 9 151 | 55 | 10 |
| Cavité depuis l'intérieur | 9 216 | 0 | 0 |
| Deux amas au-dessus | 9 196 | 18 | 2 |
| PBF au-dessus | 9 156 | 50 | 10 |
| **Total** | **36 719** | **123** | **22** |

127 229 queries géométriques pour ces images, chaque trajet borné à 8 événements/32 queries/4 essais. Les pixels refusés et les chemins atteignant la borne sont affichés distinctement ; ce sont des limites connues, pas des résultats complets. La composante transmise exclut les réflexions non-TIR, les caustiques et la diffusion. Beer utilise uniquement les segments effectivement suivis, avec facteur de radiance lié à l'IOR ; le vide des poches ne s'ajoute pas à la longueur d'eau.

## Ressources et provenance

Devices natifs, comparaison monde et transmission créés/détruits séquentiellement. Pic GPU explicite : 32 656 208 octets pour chaque renderer natif, 584 552 pour chaque instance monde 33³ ; plafond de harnais 64 Mio, module monde 16/32 Mio conservé. Les pipelines, swapchains et surcoûts pilote n'ont pas de taille comptée ; aucune borne mémoire matérielle globale ni OOM revendiqués. Copies hôte et comptes JS sont consignés séparément dans `cpuMemory`.

| Source finale | SHA256 |
| --- | --- |
| Géométrie WGSL | `f17d8e10e49e60c369494c21bef5edc18380616f9f9581231f8d8b1c142ed7d9` |
| Transport | `336ec6e2fb8b2569435ca518a33bd6767258a43c195bfeab3517caa733c9e593` |
| Harnais navigateur | `1b83a8b808ca0336b3c00c061e5b261c28394007f14de497703b63d42719e9f9` |
| Oracle B2 | `ffa17ce8ce5f3491504f929e7d1c5cf2dfa3b89514f9cab58fd43a9672aadd78` |
| Lanceur | `36418b433e677a05ad8f83d919fe5131e46ba91242f3e82e5a1eb7e12e1f6f8d` |

Le dossier conserve les rapports rouges et leurs images, les deux sondes de cause, les régressions et 130 images du passage final. Sources et snapshots avant/après sont hashés dans les rapports. Le rapport historique R31-a n'est pas écrasé, et aucun pas PBF supplémentaire n'a été produit par ces régressions.

## Portée de la livraison

R31-b apporte une comparaison matérielle et un consommateur optique monde borné. Aucun import du module dans les renderers produit, aucun nouveau solveur, pleine population, temporalité, verre/corps généralisés, autre famille GPU, p95, OOM ou déploiement. Les acquisitions R30 et le snapshot R31-a restent conservés. Le serveur Portly :4186 a été retrouvé arrêté puis remis en marche par son entrée existante ; les autres projets n'ont pas été touchés.

Le contrat de matière/encre peut maintenant s'appuyer sur ces preuves pour ses expériences isolées. Une encre 3D visible dans le produit demande encore un propriétaire volumique accéléré, une reconstruction de composition complète et ses intégrales d'absorption ; une teinte SSFR ne remplit pas cette exigence.
