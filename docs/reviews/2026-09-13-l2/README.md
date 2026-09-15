# L2 — Capacités d’éclairage explicites

**Livré et vérifié localement.** Les rendus Eau calme (heightfield) et Particules (billboard) ignorent encore les lampes : leurs `setLights()` sont vides. L2 rend cette limitation visible ; il n’implémente pas leur éclairage. Base `a99d9d3` avec U0/L1 conservés dans le workspace.

## Comportement

Une matrice commune pilote la palette Ajouter, l’inspecteur et les options graphiques. Hybride et SSFR acceptent les lampes. Pour les deux moteurs incompatibles, l’ajout et les réglages lumineux sont désactivés, accompagnés d’une explication et d’un bouton « Utiliser le rendu Hybride ». Les objets et leurs paramètres restent présents, y compris après import et ouverture depuis la bibliothèque. Le raccourci L est protégé et annonce la limitation sans ajouter d’objet. Un outil lampe déjà actif revient à Agiter lors d’un changement vers un moteur incompatible.

Le changement asynchrone désactive temporairement les commandes concernées. Après réussite, le focus revient au type de lampe depuis l’inspecteur, au sélecteur de rendu depuis les options, ou au bouton Ajouter depuis la palette. En cas d’échec, le rendu précédent et ses contrôles sont conservés ; la commande peut être réessayée. Le retour en 2D réactive les lampes et masque les avertissements 3D.

Les actions ordinaires restent en icônes. Le texte de cette solution de repli est conservé parce qu’il décrit un changement de rendu et sa raison.

## Preuves locales

Contrôles dans le navigateur intégré, serveur Water2D/dev géré par Portly, sur le Mac courant. [Observations DOM](ui-evidence.json), [manifeste source/build/captures](manifest.json).

| Parcours | Résultat observé |
| --- | --- |
| Heightfield → Hybride depuis Ajouter, clavier Fin puis Entrée | Menu fermé, focus Ajouter, lampe disponible, pause conservée |
| Billboard → Hybride depuis l’inspecteur, clavier Entrée | Focus `insp_kind`, contrôles réactivés, intensité 3 conservée ; corrige une perte de focus reproduite pendant la validation |
| Raccourci L en Billboard | Annonce de limitation, aucune lampe ajoutée |
| [Import heightfield](import-heightfield.png) du [fichier de test](import-lamp.json) | Lampe point conservée, intensité 2,35 et couleur `#ff401a`, contrôles désactivés et explication visible |
| [Ouverture bibliothèque dans heightfield](library-heightfield.png) | Canard et lampe restaurés ; intensité 3, couleur `#fff5d1`, liste d’objets identique à la copie préalable ; limitation visible |
| [Retour 2D](return-2d.png) | Ajout et contrôles de lampe réactivés ; tous les avertissements 3D masqués |
| [Mobile 360×800](mobile-palette-heightfield.png) | Largeur de document 360 px, menu de x=8 à 232, bas à 792 ; aucun débordement, solution de repli visible et opérable |

L’import a été effectué après sauvegarde d’une copie locale de la composition. La composition initiale a ensuite été rouverte ; seule la copie de validation a été retirée, avec l’action Rétablir disponible. Bibliothèque finale : 0/12, comme au départ. Fin à l’accueil, simulation arrêtée, viewport réinitialisé. Aucun message console de niveau error observé.

Portly, CPU puis vérifications navigateur :

- `tmp_0d830a55` : build, lint, **795/795 tests dans 110 fichiers** réussis.
- `tmp_414f40a2` : après le correctif final de focus et le masquage de l’aide contradictoire, build, lint et **13/13 tests ciblés** réussis.

Les deux nouveaux tests couvrent la matrice de capacités, la présence de la solution de repli et la conservation des valeurs lors des transitions, dont le retour 2D. Les contrôles navigateur ci-dessus vérifient leur intégration réelle. Build final : `main3d-Crzu_mKx.js`, `index-DComPKvC.js`. `git diff --check` réussi. Avertissement Vite préexistant sur l’import JSON natif ; aucun changement d’assertion ou de timeout.

## Limites et suite

L2 ne mesure ni le réalisme de la lumière ni les performances GPU. La contribution lumineuse Hybride/SSFR en pause est documentée en [L1](../2026-09-13-l1/README.md). Le support heightfield demeure L3, le placement/extinction L4, l’ambiance nocturne L5. Les tests utilisateurs et la qualification intégrée restent ouverts en U1/Q1, ainsi que les portes C8.

**Prochain lot : W0**, séparer les particules physiques de la reconstruction visuelle autour des objets 2D, puis fixer W1 à partir des preuves. Aucun plafonnement artificiel au niveau initial de l’eau n’est introduit.


Mise à jour L3 : le rendu Eau calme dispose désormais d’un éclairage local vérifié et ses contrôles sont activés. Le constat d’incompatibilité heightfield ci-dessus est historique ; voir le [correctif L3](../2026-09-13-l3/README.md). La restriction Particules demeure.
