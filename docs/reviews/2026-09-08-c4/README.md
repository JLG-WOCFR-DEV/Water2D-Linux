# C4 — gestes communs et horloge 2D

8 septembre 2026. Ticket Codex (plan Astra/high). Réalisé dans cette session **grok-4.6**, effort **non exposé**. **Code livré.** Pas de G7.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | Astra/high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- `StirCommand2D` : deltas **monde** accumulés, consommés **une fois par tick** 1/60 s (`vx = pending / Δt`). Même trajet 30/60/120 Hz, impulsion ±2 %. Reliquat au tick suivant sur `release` ; `abort` pour pause / blur / onglet masqué.
- 2D : plus de `vx = Δx / FRAME_DT` par `pointermove`, plus d’amortissement `×0.82` par image. Glisser (outil Agiter, vide) ; pas d’agitation pendant drag d’objet, Main/Espace, pan, pause.
- Horloge 2D : `FixedStepClock` partagé (plafond 4 ticks, surplus publié). Adaptateur logiciel : 1 tick par image. Scheduler 3D inchangé.
- Commandes G7 (types seulement) : `src/aimedCommands2d.ts` — agitation au point visé, placement numérique, navigation caméra.
- Contrat : [docs/contracts/stir-2d-v1.md](../../contracts/stir-2d-v1.md).

## Tests (logiciel)

75/75 ciblés : `tests/stirCommand2d.test.ts` (nouveau), `aimedCommands2d`, `stirCommand3d` (régression 3D), `fixedStepClock` (plafond 1 tick), plus boot/panel/hud/camera/numeric/runtime/visualQuality. ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_a28327de`, lint `tmp_b801a1eb`, typecheck `tmp_214e2c62`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5196/?mode=2d`. Preview `tmp_abc6bad5`. 3200 particules. Glisser : chemin/impulsion +262 unités monde. Pause : temps simulé figé après lot en vol ; glisser en pause sans avance. Masquage contrôlé : pas de rattrapage. Job `tmp_c47a48b5`.

Premier essai Playwright : comparaison du temps **avant** Pause vs après (3 ticks de lot déjà réservés, conforme au contrat R7a) — critère corrigé. Deuxième : l’énergie cinétique du spawn masquait le geste — preuve basculée sur l’impulsion de commande.

## Acceptation visuelle

Captures [captures/](captures/) : 2D après glisser, vagues visibles, outil Agiter, HUD « Glissez sur l'eau pour l'agiter. »

## Limites

- Qualification GPU 3D `bench:stir` **non rejouée** (Mac partagé, performance différée).
- Tactile réel non qualifié.
- UI clavier / Escape geste : G7 après H2.
- Surcharge d’horloge ~30 ms au démarrage 2D (compilation) : publiée, pas cachée.
- Suite 644 non rejouée. Campagnes GPU 2D gelées hors de ce smoke.

## Prochain ticket

**C5** — flottabilité et bilan numérique. Pas G7–G15.
