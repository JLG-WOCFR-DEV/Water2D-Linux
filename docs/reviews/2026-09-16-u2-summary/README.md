# U2 — résumé de scène au froid

16 septembre 2026. Lot Grok après R1. Contrat : [scene-summary-u2-v1](../../contracts/scene-summary-u2-v1.md). Reliquat Q1. Pas C8, pas d’Actions.

## Cause

`setTool3('interact')` publie `#sceneSummary` **avant** le canard par défaut. `dropBody` au froid n’appelait que `scheduleScene()` (rendu + persist). Le résumé restait « aucun objet » jusqu’à Pause, qui rappelle `describeScene()`.

## Correctif

Après le seed : `refreshSceneList()` puis `publishScene()`. Compte inchangé : corps + rochers + lampes. Pas de publication à chaque frame.

## Acceptation

1. Bac 3D froid, sans JSON persisté, **avant Pause** : `Bassin 3D, 1 objet.`
2. Liste `insp_pick` : Canard 1.
3. Pause : `Bassin 3D, 1 objet, en pause.`

Hors lot : 4/5 humain, tactile, autre GPU, Actions, p95.

## Preuves

CPU Portly `tmp_2e5b7e91` : lint ciblé, **14/14**, puis **834/834** (117 fichiers), `tsc` + Vite. Bundles `main-CanU8Ko0.js`, `main3d-B7YSkKJp.js`.

UI Chromium headed, Apple / metal-3, `Water2D/dev` :4186, `localStorage` vidé, `?mode=3d&renderer=heightfield` **sans** `&duck`. Job `tmp_8321f298`.

| État | `#sceneSummary` | Liste |
| --- | --- | --- |
| En marche | `Bassin 3D, 1 objet.` | Canard 1 |
| En pause | `Bassin 3D, 1 objet, en pause.` | — |

[u2-ui.json](u2-ui.json), [u2-live.png](u2-live.png), [u2-paused.png](u2-paused.png). Le résumé est `aria-describedby` (pas un libellé visible dans la barre).

Empreintes : [source-sha256.txt](source-sha256.txt).

## Limites

Apple / heightfield. Pas un test lecteur d’écran réel. Une scène persistée ou `?duck` n’emprunte pas ce chemin.

## Prochain lot

R3 (Actions) reste interdit. Humain 4/5 ouvert. p95 isolé et autres GPU restent Codex / décision utilisateur.
