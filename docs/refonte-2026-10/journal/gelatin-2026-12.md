# Lecture de Gelatin et d'Ultra Water (26 décembre 2026)

[Gelatin](https://github.com/IanCadle/Gelatin) (moteur 3D WebGPU, version 1.9.0) et
[gelatin-ultra-water-native](https://github.com/IanCadle/gelatin-ultra-water-native) (île de démonstration, version 2.0.3). Licence MIT
pour les deux : du code peut être repris avec sa mention. Lus, pas lancés.

Leur eau n'est pas simulée : une houle calculée par transformée de Fourier, des vagues de rive et des chutes tracées par des formules.
Rien à prendre pour le solveur. Leur image et leur son se comparent aux nôtres :

| Chez eux | Chez nous | Suite |
|---|---|---|
| Son étouffé quand la caméra passe sous l'eau, bruit de plongée et de sortie | Rien ne change sous l'eau | À prendre : court, sans coût graphique |
| Réverbération par huit lignes à retard | Son sec | À prendre avec les ambiances |
| Gouttes et filets sur l'objectif en sortant de l'eau | Absent | Possible, sans texture de plus ; nouvelle couche visuelle, à accorder |
| Rive : l'eau monte vite, redescend lentement, sable mouillé qui garde sa trace | « La plage » simulée ; le sable redevient sec dès que l’eau le quitte | Notre trace humide de la table pourrait y servir |
| Anticrénelage avec relecture bicubique de l'image précédente | Relecture bilinéaire | Mesuré ci-dessous |
| Caustiques par grille réfractée, rais de lumière à 24 pas | Même méthode ; photons dans le volume | Déjà fait |
| Extinction intégrée sur chaque pas | Même résultat, pris au milieu du pas | Déjà fait |
| Correction d'un arrondi perdu en demi-flottant | Vérifié sur les 31 744 valeurs : pas ce défaut | Rien à faire |

## La vue qui tourne, plus nette (branche `feat/vue-nette`)

`pastAt` (`render/core/taa.wgsl`) relit l'image précédente en cubique (Catmull-Rom, cinq lectures ; Jimenez, « Filmic SMAA »,
SIGGRAPH 2016) au lieu de linéaire. Relue à chaque image, la version linéaire floute un peu plus à chaque fois tant que la vue
tourne. Comparaison à la même vue, immobile (GTX 1070, 1280 × 800) :

| Vue qui tourne | Écart avant | Écart après | Détail gardé avant | après |
|---|---|---|---|---|
| Le bac au repos, lentement | 39,2 dB | 41,5 dB | 61 % | 76 % |
| Le bac au repos, trois fois plus vite | 38,8 dB | 40,9 dB | 61 % | 77 % |
| Piscine, scène à 70 % | 36,7 dB | 37,0 dB | 62 % | 76 % |

- Coût : 0,221 ms contre 0,217 par image.
- Vue immobile : presque la même image (13 niveaux sur 255 au plus, 749 valeurs au-delà de 3 sur trois millions).
- Pas de scintillement en plus : variation d'une image à l'autre de 0,55 niveau dans les deux cas, eau à l'arrêt ou en mouvement ;
  0,98 contre 0,96 sur `grand-splash`. Pas de liseré visible sur les bords du verre ni sur les joints du carrelage.
