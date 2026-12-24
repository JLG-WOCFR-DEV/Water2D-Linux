# K3 · Le pinceau (24 décembre 2026)

Accepté et en ligne le 24 décembre (version `1798142673-de59` de l'artefact).

![Jaillir, tourbillon, attirer ; de jour, puis avec la lueur](pinceau/gestes.jpg)

Menu **Geste** : quatre gestes et une taille de 6 à 20 cm. « Pousser » est le geste de toujours. Les trois autres durent tant
qu'on appuie : l'eau jaillit, tourne ou monte vers le doigt. Un anneau sur l'eau montre où le geste agit.

![Le menu](pinceau/menu.jpg)

## Comment

- **Une force tenue, pas des impulsions répétées** (`apic/brush.ts`, `applyBrush`). Le plan ajoutait une forme à `Impulse`,
  émise à chaque image : la force aurait dépendu de la cadence. Ici un état commandé (début, déplacement, fin) agit à chaque
  quantum. Il est dans le journal et les points de reprise.
- **Vitesse bornée.** L'eau est amenée vers une vitesse voulue, jamais au-delà : tenir le geste n'accumule rien. Jaillir
  2,6 m/s, tourbillon 1 m/s, attirer 1,1 m/s, réglés à l'œil dans le bac au repos.
- **Profil du tourbillon** : un cœur qui tourne en bloc, puis une vitesse en 1/r. Un premier profil, nul au bord, creusait
  bien mais se cassait en vagues.
- Un appui bref dure 0,1 s au moins. Après un retour au milieu d'un geste, une action nouvelle le relâche.
- `applyImpulses` n'a pas changé.

Le menu paraît dans les expériences qui ont l'outil « Agiter » et dans l'atelier libre, pas dans celles où le geste
troublerait le phénomène montré. Un geste choisi passe avant l'attracteur « Au centre ». Non pris en charge avec la bande
étroite.

## Vérifié (GTX 1070)

`node scripts/brush-check.mjs --base=…` (45 s ; `--query=tier=high` pour la Haute), 13 points verts :

| Bac au repos, geste de 12 cm | Standard |
| --- | --- |
| Jaillir, un appui bref | l'eau monte 15 cm au-dessus du niveau |
| Tourbillon | creux de 7 cm au bout de 0,2 s ; énergie divisée par 30 en 4 s une fois lâché |
| Attirer | butte de 5 cm, tenue tant qu'on appuie |

- Rejoué après un retour au milieu du geste : même eau au bit près, pour les trois, en Standard et en Haute.
- Contre un coin, à 6 et 20 cm : aucune particule dehors, aucune perdue.
- « Pousser » : même eau au bit près qu'avant, dans six scènes.
- 60 images par seconde pendant les quatre gestes, en Standard et en Haute (1280 × 800).
- 1 065 tests, 33 modules de shaders, contrôles d'interface (un cas de plus) et de retour arrière verts.

## Limites

- Dans un bac rectangulaire, un tourbillon tenu plus de deux secondes finit par faire des vagues contre les vitres. La cuve
  ronde (K4) s'y prêtera mieux.
- Le geste agit à la hauteur médiane de l'eau, pas sous une vague isolée.
- Non mesuré sur le M4 ni sur un téléphone.
