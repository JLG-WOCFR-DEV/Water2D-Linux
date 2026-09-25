# A17-2b — autres actions et accessibilité

18 septembre 2026. Pas d’Actions, pas de p95, pas de commit. Eau/Particules/Splash **non déplacés**.

## Cas corrigés

1. **Menu Ajouter** : grille d’icônes 44 px sans libellé. Désormais colonne avec Canard, Balle, Rocher, Lumière, Verser, Effacer visibles.
2. **Tab** fermait le menu sans `preventDefault` ; le focus restait sur un item masqué. Tab et Échap ferment et rendent le focus à `#addBtn`.
3. **Retour de focus Bibliothèque** : le `<dialog>` natif restaurait l’élément actif *avant* `showModal` (souvent un autre bouton). Restauration de l’ouvreur en `queueMicrotask`.

## Mesures

Tokens `:root` (WCAG relative luminance) : texte 14,17 ; muet 9,47 ; accent 9,53 sur `--ui-panel`. HUD mesuré 14,17 ; barre 15,89. Tous ≥ 4,5:1.

Noms accessibles : Sélectionner, Ajouter un objet, Recentrer, Bibliothèque, Capturer.

## Preuves

CPU `tmp_b43c2b65` : **866/866** (121 fichiers). UI `tmp_073f3879`, preview `tmp_58883cc6`, Apple / metal-3, 1280×720 et zoom CSS 200 %.

[01-add-menu.png](captures/01-add-menu.png), [02-zoom-200.png](captures/02-zoom-200.png), [ui.json](ui.json).

## Limites déclarées

- Recentrer / Bibliothèque / Capturer restent des **icônes** dans la barre (noms aria + infobulle au focus). Pas d’étiquette visible supplémentaire (2a couvre la sauvegarde).
- Lecteur d’écran réel : **OPEN** (un agent n’en est pas un).
- Parcours clavier : Tab/Entrée/Espace/Échap sur Ajouter et Bibliothèque dans Chromium. Pas un audit WCAG global.
- 320 px non rejoué ici (390 l’a été en 2a).

## Statuts

| Implémenté | Tests logiciels | Parcours navigateur | Qualification matérielle | Acceptation humaine |
| --- | --- | --- | --- | --- |
| oui (cas ci-dessus) | 866/866 | Chromium headed, Apple metal-3 | non | non (lecteur d’écran OPEN) |

## Prochain sous-lot

**A17-3** — cadrage après resize, sans téléporter la nage ni une vue volontaire.
