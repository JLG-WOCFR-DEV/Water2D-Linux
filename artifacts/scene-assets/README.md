# Bassin et canard Blender

`bassin_canard.blend` contient les modèles éditables exportés via le MCP officiel de Blender. `create_assets.py` décrit la construction ; `preview_duck.py` rend l'aperçu de contrôle du canard.

Les coordonnées exportées glTF sont Y-up. Le cadre est construit pour un bassin de 440 × 300 × 440 unités, avec la surface supérieure de la margelle à Y=307 et son axe à Z=±228. Le rendu le redimensionne selon le domaine simulé. Le pied du robinet est placé exactement sur cette surface. Le canard est normalisé pour un rayon physique de 1, orienté vers +Z ; le rendu applique le rayon et le quaternion de chaque instance.

Les GLB de production et les crédits des textures se trouvent dans `public/assets/`.
