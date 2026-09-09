# G1 — accueil orienté expérience

8 septembre 2026. Ticket Grok, lot H1. **Code livré.** Les IDs `boot2d` / `boot3d` / `bootflex` et les routes `2d`, `3d`/`pbf`, `flex` sont inchangés.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé | medium |
| Effort réellement appliqué | **non exposé** — l’outil Cursor de cette session n’offre pas de sélecteur d’effort Grok (`low` / `medium` / `high`) |

## Code livré

- Accueil en `<main id="boot">` (page de choix, plus `role="dialog"` / `aria-modal`).
- Textes C1 : titre « Jouez avec l'eau », sous-texte, cartes Bassin 3D (recommandé) / Eau 2D / Eau + objets, boutons « Ouvrir le bassin / la 2D / Eau + objets ».
- Méthodes PBF/SSFR dans `#boot-tech` (« Détails techniques »), fermé par défaut.
- Aucun `requestAdapter` tant que l’accueil est affiché ; `main` / `main3d` restent en import dynamique après le choix.
- Focus : statut `#loadMessage` pendant le chargement, canvas « Bassin aquatique interactif » après succès. Une fois par transition.
- Accueil défilable (`align-items: safe center`) pour 360 px et hauteur type zoom 200 % (640×360).
- Accueil textuel : pas de vignettes GPU (pipeline de capture non prêt).

## Tests (logiciel)

23/23 ciblés : `tests/boot.test.ts`, `tests/panel.test.ts`, `tests/cameraInput3d.test.ts`. ESLint `src/boot.ts` + `tests/boot.test.ts` et `tsc --noEmit` verts. Aucun timeout relevé. Suite complète 644 non rejouée : pas de nouveau risque numérique.

## Exécution GPU

Chromium Playwright 151.0.7922.34 headed, preview `http://127.0.0.1:5194/`. Accueil sans GPU. Clic `boot3d` : hybride prêt, 6 frames, 6000 particules. `?mode=3d` retire le menu. Rapport : [report.json](report.json). Job `tmp_832632e7`.

## Acceptation visuelle

Captures dans [captures/](captures/). 1280×720, 360×800 (cartes empilées), 640×360 (zoom 200 % équivalent, première carte visible, défilement pour les suivantes). Après lancement : bassin 3D, focus canvas.

## Limites

- Barre encore « 2D / PBF / Solides » et HUD encyclopédique (G2).
- Vignettes de scènes réelles non générées : accueil textuel volontaire.
- Performance 30/60 non requalifiée.
- Suite 644 non rejouée.

**Prochain ticket : G2.**
