# R4a — contrat v1, 6 septembre 2026

Critères écrits avant modification de l’oracle et capture du candidat.

La référence est l’intersection de la **surface visible** avec `y = waterLevel` :
sphère analytique pour la balle, triangles du GLB épinglé pour le canard.
Le parseur et les positions du mesh peuvent être partagés avec le produit.
Ni le SDF de contact, ni le proxy de flottabilité, ni les pixels du masque
évalué ne participent au calcul du contour attendu.

Périmètre : un corps, eau plane, caméra émergée, projection perspective aux
dimensions natives. Auto-occultation par intersection rayon/surface ; des
triangles d’occlusion externes peuvent être fournis en coordonnées monde.
Sans ceux-ci, la preuve porte explicitement sur l’auto-occultation uniquement.
Une capture du bassin réel sans ses occluders reste un diagnostic, pas une
qualification de toutes ses occultations. Vagues, transparence/réfraction,
SSFR non plan et caméra immergée restent hors contrat.

Mesures gelées : luminance ≥0,18 ; rappel pondéré par longueur écran visible
≥95 %, à **1,5 pixel natif** du centre des pixels allumés. Précision ≥95 % :
fraction des pixels allumés dont le centre appartient au tube de rayon
1,5 pixel autour du contour visible attendu. La région d’évaluation est
**tout le canvas natif** de ce diagnostic mono-corps ; aucun recadrage
suivant le masque candidat. Échantillonnage maximal 0,6 pixel le long du
contour ; le tube discret est l’union des disques autour des échantillons.
Il est légèrement conservateur entre deux échantillons (≤0,031 pixel).
Un contour visible de moins de 6 pixels, une visibilité indéterminée ou un
cas coplanaire de surface entière ne peut pas obtenir un succès.

Témoins à vérifier avant le candidat GPU : balle analytique ; canard GLB
aux rotations identité, lacet 90°, roulis 25° et lacet 45°, chacune aux
niveaux locaux −0,25r, 0 et +0,25r. Caméra et niveau absolu fixes, immersion
obtenue par translation du corps. Les positifs supplémentaires proviennent
de rayons caméra sur le mesh : transitions émergé/immergé de la première
surface touchée, indépendantes de l’extraction triangles/plan de l’oracle.
Ils ne prennent pas ses échantillons comme entrée. Une sphère et un cube
analytiques vérifient aussi la géométrie et les occultations.

Chaque fixture rejette le masque vide, tout blanc, translaté de 4 pixels en
X, dilaté d’un disque de 8 pixels et limité au contour occulté. Ces témoins
ne servent pas à ajuster les seuils. Si une erreur du protocole est trouvée,
conserver l’essai, corriger et versionner le contrat avant toute qualification.

La clôture R4a qualifie l’instrument de mesure. Le rendu peut rester rouge :
ses corrections relèvent de R4b. Aucun shader visuel n’est modifié pour faire
passer cet instrument. Les modèles Sol/high puis Terra/medium sont des
recommandations de travail ; aucune délégation ou bascule de modèle implicite.
