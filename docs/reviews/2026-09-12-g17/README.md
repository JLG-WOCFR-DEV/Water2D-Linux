# G17 — dialogues et clavier cohérents

12 septembre 2026. Modèle **grok-4.6**, effort **high**. Impeccable `harden`.

## Problème initial

F2 : Aide avec `aria-modal=true` laissait Tab aller sur Options. Focus initial sur Fermer rognait le titre. Menu Ajouter : flèche bas restait sur Canard. Raccourcis globaux ignoraient les champs mais pas la modale. Échap devait fermer une seule couche.

## Comportement livré

- Aide et Bibliothèque sont des `<dialog>` natifs (`showModal()`), une seule à la fois, fond inerte, titre focalisé avec `preventScroll`.
- Tab / Maj+Tab restent dans la modale (piège explicite en plus du top-layer). Échap et Fermer restaurent l’ouvreur encore visible, sinon Scène, sinon le canvas.
- Suppr, G, Espace et raccourcis de scène n’agissent pas tant que la modale ou le menu Ajouter est ouvert.
- Menu Ajouter : flèches, Home, End, Échap, activation. Tab referme le menu.
- `installSceneLibraryBar` reste aborté au changement de mode ; un Échap suffit après 2D → Eau + objets → Bassin 3D.

## Fichiers

`src/workshopDialog.ts` (nouveau), `src/keyboardTarget.ts`, `src/panel.ts`, `src/sceneLibraryBar.ts`, `index.html`, branchements `src/main.ts`, `src/main3d.ts`, `src/boot.ts`. Tests `tests/workshopDialog.test.ts`, `tests/panel.test.ts`, `tests/keyboardMap.test.ts`.

## Vérifications

| Commande | Job | Résultat |
| --- | --- | --- |
| vitest ciblé + lint + build | `tmp_09a57466` | 19 tests du lot + lint/build verts |
| Chromium 153 headed | `tmp_2d4d838b` | **15/15** |

Le premier smoke Tab s’échappait (piège natif insuffisant sous Playwright) : piège explicite ajouté, puis le cas Espace sur Fermer a été corrigé dans le reproducteur (activer Fermer n’est pas un geste de scène).

## Captures

`captures/help-open.png`, `library-open.png`, `add-menu.png`.

## Limites

- Compte exact des listeners `getEventListeners` non exposé ; preuve : un Échap après trois changements de mode.
- Pas de lecteur d’écran réel.

## Prochain ticket

**G18 — une seule valeur et une description accessible.**
