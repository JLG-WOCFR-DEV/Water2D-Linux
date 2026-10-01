# AQ27-G1 — Protocole Grok relu

Proposition reçue via `tmp_1d923ba6` (exit 0, 41 s), session `01a0e338-32dd-7090-bb07-d223dea3ad85`, modèle `grok-4.7-build`, raisonnement faible. Un tour, aucun appel d’outil observé ; réponse et métadonnées filtrées archivées. Le MCP navigateur Grok ne répond pas : **aucun test navigateur exécuté par Grok**. Le brief neuf est la seule donnée de projet transmise ; aucun fichier source joint. La configuration d’outils ne constitue pas une isolation OS.

Ce document prévaut sur `grok-qa-response.json`, qui reste la réponse brute reçue.

## Corrections de relecture

- Utiliser seulement la bibliothèque de l’origine de test isolée, jamais la bibliothèque réelle. La réponse mélangeait ces deux termes.
- `limited` est un booléen de borne de résolution, pas un indicateur de baisse automatique. La géométrie de fenêtre et les plafonds peuvent le modifier légitimement.
- `effective` peut différer de `requested` même avec auto désactivé à cause des plafonds matériels et de pixels. Vérifier la dernière demande sous ces plafonds, pas une égalité inconditionnelle.
- Les préférences sont locales par mode et persistées dans le navigateur, pas limitées à la session en cours. Leur absence du document exporté est conservée.
- Une capture suivie d’un resize ne prouve pas un resize pendant le readback. La course exacte, le rejet et la complétion après abort exigent les tests du contrôleur.

## Parcours nominal à exécuter par Codex

1. Ouvrir le bassin 3D sur une origine de preview isolée. Relever qualité demandée/effective et erreurs ; désactiver l’auto pour rendre le comportement observable.
2. Enregistrer une composition de test avec sa capture. Après succès, modifier la résolution puis reprendre la lecture ; vérifier que le rendu avance et que `pending` finit faux.
3. Mettre en pause, changer la taille, vérifier la nouvelle image puis reprendre. Conserver la demande de rendu et les objets de la composition.
4. Réactiver l’auto, masquer/réafficher si le navigateur permet de produire réellement cet état ; vérifier l’absence d’adaptation héritée de l’interruption. Ne pas simuler `document.hidden` ou prétendre observer un événement inaccessible.
5. Désactiver l’auto à nouveau et vérifier la restauration des réglages demandés sous les bornes existantes. Contrôler la console et fermer l’onglet de test après vérification.

Les reprises lentes, échecs et ancienne session sont couverts séparément par tests logiciels. Pas de saturation volontaire, benchmark p95, qualification multi-GPU ni preuve lecteur d’écran.
