# Roadmap — Water2D


**Remise Cursor/Grok du 13 septembre :** [handoff détaillé et checkpoint](HANDOFF-CURSOR-GROK-2026-09-13.md). Codex arrêté après L3 validé, avant tout patch L4.
## Corrections demandées le 13 septembre 2026 — ordre actif

La [roadmap IA / effort eau, lumière et ergonomie](PLAN-CORRECTIONS-2026-09-13.md) détaille les lots, modèles, charges indicatives et critères d’acceptation issus de l’[audit illustré](docs/reviews/2026-09-13-water-ux-audit/README.md). **U0 icônes, L1 rendu en pause et L2 capacités des lampes livrés localement** ([U0](docs/reviews/2026-09-13-water-ux-audit/icons/README.md), [L1](docs/reviews/2026-09-13-l1/README.md), [L2](docs/reviews/2026-09-13-l2/README.md)). **W0 diagnostic livré** ([reproduction GPU](docs/reviews/2026-09-13-w0/README.md)), **W1 contacts et contour corrigés localement, acceptation intégrée Q1** ([preuves](docs/reviews/2026-09-13-w1/README.md)) et **I1 Eau/Particules, diagnostics, Splash, piston et poussée réglable livrés localement** ([preuves](docs/reviews/2026-09-13-i1/README.md)). **L3 lampes Eau calme est livré localement** ([preuves](docs/reviews/2026-09-13-l3/README.md)). **L4 placement/extinction**, **L5 nuit**, **U1 parcours**, **Q1 acceptation intégrée Apple**, **O1 caustiques bac**, **O2 speculaire de nappe**, **O3 cadrage nage** et **R2 abort bibliothèque** et **C7 headed picking** et **M9 import JSON Vite** et **R1 traction PBF domaine** et **U2 résumé au froid** et **L4b lampes en nage** et **U3 pad vs inspecteur** sont livrés localement ([L4](docs/reviews/2026-09-13-l4/README.md), [L5](docs/reviews/2026-09-13-l5/README.md), [U1](docs/reviews/2026-09-13-u1/README.md), [Q1](docs/reviews/2026-09-13-q1/README.md), [O1](docs/reviews/2026-09-15-lundin-optics/README.md), [O2](docs/reviews/2026-09-15-lundin-optics/o2.md), [O3](docs/reviews/2026-09-15-lundin-optics/o3.md), [R2](docs/reviews/2026-09-15-library-abort/README.md), [C7](docs/reviews/2026-09-16-c7-headed/README.md), [M9](docs/reviews/2026-09-16-vite-json/README.md), [R1](docs/reviews/2026-09-16-r1-traction/README.md), [U2](docs/reviews/2026-09-16-u2-summary/README.md), [L4b](docs/reviews/2026-09-16-l4b-swim-lamp/README.md), [U3](docs/reviews/2026-09-16-u3-swim-pad/README.md)). L’acceptation humaine U1 (4/5) reste ouverte. Lots visuels Lundin clos : [optique bac / Lundin](PLAN-LUNDIN-OPTICS-2026-09-15.md). I1 incorpore la demande explicite de reprendre les commandes de la [référence Fluid Simulation TSL](docs/reviews/2026-09-13-water-ux-audit/reference-tsl.md). La poursuite des corrections a été autorisée par « ok, vas-y ». Le drainage et la conservation sont vérifiés dans les cas contenus W1 ; la calibration du contour et les rejeux progressifs contenu/ouvert sont également livrés ; Q1 les a rejoués sur Apple / metal-3. Cette livraison ne clôt ni les portes C8 (p95, matrice, GTX), ni le test 4/5, ni R3 Actions.

## Revue du 13 septembre 2026 — dettes techniques conservées

[Bilan et revue du code](BILAN-2026-09-13.md) sur `0ccef76` : **788/788 tests, lint et build réussis** à la date du bilan. **R1 traction PBF domaine livré** le 16 septembre ([preuves](docs/reviews/2026-09-16-r1-traction/README.md)) ; **R2 abort bibliothèque livré**. Ordre restant : CI distante (Actions toujours désactivées) → qualifications C8 (p95 isolé, matrice, GTX). Le p95 isolé reste reporté selon la décision utilisateur. Les séquences ci-dessous sont historiques ; ne pas reprendre G15 ou le son R8b comme prochain lot. Détail, critères de sortie et limites dans le nouveau bilan.

## Exécution active depuis le bilan du 12 septembre 2026

La [roadmap Codex/Grok du 12 septembre](PLAN-CODEX-GROK-2026-09-12.md) et le [handoff correspondant](HANDOFF-GROK-2026-09-12.md) décrivent la passe UX. **D0–D2, G16–G21, G15 et C8** sont enregistrés : [décision C8](docs/reviews/2026-09-12-c8/README.md). Version locale UX acceptée sur **Apple / metal-3 / Chromium 153**. Rejeu G14 Apple : longruns, cross 2–4, selftest, presets, IPBF verts ; **traction PBF 2/3/4 domaine OK depuis R1** ([16 sept.](docs/reviews/2026-09-16-r1-traction/README.md)) ; matrice solver encore rouge (p95 100 k). Restent ouverts : p95 isolé (reporté), baseline GTX 1070, nvidia/amd/intel, CI distante (Actions éteintes au dépôt). Le [bilan Impeccable](BILAN-2026-09-12.md) reste la preuve avant correction. Le smoke UI ne clôt pas le numérique.

## Séquence du 8 septembre — historique conservé

Le séquencement approuvé est désormais [C0–C8 / G0–G15](PLAN-CODEX-GROK-2026-09-08.md). **H1 autorisé. G0–G6 livrés**. **C4–C7 livrés**. **H2 autorisé le 9 septembre 2026**. **G7 livré** ([preuves](docs/reviews/2026-09-08-g7/README.md)). **G8 livré** ([preuves](docs/reviews/2026-09-08-g8/README.md)). **G9 livré** ([preuves](docs/reviews/2026-09-08-g9/README.md)). **G10 livré** ([preuves](docs/reviews/2026-09-08-g10/README.md)). **G11 livré** ([preuves](docs/reviews/2026-09-08-g11/README.md)). **G12 livré** ([preuves](docs/reviews/2026-09-08-g12/README.md)). **G13 livré** ([preuves](docs/reviews/2026-09-08-g13/README.md)). **G14 livré** ([preuves](docs/reviews/2026-09-08-g14/README.md)). Prochain ticket : **G15**. La qualification de performance isolée est reportée sur demande explicite de l’utilisateur, le Mac exécutant plusieurs applications. Elle ne bloque plus ce lot UI. Voir la [fiche de passation](HANDOFF-GROK-2026-09-08.md). Les statuts R ci-dessous sont historiques et restent limités aux builds et GPU de leurs preuves. Le [bilan actuel](BILAN-2026-09-08.md) rapporte les timeouts locaux et l'échec 2D dans le navigateur intégré ; il remplace ces anciens chiffres comme point de départ de C0.

Preuves C0 : [rapport local](docs/reviews/2026-09-08-c0/README.md). C1 : [contrat UI](docs/contracts/ui-settings-v1.md), [contrôles UI](docs/contracts/ui-controls-v1.md). C2 : [contrat de qualification](docs/contracts/render-c2-v1.md). C4 : [agitation 2D](docs/contracts/stir-2d-v1.md). C5 : [flottabilité](docs/contracts/buoyancy-c5-v1.md). C6 : [scène versionnée](docs/contracts/scene-c6-v1.md). C7 : [picking / caméra](docs/contracts/pick-c7-v1.md). G7 : [clavier](docs/reviews/2026-09-08-g7/README.md). G8 : [scène v1](docs/reviews/2026-09-08-g8/README.md). G9 : [édition](docs/reviews/2026-09-08-g9/README.md). G10 : [expériences guidées](docs/reviews/2026-09-08-g10/README.md). G11 : [scènes 2D](docs/reviews/2026-09-08-g11/README.md). G12 : [ambiances et son](docs/reviews/2026-09-08-g12/README.md). G13 : [bibliothèque et capture](docs/reviews/2026-09-08-g13/README.md). G14 : [campagnes GPU](docs/reviews/2026-09-08-g14/README.md).

Ordre actif : Codex C0–C3 → H1 → Grok G0–G6 → Codex C4–C7 → H2 → Grok G7–G15 → Codex C8. Le son R8b n'est plus la prochaine action. Les modèles et niveaux d'effort du plan C/G priment pour cette exécution ; aucun acquis R n'est automatiquement rouvert.

## Historique des jalons R

**Révisée le 8 septembre 2026. M0 qualifié localement ; R4a, R7a, R6a (CPU) et R4b close heightfield clos dans leurs périmètres. R5a câblé. R8a câblé. R7b auto-qualité CPU câblée. R8b éclairage midi/nuit câblé ; prochaine action : son désactivable R8b ou campagne p95 R7b.**

Ce fichier est l’unique source pour l’ordre, les statuts et les critères des prochains travaux. Lire ensuite seulement le ticket concerné et [AI-WORKFLOW.md](AI-WORKFLOW.md). La [critique du code et du plan](CODE-REVIEW-2026-09-05.md) apporte les preuves C1–C7. Les anciens lots V/F et leurs résultats sont conservés intégralement dans [ROADMAP-HISTORY.md](ROADMAP-HISTORY.md) ; les audits et passations antérieurs ne déterminent plus l’ordre actif.

## Cible et règles de décision

Un atelier aquatique beau et fluide dès l’ouverture : bassin lisible, eau continue, objets manipulables, navigation de l’extérieur à l’immersion. Conserver 2D, PBF 3D et solides à clusters. Qualifier SSFR et hybride sur les mêmes états ; le renderer par défaut ne change qu’après preuve de qualité et de coût.

Le premier objectif est une **scène de référence fiable avec les assets déjà présents**. Nouvelles ambiances, son, bibliothèque, replay et nouveaux solveurs viennent ensuite. Aucun besoin établi d’un assistant LLM dans l’app ; l’optimisation IA concerne ici le travail de développement.

Un seul lot applicatif actif. Les extractions de code accompagnent les corrections qui en ont besoin. Pas de réécriture préalable, de nouveaux effets pour masquer un défaut, de nouveaux sous-agents sans demande explicite ou d’assouplissement des seuils pour obtenir du vert.

## État réellement vérifié

État audité : **HEAD `f576c0f` + workspace non commité**, dont GLB/PBR et modules non suivis. [Manifeste de la revue initiale](docs/reviews/2026-09-05/manifest-final.json). Le suivi [R13a et ses preuves](benchmarks/grok-r13a-2026-09-05/README.md) qualifie le package local, les erreurs et les transitions ; il revalide aussi le parcours R0b. Le [manifeste R7a](benchmarks/grok-r7a-2026-09-06/manifest.json) décrit l’état courant : horloge et ordre des voisins corrigés, bundle de production requalifié sur les parcours R13a/R0b. Le manifeste R4a conserve son état antérieur.

| Domaine | État au moment de cette revue | Ce qui reste ouvert |
| --- | --- | --- |
| Base logicielle R0 | **578/578 tests, 73 fichiers ; lint et build verts** ; bundle `main3d-Dspu7dKL.js` | M0 clos sur NVIDIA Pascal ; autres GPU hors de cette preuve |
| Navigation R1 / UI R2 | Bundle : quatre scènes, 16 sélections, pause/caméra ; huit contrôles de barre 2D/3D, 360 à 1 280 px | **C7 CPU + headed Apple** : occlusion picking, liste, pause sans tick ; coins CPU ; collision caméra/objets volontairement absente |
| Milieu R3 | Contrat AABB/Beer linéaire partagé et tests présents | Une nappe plane ne qualifie ni contact mesh ni surface agitée/Snell complet |
| Contact R4 | R4a : GLB visible, dix témoins positifs et 50 attaques ; rappel 97,60–100 %, précision 100 % | R4b close heightfield **vert** : canard 98,61 %, balle 96,31 % ; SSFR/autres angles ouverts |
| Surface / immersion R4–R5 | R5a trajets 1–3 ; isolation SSFR ; filtre NR/CF monde ; caustiques d’aire HF ; caustiques SSFR sans bruit | Autres angles contact SSFR |
| Temps / gestes R6–R7 | R7a clos ; R6a CPU ; C4 2D câblé ; C5 flottabilité CPU ; R7b hystérésis 30/60 câblée | Qualification GPU `bench:stir` 3D, flotteurs 3D 30/60/120 Hz et p95 R7b |
| Scène R8 | Neuf assets épinglés ; atlas GPU ; lampes teintées ; dalles 16 u + canard au froid ; midi/nuit | Son désactivable R8b ; archive locale ≠ clone vierge |
| R12 / R13 | R13a clos : ressources libérées à l’annulation, renderer sortant conservé en cas d’échec, démarrage 2D vérifié | CI distante, clone vierge, stress long et autres familles GPU : R13b |

`Présent` signifie observé dans le code ; `intégré` signifie relié à l’application ; `qualifié` exige les preuves du même état source/build, dans un périmètre nommé. Un échec de qualification garde le ticket ouvert sans effacer l’implémentation déjà faite. Les anciennes 55/1 536 images hors seuil restent une dette historique ; leur nombre n’est pas une mesure du mesh courant.

## File de travail priorisée et modèle par ticket

Charges indicatives en **jours-ingénieur concentrés**, validation et extraction nécessaire comprises. Elles ne sont ni des durées d’agent ni des budgets de tokens. Confiance moyenne sur R6a, faible sur géométrie/optique ; réestimer à la fin de chaque prototype. Les lots transversaux R12/R13 ne sont pas ajoutés une seconde fois aux estimations.

| Ordre / ticket | Priorité / état | Livraison bornée | Dépendances | Modèle / effort | Charge indicative |
| --- | --- | --- | --- | --- | ---: |
| **1 — R0b** | **Clos localement** | Build, sélection/navigation production, correction Pause et preuves archivées | — | **Terra / medium** recommandé ; session courante sans sous-agent | 0 j restant |
| **2 — R13a** | **Clos localement** | Package de neuf assets et notices, readiness, retry/annulation, transitions et preuves | R0b acquis | **Terra / medium** recommandé ; session courante sans sous-agent | 0 j restant |
| **3 — R4a** | **Clos, contrat v1** | Référence GLB/sphère et rejet de 50 faux positifs ; deux diagnostics GPU rouges archivés | R13a acquis | **Sol / high** contrat/revue, **Terra / medium** runner/tests recommandés ; session courante | 0 j restant |
| **4 — R7a** | **Clos localement** | Horloge commune, rattrapage borné, ordre stable des voisins et preuves de trajectoire | R13a acquis | **Sol / high** contrat/tri/revue, **Terra / medium** intégration recommandés ; session courante | 0 j restant |
| **5 — R6a** | **Clos CPU** | Agitation consommée aux ticks R7a ; même trajet 30/60/120 Hz à ±2 % | R7a | **Terra / medium** | 0 j restant (GPU Pascal encore à jouer) |
| **6 — R4b** | **Close heightfield clos** | Canard 98,61 %, balle 96,31 % (rappel 100 %) ; SSFR et autres angles hors de cette preuve | R4a/R7a | **Sol / high** diagnostic, **Terra / high** patch borné | 0 j restant (close) |
| **7 — R5a** | **Trajets 1–3 + isolation/filtre SSFR + caustiques HF/SSFR** | Heightfield câblé ; [isolation](docs/reviews/2026-09-07-ssfr-drop-isolation-contract.md) ; [filtre monde](docs/reviews/2026-09-07-ssfr-world-filter-contract.md) ; [caustiques d’aire](docs/reviews/2026-09-07-heightfield-caustics-contract.md) ; [caustiques SSFR](docs/reviews/2026-09-08-ssfr-caustics-contract.md) | R3/R4b/R7a | **Sol / high** ; **Astra / high** si diagnostic multicausal bloqué | 0 j restant (câblé, pas clôture R4b) |
| **8 — R8a** | **Câblé localement** | Atlas GPU ; lampes teintées ; [scène visible](docs/reviews/2026-09-08-r8a-scene-visible-contract.md) ; [atlas](docs/reviews/2026-09-08-r8a-scene-gpu-contract.md) ; [lampes](docs/reviews/2026-09-08-lamp-caustics-contract.md) | R13a/R4b ; finition après R5a | **Terra / medium** | 0 j restant (câblé, pas R8b) |
| **9 — R7b** | **CPU câblé** | Profils 30/60, hystérésis réversible, CF/blur restaurés ; [contrat](docs/reviews/2026-09-08-r7b-auto-quality-contract.md) | R7a + coût final R4b/R5a/R8a | **Terra / high** | 0 j restant (CPU) ; p95 Pascal ouvert |

**M0 — base livrable : acquis localement.** Archive statique vérifiée, trois modes démarrés depuis le bundle, assets identifiés, erreurs réessayables, annulation et transitions couvertes. Les sources et assets restent non commités ; le clone vierge et la qualification élargie relèvent de R13b.

**M1 — simulation et preuves cohérentes :** R4a, R7a et R6a CPU acquis localement. Il reste la campagne `bench:stir` sur GPU déclaré. M0 archive les premiers temps de démarrage et de transition ; ils ne remplacent pas les profils de frame et de passes GPU exigés en M2.

**M2 — bassin de référence qualifié :** R4b + R5a + R8a + R7b, 6–12 j-i supplémentaires, à réestimer après M1. Une scène, les angles et séquences définis ci-dessous, puis décision explicite sur renderer/preset. Pas de total ferme pour le reste du produit avant ces résultats.

## Tickets immédiatement exécutables

### R0b — clos : picking/navigation du bundle

- Livré : `bench:production-smoke`, quatre scènes PBF SSFR/heightfield/hybride et solides SSFR, sélection balle/canard/canard orienté/robinet par clics réels. Le moteur actif est comparé au moteur demandé. Zéro import `/src`, erreur page/GPU ou ressource HTTP manquante dans la campagne finale.
- Correction applicative bornée : les outils font partie de la barre mesurée ; ils ne recouvrent plus Pause. Les panneaux suivent sa hauteur. Contrôle des clics et des limites sur quatre viewports, en 2D et 3D.
- Validation locale : **539 tests**, lint/build, Chromium 151 / GTX 1070 (Pascal), 1 280×720 DPR 1 pour le picking. [Rapport, commandes et limites](benchmarks/grok-r0b-2026-09-05-production-003/README.md), [empreintes source/build](benchmarks/grok-r0b-2026-09-05-production-003/manifest.json).
- Reste hors de cette clôture : occlusion du picking, qualité eau/contact, performance, autres GPU, échecs d’assets et transitions de renderer. Modèle conseillé : Terra/medium ; exécution dans la session courante, sans sous-agent ni mesure de tokens/coût.

### R13a — clos : package, erreurs et cycle de vie

- Livré : catalogue `src/sceneAssets.json` (neuf fichiers, tailles/SHA-256/licences), contrôle des octets au build et au chargement, notices et archive statique. `dist/` passe de 7,72 à 5,25 Mo ; `.blend` et textures Marble inutilisées restent dans le workspace.
- Erreurs : asset identifié avec **Réessayer** ; cache CPU limité aux succès ; annulation lors du chargement, de la création du device, de la compilation et du changement de renderer. Le device abandonné est détruit. Un renderer candidat défaillant libère ses ressources et restaure le canvas du renderer précédent.
- Readiness : première soumission GPU terminée, aucun défaut connu ; un renderer en transition n’est pas déclaré prêt. La 2D expose ce même état. Pause/reprise retrouve son état initial après changement de mode.
- Validation : **553 tests, 72 fichiers**, lint/build ; **12 scénarios lifecycle** et **quatre scènes / 16 sélections R0b** sur GTX 1070 / Chromium 151. Les transitions préservent le solveur, le buffer et le compte de particules ; en pause elles ne font pas avancer le temps physique.
- [Preuves, archive et mesures de démarrage](benchmarks/grok-r13a-2026-09-05/README.md), [manifeste source/build et statut suivi/non suivi](benchmarks/grok-r13a-2026-09-05/manifest.json). Première frame depuis l’entrée du module : 2D ≈0,77 s, 3D SSFR ≈1,95 s ; observations locales uniques, caches pilotes non purgés, sans promesse de performance.
- Reste : clone vierge/commit, familles GPU supplémentaires, device lost et stress long R13b ; qualité/performance R4–R8. Modèle conseillé : Terra/medium ; session courante sans sous-agent, coût non instrumenté.

### R4a — clos : oracle de la géométrie visible, contrat v1

- Livré : coupe CPU des triangles du GLB épinglé et sphère analytique, auto-occultation et triangles d’occlusion externes fournis, projection native. Le proxy physique et le SDF de contact ne définissent plus la référence.
- [Contrat gelé avant patch/captures](docs/reviews/2026-09-06-contact-contract.md) : rappel ≥95 % à 1,5 pixel et précision ≥95 % sur tout le canvas. Contour <6 pixels, visibilité indéterminée, faces coplanaires et incohérences de dimensions/longueurs échouent explicitement.
- `bench:contact-oracle` : dix positifs (balle et canard à trois orientations × trois immersions), produits par rayons caméra et transitions de hauteur indépendamment de la coupe de référence. Rappel **97,60–100 %**, précision **100 %**. Les **50 masques négatifs** vide/blanc/décalé de 4 px/dilaté de 8 px/occulté seul sont rejetés.
- Intégration `bench:water-realism --plane-contact-oracle` : vérification du GLB servi, rappel/précision et état avant/après sans avancer la simulation. Sur le bundle R13a, les deux masques heightfield couvrent 100 % du contour mais leur précision n’est que **11,41 % (canard)** et **31,74 % (balle)** ; l’ancien gate les acceptait. Le rendu reste à corriger/qualifier en R4b.
- Validation : **567 tests, 72 fichiers**, lint/build ; [rapport, témoins et captures](benchmarks/grok-r4a-2026-09-06/README.md), [revue distincte](benchmarks/grok-r4a-2026-09-06/contract-review.md). Bundle `main3d-BS5T3qmJ.js` inchangé ; aucun shader applicatif modifié dans ce ticket.
- Portée : fixtures CPU isolées et deux diagnostics matériels GTX 1070/Chromium 151. Les occultations externes du bassin ne sont pas fournies à ces captures : aucune qualification globale du bassin, des vagues, de SSFR ou de l’immersion. Seuils conservés ; modèle/effort recommandés Sol/high puis Terra/medium, sans sous-agent ni coût instrumenté.

### R7a — clos localement : horloge et trajectoires cohérentes

- Livré : `FixedStepClock` et `PhysicsTicks`, ticks de 1/60 s partagés par PBF/guide, quatre ticks au plus par lot, fraction conservée et surplus publié. Pause et masquage excluent le temps inactif ; la caméra en pause reste utilisable. Renderer/capacité attendent la fin du lot physique.
- Télémétrie publiée tous les quatre ticks, indépendamment des images. Le guide subdivise son pas selon CFL sans tronquer le temps demandé. Le tri des indices dans chaque cellule supprime la variabilité des sommes de voisins révélée par la répétition 60 Hz ; heapsort sans nouveau buffer ni plafond d’occupation arbitraire.
- [Contrat et tolérances](docs/reviews/2026-09-06-clock-contract.md), [preuves et essais échoués](benchmarks/grok-r7a-2026-09-06/README.md), [revue distincte](benchmarks/grok-r7a-2026-09-06/contract-review.md). Sur GTX 1070 / Chromium 151 : **12 séquences de 10 s**, repos/impact/canard × 60 Hz répété/30/15, **90 checkpoints comparés identiques** pour centre, corps, énergie et nappe. Temps PBF/guide alignés ; zéro NaN/perte de compte/sortie de domaine dans cette campagne.
- Référence du guide 1/60 contre 1/120 : deux scénarios, RMS maximale **0,000674** pour un seuil de 0,05, énergie bornée. Quatre fixtures GPU valident aussi le tri, dont une cellule de 1 025 indices et une grille plus grande que la population. **578 tests, lint/build, cinq contrôles interactifs, 12 scénarios R13a et quatre scènes / 16 sélections R0b passent** sur le même bundle.
- Portée : 4 000 particules, preset moyen, fluide stabilisé 181 ticks avant impact/lâcher. Masquage via signal contrôlé et test CPU sans callbacks ; notification native, un device perdu au premier essai et une fermeture de navigateur isolée restent documentés pour R13b. Pas de qualification du transitoire initial, des autres GPU, de la flottabilité complète ou du coût du tri/readback. Aucun seuil relâché ni modèle automatiquement changé.

### R6a — clos CPU : agitation indépendante des événements

- Livré : `StirCommand3D` accumule les deltas écran (`×8` monde) ; chaque tick R7a consomme une fois malgré les sous-pas. `pointerup` peut encore appliquer le reliquat au tick suivant ; blur/masquage/pause jettent le reliquat. Caméra et UI en pause n’appellent pas `consume`. La nappe reprend les pixels du tick, sans biais `+15` ni filtre 28 ms.
- [Contrat v1 gelé avant patch](docs/reviews/2026-09-06-stir-contract.md). **15 tests** d’impulsion ±2 % à 30/60/120 Hz (uniforme et regroupé), particule libre, abort/pause, branchement `main3d`. Script `npm run bench:stir` : même geste après self-test, cadences contrôlées, sans NaN/perte de compte.
- Validation locale : typecheck, lint, build (`main3d-Bdl3PE3W.js`) ; 592 tests ciblés verts (le timeout 5 s de conservation de masse CPU 2D est antérieur et passe isolément). GPU Pascal / Chromium 151 **non rejoué ici** (poste macOS).
- Reste : campagne `bench:stir` 3D sur le bundle et le GPU déclarés. Agitation 2D : C4 ([contrat](docs/contracts/stir-2d-v1.md)). **Terra/medium** ; pas de shader modifié.

## Qualification de M2 : qualité perçue et coût ensemble

| Dimension | Protocole / critère de sortie |
| --- | --- |
| États | Repos sans corps, canard, balle, impact et robinet ; état initial/seed, temps simulé et trajectoire caméra fixés. SSFR/hybride partent du même état, sans mesures GPU simultanées. |
| Angles | `front`, `oblique`, `close`, `far`, `outside`, `underwater` ; une traversée continue de la ligne d’eau. 1280×720 natif/DPR 1 pour la référence ; viewport étroit vérifié séparément. |
| Contact / silhouette | R4a vert sur son contrat ; séquences de 64 frames, régions et cas rouges archivés. Le témoin supprimant un impact/jet/goutte doit échouer, même s’il supprime toutes les franges. Inspection réelle des images/vidéos ; un compteur de captures ne certifie pas l’esthétique. |
| Milieu | Trajets hors eau de longueur nulle, cas analytiques air/eau/TIR, objet derrière paroi, caméra immergée ; transport linéaire avant tonemapping. Surface agitée testée séparément du plan R3. |
| Performance | GPU/navigateur/build déclarés, qualité fixe et auto-qualité désactivée pour l’A/B ; trois runs séquentiels de 60 s après chauffe. p50/p95/p99 des frames effectivement produites et temps GPU par passe séparés, dont tri des cellules et attente des readbacks introduits en R7a. |
| Cible de frame | 60 FPS : p95 ≤16,7 ms et p99 ≤25 ms ; 30 FPS : p95 ≤33,3 ms et p99 ≤50 ms. **Objectifs proposés, non acquis.** Choisir le profil démontré, sans additionner les p95 de passes. |
| Régulation R7b | Dégradation/remontée par paliers avec hystérésis ; restaurer aussi CF/blur vers la qualité demandée. Aucun changement caché de population/solveur/temps physique pour gagner des FPS ; transitions de qualité publiées. |
| Régression | Trois modes utilisables, défaut 2D conservé, zéro erreur GPU/device lost dans la campagne locale. Stress 20 min et autres familles GPU : R13b. |

R4b close heightfield est **qualifié** : iso 1,5 px caméra + distance 3D à la coupe mesh (canard) ou au cercle sphère/plan (balle). GPU close : canard **98,61 %**, balle **96,31 %**, rappel 100 %. Preuves : [benchmarks/grok-r4b-2026-09-06](benchmarks/grok-r4b-2026-09-06/README.md). SSFR et les autres angles restent hors de cette clôture. Pas de bloom/écume pour camoufler le contour.

R5a trajet 1 (œil dans l’air, hit dans l’eau) : [contrat v1](docs/reviews/2026-09-07-air-water-path-contract.md). Trajet 2 (œil dans l’eau, surface vers l’air) : [Snell/TIR](docs/reviews/2026-09-07-snell-tir-contract.md). Trajet 3 (caméra qui franchit la nappe) : [plan géométrique](docs/reviews/2026-09-07-camera-crossing-contract.md). Isolation SSFR : [contrat](docs/reviews/2026-09-07-ssfr-drop-isolation-contract.md). Filtre NR/CF monde : [contrat](docs/reviews/2026-09-07-ssfr-world-filter-contract.md). Caustiques d’aire heightfield : [contrat](docs/reviews/2026-09-07-heightfield-caustics-contract.md). Caustiques SSFR : [contrat](docs/reviews/2026-09-08-ssfr-caustics-contract.md). Diagnostics GPU : [benchmarks/grok-r5a-2026-09-07](benchmarks/grok-r5a-2026-09-07/README.md). Caustiques de lampes teintées (R8a, SSFR) : [contrat](docs/reviews/2026-09-08-lamp-caustics-contract.md), captures [gpu-ssfr-lamp-caustics](benchmarks/grok-r5a-2026-09-07/gpu-ssfr-lamp-caustics/README.md). Scène visible : [contrat](docs/reviews/2026-09-08-r8a-scene-visible-contract.md), captures [gpu-ssfr-scene-visible](benchmarks/grok-r5a-2026-09-07/gpu-ssfr-scene-visible/README.md). Un trajet à la fois. Du TSL : pas SPH ni Three.js.

## Après M2 : backlog produit conditionnel

Lots ouverts, sans promesse de date ; charges précisées à l’ouverture. Les anciens totaux de 33–63 j-i ne sont plus utilisés comme engagement.

| Ticket | Valeur / déclencheur | Dépendance et sortie | Modèle / effort |
| --- | --- | --- | --- |
| **R6b** | Flottabilité et réaction eau/objet plausibles | **C5 CPU livré** ([contrat](docs/contracts/buoyancy-c5-v1.md)) : compte, densité intérieure, Archimède ≠ sillage ≠ heightfield, scènes 30/60/120 Hz. GPU 3D des flotteurs ouvert | Sol/high pour physique, Terra/medium pour scénarios ; Astra/high si bilan d’impulsion inexpliqué |
| **R9a** | Une expérience guidée de flottabilité | **G10 livré** ([preuves](docs/reviews/2026-09-08-g10/README.md)) : Flotte ou coule, densités C5 0,45 / 2,8, recommencer | Terra/medium ; Luna/low pour contenu |
| **R9b** | Barrage/écoulement et vagues | **G10 livré** : mêmes coach, seed et document v1 | Terra/medium |
| **R10a** | Scène exportable/restaurable | **C6 + G8 livrés** ([contrat](docs/contracts/scene-c6-v1.md), [preuves G8](docs/reviews/2026-09-08-g8/README.md)) : JSON v1, migration v0 + caméra, export/import, quota | Terra/high ; Sol/high en revue |
| **R10b** | Undo/redo et duplication | **C6 + G9 livrés** ([contrat](docs/contracts/scene-c6-v1.md), [preuves G9](docs/reviews/2026-09-08-g9/README.md)) : historique 100 / 1,5 Mio, drag, suppression, import, duplication | Terra/medium |
| **R10c** | Bibliothèque, capture puis replay | **G13 livré** ([preuves](docs/reviews/2026-09-08-g13/README.md)) : bibliothèque locale + PNG 1280×720. Replay reste X3 | Terra/medium ; Sol/high pour replay |
| **R11** | Deux scènes et une direction visuelle 2D | **G11 livré** ([preuves](docs/reviews/2026-09-08-g11/README.md)) : Calme (robinet + flotteurs) et Écoulement (passage 120 px, rochers), looks 2D distincts de midi/nuit | Terra/medium ; Sol/high si équations/GI changent |
| **R8b** | Deux ambiances et son désactivable | **G12 livré** ([preuves](docs/reviews/2026-09-08-g12/README.md)) : Midi/Nuit en barre 3D ; son procédural coupé par défaut | Terra/medium ; Luna/low pour contenu |
| **R12** | Réduire le coût des modifications | Transversal : scheduler R7a, inputs R6a, ressources R13a, schéma R10a ; pas de nettoyage global préalable | Terra/medium ; Sol/high aux frontières GPU |
| **R13b** | Qualification élargie et récupération | **G14 apple joué** ([preuves](docs/reviews/2026-09-08-g14/README.md)) : pack + stress 20 min sans device lost, p95 sous charge **FAIL** (seuils inchangés). nvidia/amd/intel **non vérifié**. Clone vierge et CI : G15 | Terra/medium ; Luna/low pour exécution documentée ; Sol/high pour anomalie |

APIC WebGPU, IPBF promu par défaut, XPBD/Flex unifié, MPM, path tracing et assistant LLM restent des recherches/options. Les rouvrir avec besoin utilisateur, prototype comparatif borné, coût et critère d’abandon. Le matériel absent bloque sa qualification, pas les autres tickets locaux.

## Livraison et reprise

Chaque ticket clôturé renseigne ici : résultat observable, état source/build, commandes/preuves, cas restants, modèle/effort et reprises si disponibles. Journaux détaillés hors du plan actif. Aucun statut « livré » global pour une preuve limitée à une scène ou une famille GPU.

```text
Reprends Water2D depuis le workspace complet. Lis ROADMAP.md puis le ticket
ouvert en tête de file et AI-WORKFLOW.md. Vérifie ses dépendances et préserve
les changements existants. Exécute ce ticket, valide son résultat, archive
les preuves et mets à jour son état. Ne relis pas tous les audits historiques
et ne refais pas R1/R2 par défaut. Escalade seulement selon la politique IA.
```

Pour la reprise immédiate : **son désactivable R8b** ou **campagne p95 R7b** (60 s × 3, Pascal). Ambiance : [contrat](docs/reviews/2026-09-08-r8b-lighting-ambiance-contract.md). Auto-qualité : [contrat](docs/reviews/2026-09-08-r7b-auto-quality-contract.md). Pas de nouvel HDR. Ne pas rouvrir R6a/R7a ni les trajets R5a 1–3. Un trajet à la fois.
