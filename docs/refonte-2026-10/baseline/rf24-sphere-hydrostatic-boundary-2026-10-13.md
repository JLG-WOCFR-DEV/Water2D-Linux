# RF-24 — référence bornée de pression sur sphère 3D

Date : 13 octobre 2026. Statut : prototype f64 hors backend ; RF-24 reste ouvert.

`sphereHydrostaticBoundary3d` intègre le volume liquide et les aires/moments des faces autour d'une sphère dans une grille fixe. L'impulsion de pression calculée pour le corps est inscrite avec son opposée dans le registre de frontière du fluide, cellule par cellule. Le volume de calotte sphérique sert uniquement de référence indépendante : aucune deuxième force de flottabilité n'est appliquée.

La validation ciblée couvre l'immersion complète, la demi-immersion avec décalage sous-maille, l'équilibre pour une masse neutre, le signe du mouvement initial de corps léger/lourd, l'égalité des impulsions opposées et le refus d'une sphère franchissant la frontière non modélisée. Les erreurs relatives de volume et d'impulsion verticale sont inférieures à 10⁻⁵ dans ces cas. L0 `tmp_d49e61ce`, code 0 : lint, typage, 2 048 tests/273 fichiers et build.

Limites : surface horizontale et pression hydrostatique prescrites ; aucune intégration dans le solveur, aucune collision ni déplacement continu, aucune vague, aucun débordement et aucun bilan avec les forces externes en mouvement. Le prototype ne valide donc ni le sous-lot de flottabilité ni celui d'échange réciproque RF-24.
