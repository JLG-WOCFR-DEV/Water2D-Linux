# G11 — deux scènes 2D et cohérence avec la 3D

10–11 septembre 2026. Ticket Grok, lot H2. **Code livré.** G12 livré ensuite.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé (plan) | medium |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Catalogue DOM-free `src/scenes2d.ts` : `calm` / `flow`, seed `0x20260904`, document v1, **sans** `ambiance` midi/nuit.
- Sélecteur barre `#scene2dSwitch` (Calme / Écoulement), visible en 2D seulement, masqué en 3D et pendant un coach G10.
- URL `?mode=2d&scene=calm|flow`. `experience=` G10 gagne. Changer de mode 3D retire `scene`.
- Calme : robinet, drain 80 px, fill 0,6, canard 0,45 + balle 0,82, coupe de jour froide, lampe zénithale chaude.
- Écoulement : trois rochers au fond, passage 120 px (même largeur que Barrage G10), robinet, fill 0,7, coupe plus basse et chaude, lampe latérale cyan. Pas un copier-coller de nuit 3D.
- Chrome : Accueil recharge le menu ; barre primaire/secondaire ; HUD pastille ; Recentrer visible en 2D ; panneau fermé en Simple ; swap Calme/Écoulement dans Annuler.
- Première visite 2D sans persistance → Calme. Clic = nouvelle expérience (reset eau). Vocabulaire inchangé : Agiter, Ajouter, Robinet, Pause, Recentrer, Réinitialiser, Exporter.
- GI / shaders / `tileFloor` non modifiés.

## Tests (logiciel)

66/66 ciblés : `tests/scenes2d.test.ts`, `boot`, `hudCopy`, `guidedExperience`, `scenePersist`, `stirCommand2d`, `lightingAmbiance3d`, `panel`. ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète non rejouée.

Jobs : tests `tmp_e8dd9fd8` (premier essai `tmp_9f4045cb` : commentaire `sunAz` dans le source), lint `tmp_9e0b3d9a`, typecheck `tmp_632a8e2f`.

## Exécution GPU

Chromium 151.0.7922.34 headed. Première passe : `http://127.0.0.1:5198`, job `tmp_503caccb`. Passe polish : `http://127.0.0.1:5298`, job `tmp_606a18c2`, 19/19 (Accueil, Recentrer, undo → Calme, trou 120, 3D et coach masquent le sélecteur).

## Acceptation visuelle

Captures [g11-home.png](captures/g11-home.png), [g11-calm.png](captures/g11-calm.png) (robinet, flotteurs, coupe claire, splash d’agitation), [g11-flow.png](captures/g11-flow.png) (rochers, lumière latérale, niveau plus bas), [g11-3d.png](captures/g11-3d.png) (sélecteur 2D absent, Midi 3D).

## Limites

- VoiceOver/NVDA : non joué.
- Performance 30/60 toujours différée.
- Suite complète non rejouée. Pas de campagne GPU longue.
- Les rochers d’écoulement reposent au fond (même limite que G10) : le passage utile est le trou 120 px, pas un barrage de rochers.
- La grille du sol 2D reste répétitive : hors périmètre, Codex si on la touche.
- Le look 2D n’est pas dans le JSON C6 (`ambiance` reste midi/nuit 3D) : il est réappliqué via les curseurs existants.

## Prochain ticket

**G12** — ambiances et son discret.
