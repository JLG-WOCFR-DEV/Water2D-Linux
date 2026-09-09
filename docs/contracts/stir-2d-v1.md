# C4 — agitation 2D et horloge, contrat v1

8 septembre 2026. Même modèle que [R6a 3D](../reviews/2026-09-06-stir-contract.md) et [R7a](../reviews/2026-09-06-clock-contract.md). Les shaders, le PBF et `VISUAL_QUALITY_*` restent hors lot. L’UI clavier (G7) n’est pas livrée ici.

## Unités

| Grandeur | Unité | Notes |
| --- | --- | --- |
| Position / delta | unités monde du bac 2D | `screenToSim2D`, pas des pixels écran |
| Rayon | `sim.mR` (défaut 62) | Réglage Laboratoire `o_mR` ; n’entre pas dans l’impulsion |
| Force | 0 ou 1 | 1 pendant le geste et le reliquat terminal |
| Impulsion d’un tick | `pending · force` | Indépendante de la cadence d’événements |
| Vitesse souris au solveur | `vx, vy = pending / Δt_tick` | Consommée **une fois par tick** 1/60 s, y compris si plusieurs sous-pas |
| Durée d’un tick | `PHYSICS_TICK_SECONDS` | Identique à la 3D |
| Gain particule libre | 10 | `Δv = 10 · impulsion` au centre (`fall = 1`) |

Un même trajet monde, échantillonné à 30, 60 ou 120 événements/s, éventuellement regroupé, produit la même impulsion à **±2 %**. La longueur de chemin consommée respecte le même ±2 %.

## Phases

| Phase | Entrées | Effet |
| --- | --- | --- |
| `begin` | `pointerdown` gauche, outil Agiter, vide (pas d’objet), pas Main/Espace | Capture le pointeur ; n’écrit pas une vitesse |
| `move` | `pointermove` du pointeur capturé, hors pause | Ajoute le delta monde au pending |
| `release` | `pointerup`, `pointercancel`, `lostpointercapture` | Reliquat au plus tard au tick suivant, puis `vx = 0` |
| `abort` | pause, `blur`, onglet masqué, changement d’outil, drag d’objet, Main | Pending jeté ; reprise sans dump |

Pas d’agitation pendant un drag d’objet, de lampe, de rocher, un pan caméra, ou hors outil Agiter. Le survol sans clic n’agite plus (aligné sur « Glissez sur l'eau » et sur la 3D).

Les événements reçus pendant la pause n’alimentent pas l’accumulateur. Un cadrage caméra en pause n’appelle pas `consume`.

## Horloge 2D

`FixedStepClock` partagé. Tick 1/60 s, au plus **4** ticks par lot GPU, surplus publié (`overloadSeconds`). Pause et masquage horodatés : réserve abandonnée, pas de rattrapage du temps inactif. L’adaptateur logiciel consomme au plus **1** tick par image (le pending reste borné à 4). Le scheduler 3D n’est pas réécrit.

`window.__gpuHealth().clock` et `.physicsTicks` existent aussi en 2D.

## Commandes pour G7

Fichier `src/aimedCommands2d.ts`, branchées sur le clavier en G7 :

- **Agitation clavier** : `AimedStirIntent2D` au point visé `(x, y)` + delta monde ; `applyAimedStirIntent2D` / `pulseAimedStirIntent2D` alimentent la même `StirCommand2D`. Escape d’un geste en cours = `abort()` (après fermeture aide/menu déjà gérée).
- **Placement numérique** : `NumericPlaceIntent2D` — ne passe pas par l’accumulateur.
- **Navigation caméra** : `CameraNavIntent2D` — ne passe pas par l’accumulateur.

## Hors contrat

Flottabilité (C5), picking (C7), UI clavier (G7), qualification GPU 3D `bench:stir` encore ouverte, performance 30/60 différée.
