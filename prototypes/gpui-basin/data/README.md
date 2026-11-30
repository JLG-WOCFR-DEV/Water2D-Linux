# Relevé de roulis

Francisco Bernardo et Moisés Brito (2025), *Experimental Dataset on the interaction of sloshing tank waves with a flexible floating body*. Données sous licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Dépôt Zenodo et archive originale](https://doi.org/10.5281/zenodo.15223412)

Le fichier `bernardo-nobody-2deg.csv` dérive de `DATASET/NoBody/2deg/2deg_85_0.3542Hz/free_surface_heights.csv`. Il conserve une image sur cinq entre 0 et 12 secondes (20 Hz). À chaque instant, la valeur gauche est la médiane spatiale des cinq colonnes de l’image 210 à 250 px, par incréments de 10 px. À droite, les colonnes vont de 2060 à 2100 px. Le graphique soustrait la première valeur de chaque série. Les élévations restent en pixels de la vidéo.

Le laboratoire utilise une cuve de 1 × 0,2 m au sol et un axe au fond. Le prototype conserve les dimensions et la discrétisation du bassin Water2D. Les deux essais partagent la fréquence nominale et le roulis autour du fond. Le simulateur applique sa propre montée en amplitude puis s’arrête après trois cycles. Les origines temporelles sont propres à chaque acquisition. Les panneaux permettent de comparer la forme des courbes avec des échelles verticales indépendantes.
