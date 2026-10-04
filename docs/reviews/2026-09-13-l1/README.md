# L1 — Actualiser la 3D pendant la pause

**Correctif implémenté, vérifié localement sur Hybride, SSFR et pour l’ambiance heightfield.** Base `a99d9d3`, avec la passe U0 déjà présente dans le workspace. Le support des lampes heightfield reste L2/L3 ; les autres qualifications de la roadmap restent ouvertes.

## Cause et correction

La boucle de pause n’acceptait que `cameraDirty`. Une lampe modifiée demandait une sauvegarde de scène, sans demander une nouvelle image. Le renderer recevait donc les nouvelles valeurs seulement après reprise ou mouvement de caméra.

`RenderInvalidation` distingue la révision demandée de celle effectivement rendue. Une frame réussie acquitte seulement sa révision initiale : une saisie pendant l’attente GPU demeure en attente. Une frame en échec n’acquitte rien. Les conditions pause/GPU occupé/onglet caché sont conservées ; une fois les modifications affichées, aucun rendu continu n’est ajouté.

Les contrôles d’inspecteur et de rendu, les modifications de scène, la sélection, les déplacements et la caméra invalident l’image. Les événements non propagés des presets/restaurations sont également observés en phase de capture. Les écouteurs sont détachés avec la session. La sauvegarde de scène reste indépendante du besoin de rendu, y compris quand aucune persistance n’est attachée.

Une frame de pause passe toujours `advanceSimulation=false`. `Sim3D.syncSceneForRender()` publie les modifications explicites de corps/rochers/solides et les particules réinitialisées, sans intégration, force, émission ni tick. Les positions/rotations des corps suivent le format `kBodyPack`, avec ses sentinelles pour les emplacements vides. Les effets dépendants du temps visuel restent figés pendant la pause.

## Reproduction et validation

Le contrôle avant correction, Portly `tmp_14db4db4`, a échoué comme attendu : `changed_pixels 0`, assertion « La lampe ne modifie pas le bassin en pause ». Deux captures du même état en pause, intensité 0 puis 3, caméra fixe. Le script [compare.py](compare.py) conserve les comparaisons et assertions après correction.

Zone mesurée : `(300,540)–(550,680)`, soit 35 000 pixels du bassin, **hors contrôles, marqueur de sélection et sphère de la lampe**. [Résultats complets](pixel-evidence.json).

| Comparaison en pause | Pixels modifiés | Lecture |
| --- | ---: | --- |
| Avant, lampe 0 → 3 | 0 | Défaut reproduit |
| Hybride, lampe 0 → 3 après correction | 16 166 | Contribution de la lampe désormais affichée |
| Hybride, image puis nouvelle capture sans action | 0 | Image revenue au repos |
| Hybride, Midi → Nuit | 34 990 | Ambiance actualisée |
| SSFR, lampe 0 → 3 | 18 195 | Contribution de la lampe affichée |
| SSFR, Midi → Nuit | 34 997 | Ambiance actualisée |
| Heightfield, lampe 0 → 3 | 0 | Limitation distincte confirmée, L2/L3 ouverts |
| Heightfield, Midi → Nuit | 35 000 | Invalidation et ambiance fonctionnelles |

Le temps affiché reste à **76,57 s** pendant les changements 0/1/3, de couleur, d’ambiance et de moteur. Le HUD revient à 0 fps au repos. Les [preuves UI](ui-evidence.json) consignent le temps et les paramètres observés ; ce sont des observations DOM, pas une lecture exhaustive des buffers physiques. [Bleu](after-blue.png) / [teinte chaude](after-warm.png) ; [taille d’objet avant](body-before.png) / [après](body-after.png) / [annulation](body-undo.png). La taille retrouve 30 après annulation, sans reprise de la simulation. La grosse représentation de lampe est préexistante et relève de L4.

Portly :

- `tmp_bb949b59` : build, lint, **792/792 tests dans 109 fichiers** réussis.
- `tmp_b75f3bd5` : après renommage du prédicat de rendu, build/lint et **10 tests ciblés** réussis ; comparaison des huit couples ci-dessus réussie.
- `tmp_17002d33` : ajout du cas de réinitialisation des particules en pause, **11/11 tests ciblés**, build et lint réussis. Aucun changement du code produit après le build précédent.

Les cinq nouveaux tests couvrent l’invalidation d’un réglage sans mouvement de caméra, une modification reçue pendant une frame en vol, le masquage/échec/annulation de session, la publication d’un objet/rocher sans dispatch physique, et l’affichage des particules réinitialisées sans tick. Pour les deux derniers tests, le faux périphérique ne fournit volontairement ni encodeur ni soumission : une intégration physique accidentelle ne peut pas passer silencieusement.

Build final : `main3d-GX5rSFl2.js`, `index-BoLyrRTV.js`. Contrôle visuel sur serveur Portly/Vite et navigateur intégré du Mac, pas sur un parc de GPU. Aucun message console de niveau error observé. `git diff --check` réussi. L’avertissement Vite sur l’import JSON natif est préexistant. Aucun assouplissement d’assertion/timeout, aucune campagne p95, aucune clôture C8. Fin du contrôle à l’accueil, simulation arrêtée.

## Suite

**L2 : rendre explicite la capacité d’éclairage du moteur sélectionné**, y compris pour une scène importée ou chargée depuis la bibliothèque. Heightfield et Billboards ont encore un `setLights()` vide ; les données de lampes doivent être conservées et un moteur compatible doit être proposé. Puis W0/W1 et L3–L5 selon la [roadmap](../../archive/PLAN-CORRECTIONS-2026-09-13.md). Les vérifications intégrées, parcours supplémentaires, autres GPU et acceptation humaine restent Q1/C8.
