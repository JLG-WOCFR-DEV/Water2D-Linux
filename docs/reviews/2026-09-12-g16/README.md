# G16 — place de l’eau et responsive

12 septembre 2026. Modèle **grok-4.6**, effort **medium**. Impeccable `adapt`, `distill`, `polish`. Un seul ticket actif.

## Problème initial

F1/F6 du bilan : à 390×844 la barre mesurait 488 px (58 % de la hauteur). L’instruction HUD partageait l’origine du bouton Objets replié. Capturer sortait de l’écran à 320 px. Les messages de fichier déplaçaient les commandes.

## Comportement livré

- Barre principale : Agiter, Sélectionner, Ajouter, Pause, Recentrer. Modes, fichiers et réglages sous **Scène** sous 1100 px / 500 px de haut.
- Panneaux fermés : 320×568 et 390×844 → barre **111 px**, scène **80 % / 87 %**. Paysage 568×320 → **61 px**, scène **81 %**. Bureau 1280×720 → **163 px**, scène **77 %**, commandes principales au premier rang.
- Cibles principales ≥ 44×44 px. Aucun défilement horizontal. Aucun bouton primaire hors écran.
- HUD à droite du bouton Objets replié ; texte entier lisible. Message de fichier en toast bas, sans reflow de la barre.
- Pause et fermeture du panneau restent visibles (y compris 568×320). Échap referme Scène.

IDs des contrôles conservés. `#modebarMore` et `#waterReset` sont des ajouts, pas des doublons.

## Fichiers

`index.html`, `src/panel.ts`, `tests/panel.test.ts`, `tests/cameraInput3d.test.ts`. Moteur, shaders, bibliothèque et capture inchangés.

## Vérifications

| Commande | Job Portly | Résultat |
| --- | --- | --- |
| `verify-checkpoint.mjs` (avant édition) | `tmp_e2e3b660` | ok, 1415+17+3 |
| `vitest` panel/camera/scenes2d/boot | `tmp_693ed966` | 34/34 |
| `npm run lint && npm run build` | `tmp_23636014` | vert (warning Vite documenté) |
| preview `:4186` | `tmp_90629467` | réutilisé |
| `verify.mjs` headed Chromium 153 | `tmp_5d445893` | **45/45**, 0 pageerror |
| détecteur Impeccable | `tmp_8e8ccd3d` | `dark-glow` sur `#lamp-handle` : faux positif déjà noté au bilan |

Node 22.23.2. Captures après démarrage et ≥ 8 frames, viewport fixé dès le contexte (pas un resize en pause).

## Captures

Avant : `captures/before/` (bilan). Après : `phone-320|390`, `landscape-568`, `desktop-1280` (fermé / panneau / toast / Scène), plus `2d-390-closed` et `flex-390-closed`.

## Limites

- Bureau : le secondaire tient sur deux rangées (163 px). Hiérarchie conservée plutôt qu’un flux mélangé.
- Sous 1100 px, Aide / modes / bibliothèque passent par Scène.
- Pas d’appareil tactile réel ; cibles mesurées dans Chromium headed.
- Qualification de performance isolée toujours reportée.

## Prochain ticket

**G17 — dialogues et clavier cohérents** (effort high, Impeccable `harden`).
