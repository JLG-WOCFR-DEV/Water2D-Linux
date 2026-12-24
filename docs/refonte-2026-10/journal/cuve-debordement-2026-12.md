# K5 · L'eau passe le bord de la cuve (24 décembre 2026)

![De jour, puis avec la lueur : la nappe tombe, s'étale, s'éteint](cuve-debordement/table.jpg)

On penche la cuve, ou on fait jaillir l'eau : elle passe le bord, tombe sur le bois, s'étale. Avec la lueur, la flaque luit
puis noircit. Toujours en pilote de développement (`#/play/cuve-ronde`), ni catalogue ni paquet publié avant K7.

![Jaillissement au centre, puis cuve penchée](cuve-debordement/bord.jpg)

## Comment

- **La grille monte au-dessus du bord** (6 cm) et dépasse le verre de trois mailles. La paroi s'arrête à la lèvre : l'eau
  soulevée n'est plus coupée à plat, défaut noté en K4.
- **Une goutte qui passe la face extérieure du verre devient un vol** (`vesselTransfer`), puis de l'eau sur la table, avec
  l'étalement d'A3a. Tout se compte en unités entières.
- **La table entière porte l'eau** (1,6 × 0,9 m, cases de 3 mm). Une grille plus petite coupait la flaque d'un trait droit au
  milieu du bois. L'eau qui atteint le bord de la table tombe et sort du compte de la table.
- **La nappe est dessinée d'un seul tenant** tant qu'elle est serrée, puis en gouttes. Avant, elle se défaisait en filets de
  pluie dès le verre passé : la goutte d'un jet est amincie, ce qui ouvrait des fentes dans une nappe.
- **La lueur de la flaque** a son propre état, une excitation par case (`spillGlow.wgsl`) : la vitesse l'allume, elle
  s'éteint seule. Elle est dans les points de reprise.
- **Gestes réduits dans la cuve** : rayon divisé par deux, force 0,7. À pleine force, un jaillissement près du bord vidait
  64 % de l'eau.

## Vérifié (GTX 1070)

`apicCheck?scenario=vessel` : repos, trois gestes tenus, inclinaisons de 30 et 45° des deux côtés, retour arrière, calme.

| | Standard, 65 k, 60 s de repos | Haute, 262 k, 10 s de repos |
| --- | ---: | ---: |
| Résidu du bilan (cuve, vol, table, sorti), à chaque étape | 0 unité | 0 unité |
| Particules perdues | 0 | 0 |
| Eau passée par-dessus bord | 56 311 particules | 222 917 particules |
| Vols refusés faute de place | 0 | 0 |
| Niveau après le repos (80 mm attendus) | 80,0 mm | 79,8 mm |
| Maille la plus pleine, geste tenu ou fini (32 au plus) | 23 | 24 |
| Retour arrière, table comprise | au bit près | au bit près |

- Le repos de 60 s en Haute (0 perdue, 79,8 mm) a été mesuré avant l'agrandissement de la table, qui ne touche pas l'eau de
  la cuve.
- Aquarium sur la table, bocal, fontaine à vasques, vases communicants, grand splash, canard sous le jet : même empreinte
  d'état qu'avant. Images : pas plus d'écart qu'entre deux passages de l'ancienne version.
- Contrôles verts : transfert, vol, étalement, eau de la table, pinceau, lumière, retour arrière, interface.
- Double image : une goutte quitte la liste des vols dans le sous-pas où ses unités entrent dans la table.
- Vitesse de la simulation, 1280 × 800, en part du temps réel :

| | Repos | Pendant qu'on verse | Après |
| --- | ---: | ---: | ---: |
| Standard | 96 % | 93 % | 98 % |
| Standard, lueur | 72 % | 55 % | 55 % |
| Haute | 32 % | 22 % | 18 % |

## Limites

- Avec la lueur ou en Haute, la cuve tourne au ralenti sur la GTX 1070. C'est l'objet de K6.
- Un film mince s'arrête parfois en bords droits ou en coin, surtout visible sous la lueur : l'étalement avance case par case.
- L'eau ne ruisselle pas sur la face du verre (A5) : celle qui longe la paroi tombe en gouttes tout contre.
- « Verser » reste retiré du menu dans la cuve.
- Non mesuré sur le M4 ni sur un téléphone.
