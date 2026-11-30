# Rupture des nappes après un splash

Les films [Water Ball](waterball.mp4) et [Aquarium](aquarium.mp4) montrent les positions des particules en haut et le rendu final de Water2D en bas. Le temps affiché est le temps simulé depuis le clic. Lecture au ralenti ×6, positions échantillonnées toutes les 50 à 100 ms. La vue de Particles4All utilise la même projection des particules que celle de l’aquarium. [Mesures par instant](mesures.csv).

## Mesure sur GTX 1070

WebGPU matériel, Chromium headless sous Linux. Water Ball utilise 1 200 particules et la gravité radiale. L’aquarium en utilise 6 000. Avant et après correction, même graine, même caméra, 60 ticks de stabilisation puis une seule action **Splash**. Chaque solveur évolue dès la stabilisation. La force du geste et les rayons de rendu sont identiques. La surface SSFR et les positions GPU ont été lues à la même pause. Une deuxième exécution de l’aquarium en rendu hybride a reproduit les séries de mesures avant et après, sur les quinze instants.

Deux particules appartiennent au même groupe si une chaîne de voisines distantes de moins de 28 unités les relie. La crête comprend les particules qui dépassent le 99e centile de la hauteur au repos d’un espacement, soit 16 unités. Pour la sphère, on utilise la distance au centre. Le seuil historique avant correction est commun aux deux versions de Water2D. Pour le bassin de référence, le seuil est calculé à partir de son propre état au repos.

| Scène | Particules de crête reliées au groupe principal à 200 ms | À 400 ms | Particules isolées à 400 ms, dans toute la scène |
|---|---:|---:|---:|
| Water Ball avant | 34 / 172 | 46 / 200 | 16 |
| Water Ball corrigé | 163 / 165 | 197 / 199 | 2 |
| Aquarium avant | 12 / 136 | 13 / 131 | 31 |
| Aquarium corrigé | 94 / 156 | 31 / 149 | 7 |
| Particles4All, aquarium adapté | 226 / 226 | 241 / 241 | 0 |

À 600 ms, toute la crête restante de l’aquarium corrigé s’est détachée du volume principal. Il reste 10 particules entièrement isolées, contre 30 avant. La mesure de connexion distingue une crête attachée d’un morceau d’eau détaché. Elle ne mesure ni l’épaisseur d’une nappe ni sa tension de surface en unités physiques.

## Comparaison avec Particles4All

Solveur public exécuté sans modification sur le même GPU. Paramètres physiques du profil *small*, dont deux sous-pas par tick, quatre itérations, XSPH 0,066, tension 0,4 et relaxation 1,03. Pour comparer le même geste, le bac comporte 6 000 particules sans corps mobiles, 16 unités Water2D correspondent à l’espacement de référence de 0,02, et la gravité de 1 400 unités/s² devient 1,75. L’impulsion verticale reproduit le profil spatial de Splash, de rayon 88 et de force 880 en unités Water2D. Elle est centrée sous la surface propre à chaque solveur. Le noyau de voisinage interne de Particles4All a un rayon de deux espacements, celui de Water2D de 1,75. L’analyse des deux nuages utilise le même rayon.

Un premier essai a injecté les positions et vitesses de Water2D dans Particles4All un tick après le geste. À 50 ms, 2 092 particules dépassaient déjà le seuil, contre 42 dans Water2D. Ce changement global de niveau rendait la comparaison de la giclure trompeuse. Les résultats retenus utilisent un bloc de 6 000 particules stabilisé pendant trois secondes dans Particles4All avant l’impulsion. Les niveaux de remplissage au repos diffèrent. La gravité radiale de Water Ball est évaluée uniquement entre les deux versions de Water2D.

Particles4All évalue la courbure à partir des normales des particules voisines et la combine avec la cohésion, pondérée par la densité. Water2D amortit maintenant l’écartement de deux voisines et rappelle les paires étirées dans leur rayon de support. Les particules hors de portée poursuivent leur trajectoire. [Solveur de référence](https://github.com/matsuoka-601/Particles4All/blob/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0/src/wgsl.js#L289-L339) · [Profil small](https://github.com/matsuoka-601/Particles4All/blob/58d6fa6d2c50e3f58da5c7a6f9b885ce26c485f0/presets/small.ini).

Le contrôle de régression du dépôt est `node scripts/sheet-breakup-smoke.mjs <URL Portly> [chemin du shell Chromium headless]`. Il déclenche le geste dans les deux scènes, vérifie le nombre de particules, l’ampleur du soulèvement et la fraction de crête attachée à 200 ms. Il recalcule son seuil sur l’état initial de l’exécution.
