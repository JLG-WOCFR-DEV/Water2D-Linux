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
