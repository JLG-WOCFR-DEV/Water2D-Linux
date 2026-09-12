# G19 — bibliothèque compréhensible et capture

12 septembre 2026. Modèle **grok-4.6**, effort **medium**. Impeccable `clarify` / `harden`.

## Problème initial

F7/F9 : Enregistrer créait toujours une nouvelle entrée ; Ouvrir/Dupliquer/Renommer/Supprimer actifs sans cible ; compteur filtré par mode avec plafond 12 global ; « Capturer + UI » ne capturait pas les panneaux HTML.

## Comportement livré

- **Ajouter une copie** : nouvel ID depuis la composition courante. Dupliquer recopie la sélection. Renommer/Supprimer/Ouvrir désactivés sans cible.
- Compteur **N / 12 au total**, filtre d’expérience explicite. Liste 2D vide avec scènes 3D : « occupées ailleurs », pas 0/12 disponibles.
- Occupé visible (`aria-busy`, boutons bloqués) pendant ajout/capture.
- Texte : composition et réglages, sans l’état instantané de l’eau.
- **Image du bassin** / **Avec titre et légende**. PNG 1280×720 inchangé. Backend `sceneLibrary.ts` / `frameCapture.ts` non modifiés.

## Fichiers

`index.html`, `src/sceneLibraryBar.ts`, `tests/sceneLibrary.test.ts`.

## Vérifications

| Commande | Job | Résultat |
| --- | --- | --- |
| vitest library + lint + build | `tmp_8f41b375` | 13/13, verts |
| Chromium 153 | `tmp_3af09f20` | **6/6** |

## Captures

`library-empty.png`, `library-saved.png`, `library-filter.png`.

## Limites

- Pas de mise à jour implicite de la scène ouverte (contrat distinct).
- Quota réel non injecté dans ce smoke (déjà couvert D1).

## Prochain ticket

**G20 — accueil et découverte.**
