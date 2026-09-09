# G6 — états, erreurs et aide

8 septembre 2026. Ticket Grok, lot H1. **Code livré.** Lot G0–G6 **terminé**. Pas de G7–G15.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé | high |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Panneau d’arrêt : titre « La simulation s'est arrêtée. », message FR selon timeout / asset / GPU / annulation, **Réessayer** (recrée le rendu), **Choisir une autre expérience** (retour accueil), détails techniques + copier. Pause désactivée « Simulation arrêtée ». Jamais « Reprendre » comme réparation GPU.
- `#actionStatus` `aria-live=polite` : « Eau réinitialisée », « Objet supprimé », annonce d’erreur. Chargement : `role=status`. Erreur : `role=alert` assertive.
- Aide explicite `#helpBtn` / `#helpDialog` (gestes courts), Fermer / Échap, scène encore visible. Accueil `#boot` n’est pas un dialogue.
- Hook `window.__presentRuntimeFailure` pour injecter l’UI d’erreur sans changer le solveur.

## Tests (logiciel)

31/31 ciblés : `tests/runtimeCopy.test.ts` (nouveau), boot, hud, panel, camera, numeric. Premier passage : `aria-modal` de l’aide cassait le test accueil (corrigé : le test vise `#boot` seulement) ; `techText` inutilisé retiré. ESLint + `tsc --noEmit` verts. Jobs `tmp_94855817`, `tmp_9254b33a`, `tmp_a4e7dd1e`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5195/?mode=pbf`. Hybride, 6000 particules. Aide ouverte/fermée, reset annoncé, erreur GPU injectée. Job `tmp_e8e0de14`.

## Acceptation visuelle

Captures [captures/](captures/) : aide sur la scène ; overlay d’arrêt avec Réessayer / autre expérience / détails. L’aide ne reste pas masquante.

## Limites

- L’erreur Playwright est une **injection UI** (`__presentRuntimeFailure('GPU timeout')`), pas une panne GPU réelle recréée. Réessayer n’a pas été recliqué (éviterait un second boot). Copie presse-papiers non exercée.
- Timeout / asset / annulation classés par tests unitaires, pas rejoués GPU.
- État de sauvegarde : G8 (après H2).
- Tactile réel : non qualifié (G5).
- Performance 30/60 toujours différée.
- Suite 644 non rejouée.

**Lot remis à Codex pour revue B et C4–C7. Ne pas commencer G7–G15 avant H2.**
