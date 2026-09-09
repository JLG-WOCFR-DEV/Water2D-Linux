# G0 — réparations UI évidentes

8 septembre 2026. Ticket Grok, lot H1. **Code livré.** Les IDs des smokes sont inchangés.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé | medium |
| Effort réellement appliqué | **non exposé** — l’outil Cursor de cette session n’offre pas de sélecteur d’effort Grok (`low` / `medium` / `high`) |

## Code livré

- Titre du renderer 3D dans `#renderer3d_title` : un switch n’efface plus le bouton RàZ.
- Reset graphique (`o_resetAll`) limité à RenderSettings + QualityIntent : population, sous-pas, gravité, bac, eau et robinet restent.
- Noms accessibles : Netteté, Activer le robinet, canvas « Bassin aquatique interactif », resets « Réinitialiser [groupe] ».
- Libellé visible `Réinitialiser l'eau` (`id="o_resetWater"` conservé).
- Overlay `#debug` masqué hors `?debug`, `?selftest` et `?bisect`. `R3D_OK` reste dans `__getLog()`.

## Tests (logiciel)

19/19 ciblés : `tests/panel.test.ts`, `tests/boot.test.ts`, `tests/cameraInput3d.test.ts`. ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète 644 non rejouée : pas de nouveau risque numérique.

## Exécution GPU

Chromium Playwright 151.0.7922.34 headed, `http://127.0.0.1:5194/?mode=pbf`, viewport 1280×720 DPR 1. Hybride prêt, bascule SSFR, RàZ encore présent, Pause/Reprendre, reset graphique sans mutation du compte GPU (6000). Rapport : [report.json](report.json).

Le navigateur intégré Cursor est resté sur « Chargement 3D PBF… » après `R3D_OK` ; ce n’est pas l’environnement Chromium qualifié.

## Acceptation visuelle

Captures dans [captures/](captures/). À 1280×720 la barre tient « Réinitialiser l'eau » sans recouvrir les outils. Pas de `R3D_OK` visible. Netteté et RàZ de section lisibles.

## Limites

- La section Performance mélange encore physique et qualité (G2).
- Accueil et hiérarchie Jouer/Laboratoire : G1/G2.
- Performance 30/60 non requalifiée.
- Pas de campaign navigation-smoke production dans ce ticket.

**Prochain ticket : G1.**
