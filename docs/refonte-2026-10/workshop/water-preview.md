# Eau, balles et vagues — prévisualisation GPU

10 octobre 2026. Premier incrément du [bilan](../../../output/bilan-2026-10-10/rapport.html),
autorisé par « ok, vas y ». Ouvrir `/?engine=next#/water`, ou le menu Scène de
l'atelier CPU. Le produit historique reste la route par défaut.

L'eau est simulée sur le GPU par les briques PBF historiques, avec surface
hybride, réfraction et caustiques. Une balle légère flotte ; la densité peut
être changée pour la faire couler. Jusqu'à huit balles, sans éviction, peuvent
être saisies et lancées. Un piston périodique et une impulsion permettent de
provoquer des vagues. Les réglages portent sur la compression demandée de
la paroi (0–20 %) et sa fréquence (0,1–1 Hz). Le pilote de cette
prévisualisation permet désormais toute cette plage à pas physique fixe.

## À essayer

- Saisir la balle et relâcher un geste pour la lancer ; clic droit ou outil Vue pour tourner autour du bac.
- Dans les propriétés, choisir « Dense · coule », puis « Remonter la balle ».
- Activer Vagues, régler amplitude/fréquence, ou cliquer « Créer une vague ».
- En pause, préparer une impulsion et reprendre : elle attend un vrai pas physique.
- Au clavier : outil Saisir, focus du bassin, Entrée, flèches, Entrée pour libérer ; Échap annule sans lancer. Les flèches du dock sautent les commandes désactivées.

![Bassin GPU sur bureau](water-gpu-1280.png)

[Feuille mobile 390×844](water-gpu-sheet-390.png). Ces références servent à
la revue visuelle ; ce ne sont pas des goldens physiques ou optiques.

## Preuve et portée

Le retour « ça ne pousse pas assez fort » a révélé un défaut du pont : le
piston déplaçait les particules sans exciter le guide de surface visible.
Un essai sans balles, de 240 quanta, reproduisait une surface exactement
plate malgré le mouvement de la paroi. Le déplacement réellement effectué
transmet maintenant des impulsions signées réparties le long du piston.
Le pilote next atteint aussi 20 % à 1 Hz ; la limite historique de 60 unités/s
reste inchangée dans le produit historique. Aucune particule n'est ajoutée.

Un second défaut donnait à la même nappe deux chemins optiques selon la
couverture des particules sous elle. L'adaptateur next donne désormais à la
nappe sélectionnée un chemin unique ; le shader historique est intact, et
une évolution incompatible du point d'adaptation provoque un refus explicite.
La comparaison visuelle conserve exactement la même onde entre les deux
rendus. [Captures et lectures comparatives](../../../output/refonte-w1/wave-fix/checks.json).
![Vague et surface corrigées dans le build final](water-wave-fixed-1280.png)
Les cinq tests de régression couvrent transmission, retour, pause, plage du
piston, reset et point d'adaptation du shader. Le guide reste un couplage
approché ; cette correction ne qualifie pas un nouveau solveur physique.

Le retour suivant, « ça devrait aussi pousser les boules », a isolé une
seconde omission : le guide visible n'entrait pas dans le calcul des forces
des corps. Une onde de surface, sans mouvement de paroi, laissait une boule
flottante presque immobile latéralement. Une passe GPU next transmet désormais
la pente de pression et la variation locale de volume immergé à sa vitesse,
avant l'intégrateur, les contacts et le déplacement réciproque des particules
déjà présents. La masse règle l'accélération ; une boule saisie reste exclue,
et la poussée d'eau disparaît hors de l'eau. La flottabilité plane et la
traînée existantes ne sont pas ajoutées une seconde fois.

La [reproduction GPU](../../../output/refonte-w1/ball-coupling/after-kernel.json)
couvre une onde et une boule sur 240 quanta. Six fixtures du même shader sont
comparées à un oracle analytique : légère, dense, saisie, sèche, crête et creux.
Les poses ne sont pas déplacées par la passe de forces. Quatre tests CPU
couvrent pression/masse, immersion, exclusions et intégration temporelle.
Ce couplage de surface reste une approximation ; ces smokes ne qualifient
pas une conservation exacte de quantité de mouvement ni un nouveau solveur.

Les contacts entre billes de l'aperçu next pondèrent maintenant impulsions
et séparation par leurs masses relatives ; une bille saisie reste fixe.
La friction des sphères peut produire une rotation selon leur inertie.
Cinq chocs isolés ont été comparés à un oracle CPU sur Apple Metal, puis
deux billes de densités différentes ont été exercées dans l'atelier.
[Mesures et limites RF-24](../baseline/rf24-mass-contact-2026-10-11.md).
Les autres formes, la flottabilité qualifiée et l'échange réciproque avec
l'eau restent des travaux ouverts.

![Boules entraînées par les vagues dans le build final](water-ball-coupled-1280.png)

6 000 particules et quantum f32 fixe proche de 1/120 s, résidu conservé,
temps d'onglet masqué exclu, aucun réglage physique dépendant des FPS.
Les poses sont regroupées par balle : une rafale d'événements ne perd pas
le lâcher. Les frames GPU, changements de taille et lectures sont sérialisés.
Les lectures de développement sont demandées par une commande explicite
et sont absentes du produit compilé.

Les parcours ont observé un lancer, une annulation clavier à vitesse nulle,
une balle dense arrivant au fond, huit balles conservées, et une impulsion
retenue en pause. Axe 4.13.0 : bureau, 320 px, paysage 844×390 et feuille
390×844 en FR/EN clair/sombre sans violation ni incomplet observés. Le
build de production a été exercé sur bureau et mobile, avec retour de focus.
Un cadrage par projection des huit coins du bac corrige la coupure en portrait.

Le chargement de l'UI est explicite : un utilitaire partagé avait fait
initialiser l'atelier next sur la route historique dans un premier build.
Le montage a été séparé de l'import ; le [contrôle du graphe compilé](../../../src/next/dev/buildIsolationCheck.mjs)
refuse désormais tout import de l'UI next par les trois bundles historiques.
L'accueil historique a été relu dans le navigateur après correction.

Les [lectures GPU locales](../../../output/refonte-w1/water-preview/gpu-smoke.json),
[interactions](../../../output/refonte-w1/water-preview/ui-diagnostics.json),
[production](../../../output/refonte-w1/water-preview/production.json) et
[intégrité/budget](../../../output/refonte-w1/water-preview/checks.json) sont
conservés dans les bruts ignorés. Jobs et verdicts finaux : [journal W1](../journal/W1.md).

Ce pont réutilise un moteur qui soumet ses propres commandes ; il reste
hors de `SimBackend` v1, qui attend un encodeur fourni par le pilote.
Les contrats RF-15 restent gelés. Le couplage des objets et de la surface
est approché, et ces smokes ne qualifient ni fidélité physique, ni latence,
ni performance, ni autre GPU. Le doigt sur un écran tactile physique et
la revue humaine restent ouverts. G0 et G-SWITCH conservent leurs réserves.

Débordement, attracteurs de gravité, huile et encre restent à réaliser.
La [recette préparatoire](../../../src/next/water/interaction.ts) distingue
le bac d'un futur monde plus grand autour et en dessous ; elle n'active
pas encore les collisions extérieures. La sauvegarde GPU exacte et l'undo
physique restent RF-14/44/48 ; la bibliothèque CPU existante est conservée.
La piste encre 3D gelée n'a pas été prolongée.
