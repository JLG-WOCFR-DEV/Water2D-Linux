# G29-3 — sauté

29 septembre 2026. Aucun correctif. Aucun fichier applicatif modifié.

## Déclencheur

G29-3 ne part que sur un défaut d’interface confirmé par G29-1 ou G29-2 : statut inexact, aide non reliée, focus perdu ou contrôle masqué inaccessible.

| Source | Constat |
| --- | --- |
| [G29-1](../2026-09-29-grok-g1/README.md) | Cinq parcours PASS. Le statut « Fluidité » apparaît après le tick de qualité. Le focus Tab va vers la case automatique à 320×568 et 1280×720. Aucun défaut UI retenu. |
| [G29-2](../2026-09-29-grok-g2/README.md) | B25-2 et B25-3 confirmés comme défauts visuels. L’infobulle « Pause » sur une capture de mouvement vient du pointeur posé sur le bouton. Aucun défaut UI retenu. |

Les correctifs de contour, de frange et de diagonales modifient le rendu. Ils restent Astra/Sol.

## Statut

**SKIPPED.** Pas de ticket, pas de patch, pas de parcours navigateur pour ce lot.

## Suite non débloquée

Le plan reprend ensuite la première intégration dont le contrat est prêt. Aucune ne l’est.

| Mission | Porte manquante |
| --- | --- |
| G29-4 — Matériau et verre | [material-reviewed.md](../2026-09-26-grok-chain/material-reviewed.md) est une spécification relue, pas une API. Il manque le paquet Astra/Sol : capabilities par renderer, unités, espaces colorimétriques, bornes, défauts, erreurs et conservation. Aucun contrat AQ25-1 dans `docs/contracts/`. |
| G29-5 — Spot et caustiques | AQ25-2 n’a pas de contrat livré. Le bilan du 29 septembre constate que le calcul de lampe n’a pas d’entrée de surface d’eau. AQ25-7a–7d ne décrit pas le champ de surface, les renderers compatibles, l’occultation ni le budget d’un spot. |
| G29-6 — Catalogue et aquarium | Pas de manifeste d’assets accepté, pas de ballon ni de planche qualifiés, pas de contrat RG26-8 de conservation livré pour ce parcours. |

RG26-2/3/4 ne sont pas à réécrire. Écume, buse, volume et Shore break restent après ces moteurs.
