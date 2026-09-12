# G18 — une seule valeur et une description accessible

12 septembre 2026. Modèle **grok-4.6**, effort **medium**. Impeccable `harden`.

## Problème initial

F4 : Volume pas 5, saisie 41 → champ 41, curseur 40, `aria-invalid=false`. F5 : après remplacement du canvas, `aria-describedby=sceneSummary` disparaissait.

## Comportement livré

- Après Entrée/blur, le champ affiche la valeur alignée au pas et bornée (`alignNumeric`). Volume 41 → **40 affiché et appliqué**.
- Saisie vide ou invalide : ancienne valeur restaurée, `aria-invalid`, message lié via `aria-describedby`.
- Échap restaure sans appliquer. Les raccourcis de scène restent filtrés pendant l’édition.
- `copyCanvasIdentity` recopie `aria-describedby` (défaut `sceneSummary`), le nom et tabindex. Conservé au démarrage et après 2D / Eau + objets / Bassin 3D.

## Fichiers

`src/numericField.ts`, `src/panel.ts`, `tests/numericField.test.ts`, `tests/panel.test.ts`. Pas de changement de domaine physique ni de pas HTML.

## Vérifications

| Commande | Job | Résultat |
| --- | --- | --- |
| vitest numeric/panel + lint + build | `tmp_0ee0a0a2` | 20/20, lint/build verts |
| Chromium 153 | `tmp_f15e63fe` | **7/7** |

## Captures

`captures/volume-snapped.png`, `canvas-described.png`.

## Limites

- Playwright refuse `fill('abc')` sur `input[type=number]` ; le cas invalide est injecté par `value` + `blur`.
- Pas de lecteur d’écran réel.

## Prochain ticket

**G19 — bibliothèque compréhensible et capture.**
