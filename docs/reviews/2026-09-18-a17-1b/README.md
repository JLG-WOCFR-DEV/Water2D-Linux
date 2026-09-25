# A17-1b — cycle de vie des confirmations UI

18 septembre 2026. Contrat : [action-status-a17-1b-v1](../../contracts/action-status-a17-1b-v1.md). Pas d’Actions, pas de p95, pas de commit. Backend `sceneLibrary.ts` / `frameCapture.ts` inchangé.

## Défaut

Après une copie 3D, le toast « Scène ajoutée à la bibliothèque » restait affiché en Eau 2D (bilan, capture 09). Texte déjà présent dans le DOM partagé, pas une promesse obsolète après R2.

## Correctif

- `src/actionStatus.ts` : révision par publication, succès expire à 4000 ms, erreur et progrès n’expirent pas, callback inerte si la révision a changé.
- `startMode` invalide toast, live et `#libraryStatus` juste après l’abort du mode sortant, avant le chargement.
- La bibliothèque distingue succès / erreur / « Ajout d’une copie… ».

Le nouveau mode peut publier son propre état (ex. « Bac calme. ») ; ce n’est pas le succès 3D.

## Preuves

CPU `tmp_f5928f4a` : lint, build, **859/859** (119 fichiers). [validation.log](validation.log).

UI preview `tmp_1f8eeb20` :4190, capture `tmp_643dc2ab`. Chromium headed, Apple / metal-3. Copie réelle puis bascule 2D en **561 ms** (< 4000 ms).

| Étape | `#sceneFileStatus` | `#actionStatus` |
| --- | --- | --- |
| Après copie 3D | Scène ajoutée à la bibliothèque. | idem |
| Après 2D | vide | Bac calme. (nouveau mode) |

[01-toast-3d.png](captures/01-toast-3d.png), [02-after-2d.png](captures/02-after-2d.png), [ui.json](ui.json).

## Limites

Une famille GPU. Pas un lecteur d’écran réel. Les preuves d’abandon retardé de capture restent A17-4.

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui | 859/859 | Chromium headed, Apple metal-3 | non | non |

## Prochain sous-lot

**A17-1c** — textes de sélection et distinction des modes.
