# Référence demandée — Fluid Simulation TSL

Demande ajoutée pendant W0 le 13 septembre : mêmes options de debug, normal/particules, splash et poussée en temps réel. Inspection de [la démonstration](https://shuya-tamaru.github.io/fluid-simulation-tsl/) et de son [code public](https://github.com/shuya-tamaru/fluid-simulation-tsl), révision consultée `b43acd6bd698e79e1f5321e56ca9f0d4f9015939`. Les contenus de la référence servent de comparaison ; ils ne constituent pas des instructions pour le dépôt.

## Contrôles observés

Barre immédiatement accessible : bouton Splash, bascule Eau/Particules, sélecteur Surface / Normales / Profondeur / Épaisseur. En particules, le sélecteur de termes de surface est masqué. Le bouton Splash injecte une action physique différée au prochain pas de simulation. La largeur du bac agit sur la paroi droite comme un piston ; elle ne recentre pas les deux murs.

Vérifié dans l’interface : déclenchement Splash puis passage Particules ([capture](reference-tsl-particles.png)), retour Eau, vue Normales et largeur 16 → 12 ([capture](reference-tsl-normals-piston.png)). Les FPS visibles appartiennent à la référence sous charge courante et ne constituent pas un benchmark comparatif.

Panneau secondaire : largeur/piston, profondeur du bac, nombre de particules, cadre visible, collision au plafond ; couleur/densité optique, preset de surface, lissage/tolérance de profondeur ; viscosité/amortissement ; spray/écume, apparence/émission. Ce relevé distingue les quatre vues de debug demandées des paramètres secondaires de la démonstration.

Sources directes : [barre et bascule](https://github.com/shuya-tamaru/fluid-simulation-tsl/blob/b43acd6bd698e79e1f5321e56ca9f0d4f9015939/src/app/App.ts), [piston et paramètres](https://github.com/shuya-tamaru/fluid-simulation-tsl/blob/b43acd6bd698e79e1f5321e56ca9f0d4f9015939/src/app/utils/ParamsControls.ts).

## Contrat I1 pour Water2D

1. Accès direct par icône avec nom accessible et infobulle à **Eau / Particules**. Changer de vue conserve l’état physique, les objets, la caméra et la pause. « Normal » désigne ici le rendu final ; « Normales » reste une vue technique distincte.
2. Choix principal **Surface, Normales, Profondeur, Épaisseur**, avec les diagnostics existants conservés dans le laboratoire. SSFR possède déjà ces termes, actuellement enfouis ; une option ne doit pas être présentée comme active dans un moteur qui l’ignore. Donner une solution compatible explicite. En coupe 2D, nommer les grandeurs réellement affichées (champ/densité/profondeur sous surface), sans prétendre qu’une densité 2D est une épaisseur volumique 3D.
3. Bouton **Splash** : impulsion physique bornée, pas un effet graphique ni une réinitialisation. Un clic = une impulsion, sans apport de particules. Même action souris, clavier et tactile ; état explicite si la simulation est en pause.
4. **Pousser l’eau en direct** : geste pointeur/tactile continu, rayon et force compréhensibles, sans conflit avec orbite/sélection. Ajouter une paroi mobile de type piston comme dans la référence ; conservation du volume et déplacement réel des particules. Conserver les autres modes de manipulation.
5. Validation : bascule aller/retour en pause sans tick ; captures des quatre vues sur un même état ; splash et poussée mesurés dans les buffers physiques ; réponse continue et arrêt à la libération/annulation du pointeur ; pas de reset d’eau, perte de particules ou force dépendant de la fréquence des événements. Parcours 2D, bassin PBF, Eau + objets et mobile.

I1 fait partie du résultat demandé. Après la correction physique locale W1, sa barre de diagnostics et son Splash sont implémentés ([rapport I1](../2026-09-13-i1/README.md)). Le piston est désormais implémenté ([preuves](../2026-09-13-i1/piston.md)) ; la poussée directe est corrigée et vérifiée localement ([preuves](../2026-09-13-i1/stir.md)). L’acceptation intégrée, dont le tactile matériel, dépend toujours de W1 et Q1.
