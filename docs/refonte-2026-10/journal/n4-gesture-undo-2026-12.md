# N4 · Annuler et rétablir un geste, même pendant la pause (14 décembre 2026)

## Objectif et contrat livré à Opus (P5b)

Implémentation du système d'annulation / rétablissement de gestes utilisateur conforme à `docs/refonte-2026-10/guide-neon-v27.md` § N4, sans aucune copie GPU supplémentaire par geste ni référence GPU exposée à Preact.

### Contrat public (`src/next/liquid/api.ts`)

- Types exportés : `GESTURE_KINDS`, `GestureKind` (`'add' | 'remove' | 'move' | 'edit' | 'stir' | 'pour'`), `GestureTarget` (`{ kind, seconds }`), `GestureAvailability` (`{ undo, redo }`), `GestureHistory` (`beginGesture`, `endGesture`, `undoGesture`, `redoGesture`), `isGestureKind`.
- `LiquidStatus.gestures?: GestureAvailability` publié à chaque changement via `subscribe`.
- `LiquidRuntimeHandle extends GestureHistory`, implémenté de façon homogène dans `LiquidRuntime` (`src/next/liquid/runtime.ts`) et `createLiquidRuntimeFake` (`src/next/liquid/fake.ts`).

### Changements moteur et runtime

1. **Curseur lexicographique `(tick, nextSequence)` (`src/next/liquid/apic/rewind.ts`)** :
   - `sequence` strictement monotone (jamais réinitialisée après branchement).
   - `compareCursors`, `cursorIncludesEntry` (`s < nextSequence` au tick cible), `checkpointAdmissible` (`point.sequence <= nextSequence` au tick cible), `checkpointBeforeCursor`.
   - `TickJournal.between(fromSequence, untilCursor)`, `canAppendBefore(value, cursor)` (vérification de budget sur le préfixe conservé **avant** toute troncature), `branchCursor(cursor)`. Comportement inclusif de `rewind(seconds)` préservé pour ses appelants.
2. **Restauration factorisée et borne de lecture active (`src/next/liquid/apic/ApicSim3d.ts`)** :
   - `restoreFromPoint` et `replayToCursor` partagés par `rewind(seconds)` et `restoreCursor(cursor, { keepBound })`.
   - `history.bound` actif même lorsque `ticks === head.tick` : `encodeQuanta` ne rejoue jamais spontanément une commande annulée ; une reprise volontaire (`setTime({ paused: false })`, `step()`, `encodeQuanta`) ou une édition acceptée appelle `truncateTo(bound)` (détruisant les commandes annulées et les checkpoints qui les contiennent, y compris au même tick).
   - En cas de saturation du journal (`!canAppendBefore`), refus `budget` sans détruire le futur : `redoGesture()` reste fonctionnel.
   - `remove` dans `updateBody` exécuté synchroniquement avant `readBodies()`, et plafond 10 s calculé en secondes simulées (`10 s` en Standard `1/120 s` comme en Haute `1/60 s`).
3. **Gestion des gestes dans `LiquidRuntime` et `LiquidRuntimeFake`** :
   - Groupes vides et commandes refusées ignorés (`after.nextSequence <= before.nextSequence`).
   - Second groupe concurrent refusé (`busy`).
   - Sans capacité `rewind` : `beginGesture`/`endGesture` réussissent en no-op, l'action ordinaire fonctionne, `gestures` reste `{ undo: null, redo: null }`, `undoGesture`/`redoGesture` renvoient `unsupported`.
   - Annulations empilées : `redoStack` conserve les curseurs de départ (temps simulé intermédiaire inclus) et les consomme en ordre inverse.
   - Reprise de lecture (`setTime({ paused: false })`, `step()`), nouvelle édition ou rembobinage manuel (`rewind`) invalident `redoStack`.
   - Purge automatique dès l'éviction d'un prédécesseur GPU ou le dépassement du plafond de 10 s (`onPrune` / `canRestoreCursor`).
   - Nettoyage factorisé (`afterTimeTravel`) réutilisé par `rewind`, `undoGesture`, `redoGesture` (époque, corps, prise, sonde `probe: null`, dette, mesures, `resetTemporal`).
   - Gestes pointeur (`grab` / `stir`) groupés automatiquement si aucun groupe appelant n'est ouvert, avec gestion `pointercancel` et `dispose` ; caméra (`orbit` / `zoom`) et ouvertures automatiques exclues.

## Vérifications

- **Tests unitaires** : `tests/nextGestureUndo.test.ts` (6 tests : `TimelineCursor`, `TickJournal`, `LiquidRuntimeFake`, `LiquidRuntime` wiring) + `tests/nextRewind.test.ts` (9 tests).
- **Tests discriminants GPU réel** — Linux headless Vulkan, **NVIDIA GTX 1070** (`vendor: nvidia`, `architecture: pascal`, `isFallbackAdapter: false`). **Qualification Apple M4 / Metal encore à faire.**

| Scénario GPU | Palier | Empreinte physique (`particles` + `bodies` FNV-1a) & IDs corps | Verdict |
| --- | --- | --- | --- |
| Pause `t = 42`, A (`seq 7`), B (`seq 8`), checkpoint `(42, 9)`, Annuler B | Standard (`1/120 s`, 65 k) | Restaure `(42, 8)`, `hasBound: true`, `[A]` seul, hash identique au bit près | OK |
| Rétablir B | Standard | Restaure `(42, 9)`, `hasBound: false`, `[A, B]`, hash identique au bit près | OK |
| Annuler B + ajouter C (`seq 9`) + `t = 52` + rembobinage `t = 0` + reprise `t = 52` | Standard | `[A, C]` (B absent), hash à `t = 52` identique au bit près | OK |
| Même scénario complet (A, B, checkpoint `(42, 9)`, Annuler/Rétablir/Branche C + replay) | Haute (`1/60 s`, 262 k) | Empreintes et IDs corps identiques au bit près sur les 3 étapes | OK |
| Borne active `ticks === head` + `encodeQuanta(10)` (reprise sans édition) | Standard | B n'est jamais rejoué (`[A]` seul, `hasBound: false`) | OK |
| Geste multi-ticks (`t = 30 → 60`) + temps intermédiaire (`60 → 90`) | Standard | Annuler → `t = 30` bit-exact ; Rétablir → `t = 90` bit-exact | OK |
| Historique journal saturé (`2 400 B`) après Annuler B + tentative C surdimensionnée | Standard | Refus `budget` ; Rétablir B reste fonctionnel et bit-exact | OK |
| `LiquidRuntime` réel sur canvas (ajout A/B, sélection B, sonde pression, Annuler/Rétablir) | Standard | `paused: true`, `probe: null` puis `epoch: 0 → 1`, corps `["body-0"]` puis `["body-0", "body-1"]`, `gestures` publiés | OK |
