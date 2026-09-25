# A17-1c — consignes de sélection et accueil

18 septembre 2026. Pas d’Actions, pas de p95, pas de commit. `contextHud3D` (L4b) inchangé.

## Défaut

La consigne proposait d’ouvrir l’inspecteur déjà ouvert. L’accueil opposait Eau + objets (« Ici vous les ajoutez ») au canard déjà présent du bassin, alors que flex démarre aussi avec un canard.

## Correctif

- `selectionHud` / `tapHud` : « …sélectionné. Déplacez-le dans le bac. » — valable panneau ouvert ou fermé, sans machine d’état.
- Accueil flex : « L'eau pousse et porte les objets. Posez-en, éclairez, observez le contact. » Plus de promesse fausse sur l’absence de canard.

## Preuves

CPU `tmp_e2c91204` : lint, build, **859/859**. UI `tmp_87af6b06`, preview `tmp_57742ec4`, Apple / metal-3.

HUD mesuré : `Canard sélectionné. Déplacez-le dans le bac.` Flex sans « Ici vous les ajoutez ».

[01-accueil.png](captures/01-accueil.png), [02-selection.png](captures/02-selection.png), [ui.json](ui.json).

## Limites

Entrée directe flex headed non rejouée (le texte d’accueil l’est). Pas de test humain.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui | 859/859 | Chromium headed, Apple metal-3 | non | non |

## Prochain sous-lot

**A17-2a** — libellé visible « Ajouter une copie ».
