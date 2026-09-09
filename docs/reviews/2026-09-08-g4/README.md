# G4 — finition graphique du chrome

8 septembre 2026. Ticket Grok, lot H1. **Code livré.** Aucun shader, aucun seuil physique.

## Réglages réellement utilisés

| Champ | Valeur |
| --- | --- |
| Modèle | grok-4.6 (Cursor Grok 4.6) |
| Effort demandé | medium |
| Effort réellement appliqué | **non exposé** — pas de sélecteur d’effort Grok dans cette session |

## Code livré

- Tokens C1 dans `:root` : panneaux `#14242e`, surfaces `#1c3340`, texte `#e8f4f8`, secondaire `#b8cbd3`, accent `#67d7f3`, erreur `#ffb4ab`.
- Panneaux, barre, inspecteur et HUD opaques (plus de verre sur les zones de texte). Titres 16 px, contrôles 14 px, métadonnées 12 px. Focus 2 px + décalage 2 px.
- Carte Qualité distincte des accordéons Labo. Composer le bassin en surface secondaire. Champs numériques alignés sur le curseur.
- Largeur réglages 288 px, inspecteur 256 px (≥1200). Hover Pause plus clair ; disabled à 45 %.

## Tests (logiciel)

28/28 ciblés (tokens dans `tests/cameraInput3d.test.ts` + suite UI). ESLint du test HTML vert. Suite 644 non rejouée.

Jobs : tests `tmp_b3e78150`, lint `tmp_3c235ab5`.

## Exécution GPU

Chromium 151.0.7922.34 headed, `http://127.0.0.1:5195/?mode=pbf`. Hybride, 6 frames, 6000 particules. Contrastes mesurés : titre 14,17:1, statut 7,84:1. Job `tmp_af7882db`.

## Acceptation visuelle

Captures [captures/](captures/) : même scène à 1280×720 et 1440×900. Le bassin reste le sujet ; le chrome est lisible sans retouche shader.

## Limites

- Feuille unique et 44 px : G5.
- Erreurs / live regions : G6.
- Performance 30/60 toujours différée.
- Hover/disabled distingués par mesure CSS, pas par audit WCAG AAA.

**Prochain ticket : G5.**
