# Revue distincte du contrat et de l’implémentation

Passe de revue du 6 septembre 2026, après les témoins CPU et avant les
captures du candidat. Effectuée dans la session courante, sans sous-agent.

- Géométrie : `loadContactOracleAsset` vérifie taille et SHA du GLB du catalogue
  avant le parseur partagé. Les positions décodées, rayon, translation et
  quaternion reproduisent les données de rendu. La référence n’importe plus
  `duckTraceAuditCore` ou les SDF. La sphère est analytique ; sa polyligne
  d’échantillonnage utilise 768 arcs par défaut. Le cube et la coupe d’arêtes
  vérifient indépendamment les signes et la déduplication.
- Deux méthodes : oracle par coupe triangles/plan et rayons d’occultation
  rayon/plan + barycentriques en double précision ; témoins positifs par
  première intersection BVH Möller–Trumbore de rayons caméra, suivie d’une
  recherche des transitions de hauteur. Les témoins n’importent aucune
  fonction de l’oracle et n’en lisent aucun échantillon. Le GLB et les poses
  sont volontairement communs. Le témoin occulté est un contre-exemple
  construit à partir des parties occultées de la référence, pas un positif.
- Projection : interpolation perspective corrigée pour échantillonner
  uniformément en longueur écran ; coordonnées continues et centres à
  `x+0.5, y+0.5`. Dimensions natives vérifiées. Pas de resize du diagnostic
  avant comparaison. Les faces coplanaires et projections en dehors des
  plans de profondeur provoquent une erreur explicite.
- Verdict : précision sur tout le canvas ; dénominateur indépendant de la
  quantité de contour attendu. Le blanc peut obtenir 100 % de rappel, mais
  échoue sur sa précision. Les deux seuils à 95 %, les contours minuscules,
  la visibilité indéterminée et les longueurs incohérentes sont testés.
- Portée : auto-occultation et triangles externes fournis ; un mur opaque
  témoin cache bien le cercle entier. Les captures du bassin réel ne
  fournissent pas son maillage d’occlusion externe et sont étiquetées
  diagnostics. Ce lot ne qualifie ni la réfraction, ni les vagues, ni les
  masques SSFR, ni toutes les vues du bassin.
- Coût de test : deux dépassements initiaux de 5 s. Remplacement des petits
  tableaux temporaires dans la boucle rayon/triangle par des produits
  scalaires explicites. Algorithme, seuils et délais conservés ; passage
  ciblé suivant vert. Ces durées CPU ne sont pas un benchmark GPU.

Aucune ambiguïté bloquante du contrat dans les dix fixtures contrôlées.
Les surfaces tangentes/coplanaires dégénérées, la caméra immergée et les
occluders du bassin restent des limites explicites, pas des succès implicites.

Erratum documentaire après inspection des overlays : la borne de 0,031 pixel
mentionnée dans le texte gelé vaut à l’intérieur d’un segment droit. Au coin
d’une polyligne, la borne conservative générale est la demi-distance entre
échantillons, soit 0,3 pixel. Le critère normatif était et reste l’union des
disques de rayon 1,5 pixel autour des échantillons, sans extension aux coins.
Aucun calcul, seuil, masque ou verdict n’est modifié par cette précision.
Les fixtures positives mesurent ce conservatisme (rappel minimal 97,60 %).
