# Bulles d’air 3D plus réalistes

![Avant / après sous le robinet : en haut l’ancienne version, en bas la nouvelle ; à gauche robinet ouvert, à droite 80 ticks après fermeture](avant-apres-panache.png)

Ce lot porte sur les bulles du réservoir de whitewater 3D, rendues par SSFR. Le modèle commun est dans `src/bubblePhysics3d.ts`. Les noyaux d’émission et de mise à jour (`kWwEmit3`, `kWwBody3`, `kWwRock3`, `kWwStep3`) et le rendu `wwBillboardProgram` réutilisent le même WGSL.

## Échelle

Une unité de l’aquarium est lue comme 1 mm pour la taille des bulles. La gravité du solveur vaut 1 400 unités/s², contre 9 810 mm/s² dans la réalité. L’eau simulée bouge donc √(9810/1400) ≈ 2,65 fois plus lentement qu’un vrai aquarium. Les vitesses des bulles suivent le même facteur, pour rester cohérentes avec le mouvement de l’eau.

## Modèle

- **Taille** : chaque bulle porte son rayon, de 0,5 à 6 mm, codé dans son type. La simulation et le rendu utilisent le même. Les rayons suivent une loi N(r) ∝ r^-2,5, avec un rayon médian d’environ 0,7 mm. Les bulles nées d’un jet qui plonge restent sous 3 mm.
- **Vitesse limite** : courbe de l’eau du robinet contaminée de Clift, Grace et Weber, avec la loi de Mendelson au-delà de 3 mm. Elle donne environ 0,10 m/s à 1 mm de diamètre, 0,21 m/s à 3 mm et 0,25 m/s à 10 mm. La bulle suit le courant, et sa vitesse relative s’ajuste à la vitesse limite avec un temps v/(2g).
- **Trajectoire** : droite sous environ 1,6 mm de diamètre. Au-delà, elle oscille en zigzag puis en spirale à partir de 3 à 5 mm. Sa longueur d’onde vaut environ dix diamètres (Strouhal 0,1).
- **Forme** : aplatissement de Wellek, à volume constant, selon la verticale du monde. Les bulles de plus de 3 mm de rayon oscillent.
- **Surface** : arrivée à la surface, la bulle flotte comme un dôme transparent, de 0,15 à 3 s selon sa taille et le hasard. Puis elle éclate : elle devient une gouttelette de jet lancée à une hauteur d’environ 45 mm / r, limitée à 60 mm, avec une ou deux gouttelettes latérales.
- **Dissolution** : les plus petites bulles disparaissent en quelques secondes, les grosses en environ 40 s.
- **Sources** : jet du robinet qui plonge, air piégé par les vagues, et désormais objets et rochers qui entrent dans l’eau. Ces deux derniers lâchent des bulles dans leur sillage tant qu’ils sont à moins de 2,5 rayons de profondeur. Plus profond, ils n’en lâchent plus. Les bulles ne naissent plus dans un jet qui tombe ni dans une nappe au-dessus de la ligne d’eau. Une bulle qui s’y retrouve éclate.
- **Bac** : les bulles restent à l’intérieur des parois et du fond.

## Correction de la vitesse du courant

Au repos, le tampon `velBuf` affiche −31,6 u/s pour les 20 % de particules les plus hautes, alors que leur déplacement réel est de −0,01 u/s. Il contient déjà l’accélération de cohésion et de XSPH du pas suivant, que la pression annule ensuite. Les bulles et l’écume sont désormais portées par `velOld`, la vitesse du déplacement réel du pas. Avec l’ancien tampon, les bulles montaient trois à six fois plus lentement que prévu près de la surface. L’écume y était aussi tirée vers le bas.

## Mesures GPU

GTX 1070, Chromium sans fenêtre, aquarium de 6 000 particules stabilisé 90 ticks : splash, robinet ouvert de 2 à 5,5 s, puis fermé jusqu’à 7 s. Relevé toutes les deux images.

| Rayon (mm) | Glissement vertical mesuré (u/s) | Modèle (u/s) |
|---|---:|---:|
| 0,5–1 | 53,7 | 47,5 |
| 1–2 | 77,9 | 76,0 |
| 2–3 | 86,0 | 84,7 |
| 3–4 | 84,7 | 87,4 |
| 4–5 | 90,0 | 92,6 |
| 5–6 | 87,4 | 96,8 |

Le glissement est mesuré par rapport à la vitesse du fluide du snapshot, qui contient le biais décrit plus haut. Il n’est donc qu’indicatif. Après la fermeture du robinet, les bulles montent en moyenne à 55 u/s par rapport au monde. Pendant le splash et sous le jet ouvert, l’eau qui plonge les entraîne d’abord vers le bas : −14 et −3 u/s en moyenne.

Les bulles flottent 0,53 s en médiane avant d’éclater (2,7 s au maximum), pour 787 éclatements mesurés. Aucune valeur non finie, aucune bulle sous l’eau hors du bac, aucune erreur GPU ou console.

![Jet du robinet : ancienne version ouverte puis fermée, nouvelle version ouverte puis fermée](avant-apres-jet.png)

## Limites

- **Réservoir** : sous le robinet ouvert, les bulles occupent jusqu’à environ 3 000 places sur les 4 000. Embruns et écume restent présents mais partagent le reste.
- **Bulles fines** : un rayon médian de 0,7 mm reste petit à l’écran. Une bulle de moins de 1,3 unité est dessinée à 1,3 unité, atténuée selon sa surface réelle.
- **Non modélisé** : coalescence, fragmentation, effet des bulles sur l’eau, collision avec les objets mobiles.
- **Rendu** : les bulles n’ont pas de vraie réfraction propre. Dans le rendu heightfield, seule la surface d’eau réfracte celles qui sont sous l’eau.
- **Caméra sous l’eau** : les bulles situées entre la caméra et la surface ne sont pas dessinées. Cette règle d’occultation était déjà là avant ce lot.
- **Autres scènes** : avec 12 000 particules dans le bac plein, le robinet ne coule pas, donc aucun panache n’apparaît. Les scènes boule d’eau, gravité nulle, inversée ou inclinée n’ont pas été vérifiées visuellement.

## Rendus billboard et heightfield

![Rendu heightfield, robinet ouvert puis fermé : sans whitewater, avec](heightfield-sans-avec.png)

Les rendus billboard et heightfield n’avaient pas de textures de distance de l’eau. Ils utilisent maintenant une variante du même shader, `whitewaterBillboardProgram('depth')`, dessinée par `src/whitewaterOverlay3d.ts`. L’occultation vient du test de profondeur matériel, sans écriture de profondeur. Le mode SSFR produit exactement le même shader qu’avant.

- **Heightfield** : les bulles sous l’eau sont dessinées dans la capture de la scène opaque. La surface d’eau les réfracte et les teinte donc comme le fond. Embruns, écume et bulles flottantes sont dessinés après la surface, avec test de profondeur contre elle. Rien n’est dessiné dans les vues d’isolation.
- **Billboard** (vue Particules) : tout le whitewater est dessiné dans la même passe que les sphères. Les bulles sous l’eau restent en grande partie cachées par les sphères opaques placées devant elles.

![Rendu billboard, robinet ouvert puis fermé : sans whitewater, avec](billboard-sans-avec.png)

L’écume est posée à plat sur la peau de l’eau. Celle qu’emporte un jet qui tombe à plus de 350 u/s fait désormais face à la caméra, avec une transition dès 150 u/s ; vue de côté, elle ne forme plus de traits horizontaux. Sur GPU, l’écume située au-dessus de y = 130 dépasse 150 u/s dans tous les relevés, et 350 u/s dans 68 à 100 % d’entre eux à partir de 20 ticks. Une fois le robinet fermé, l’écume de surface reste sous 65 u/s et garde sa pose à plat. En heightfield, où le jet n’a pas de surface dessinée, il apparaît ainsi comme une colonne d’eau aérée. Le SSFR applique la même orientation, mais n’y montre l’écume que sur la peau de l’eau.

![Robinet ouvert : SSFR, heightfield, puis vue Particules après fermeture](rendus-jet-ecume.png)

La simulation classe les bulles d’après la surface des particules, que les vagues du heightfield ne suivent pas exactement. Le rendu heightfield lit donc aussi son champ de hauteurs (`whitewaterBillboardProgram('heightfield')`), avec la même interpolation que le maillage de la surface. Il garde chaque bulle sous l’eau entièrement sous la vague affichée, et pose les bulles flottantes et l’écume lente sur elle. L’écume qui tombe avec un jet, ou qui est à plus de 12 unités au-dessus de la surface, garde sa hauteur. Les embruns ne changent pas.

Mesuré sur GPU pendant le même essai, relevé tous les cinq ticks, avant correction : 8,2 % des bulles sous l’eau dépassaient de la surface affichée, en général de 10 à 16 unités. Les bulles flottantes étaient à 11,2 unités de la vague en médiane, 14,4 au 90ᵉ centile. Ces écarts sont corrigés au dessin, la simulation ne change pas.

![Rendu heightfield, robinet ouvert puis fermé : avant la correction en haut, après en bas](heightfield-vagues.png)

Limites :

Vérifié sur la GTX 1070 avec les trois rendus, whitewater activé et désactivé : autotests réussis, aucune erreur GPU ou console. L’autotest heightfield sans objet a besoin du paramètre `heightfieldimpact`. Sans lui, il échoue avec « heightfield wave was not observed », au dernier commit comme dans cette version.

## Vérifications

`npm run typecheck`, `npm run lint`, `npm test` (1 297 réussis, un ignoré) et `npm run build` réussis. Le nouveau fichier `tests/bubblePhysics3d.test.ts` compare la vitesse limite aux valeurs publiées. Il vérifie aussi l’aplatissement, l’amplitude de la trajectoire, la hauteur des gouttelettes, la loi des tailles et le codage du rayon.
