# AQ27-G3/G4 — Relecture des propositions Grok

27 septembre 2026. Deux missions bornées, effort faible, `grok-4.7-build`, exécutées séquentiellement via Portly. G3 : `tmp_dedbedb7`, exit 0 ; G4 : `tmp_35d10aa4`, exit 0. Les briefs ne joignent aucun fichier source ; les sorties sont des propositions, pas une exécution navigateur. Réponses, briefs et métadonnées filtrées conservés dans ce dossier.

## G3 — Statut qualité et aide

Proposition acceptée après relecture : formateur pur sur `QualitySnapshot`, priorité `pending > resizeError non vide > plafond GPU > adaptation > preset`. Le détail d’erreur provient du moteur sans reformulation ; le succès suivant doit retirer ce texte. Les chemins nominaux, unités et valeurs de presets restent inchangés.

Intégration Sol dans `src/visualQuality.ts`, `index.html`, `tests/visualQuality.test.ts` seulement. Le fragment HTML Grok n’est pas un remplacement du sélecteur : conserver les options, labels et structure existants ; ajouter une aide statique liée aux deux contrôles par `aria-describedby`. Ne pas dupliquer le type déjà présent. Aucun nouveau contrôle ou région live sur les chiffres fluctuants.

## G4 — Vérifications

Cas utiles retenus : pending masquant une ancienne erreur ; erreur prioritaire même sans écart de qualité ; borne GPU ; adaptation manuelle/automatique ; différences de flou ou caustiques ; succès nettoyant le détail ; chemin 2D inchangé.

Corrections de la proposition : éviter une assertion naïve à la frontière décimale `0.001` (représentation flottante). L’effacement d’un ancien texte demande un test de publication DOM en séquence, pas seulement deux appels indépendants au formateur. En navigateur, le nom seul n’est attendu que si demandé/effectif coïncident réellement : une adaptation mesurée légitime ne constitue pas un échec. Le parcours réduit vérifie les vrais contrôles et la présentation compacte ; pas de saturation GPU ni d’injection de faux états.

## Limites

Pas de moteur, d’allocation, de stockage ou de valeurs physiques modifiés. Le refus de resize est couvert logiciellement ; aucun OOM matériel provoqué. Le contrôle des attributs d’accessibilité ne certifie pas un lecteur d’écran réel. Aucune mesure de performance. Les résultats d’exécution sont consignés séparément dans `README.md`.
