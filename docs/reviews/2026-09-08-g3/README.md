# G3 — laboratoire lisible et valeurs précises

8 septembre 2026. Ticket Grok, lot H1. **Code livré.** IDs de smokes inchangés (`o_pcount`, `o_grav`, `o_preset`, `sec_perf`, `qualityStatus`).

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé | medium |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Sous-groupes Labo : Reconstruction et stabilité, Surface / couleur / absorption, Éclairage, Physique. `o_pcount` / `o_sub` dans Physique ; `o_liquidSurface` dans Reconstruction.
- Saisie numérique liée à chaque range de `#pbody` : validation Entrée/blur, `aria-invalid`, message « Saisissez une valeur entre … et … », Échap restaure la dernière valeur, aucune mutation si invalide.
- Aide d’effet sur Reconstruction, Physique, Surface et Éclairage.
- Qualité : nom FR du preset ; si adapté, « … · adapté automatiquement » + détail dans `#qualityEffective`. Pas d’annonce fps dans ce statut. `window.__quality()` inchangé (contrat C3).
- Bornes HTML physiques non élargies. Tables `VISUAL_QUALITY_*` non modifiées.

## Tests (logiciel)

29/29 ciblés : `tests/numericField.test.ts` (nouveau), `tests/visualQuality.test.ts`, `tests/panel.test.ts`, `tests/boot.test.ts`, `tests/cameraInput3d.test.ts`, `tests/hudCopy.test.ts`. ESLint des fichiers touchés et `tsc --noEmit` verts. Aucun timeout relevé. Suite 644 non rejouée.

Jobs : tests `tmp_56ed161c`, lint `tmp_d53fdac4`, typecheck `tmp_02a4db49`.

## Exécution GPU

Chromium Playwright 151.0.7922.34 headed, `http://127.0.0.1:5195/?mode=pbf`. Hybride, 6 frames, 6000 particules. Gravité 99999 refusée (reste 1500) ; Échap restaure ; 900 accepté sans changer N. Snapshot `__quality()` lu. Job `tmp_ea38ed95`.

## Acceptation visuelle

Captures [captures/](captures/) : Laboratoire + qualité Fluidité, Physique avec champs numériques, Reconstruction, Surface, saisie 99999. Le bassin reste le sujet.

## Limites

- Le message d’erreur numérique peut tomber sous le pli du panneau étroit 224 px (G4 élargit et aligne).
- Tokens / opacité des panneaux : G4.
- Cibles 44 px et feuille unique : G5.
- Erreurs runtime / live regions : G6.
- Performance 30/60 toujours différée.
- Preview toujours `:5195` (job `tmp_ee785064`).

**Prochain ticket : G4.**
