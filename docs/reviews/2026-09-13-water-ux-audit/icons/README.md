# U0 — Menus par icônes

Passe du 13 septembre, sur `a99d9d3` avec modifications locales non commitées. **Implémenté et vérifié localement**, sans modifier solveurs, reconstruction ou éclairage. [Roadmap IA / effort](../../../archive/PLAN-CORRECTIONS-2026-09-13.md).

Lucide remplace les libellés des actions de la barre, de la palette Ajouter, de l’inspecteur, de la bibliothèque et des réinitialisations. Les noms des modes, scènes, paramètres et formats d’image restent visibles. Les noms accessibles, raccourcis, états pressés/désactivés et masquages sont conservés. Pause/Reprendre et Son changent de pictogramme. Une infobulle apparaît au survol ou au focus clavier, y compris dans un dialogue ; Échap la ferme.

À 1280×720, la barre passe de **163 px / trois rangées** à **136 px / deux rangées**, soit 27 px rendus au bassin (16,6 % de réduction de la hauteur de barre). À 360×800 et 320×800, la barre fermée fait **61 px / une rangée** ; le menu secondaire reste dépliable. La palette comporte des cibles de 44×44 px. Les six commandes primaires font au moins 44×44 px à 320 px. Cette mesure de densité ne constitue pas un test d’utilisabilité.

## Preuves

| Capture / contrôle | Résultat |
| --- | --- |
| [Avant, bureau](before-desktop.png) / [après, bureau](after-desktop.png) | Réduction des textes d’action ; champs et noms de modes conservés |
| [Palette au clavier](palette-keyboard.png) | Flèche droite : Canard → Balle ; Échap restitue le focus à Ajouter |
| [Bibliothèque au clavier](library-keyboard.png) | Nom → Tab → Ajouter une copie ; aide visible dans la couche du dialogue ; Échap restitue le focus à Bibliothèque |
| [Barre 3D](after-3d.png) | Pause, Midi/Nuit, Orbite/Nager présents sous forme d’icônes ; la grosse lampe préexistante illustre L4 encore ouvert |
| [Menu mobile](after-mobile-menu.png) / [palette mobile](after-mobile-palette.png) | Commandes accessibles sans débordement ; six objets/actions sur deux rangées dans la palette 3D |
| [Bibliothèque mobile](after-mobile-library.png) | Pas de débordement horizontal ; fermeture visible ; libellés distincts des deux captures conservés |
| [Contrôles DOM](ui-checks.json) | Pause → Reprendre → Pause : icône conservée ; Son : volume/mute et état pressé synchronisés ; contrôle à 320 px ; Rétablir masqué sans suppression préalable |

## Validation logicielle

- Portly `tmp_80e68405` : `npm run build && npm run lint && npm test -- --maxWorkers=1` — **exit 0, 107 fichiers / 788 tests réussis**.
- Après la correction du masquage des boutons et du placement des infobulles : Portly `tmp_182d2256`, `npm run build && npm run lint` — **exit 0**. Le dernier ajustement est couvert par la confirmation visuelle/DOM desktop et mobile, sans rejouer les 788 tests.
- Build final : `index-D4QHwHEl.js`, `main-B62fV09z.js`, `main3d-DP6G8A69.js`. Vérification d’interaction sur serveur Vite local Portly, navigateur intégré Chromium ; aucun message de console de niveau error observé lors de cette vérification. `git diff --check` réussi.
- Avertissement Vite déjà présent : import JSON sans attribut pour le futur chargement natif de configuration. Build réussi, non modifié dans ce lot.
- Détecteur Impeccable exécuté une fois via Portly `tmp_4c27d9d8` : **exit 2, mode dégradé** car les parseurs HTML/CSS du skill sont absents. [Résultat](design-check.json) : un halo coloré préexistant sur l’inspecteur (`index.html`, ancienne ligne 179). Aucun bilan de contraste automatique complet n’est revendiqué. L’inspection visuelle et les mesures DOM ont été faites séparément.

CPU puis inspection GPU séquentiels ; pas de campagne de performance ni qualification numérique supplémentaire. Viewport rétabli, son remis hors service et retour à l’accueil en fin de contrôle. Les réglages/scènes persistés déjà présents ne sont pas réinitialisés. Les défauts d’eau et de lampes restent les lots W/L de la roadmap ; aucune acceptation ergonomique par cinq utilisateurs ni qualification C8 globale n’est revendiquée.
