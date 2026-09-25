# G19-2 — clavier, compact et zoom, 25 septembre

**LIVRÉ dans le périmètre clavier/compact/zoom ciblé ; B25-6 corrigé et rejoué.** Chrome, preview Portly `tmp_414fced6`, origine de test `http://127.0.0.1:4296`. Les changements préexistants du workspace sont conservés.

## B25-6 — Espace n’active pas les boutons en 2D

Reproduction minimale : donner le focus au bouton Objets, presser Entrée pour ouvrir, puis Espace pour fermer. Avant correction, `aria-expanded` reste `true` ([preuve rouge](space-before.json)). Le gestionnaire global `keyup` 2D annulait l’action native d’Espace même sur un bouton ; `keydown` l’excluait déjà. La 3D avait déjà cette exclusion.

Correctif borné dans `src/main.ts` : ignorer le relâchement déjà traité ou en composition, ainsi que les champs et boutons identifiés dans la cible, le focus actif et le chemin de l’événement. Aucun changement de calcul, délai, stockage ou rendu.

Rejeu par les vraies commandes clavier de Chrome, sur le nouveau bundle : Objets `false → true → false`, Pause `Pause → Reprendre` à 390 × 844 ([preuve verte](space-after.json)). En saisie, « Clavier » + Espace + b donne « Clavier b », sans ajouter d’objet. Espace sur le canvas laisse les quatre objets et la pause inchangés. Les boutons Objets passent aussi dans Bassin 3D et Eau + objets ([résultats](space-other-modes.json)). Ce test navigateur constitue la preuve de régression ; aucune assertion sur une simple chaîne du fichier source n’a été ajoutée.

![Inspecteur 2D ouvert avec Espace après correction](captures/03-space-after-390.png)

## Parcours observés

Les relevés [ui.json](ui.json) conservent le contexte, le focus visible, le ratio, le résumé de scène, les dialogues et les dimensions. Ils utilisent les éléments DOM exposés par l’app, sans injection d’état.

| Parcours | Résultat |
| --- | --- |
| 2D bureau : b → sélectionner/modifier → Cmd+Z/Cmd+Maj+Z → copie en bibliothèque → retrouver | Réussi ; ratio 0,82 → 0,83 → 0,82 → 0,83, scène retrouvée à quatre objets |
| Bibliothèque et aide : Tab, Maj+Tab, Échap, retour au bouton d’origine | Réussi ; focus visible, confinement des dialogues vérifié |
| Chrome à 200 % réel | Zoom natif confirmé à 200 %, DPR 2 ; bibliothèque contenue, défilement disponible, boucle de focus et fermeture fonctionnelles |
| 2D 390 × 844 | Reproduction rouge puis verte d’Espace ; Pause et inspecteur fonctionnels |
| 2D 320 × 568 | Modifier, Annuler/Rétablir, ouvrir la bibliothèque, retrouver une scène, saisie protégée et fermeture fonctionnels |
| Deux modes 3D à 320 × 568 | Espace sur Pause et Objets fonctionnel ; en Eau + objets, Tab atteint Taille, Dupliquer et Supprimer, avec défilement interne rendant le dernier bouton visible |

![Bibliothèque au zoom natif 200 %](captures/02-zoom-200-library.png)

![Dernier bouton de l’inspecteur atteint au clavier à 320 pixels](captures/05-compact-320-bottom.png)

À 320 × 568, l’inspecteur avec un objet sélectionné couvre le HUD. La capture montre que son texte d’aide reste disponible dans le panneau, que celui-ci défile au focus et qu’Échap rend le HUD et le focus au bouton Objets. Aucun défaut bloquant supplémentaire établi pour ce recouvrement ; cela ne constitue pas une acceptation visuelle mobile générale.

Les captures ci-dessus et `04-compact-320.png` ont été inspectées. Les erreurs de ciblage d’un texte non focalisable et d’un bouton de mode dans un menu fermé ont été corrigées dans le parcours, sans patch produit. Le zoom a été restauré à 100 %, l’override de viewport réinitialisé et l’onglet GPU fermé.

## Validation et frontières restantes

Portly `tmp_d97c86d4`, `portly wait` exit **0** : lint, TypeScript/build et **892 tests / 124 fichiers**. [Journal](validation.log). CPU exécuté après fermeture de l’onglet GPU, avant le rejeu navigateur. [Console après](console-after.json) : aucune erreur ou alerte enregistrée.

Empreintes SHA-256 après correction :

```text
7ec7331edcb1e5095cdccb726f608dda3628a0d53cd9189183ab1120dea714d0  src/main.ts
0c4420a9fe03a38eb74a7cb649cf7a648aaa8bd160260b55be5a47eb83e4ecea  dist/index.html
f2f22283ba85c1f758c421d0db2da598cbfc0c67e7393dab31b0a429b6f5fd14  dist/assets/main-D4EySIGF.js
```

**Limites :** qualification tactile et lecteur d’écran réel non réalisée. Les parcours 3D et le cas G19-1 initialement ouverts ont été complétés dans la reprise ci-dessous. Ne pas transformer ces observations en qualification GPU, physique ou performance. B25-4 reste une correction UI suivante, sans modification de ses calculs.

Pour la reprise, réutiliser ces preuves et ne pas rejouer B25-6 comme un bug ouvert. Les limites du canal Grok sont consignées dans [la procédure CLI](../../grok-cli-handoff.md) : ancienne session à ne pas reprendre, accès aux fichiers à borner avant toute nouvelle remise.

## Reprise finale — protocoles Grok exécutés par Codex

Portly `tmp_f172e412`, bundle existant `main-D4EySIGF.js`, Chrome réel. Dans **Bassin 3D et Eau + objets**, à **390 × 844, 320 × 568 et zoom natif 200 %** : ajout au clavier b, sélection de l’objet ajouté, densité 0,58 → 0,59, Cmd+Z → 0,58, Cmd+Maj+Z → 0,59, puis bibliothèque et récupération de la scène sauvegardée à deux objets. Deux copies de test ajoutées à 390 px, portant la bibliothèque dédiée à 12/12 ; pas de suppression de scènes personnelles. Les reprises à 320 px et au zoom retrouvent ces copies.

Focus visible dans les relevés, Échap rend le focus au bouton Bibliothèque ; au zoom, Tab depuis Fermer reboucle au titre et Maj+Tab retourne à Fermer dans les deux modes. Le zoom est attesté par « Zoom : 200 % » dans l’accessibilité native Chrome et le viewport 1280 × 573 ; il a été restauré à 100 %. [Relevés complétés](ui.json), [Bassin 3D à 200 %](captures/08-3d-zoom-200.png), [Eau + objets à 200 %](captures/07-flex-zoom-200.png), [console sans erreur/alerte](console-final.json). Les deux captures de zoom ont été inspectées. `06-3d-library-320.png` a été prise pendant l’ouverture de la feuille : elle ne sert pas de preuve de disposition stabilisée.

Un relevé immédiat après sauvegarde indiquait BODY avant le retour du focus dans la liste ; le relevé stabilisé indique le bouton de ligne visible, sans bug confirmé. Une tentative de `press` sur BODY non focalisable est une erreur de parcours, pas une régression produit. Aucun nouveau correctif requis par cette reprise.

G19-1 est également clôturé par le [rejeu natif](../2026-09-19-g19-1/import-before-expiry-native.json). Le candidat B25-4 peut passer à l’intégration et à sa propre validation. Ces preuves portent sur le parcours ciblé, pas sur une certification exhaustive d’accessibilité ou de rendu.
