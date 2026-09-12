# G20 — accueil et découverte

12 septembre 2026. Modèle **grok-4.6**, effort **medium**. Impeccable `onboard` / `distill`.

## Problème initial

Six cartes textuelles concurrentes, pas d’aperçu du bassin, jargon « solides à particules », parcours guidés au même niveau que les trois expériences.

## Comportement livré

- Aperçu JPEG natif du bac recommandé (26 ko, issu de la capture G16 recadrée), sans lancer le GPU.
- Bassin 3D mis en avant ; Eau 2D et Eau + objets à côté, décrits par ce qu’on voit. Parcours guidés dans `<details>`.
- Réessayer l’aperçu si l’image échoue. IDs `boot2d` / `boot3d` / `bootflex` et routes `?mode=` inchangés.
- Asset émis par le plugin Vite (`copyPublicDir` reste false).

## Fichiers

`index.html`, `src/boot.ts`, `vite.config.ts`, `public/assets/boot/bassin-preview.jpg`, `tests/boot.test.ts`.

## Vérifications

| Commande | Job | Résultat |
| --- | --- | --- |
| vitest boot/scenes2d + lint + build | `tmp_0b0c4c9d` puis `tmp_e9e0e492` | verts, JPEG 26,33 ko dans dist |
| Chromium 153 | `tmp_23139985` | **5/5** (320/390/1280, clavier) |

Le bouton Réessayer restait visible (règle `[hidden]` manquante) : corrigé ensuite, à reconfirmer visuellement dans G21.

## Captures

`home-320.png`, `home-390.png`, `home-1280.png`.

## Limites

- Copie d’accueil légèrement divergente de `ui-settings-v1.md` (contrat historique) ; les IDs et routes sont conservés.
- Pas de police distante ni de second moteur.

## Prochain ticket

**G21 — preuve du parcours complet.**
