# Parcours examiné — 17 septembre 2026

Support du [bilan](../../archive/BILAN-2026-09-17.md) et de la [roadmap](../../archive/ROADMAP-2026-10-03.md). Captures du bundle courant dans le navigateur intégré Codex, sur une origine locale d’audit dédiée ; aucune ancienne capture n’est utilisée comme observation actuelle. Chaque PNG a été enregistré puis rouvert pour inspection.

Objectif : découvrir le bassin, ajouter un objet, conserver la composition, comprendre les réglages, vérifier la largeur compacte et passer aux deux autres modes. Ce parcours n’est pas une campagne exhaustive, un test tactile ou une qualification matérielle.

## 1 — Accueil : sain, distinction des modes à préciser

L’entrée recommandée est visible, illustrée et accompagnée d’une action claire. Le texte de la troisième carte repose cependant sur une différence de contenu initial que l’étape 10 ne confirme pas. Les boutons ont un nom accessible ; la compréhension réelle n’a pas été testée auprès d’utilisateurs.

![Accueil](01-accueil.png)

## 2 — Bassin 3D : démarrage réussi, commandes nombreuses

Bassin et canard visibles après le chargement, consigne d’agitation, résumé accessible « Bassin 3D, 1 objet ». Beaucoup de commandes sont représentées uniquement par des icônes ; la découvrabilité sans survol reste à mesurer. Aucun temps de démarrage n’a été chronométré.

![Bassin](02-bassin.png)

## 3 — Canard ajouté en pause : fonctionnel, cohérence à corriger

Pause → Ajouter → Canard → clic dans le bassin. Deux objets annoncés, nouveau canard sélectionné et inspecteur ouvert. Le texte de densité indique 0,34 ; le range expose 0,35 (minimum HTML 0,35). La consigne propose encore d’ouvrir l’inspecteur déjà ouvert. Le temps physique n’a pas été instrumenté ici ; la preuve C7 reste séparée.

![Objet et inspecteur](03-objet-pause.png)

## 4 — Bibliothèque vide : contrat clair, action principale peu explicite visuellement

L’explication précise la sauvegarde de composition sans eau instantanée, le plafond de 12 scènes et la différence copie/duplication. Le champ Nom reçoit le focus. Le bouton principal n’affiche qu’une disquette, malgré son nom accessible « Ajouter une copie ».

![Bibliothèque vide](04-bibliotheque.png)

## 5 — Copie nommée : réussite du cas nominal

La scène « Bilan 17 septembre » apparaît avec miniature, statut de succès et compteur 1/12. Fermeture : retour du focus sur Bibliothèque. Cette entrée appartient à l’origine locale temporaire de la revue. Import/export JSON, téléchargement PNG, quota, rechargement et annulation retardée n’ont pas été rejoués dans ce parcours.

![Copie réussie](05-copie-enregistree.png)

## 6 — Réglages : hiérarchie utile, preset à contextualiser

Image/qualité, Son et Simple/Laboratoire sont séparés. Le preset observé est Fluidité, cadence cible 30 images/s, adaptation automatique décochée. Les contours du cadre montrent de l’aliasing et le rendu est doux dans cet état ; une comparaison contrôlée des presets est nécessaire avant d’en déduire un correctif graphique. Le contraste n’a pas été mesuré.

![Réglages](06-reglages.png)

## 7 — Réduction à 390×844 : chrome utilisable, cadrage tronqué

Après fermeture des panneaux et réduction du viewport de bureau, la barre se compacte et la consigne ne recouvre pas ses boutons voisins dans cette capture. Le bac conserve un cadrage trop serré pour la nouvelle largeur. Il s’agit d’un redimensionnement en cours de session, sans simulation de toucher ou de téléphone physique.

![Redimensionnement compact](07-compact.png)

## 8 — Recentrer à 390×844 : récupération réussie

Le bouton Recentrer rétablit le bac entier. Une règle de cadrage au redimensionnement doit distinguer la vue d’ensemble et un zoom volontaire ; éviter de ramener systématiquement l’utilisateur à la vue générale. Rotation réelle, zoom navigateur et format paysage restent à vérifier.

![Recentrer compact](08-compact-recentrer.png)

## 9 — Passage en Eau 2D : réussi, confirmation héritée

Retour au viewport 1280×720 puis bouton 2D : eau et objets visibles, Calme actif, robinet fermé, consigne adaptée. La confirmation « Scène ajoutée à la bibliothèque » issue du bassin 3D reste affichée en bas. La revue n’a pas reproduit le blocage 2D signalé dans certains anciens rapports.

![Eau 2D](09-eau-2d.png)

## 10 — Passage en Eau + objets : réussi, promesse à aligner

Le mode démarre, montre un canard et annonce « Eau + objets, 1 objet ». Le texte d’accueil « Ici vous les ajoutez » ne suffit donc pas à distinguer les deux modes 3D. La confirmation de bibliothèque demeure également. Les interactions physiques de ce mode n’ont pas été qualifiées par cette seule capture.

![Eau et objets](10-eau-objets.png)

## Traçabilité et limites

- [Manifeste source/build](manifest.json), [état Git avant rédaction](git-status-avant-docs.txt).
- [Lint, build et tests](validation-portly.log), [sortie 0 du job](validation.log) : 835 tests, 117 fichiers. Les tests CPU ont précédé l’ouverture de la scène GPU.
- [Logs navigateur](console.json) : aucun warning/error retourné par la consultation de fin de parcours. [Dernier état DOM](dernier-etat-dom.txt).
- Preview gérée par Portly puis arrêtée volontairement : [journal](preview-stop.log). Son code d’arrêt n’est pas un échec du build ou des tests.
- Les captures attestent de l’affichage et des observations décrites ; elles ne prouvent ni cadence, ni stabilité longue, ni famille GPU, ni conformité d’accessibilité.
- Pas de campagne p95, pas de modification d’assertions, pas de réactivation GitHub Actions, pas d’arrêt d’un autre projet.
