# Mode contemplatif (26 décembre 2026)

Branche `feat/contemplatif`, suite des « idées gardées pour plus tard » de la [feuille de route](../../../ROADMAP.md#point-du-25-décembre-2026--ordre-des-travaux).
À juger par l'utilisateur. En ligne le 26 décembre.

## Ce qu'il fait

- **Dérive panoramique lente** ([contemplative.ts](../../../src/next/liquid/contemplative.ts), [runtime.ts](../../../src/next/liquid/runtime.ts)) :
  - Démarre à l'angle exact de la caméra courante (zéro saut) et respire lentement (`±19,5°` en lacet sur 48 s, `±3,2°` en hauteur sur 31 s, borné au-dessus de la table et sous le zénith).
  - Présentation pure : n'agit sur aucun bit du solveur, s'interrompt quand l'onglet est masqué ou pendant un glisser de caméra, et se réancre sans à-coup si l'utilisateur tourne la vue à la main ou au clavier (`reanchor`).
  - Glisse aussi en pause (sculpture d'eau figée).
- **Interface effacée** ([BareView.ts](../../../src/next/ui/BareView.ts), [ViewMenu.ts](../../../src/next/ui/ViewMenu.ts), [LiquidWorkshop.ts](../../../src/next/ui/LiquidWorkshop.ts)) :
  - Bouton **Mode contemplatif** dans le menu **Vue** (0 bouton de plus sur la barre).
  - Réutilise `data-bare-view` : tous les panneaux disparaissent, la pilule de sortie (« Quitter le mode contemplatif ») s'efface après 2,5 s d'inactivité ; `Échap`, `H` ou un clic quittent proprement et arrêtent la dérive.

## Contrôles (26 décembre, GTX 1070, Vulkan headless)

- CPU : `tests/nextContemplative.test.ts`, `nextRain.test.ts`, `nextBubbleSound.test.ts` (10/10), `tsc --noEmit`, `oxlint`, `vite build`.
- `scripts/contemplative-check.mjs` sur `calme` : `Vue → Mode contemplatif` masque l'interface (`data-bare-view`, pilule « Quitter le mode contemplatif »), la caméra dérive en douceur (`yaw +0,049 rad`, `pitch +0,012 rad` sur ~1,1 s), `Échap` quitte proprement et fige la vue (`stayed === exited.yaw`), 0 erreur.
- `scripts/contrast-check.mjs` : `396` textes mesurés, `0` sous `4,5`.
- Non mesuré sur M4 / Safari.
