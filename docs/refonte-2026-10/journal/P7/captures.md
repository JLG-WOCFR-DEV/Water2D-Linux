# P7 — captures de contrôle moteur

19 octobre 2026, Apple M4 / Metal, 65 k. Captures regardées par Codex. **L'acceptation visuelle appartient à
l'utilisateur**, après branchement du rendu de Claude. Les temps des coupes sont simulés ; ceux du smoke sont réels.

## Fil de miel, coupe à 3 s

Bleu : eau, brun : miel. Jet étroit descendant jusqu'au fond. La buse est sous la maille ; pas de tension de surface.
Ce contrôle ne valide pas un fil continu ni son enroulement dans l'image du produit.

![Coupe particulaire du jet de miel à 3 s](honey-jet.png)

L'image actuelle du produit dessine encore le miel avec l'optique de l'eau et les seuils de gouttes/écume de l'eau.
Claude peut lire `materialView().G` pour adapter couleur, absorption et ces effets. Aucun fichier de rendu modifié ici.

![Miel dans l'image avant branchement du volume de matière, après 10 s réelles](miel-product.png)

## Vinaigrette, fin de secousse puis 20 s après arrêt

Jaune : huile de tournesol, bleu : eau. Même simulation, t = 10 puis 30 s. La courbe complète de l'interface médiane
se trouve dans `output/p7/accepted-vinaigrette.json` ; premier passage de 90 % à 6 s après arrêt, seuil tenu à partir
de 19 s sur les échantillons jusqu'à 300 s. Des courants persistent (RMS 4,98 cm/s à 300 s).

![Vinaigrette à 10 et 30 s simulées](vinaigrette.png)

## Tour de densité au repos

Bleu foncé : liquide salé, bleu clair : eau, jaune : huile. Couches encore présentes sur le contrôle à 300 s.

![Tour de densité à 10 s simulées](density-tower.png)

## Eurêka après immersion

Cuve de 7,5 cm de côté, balle de granite de rayon 3 cm maintenue au centre. Coupe médiane : la zone claire centrale
est le volume du corps. Volume réellement sorti : 0,120551 L pour 0,113097 L immergés (+6,59 %).

![Eurêka, coupe après 20 s de repos](eureka.png)

Le smoke sans geste commence sans objet et avec l'eau au bord ; sa surface se confond presque avec le bord dans
l'optique actuelle. L'interface doit poser une **sphère** à 2700 kg/m³, rayon 0,03 m, et afficher les mL sortis.

![Petite cuve pleine dans l'image du produit](eureka-product.png)
