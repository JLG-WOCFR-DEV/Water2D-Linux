# Ambiances, et le soleil à travers le bac (lot 5, 29 décembre 2026)

Branche `feat/ambiances`. Le solveur ne change pas. L'image finale reste à seize textures.

## Une ambiance en un geste

En haut du menu Lumière, six choix. Chacun règle ensemble l'heure et le soleil, le jour ou la nuit, la lampe de la pièce, la pluie
sur l'eau et ce qu'on entend autour du bac.

| Ambiance | Lumière | Pluie | Ce qu'on entend |
| --- | --- | --- | --- |
| Pièce calme | celle de l'expérience | aucune | rien |
| Matin au jardin | soleil du matin | aucune | mésange, moineau, merle, un peu de vent |
| Jour de pluie | la fenêtre, sans soleil | averse | pluie sur la vitre, gouttes sur l'appui |
| Bord de mer | soleil rasant | aucune | deux vagues qui se décalent, à gauche et à droite |
| Soir d'été | soleil couchant | aucune | trois grillons, un peu de vent |
| Nuit d'orage | nuit, lampe allumée | orage | pluie battante, tonnerre au loin |

- Chaque réglage reste libre ensuite. Les lampes, les néons et le lait posés à la main ne bougent pas.
- Choisir une ambiance allume le son, sauf si le visiteur l'a coupé lui-même. Les sons du dehors continuent en pause et se taisent
  quand la page est cachée.
- « Recommencer » et un changement de qualité gardent l'ambiance (`ui/composition.ts`) ; une autre expérience s'ouvre sans.
- « La mer qui s'allume » ne se voit que dans le noir : une ambiance n'y change que la pluie et les sons.
- Dans le bocal, il ne pleut pas.

Les sons sont tous synthétisés (`ui/roomSound.ts`) : du bruit filtré dont le niveau enfle et retombe, et des notes brèves qui
glissent. Avec eux vient l'écho de la pièce sur les sons de l'eau, une demi-seconde. Sans ambiance, le son de l'eau est
celui d'avant.

## Le soleil à travers le bac

![Avant à gauche, après à droite : grand splash à midi, bocal à midi, cuve ronde le soir](ambiances/table-avant-apres.jpg)

Avant, le bac ne portait pas d'ombre au soleil et la table recevait des filaments colorés inventés. Ils étaient faux : la lumière
entrée par une surface plate ne peut pas ressortir par une vitre droite, sauf soleil très bas ; elle s'y réfléchit en entier.

Maintenant 124 000 rayons de soleil suivent le verre et l'eau jusqu'à la table (`19-table-light.wgsl`) : réfraction, réflexion totale,
pertes de Fresnel, couleur prise dans l'eau. Ce qui n'arrive pas fait l'ombre, ce qui se rassemble fait la lumière. On obtient sans
rien régler l'ombre pleine d'un bac carré à midi, la lentille du bocal, et la pointe de lumière derrière un verre d'eau le soir.

- La carte partage la texture des caustiques du fond : aucune texture de plus dans l'image finale.
- Rien n'est calculé sans soleil, ni pour les aquariums posés sur le bureau et le diorama, qui ont leur propre lumière.
- Les murs ne reçoivent rien : dans les vues habituelles, les reflets y tomberaient hors du cadre.

## Mesures (GTX 1070, 1280 × 800)

| | Grand splash | Bocal rond |
| --- | ---: | ---: |
| Rayons de soleil | 0,38 ms | 0,20 ms |
| Dépôt sur la carte, avec les caustiques du fond | 0,29 ms (0,17 avant) | 0,13 ms (0,05 avant) |
| Image finale | 6,10 ms (6,0 avant) | 6,36 ms (6,2 avec quatre fois moins de rayons) |

- Environ 0,6 ms de plus par image au soleil dans le grand splash, rien sans soleil.
- Ouverture : 4,1 → 4,3 s pour la crique, 3,8 → 4,1 s pour le bac au repos, trois mesures alternées de chaque.
- Rien ne scintille : d'une image à l'autre, eau immobile, l'écart moyen est le même avec et sans (0,55 à 0,59 sur 255).
- Les 47 expériences ont été ouvertes et regardées une à une, une seconde après le départ : aucune erreur.
- L'eau est la même au bit près, avec ou sans la lumière sur la table (`scripts/atmosphere-check.mjs`).
- Sons rendus hors ligne (`scripts/room-sound-check.mjs`) : de −42 à −32 dB en moyenne, aucune saturation, deux rendus identiques.
  `--wav=<dossier>` les écrit pour les écouter.

Contrôles passés : ambiances, aspect, contraste, son, pluie, mode contemplatif, mer qui s'allume, interface, ouverture.

**Non vérifié :** je n’ai pas pu écouter les sons, seulement les mesurer. Rien n’a été mesuré sur le M4 ni sous Safari. L’image et les
sons ont été acceptés par l’utilisateur le 29 décembre.
