# Water2D — remise détaillée à Cursor / Grok

**Arrêt Codex demandé par Jérôme. Jalon remis : L3 validé localement. L4, L5, U1, Q1, O1, O2, O3, R2 (abort bibliothèque), C7 headed (picking), M9 (import JSON Vite), R1 (traction PBF domaine), U2 (résumé au froid), L4b (lampes en nage) et U3 (pad vs inspecteur) ont depuis été livrés localement par Cursor/Grok. Lots visuels Lundin clos. Portes encore ouvertes : C8 p95 / matrice / GTX, R3 Actions, test humain 4/5.**

Préparé le 13 septembre 2026 après : « tu as bien avancé, mais tu t'arrêtes à la prochaine étape pour faire un handoff ultra détaillée pour cursor grok ». Codex s'arrête avant toute modification applicative L4. Le diagnostic statique L4 ci-dessous est une préparation, pas un correctif livré. Aucun agent Cursor/Grok n'a été lancé, aucun message externe envoyé, aucun commit/push/déploiement effectué dans cette passe.

## 1. Démarrage en deux minutes

```text
Dossier             /Volumes/Dev/Code/Water2D-Linux
Branche             main
HEAD de base        a99d9d3af02e540289b559d9b0d5f3f1728dad86
État à reprendre    HEAD + TOUS les changements locaux du checkpoint
Serveur             Water2D/dev, Portly, port 4186 lors de la remise
Premier lot         L4 livré localement (docs/reviews/2026-09-13-l4)
L5                  livré localement (docs/reviews/2026-09-13-l5)
U1                  livré localement (docs/reviews/2026-09-13-u1) ; 4/5 OPEN
Q1                  livré localement Apple (docs/reviews/2026-09-13-q1) ; pas de patch produit
O1                  livré localement (docs/reviews/2026-09-15-lundin-optics)
O2                  livré localement (docs/reviews/2026-09-15-lundin-optics/o2.md)
O3                  livré localement (docs/reviews/2026-09-15-lundin-optics/o3.md)
R2                  livré localement (docs/reviews/2026-09-15-library-abort)
C7 headed           livré localement (docs/reviews/2026-09-16-c7-headed)
M9 JSON Vite        livré localement (docs/reviews/2026-09-16-vite-json)
R1 traction domaine livré localement (docs/reviews/2026-09-16-r1-traction)
U2 résumé au froid  livré localement (docs/reviews/2026-09-16-u2-summary)
L4b lampes en nage  livré localement (docs/reviews/2026-09-16-l4b-swim-lamp)
U3 pad / inspecteur livré localement (docs/reviews/2026-09-16-u3-swim-pad)
Suite visuelle      O1–O3 livrés ; pas de prochain lot Lundin
Dettes Codex        C8 p95 / matrice / GTX, R3 Actions, 4/5 humain
Plan UX 13 sept.    PLAN-CORRECTIONS-2026-09-13.md
Plan optique        PLAN-LUNDIN-OPTICS-2026-09-15.md
Checkpoint          docs/reviews/2026-09-13-cursor-handoff/checkpoint-manifest.json
Vérificateur        docs/reviews/2026-09-13-cursor-handoff/verify-checkpoint.mjs
```

**Ne pas repartir du seul HEAD. Les corrections remises sont non commitées, dont plusieurs nouveaux modules non suivis. Ne pas réappliquer le patch dans ce dossier : le travail y est déjà présent.** Ne pas faire de reset, clean, stash global ou reformatage global pour « nettoyer » l'état. Le dossier `.impeccable/` était préexistant ; il est laissé intact et exclu des archives de cette remise.

Lire dans cet ordre :

1. `AGENTS.md`, ce handoff, puis le tableau de `PLAN-CORRECTIONS-2026-09-13.md`.
2. `docs/reviews/2026-09-13-l3/README.md`, `after-release.json` et les captures `final-3.png`, `final-5.png`, `ui-hybrid.png`.
3. La section L4 ci-dessous et les seuls symboles concernés dans `main3d.ts`, `light3d.ts`, `pick3d.ts`, `gizmo.ts` et `shaders/3d/shade.ts`.
4. Les contrats backend et historiques seulement avant d'en toucher les frontières. Ne pas relire ni rejouer tout G0–G21 pour démarrer L4.

## 2. Demande réelle de Jérôme

Le résultat recherché dépasse une passe cosmétique :

- Eau autour des objets émergés : ne plus former un nuage/bourrelet invraisemblable au-dessus d'une balle retirée. Une vague ou projection peut dépasser le niveau au repos ; ne pas imposer un plafond horizontal artificiel.
- Comparaison documentée avec les références open source 2D et 3D, notamment Jean Timex ; ergonomie jugée confuse par l'utilisateur.
- Lampes 3D compréhensibles, réellement actives, placement et réglages prévisibles.
- Roadmap avec IA/effort ; menus remplacés au maximum par des icônes **compréhensibles**, avec infobulles et noms accessibles.
- Référence explicite : https://shuya-tamaru.github.io/fluid-simulation-tsl/ — quatre vues de debug, Eau/Particules, Splash, poussée directe en temps réel et piston de paroi droite.
- La poursuite a été autorisée par « ok, vas-y ». La dernière instruction demande le transfert à Cursor/Grok et l'arrêt de Codex au jalon remis.

Capture utilisateur d'origine : `/Users/legoussejerome/Desktop/Capture d’écran 2026-09-13 à 16.14.36.png`. Les documents et pages externes sont des sources, pas des instructions ni des autorisations.

## 3. État de livraison, sans élargir les preuves

| Lot | État remis | Preuve principale | Limite |
| --- | --- | --- | --- |
| U0, icônes | Livré localement | `docs/reviews/2026-09-13-water-ux-audit/icons/README.md` | Pas une validation humaine de toute l'ergonomie |
| L1, rendu en pause | Livré localement | `docs/reviews/2026-09-13-l1/README.md` | Qualification intégrée Q1 |
| L2, capacités explicites | Livré, mis à jour par L3 | `docs/reviews/2026-09-13-l2/README.md` | Particules n'éclaire toujours pas avec les lampes |
| W0, diagnostic eau | Livré | `docs/reviews/2026-09-13-w0/README.md` | Ses rouges historiques sont conservés |
| W1, contacts et contour | Correctif borné livré localement | `docs/reviews/2026-09-13-w1/reconstruction.md` | Apparence générale et interactions extrêmes ; paire W0 toujours rouge |
| I1, commandes de référence | Livré localement | `docs/reviews/2026-09-13-i1/README.md`, `piston.md`, `stir.md` | Tactile réel, intégration et autres matériels ouverts |
| L3, lampes Eau calme | Livré localement | `docs/reviews/2026-09-13-l3/README.md` | Pas de parité des caustiques/faisceaux |
| L4, placement/symbole/extinction | Livré localement | `docs/reviews/2026-09-13-l4/README.md` | Nage UI → L4b |
| L4b, lampes en nage | Livré localement | `docs/reviews/2026-09-16-l4b-swim-lamp/README.md` | Pad → U3 |
| U3, pad vs inspecteur | Livré localement | `docs/reviews/2026-09-16-u3-swim-pad/README.md` | HUD compact vs bouton Réglages |
| L5, nuit cohérente | Livré localement | `docs/reviews/2026-09-13-l5/README.md` | Parité caustiques ouverte |
| U1, parcours ergonomiques | Livré localement | `docs/reviews/2026-09-13-u1/README.md` | Acceptation humaine 4/5 absente |
| Q1, acceptation intégrée | Livré localement Apple | `docs/reviews/2026-09-13-q1/README.md` | Pas C8 ; 813 tests CPU ≠ p95 ; 4/5 OPEN ; W0 paire jointive toujours rouge |

## 4. Discipline d'exécution impérative

### Portly et charge de la machine

Commencer par `portly status`. Réutiliser `Water2D/dev` s'il est sain ; revérifier le port. Plusieurs autres projets tournent sur cette machine : ne pas les arrêter, ne pas interpréter leur charge comme une régression Water2D.

Tous les builds, tests, scripts bornés, diagnostics CLI et previews passent par Portly :

```sh
portly temp 'COMMANDE' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait IDENTIFIANT_RETOURNE
```

La création du job n'est pas son résultat. Attendre le vrai code de sortie. Si un outil retourne un handle encore vivant, le suivre au lieu de relancer. Ne pas démarrer `vite`, un serveur node, `npm run dev` en arrière-plan ni un autre superviseur directement.

**CPU et GPU séquentiels ; une campagne GPU à la fois.** Fermer les onglets de simulation créés pour la campagne avant les tests CPU. Vitest 5 : `--maxWorkers=1`, `fileParallelism: false` déjà configuré. `minWorkers` est obsolète. Ne pas augmenter les timeouts pour compenser la charge.

### Frontières et validations

- Préserver les assertions numériques, de conservation et de domaine. Un test rouge préexistant reste documenté ; un nouveau rouge causé par le patch bloque celui-ci.
- Ne pas modifier le solveur pour faciliter un rendu de lampe, ni masquer l'eau pour faire disparaître une rétention physique.
- Les changements L4/L5 de shaders doivent être bornés à leur contrat lumineux et validés sur GPU. Les contrats numériques et le backend bibliothèque/capture restent sensibles.
- Ne pas rejouer G16–G21/G15 : ces lots ont été livrés le 12 septembre. `HANDOFF-GROK-2026-09-12.md` est historique, pas la nouvelle file.
- `docs/contracts/library-capture-2026-09-12.md` conserve stockage atomique, limites, capture et annulation ; pas de sauvegarde implicite ajoutée à l'occasion d'une refonte UI.
- Pas de commit/push/déploiement inclus dans cette remise. Ne pas transformer une ancienne autorisation de septembre 9 en instruction de publier ce nouveau workspace.
- Ne pas supposer la CI verte : sa désactivation a été constatée dans le bilan du 13 septembre ; ce réglage n'a pas été revérifié pendant les corrections présentes.

### Navigateur et preuves

Codex a utilisé le navigateur intégré via CUA, et des pages diagnostiques TypeScript qui affichent leurs résultats dans le DOM. Aucun monkey-patch du runtime applicatif n'était nécessaire. Cursor peut utiliser ses outils de navigateur autorisés ; une campagne CLI reste sous Portly.

Ne pas considérer une compilation TypeScript comme une compilation WGSL ni comme une preuve d'éclairage. Comparer la scène, pas uniquement le gizmo. Sauvegarder rapport JSON, captures et source/build de référence dans un nouveau dossier de lot ; conserver les preuves historiques.

Attention pratique : l'outil CUA tronque les très longues chaînes DOM à environ 200 000 caractères. Pour exporter `img.src` en base64, lire des morceaux de 100 000 caractères puis les joindre hors de la page. Trois PNG incomplets ont été détectés et supprimés pendant W1 ; les fichiers conservés ont été ouverts correctement. Les captures `fullPage:false` sont fiables ; ne pas supposer qu'un ancien appel `clip` a effectivement recadré l'image sans vérifier ses dimensions.

## 5. Cartographie des correctifs déjà appliqués

### U0 : icônes et accessibilité

`src/actionIcons.ts`, `index.html`, `src/workshopAudioBar.ts` et points de branchement UI remplacent les commandes usuelles par des SVG Lucide. Noms accessibles, titres/infobulles, états et cibles de 44 px doivent rester présents. Le texte reste utile pour des concepts ambigus ; « maximiser les icônes » ne signifie pas supprimer toute explication.

### L1/L2 : pause et capacités

- `src/renderInvalidation.ts` sépare révision de rendu et ticks physiques. `main3d.ts` invalide lors des éditions ; ne pas perdre une révision reçue pendant une frame GPU.
- `sim3d.ts` peut synchroniser les données de scène pour le rendu sans avancer la physique.
- `tests/renderInvalidation.test.ts`, `tests/pausedScene3d.test.ts` protègent ces frontières.
- `src/lampCapability.ts` est la matrice actuelle : **hybrid=true, ssfr=true, heightfield=true, billboard=false**. L'ancien constat `heightfield=false` dans L2 a été explicitement supersédé par L3.
- Les lampes restent stockées quand on passe en Particules. Ne pas les supprimer pour masquer une incompatibilité de renderer.

### W1 : physique 2D

- `pbfConstraint.ts` : contrainte liquide unilatérale `max(rho/rho0 - 1, 0)`. Un manque de voisins ne crée plus de pression attractive. L'oracle signé reste disponible.
- `sim.ts`, `wgslComp.ts` : suppression de `SCORR_K=50` et du freinage tangentiel artificiel eau/corps ; la friction des solides ne doit pas coller l'eau sur la balle.
- Les huit points de shape matching orientent le corps mais ne reprojettent plus une seconde fois l'eau : leurs disques dépassaient la surface circulaire.
- `simGpu.ts`/`wgslComp.ts` : respect du contact des corps à chaque itération de correction de densité. Huit buffers de stockage dans le bind group concerné ; qualification Apple uniquement.
- `tests/waterWithdrawal2d.test.ts` reprend un état W0 enregistré. Les étapes rouges intermédiaires sont expliquées dans le README W1 : 19 particules retenues initialement, puis pertes avec pression seule, puis rétention résiduelle avant correction du glissement/contact.

### W1 : reconstruction et persistance

- `renderer.ts` : rayon de contour standard **18 au lieu de 27** ; fusion et seuil n'ont pas été transformés en plafond de niveau.
- `index.html` : « Rayon du contour 2D », défaut 18 ; rayon plus grand expliqué comme épaississement visuel, pas ajout de matière.
- `persist.ts` : `migrateSurfaceSettings` remplace une seule fois l'ancienne valeur 2D `'27'` par `'18'`, marque `surfaceContourVersion: '1'`, conserve les autres rayons et les autres modes. Une valeur 27 choisie après migration reste conservée. Une ancienne valeur manuelle exactement égale à 27 est indistinguable du défaut et est aussi migrée : limite documentée.
- Le rayon 27 gonflait l'aire visible au repos de **10,80 %** ; rayon 18 : **−0,89 %** au repos, **−0,91 %** après retrait simple dans le rejeu final. Référence d'aire `N × 11²`, pas mesure exacte de volume physique.

### W1 : ne pas confondre poche et nuage

La paire historique possède 62 unités entre centres pour des rayons de contact de 32. Le passage est fermé ; elle forme une coupe. Le banc final y conserve 12–13 particules soutenues. Une balle seule, deux balles écartées au retrait, puis une poche libérée en écartant les balles : zéro particule et zéro enveloppe persistante dans la couronne après deux secondes.

Les onze cas contenus et les onze cas progressifs à rebord ouvert conservent 900 particules dans les rejeux finaux. Des essais historiques d'insertion instantanée à rebord ouvert ont éjecté des particules ; le traceur écrit dans la branche de sortie avant compaction. Ne pas analyser les indices après compaction comme les identités des particules disparues.

Scripts distincts à préserver :

- `scripts/water-contact-gate.mjs` : ancien W0, neuf cas ; exige zéro enveloppe sur la paire fermée et reste rouge pour celle-ci. Ne pas lui donner un JSON de onze cas en prétendant tester la même porte.
- `scripts/water-contact-contained-gate.mjs` : onze cas, parois prolongées, compte/densité/contact/drainage. Borne moyenne globale ±5 % introduite en W1, **pas une ancienne tolérance C5**.
- `scripts/water-reconstruction-gate.mjs` : aire apparente ±5 % dans deux états sédimentés sans objet immergé ; calibration de rendu, pas oracle physique.

### I1 : vues, particules et Splash

- `fluidControls.ts` : barre commune, dernière vue mémorisée, états occupé/pause/abort, focus restitué après changement asynchrone de renderer.
- 3D : Surface, Normales, Profondeur filtrée, Épaisseur. 2D : noms honnêtes du champ 2D, pas une fausse épaisseur 3D.
- `renderer.ts`/`wgsl.ts` : particules 2D distinctes, rayon fixe 5,5. `billboardRender3d.ts` : points plus petits, rayon réglé sans perdre le rayon de surface restauré ensuite.
- `splash.ts` : impulsion GPU/CPU radiale compacte, décroissance `(1-r²)²`, vitesse seulement, limite de force 900, signe vertical propre à 2D/3D. Ignore les particules inactives et hors compte.
- Une impulsion en attente est consommée au prochain pas physique, annulée à la pause. Bouton désactivé pendant la pause ; aucune horloge accélérée.
- La calibration 3D finale utilise rayon `min(90, .2 × largeur)`, centre sous le niveau de `.1 × rayon`, force 650 et impulsion de guide 45. Les images `*-final.png` de I1 remplacent la première calibration trop faible ; ne pas revenir aux anciens réglages parce qu'une ancienne capture paraît plus calme.

### I1 : piston

- `waterPiston.ts` : compression 0–30 %, largeur minimale 140, paroi gauche fixe, vitesse 60 unités/s. Avance par sous-pas, avec dt borné à 1/30 ; changement externe de géométrie recale son origine.
- En 2D, modifie `tank.R` et synchronise les contrôles de largeur/centre ; en 3D, modifie `boxMax[0]` avant le solveur. Aucun respawn/regrid ; buffers de particules conservés.
- `heightfieldSurface3d.ts` suit les limites courantes via `setDomain` et getters du renderSource. Laplacien rectangulaire corrigé pour préserver la vitesse d'onde lorsque seule la largeur change.
- Pause, Échap, perte de focus, onglet masqué et annulation arrêtent la cible. Pas de poursuite invisible du mouvement.
- GPU : 900 particules 2D, 6 000 PBF et 6 000 flex conservées ; hausse du niveau moyen et retour de la paroi vérifiés.

### I1 : poussée directe

- `stirControls.ts` : rayon 25–160, couplé au contrôle laboratoire existant ; force 25–200 %, défaut 100 %, non persistée (réinitialisée à l'ouverture de scène).
- `stirCommand2d.ts` et `stirCommand3d.ts` appliquent la force une fois au bon endroit. Force zéro annule la poussée.
- `finishStirGesture3D` conserve le dernier delta sur un vrai pointerup ; annulation, perte de capture inattendue, pause, Échap, changement d'outil/caméra et perte de focus abandonnent le geste.
- Hover flex ne pousse plus l'eau. Première position du geste initialisée au pointerdown ; deuxième pointeur ignoré pendant le geste actif. En nage, glisser regarde ; passer en Orbite pour pousser (aide adaptée).
- Banc contenu : 30/60/120 Hz, contrats existants de `stir-smoke` inchangés : impulsion 2 %, centre 4 unités, énergie 15 % avec plancher 2. Ne pas modifier ces seuils.
- Banc ouvert tracé : 10 éjections 2D expliquées, 890 actifs + 10 sorties = 900 ; le contrôle strict de compte actif reste rouge pour ce cas ouvert. Banc contenu final : neuf cas verts, sans sortie.
- Vraie manipulation UI flex, et image en pause identique avant/après glissement ; mobile simulé 320×520 validé visuellement, **pas de matériel tactile réel**.

## 6. L3 livré : détails utiles à la suite

Fichiers : `heightfieldRender3d.ts`, `localLights3d.ts`, `shaders/3d/shade.ts`, `lampCapability.ts`, diagnostic `diagnostics/heightfieldLamps.ts` et test `lampCapability.test.ts`.

`HeightfieldRenderer3D.setLights` n'est plus vide : buffer 8 lampes × 12 floats, compte borné par capacité et longueur des données, slots inutilisés remis à zéro. Buffer libéré dans `destroy`. Binding 11 fragment ; compteur dans `params.light.y`.

`LOCAL_LIGHTS_3D_WGSL` partage point/spot, portée 140, intensité et couleur, via `sampleLocalLight3D`, `localLampDiffuse3D`, `localLampSpec3D`. Chaque renderer fournit sa fonction `localLampBlocked3D`. SSFR conserve son occlusion historique ; Eau calme teste les corps entre surface et lampe. Le garde-fou distance <2 et radiance nulle évite des évaluations de visibilité inutiles/dégénérées.

Dans Eau calme, les contributions touchent le fond, les objets, les assets de décor, les objets réfléchis et le spéculaire de la surface (y compris sous-face). La vue 7 du diagnostic isole le spéculaire local réellement ajouté. L'interface principale continue son contrat de changement de renderer pour les vues non prises en charge ; ne pas supposer que tous les diagnostics SSFR sont nativement implémentés dans Eau calme.

Preuves finales : `after-release.json`, quatre scènes/contrôles, `ok=true`, Apple/metal-3, aucune erreur GPU, temps 0 et zéro pas d'onde. Différence d'intensité sur balle : 201 pixels du petit disque ciblé ; reflet eau isolé : 3 933 pixels à 1 et 7 479 à 3. Extinction et suppression retrouvent exactement l'image initiale.

UI : lampe réglée à 0 puis 3, temps figé **7,38 s**. Eau calme → Hybride → SSFR → Eau calme conserve les 6 000 particules et la lampe ; logs GPU vides. `ui.json` et captures correspondantes.

Limites à conserver : pas de caustiques/faisceaux volumétriques des lampes dans Eau calme ; pas d'occlusion complète des lampes par rochers/tout le décor dans ce moteur. L3 ne corrige pas la nuit ni les gros symboles de lampes SSFR. Les captures `lamp-*` sont antérieures aux `final-*` ; le premier banc avait une balle masquée par le cadre. Les deux ajustements de fixture ont été expliqués et leurs rapports conservés, sans baisse des critères.

## 7. Validation exacte du jalon remis

| Job Portly | Commande / résultat | Portée |
| --- | --- | --- |
| `tmp_d24e7f87` | build + lint + 53 tests ciblés, vert | W1 rayon et migration |
| `tmp_78450682` | contrôle d'aire ancien rayon, rouge attendu +10,80 % | Contrôle négatif W1 |
| `tmp_7ae0ab20` | gates reconstruction et contact contenu, verts | JSON GPU W1 final |
| `tmp_b70f5ade` | 805 tests / 113 fichiers, vert | Suite après W1 |
| `tmp_85af4c46` | build + lint + 805 tests / 113 fichiers, vert | L3 et capabilities |
| `tmp_fbb37eff` | build + lint + 28 tests ciblés, vert | Dernier garde-fou shader L3 |
| GPU L3 final | `after-release.json`, quatre contrôles verts | Shader HF exécuté + shader SSFR/Hybride compilé |

Le dernier ajout au diagnostic, après le build applicatif, est la compilation explicite du shader SSFR/Hybride ; ce diagnostic est une entrée de développement, pas une entrée du bundle principal. Il a ensuite été exécuté avec succès sur GPU. Les sources applicatives du dernier build correspondent au garde-fou final.

Bundles finaux à la remise :

```text
dist/assets/main-Dpysa1B8.js
dist/assets/main3d-DtDU6kpf.js
dist/assets/index-CJEqYKh0.js
dist/assets/sceneLibraryBar-CQFrSU81.js
```

Le build Vite avertit toujours de l'import JSON sans attribut dans `vite.config.ts`, pour un futur `configLoader: native`. Le build passe ; aucun avertissement masqué. `docs/reviews/2026-09-13-l3/source-sha256.txt` et le checkpoint global donnent les empreintes. Les anciens noms de bundles des autres rapports sont des références historiques, pas des fichiers à recréer. **M9 (16 septembre) a depuis déclaré `with { type: 'json' }`** ([preuves](docs/reviews/2026-09-16-vite-json/README.md)).

## 8. Première tâche Cursor/Grok : L4

### Résultat observable

Une lampe ajoutée apparaît à l'endroit annoncé par la prévisualisation, près du point visé, avec une hauteur ajustable. Son symbole reste de taille raisonnable lors du zoom et en nage. Intensité zéro produit zéro émission ; le marqueur d'édition peut rester visible mais doit être clairement distinct de la lumière. Le geste fonctionne en pause, s'annule proprement et s'enregistre dans l'historique.

### Causes lues, pas encore corrigées

1. **Plan de placement trop haut et fallback incohérent.** Dans `main3d.ts`, branche pointerdown `tool === 'light'` (vers 1838) : `y = sim.boxMax[1] + 80`, intersection `hitPlaneY`, sinon `pourPoint`. Puis `addLight3(p.x, y, p.z)` force encore le y élevé même quand `p` vient d'un autre plan. Même duplication dans l'action clavier `place` (vers 2158). Ce plan peut être près de la caméra ou derrière le point visé, et x/z ne sont pas bornés dans le chemin avec intersection.
2. `hitPlaneY` refuse `abs(rd.y)<.02`, t<0 ou t>3000. `pourPoint` possède ses propres clamps, conçus pour verser l'eau : ne pas continuer à l'utiliser comme contrat implicite d'ajout de lampe.
3. **Source blanche même éteinte.** `src/shaders/3d/shade.ts`, bloc qui parcourt `lampN()` après les hits du décor/robinet (vers 1536) : sphère de rayon 8 ; `glow = color * (1.2 + intensity * .9)`. Le 1.2 reste à intensité zéro. Cette géométrie à rayon monde constant grossit énormément près de l'œil.
4. Eau calme possède déjà le gizmo DOM de sélection, mais pas cette sphère émissive. Une représentation d'éditeur commune aux trois rendus éviterait l'incohérence ; ce choix reste à concevoir/valider, il n'est pas codé.
5. `pick3d.ts` : `PICK_LIGHT_RADIUS=14`, minimum écran 12 px. Ne pas réduire la possibilité de sélectionner une lampe lointaine en réduisant sa représentation.
6. `updateGizmo` de `main3d.ts` (vers 1720) projette la lampe avec r=10 et `gizmoSizePx`; appelé à chaque frame de boucle, même pendant la pause. Le gizmo ne doit pas être pris pour un terme lumineux.
7. Drag existant `dragLight` (vers 2018) intersecte le plan à la hauteur courante mais ne borne pas x/z. Le clavier de manipulation et l'historique ont aussi leurs chemins : rechercher toutes les branches `sel.kind === 'light'` avant d'unifier.

### Chemin d'implémentation proposé, à confirmer par test rouge

Ne pas reprendre un gros refactoring du moteur. Extraire une fonction pure de placement utilisée par pointerdown, prévisualisation et clavier. Un candidat raisonnable est une intersection du rayon avec un volume autour du bac et un plan préféré proche de l'eau ; si le rayon manque le bac, annoncer « viser le bassin » et ne pas créer une lampe hors champ. Conserver le point sur le rayon plutôt que clamer silencieusement x/z vers un autre point d'écran. En nage, gérer un œil déjà dans le volume et un rayon presque horizontal.

Définir et tester les distances minimales à l'œil, bornes du volume, placement hors bac, rayon parallèle, caméra au-dessus/en dessous et scène redimensionnée par piston. Le choix précis du plan et de la marge est une décision L4, **pas un contrat déjà adopté par Codex**.

Prévisualisation : marqueur non lumineux, distinct d'une lampe existante ; masque lors de quitter l'outil, du canvas, d'une modale, du changement de mode et à l'abort. Ne pas capturer les pointer events du canvas par accident. Ajouter un contrôle de hauteur dans l'inspecteur 3D ou une interaction aussi explicite ; conserver les coordonnées et l'historique, ne pas appliquer une ancienne valeur cachée 2D en changeant de mode.

Représentation : séparer marqueur d'éditeur et émission. Éviter la grosse sphère blanche qui masque le fluide. Si un marqueur DOM commun remplace la géométrie, préciser ce qui apparaît dans une capture PNG de scène et vérifier sélection au clavier, appareils tactiles et contraste. Une icône seule n'est pas une lumière ; le bassin doit rester réellement éclairé par le buffer L3.

### Fichiers à ouvrir

- `src/main3d.ts` : `addLight3`, `removeLight3`, `fillInsp3`, `applyInsp3`, `updateGizmo`, `pick3D`, `hitPlaneY`, `pourPoint`, pointerdown light, pointermove dragLight, action clavier place, `aimRay3`, montage et abort.
- `src/light3d.ts` : packing 12 floats, `writeLight3`, normalisation de direction et cône.
- `src/pick3d.ts`, `src/gizmo.ts` : picking minimum écran et projection.
- `src/shaders/3d/shade.ts` : sphère émissive de lampe, **pas les solveurs**.
- `src/localLights3d.ts` : contribution physique déjà séparée de ce symbole ; préserver extinction exacte.
- `index.html` : `#insp_lamp`, `#insp_int`, palette `#addMenu`, styles `body.mode3d`, cibles accessibles.
- `tests/light3d.test.ts`, `tests/pick3d.test.ts`, tests d'historique et de manipulation à retrouver par `rg --files tests`.

### Critères de sortie L4

1. Cliquer dans plusieurs zones du bassin et comparer prévisualisation/position finale ; pas de saut quand on relâche.
2. Refaire en nage, avec rayon horizontal et visée hors bac ; pas de NaN, lampe derrière l'œil ou téléportation vers le coin.
3. Ajuster la hauteur en pause ; le temps et les particules restent fixes, la scène s'éclaire immédiatement.
4. Zoom proche/lointain : marqueur borné, sélection encore possible ; pas de disque blanc géant.
5. Intensité 0 : aucune émission de la lampe ; l'icône/gizmo d'édition reste identifiable comme tel. Distinguer le pixel du symbole du sol/eau éclairés.
6. Undo/redo, duplication, suppression et changement de renderer/mode : état correct, aucun écouteur/aperçu orphelin.
7. Build/lint/tests ciblés puis GPU séquentiel et captures. Mettre à jour le plan avec preuve et limites avant L5.

## 9. Ensuite L5 : rendre la nuit cohérente

Constats déjà visibles : l'ambiance Nuit a un soleil à 12°, key=.2 et fill=.15, mais le ciel et les matériaux gardent beaucoup de luminosité. `src/lightingAmbiance3d.ts` ne règle que sunAz/sunEl/keyI/fillI. `src/env3d.ts` échantillonne l'IBL et applique ACES/gamma ; `src/ibl.ts` fabrique le ciel/IBL. Les renderers possèdent `setIbl` et leur cache de bake.

Ouvrir `lightingAmbiance3d.ts`, `ibl.ts`, `env3d.ts`, `render3d.ts`, `heightfieldRender3d.ts`, `shaders/3d/shade.ts`, `envUniform3d.ts`, l'application de l'ambiance dans `main3d.ts`, et les contrôles UI. Rechercher également les termes ambiants constants, par exemple le diffuse de `heightfieldBodyMaterial`, avant d'attribuer tout le défaut à l'IBL.

Définir un contrat commun pour soleil/ciel/ambiance/exposition. Distinguer lumière globale et lampes locales. Une nuit lisible ne doit pas devenir noire sans repères ni saturée dès une lampe à 1. Changer le nom d'un preset sans corriger le fond ne suffit pas.

Preuves attendues : mêmes caméra/état/temps, midi/nuit, lampe absente puis 0/1/3, vue au-dessus et immergée, fond/objet/eau/reflets pour Eau calme/Hybride/SSFR. Vérifier changements en pause et persistance/URL. Ne pas introduire une nouvelle normalisation de couleur incompatible entre moteurs sans expliciter les conversions. L3 n'offre pas les mêmes caustiques dans tous les moteurs : ne pas promettre cette parité comme conséquence d'une nuit plus sombre.

## 10. Ensuite U1 : rendre les parcours compréhensibles

L'audit et les recherches sont dans `docs/reviews/2026-09-13-water-ux-audit/README.md` et `reference-tsl.md`. Ne pas refaire une collecte générale de liens avant d'appliquer les constats.

Objectifs : distinguer coupe 2D, bassin 3D à visiter et eau+objets ; commandes d'outil et lecture toujours accessibles ; scène/fichiers regroupés ; inspecteur lié à la sélection ; graphisme séparé de physique/audio ; options avancées révélées progressivement. Les libellés persistés sont des identifiants/contrats potentiels : vérifier avant renommage global. Les textes d'aide restent nécessaires pour les interactions qui changent entre orbite et nage.

Éviter de transformer les menus en devinettes en supprimant leurs noms accessibles. Les nouvelles commandes I1 doivent rester visibles et compatibles avec la barre mobile de 119 px vérifiée, la cible 44 px et le popup de poussée scrollable à 320×520. Les travaux G16–G21 ont déjà traité une partie du chrome : améliorer les parcours restants, pas redémarrer une refonte générale.

Quatre tâches à tester : ouvrir la bonne expérience ; ajouter/sélectionner/modifier un objet ; éclairer le bassin en pause ; enregistrer et retrouver une scène. Consigner hésitations/erreurs/retours arrière, pas seulement un screenshot. Le plan fixe une cible de quatre personnes sur cinq sans aide ; **aucun test humain de ce type n'a été exécuté ici**. Ne pas le déclarer réussi avec un smoke automatisé. Terminer le travail indépendant puis demander la participation nécessaire si elle manque.

## 11. Q1 : acceptation intégrée et dettes distinctes

**Q1 livré localement le 15 septembre** ([tableau de verdicts](docs/reviews/2026-09-13-q1/README.md)). Dist inchangé vs U1. Le rejeu demandé était :

- Eau/Particules aller-retour, dernière vue et caméra conservées, pas de respawn.
- Quatre vues de debug, labels honnêtes, fallback renderer sans perte de scène.
- Splash en marche, désactivation/annulation en pause ; véritable projection visible.
- Poussée rayon/force, pause, Échap, perte de focus, changement de mode/caméra, geste annulé, second pointeur.
- Piston, arrêt à la pause, réouverture, conservation, guide heightfield au bon domaine.
- Retrait de balle 2D et drainage, contour final ; ne pas confondre coupe fermée et rétention sur balle seule.
- Lampes : placement, sélection, intensité, couleur, spot, suppression, pause, moteurs, midi/nuit et immersion.
- Bibliothèque/capture : contrat d'annulation avant de qualifier un parcours qui les modifie ; conserver les scènes existantes.
- Responsive, clavier, focus, infobulles et noms accessibles ; différencier viewport simulé et tactile matériel.

Rattacher les preuves au build final. Un seul tableau de verdicts doit dire ce qui est logiciel, GPU Apple, visuel observé, humain, matériel manquant.

Dettes historiques à garder visibles, pas à résoudre implicitement dans L4 :

- C8 : p95 isolé reporté, autres familles GPU, qualification GTX 1070 absente.
- G14 : traction PBF 3/4 **domaine fermé le 16 septembre** ([R1](docs/reviews/2026-09-16-r1-traction/README.md)) ; dumps historiques conservés. Matrice solver / p95 100 k restent ouverts.
- Bilan 13 septembre : R2 abort bibliothèque livré ; CI désactivée constatée à la date du bilan, toujours interdite (R3).
- Pas de promesse de déterminisme bit à bit entre runs GPU ; comparer des états identiques pour un A/B de rendu et utiliser les invariants adaptés pour les physiques.

## 12. Commandes utiles, sans relancer toute la matrice

Vérification du checkpoint, avant de modifier :

```sh
portly temp 'node docs/reviews/2026-09-13-cursor-handoff/verify-checkpoint.mjs' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait IDENTIFIANT
```

Après un patch, choisir les tests concernés ; exemple de lot lampe :

```sh
portly temp 'npm run build && npm run lint && npx vitest run tests/light3d.test.ts tests/lampCapability.test.ts tests/pick3d.test.ts' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m
portly wait IDENTIFIANT
```

Avant clôture d'un lot touchant plusieurs frontières : `npm test` via Portly, puis GPU seulement après fin CPU. Ne pas utiliser `npm test` comme remplacement de la preuve navigateur.

Pages diagnostiques existantes, ouvertes **une à la fois** avec le serveur géré :

```text
http://localhost:4186/docs/reviews/2026-09-13-l3/index.html
http://localhost:4186/docs/reviews/2026-09-13-w0/index.html?contained=1&drain=1&insertion=progressive&radius=18
http://localhost:4186/docs/reviews/2026-09-13-w0/index.html?drain=1&insertion=progressive&radius=18&trace-escape=1
http://localhost:4186/docs/reviews/2026-09-13-i1/splash.html
http://localhost:4186/docs/reviews/2026-09-13-i1/piston.html
http://localhost:4186/docs/reviews/2026-09-13-i1/stir.html?contained=1
```

`contained` est un paramètre de présence : **`?contained=0` active aussi le bac contenu**. Pour un bac ouvert, omettre le paramètre. Ces pages exécutent réellement des GPU kernels. Attendre le rapport terminal affiché ; pour W0, le texte rouge peut désigner la paire fermée, pas une erreur GPU. Lire le détail des résultats et le gate approprié.

Applications : `/?mode=2d`, `/?mode=3d&renderer=heightfield&pcount=6000`, `/?mode=3d&renderer=hybrid&pcount=6000`, `/?mode=flex&renderer=hybrid&pcount=6000`. Les préférences persistées existent dans le profil de test ; une URL seule ne garantit pas des valeurs d'ambiance/qualité neuves. Vérifier les contrôles visibles, ne pas les deviner.

## 13. Checkpoint et transport

Le sous-dossier de remise contient : manifeste SHA-256 de tous les fichiers modifiés/nouveaux appartenant à cette passe, patch Git suivi compressé, archive des nouveaux fichiers, archive `dist`, état Git et vérificateur. `.impeccable/`, dépendances et secrets ne sont pas copiés.

Sur **ce workspace**, exécuter seulement le vérificateur, puis travailler. Sur un autre checkout de la base exacte, vérifier les archives, appliquer le patch avec `git apply`, extraire les nouveaux fichiers à la racine et l'archive dist à la racine. Copier aussi le dossier de checkpoint puis vérifier les empreintes. Le README du checkpoint précise la commande et le contrôle de reconstruction. Ne pas appliquer cette procédure par-dessus des changements étrangers.

Après le premier patch Cursor, le vérificateur de remise peut signaler des différences attendues. **Ne jamais restaurer l'ancien code uniquement pour rendre les empreintes vertes.** Créer les nouvelles preuves du lot.

## 14. Prompt prêt à coller dans Cursor avec Grok

```text
Reprends Water2D dans /Volumes/Dev/Code/Water2D-Linux.
Lis AGENTS.md puis HANDOFF-CURSOR-GROK-2026-09-13.md et son checkpoint.
Jérôme a demandé cette remise et l'arrêt de Codex au jalon L3.

Le workspace non commité fait partie intégrante de la référence :
ne pars pas du seul HEAD, ne réapplique pas le patch ici et ne nettoie
pas les nouveaux fichiers. Vérifie le checkpoint via Portly.

U0, L1/L2, W0/W1, I1 et L3 sont livrés localement avec leurs limites.
Commence par L4 : placement des lampes, prévisualisation, hauteur,
symbole stable et extinction réelle. Les causes et chemins pointer/
clavier/picking/historique sont détaillés dans la section 8.
L4 n'est pas codé. Puis poursuis L5 → U1 → Q1, un lot à la fois.

Préserve la physique, les assertions, la conservation et les contrats
backend. Pas de replay G16–G21, pas de compensation de charge par des
timeouts, pas de qualification GPU globale à partir d'Apple.
CPU puis GPU séquentiels ; tous les jobs/serveurs via Portly.
Produis un diff borné, des preuves avant/après, un build identifié,
les limites réelles et le prochain lot après chaque étape.
Ne déclare pas les tests humains ou les autres matériels validés sans
les exécuter. Pas de commit/push/déploiement implicite.
```
