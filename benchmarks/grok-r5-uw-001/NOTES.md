# R5a — immersion, 5 septembre 2026

Caméra sous-marine : œil `(0, 42, 70)`, pitch `0,36` (sous-face + fond).
Milieu : `waterRadianceLinear` partagé (σ = 0,010 / 0,0048 / 0,0022).
Sortie du volume d’eau : face supérieure de l’AABB, pas un plan infini.
Motes / shafts seulement si le chord immergé > 0,02.

| Vue | Constat |
|---|---|
| Heightfield UW | Fenêtre de Snell, TIR, ligne d’eau nette |
| Hybride UW | Sous-face + cône clair ; liseré encore un peu dentelé |
| SSFR UW | Même direction, plus de billes |
| Outside | Pas de brouillard hors de l’eau |

GPU 4/4 OK. Bundle `main3d-B68HMcH_.js`. R5 non clos : caustiques, TIR complet, objets.
