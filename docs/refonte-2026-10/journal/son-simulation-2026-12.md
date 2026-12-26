# Son lié à la simulation (26 décembre 2026)

Branche `feat/son-simulation`, première des « idées gardées pour plus tard » de la [feuille de route](../../../ROADMAP.md#point-du-25-décembre-2026--ordre-des-travaux).
À juger à l'oreille par l'utilisateur. En ligne le 26 décembre.

## Ce qui pilote le son (zéro coût GPU de plus)

Toutes les sources sonores viennent d'événements déjà produits ou déjà lus par `LiquidRuntime`, sans nouveau tampon ni lecture GPU :

- **Bulles** (`kind: 'bubble'`) : déjà lus dans `WaterRenderer.readPops()` ; résonance de Minnaert `f₀ = 3,26 / r` avec glissement ascendant et panoramique stéréo d'après la position X dans le bac (`panFromMetres`).
- **Impacts d'objets** (`kind: 'impact'`) : `ImpactWatch.seeStrikes` ([moments.ts](../../../src/next/liquid/moments.ts)) calcule vitesse, position de surface et énergie cinétique `½ m v²` à l'entrée dans l'eau et émet l'événement `impact` sur `onEvents`. Synthèse pure Web Audio (`bubbleSound.ts`) : « plop » de cavité d'air (fondamentale 115–380 Hz inversement liée à l'énergie), souffle d'éclaboussure filtré passe-bande et 2 à 5 gouttelettes secondaires différées.
- **Écoulements, jets et débordements** (`kind: 'pour'`) : déjà émis par `MaterialSystem.drainEvents()` pour tous les robinets, buses et pompes ; complétés par le débit instantané de débordement (`watchMoments`, `goneLitres`) dans `runtime.ts`. Un lit continu de bruit filtré double bande (corps 380–950 Hz + embruns > 2,3 kHz, panoramique stéréo) et de fines micro-bulles suit le débit en L/s puis retombe en silence en ~0,2 s dès que le flux s'arrête, à la pause ou au retour arrière.

## Accès dans l'interface

- Le bouton `Son` de la barre reste en place dans « Écume et bulles » (`workshop-ui-check` inchangé).
- Le menu **Vue** ([ViewMenu.ts](../../../src/next/ui/ViewMenu.ts)) ajoute un interrupteur **Son de l’eau** dans toutes les expériences dotées de `audio-events`, sans ajouter de bouton sur la barre (aucun risque d'encombrement à 360 px).
- Le son suit « Recommencer » et les changements de qualité, et coupe le lit continu sur pause (`runtime.subscribe` → `sound.setPaused`).

## Contrôles (26 décembre, GTX 1070, Vulkan headless)

- Tests CPU : `tests/nextBubbleSound.test.ts`, `nextTries.test.ts`, `nextObjectCallout.test.ts` (41/41), `tsc --noEmit`, `oxlint`, `vite build`.
- `scripts/sound-check.mjs` sur `aquarium-table` : l'interrupteur `Son de l’eau` dans `Vue` branche le synthétiseur (`listeners: 0 → 1`), le lâcher du galet déclenche en `0,72 s` simulées `impact` (`0,297 J`), `pour` (`0,100 L/s` au débordement) et `bubble` (`14` bulles), la pause coupe proprement, 0 erreur.
- `scripts/workshop-ui-check.mjs --only=sound` : OK (`the sound follows a restart`, 0 erreur).
- `scripts/contrast-check.mjs` : `396` textes mesurés, `0` sous `4,5`.
- Non écouté sur matériel réel (M4 / Safari / téléphone).
