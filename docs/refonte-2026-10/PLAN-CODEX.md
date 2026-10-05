# Plan d'exécution Codex — refonte Water2D

Document opérationnel. Le « pourquoi » est dans [`README.md`](README.md). Ici : **quoi faire, dans quel ordre, avec quels critères d'acceptation**.

Lire d'abord : `AGENTS.md` (règles Portly), ce plan en entier, puis seulement les documents cités par la tâche en cours. **Ne rejouer aucune campagne historique** (R30, R31, M1→M5, G1, N1, RT3) : leurs résultats restent acquis sous leurs SHA.

---

## 0. Règles d'engagement

### 0.1 Exécution

- Tout serveur ou job passe par Portly : `portly status`, puis `portly temp '<commande>' --path /Volumes/Dev/Code/Water2D-Linux --timeout 30m`, puis `portly wait <id>`. Jamais de serveur lancé directement.
- CPU et GPU **séquentiels** (une seule campagne GPU à la fois). Vitest reste `--maxWorkers=1`.
- Pas de GitHub Actions. Pas de déploiement. Pas de FFT ocean, de ciel Hillaire ni de DOF cinématique.
- **Aucun levier FPS sur la physique** : ni pas de temps, ni population, ni masse, ni solveur, ni objets utilisateur ne changent selon la cadence. La population est choisie à la création de la scène par palier de machine, avec surcharge utilisateur. Le rendu seul s'adapte.
- Préserver les changements locaux. Commit par tâche autorisé (cf. `AGENTS.md`) ; message `RF-xx: …`. Pas de push forcé, pas de purge d'historique.
- Les capacités non testées sur un matériel sont écrites **« non qualifié sur X »**, jamais déduites.

### 0.2 Stratégie d'étranglement

- Tout code neuf vit sous `src/next/**`, activé par `?engine=next` (flag lu par `boot.ts`). L'ancien moteur n'est pas modifié sauf pour brancher le flag et pour corriger un bug bloquant.
- Contrats v1 gelés par RF-15 (§5) : `SimBackend`, `SurfaceField`, `Tool`, `ParamDef`, `SceneDoc3`. Types et règles CPU de référence sont vérifiés ; leur conformité dans un vrai backend GPU reste à acquérir en RF-12/20/32/33.
- La bascule (`G-SWITCH`) déplace `src/next/**` vers `src/**` ; elle ne réécrit pas.

### 0.3 Politique de preuve (remplace l'accumulation actuelle)

| Niveau | Contenu | Quand | Coût |
| --- | --- | --- | --- |
| **L0** | `npm run verify` : lint, typecheck, vitest, build | Toute tâche | minutes |
| **L1** | Smoke GPU Chromium réel, ≤ 60 s, une scène, zéro erreur GPU/page, 1 capture | Toute tâche touchant le GPU | 1 job Portly |
| **L2** | Campagne de porte : un script `scripts/gate-<nom>.mjs` → **un JSON + une page Markdown** | Uniquement aux portes G-* | 1 à 3 jobs |

Règles :

- **Un journal par vague** : `docs/refonte-2026-10/journal/W<n>.md`, ≤ 15 lignes par tâche : quoi, preuve (niveau, job Portly), limites. Pas de dossiers `docs/reviews/<date>-<tâche>/` multiples.
- Artefacts bruts (`.u32`, PNG de campagne, logs) → `output/` **non suivi** (ajouter au `.gitignore`). Seuls sont suivis : les images de référence (« golden »), les rapports de porte, le journal.
- Un échec n'engendre pas un fichier `.history-N`. On corrige, on relance, on note la cause en une ligne dans le journal.
- Les tests bit-exacts ne servent que lorsque la bit-exactitude **est** le contrat (ex. somme atomique entière déterministe). Ailleurs : tolérances documentées dans le test.
- **Chaque vague se termine par un incrément jouable** : un job Portly de prévisualisation (`npm run preview`, port libre), 6 captures versionnées et une liste « à essayer » dans le journal. Une personne tranche l'acceptation visuelle ; l'agent ne se la décerne pas.

### 0.4 Définition de « terminé » d'une tâche

1. Critères d'acceptation de la tâche tous vrais, vérifiés par L0 (+ L1 si GPU).
2. Aucune régression de `npm run verify`.
3. Journal mis à jour.
4. Aucun TODO sans ticket `RF-xx`. Aucun `console.log` de debug laissé.
5. Si une interface (§5) change : tests de contrat et mise à jour de ce plan.

---

## 1. Vue d'ensemble

```mermaid
flowchart TD
  W0[W0 Assainissement et baseline] --> G0{{G0 baseline acceptée}}
  G0 --> W1P[W1 Plateforme et UI skeleton]
  G0 --> W1S[W1 Spikes solveur]
  G0 --> W1R[W1 Spikes rendu]
  W1P --> W2[W2 Moteur et rendu intégrés]
  W1S --> W2
  W1R --> W2
  W2 --> GS{{G-SOLVER}}
  GS --> W3[W3 Matière, lumière, interaction]
  W3 --> GR{{G-RENDER et G-UX}}
  GR --> W4[W4 Convergence 2D, mobile, a11y, perf]
  W4 --> GW{{G-SWITCH}}
  GW --> W5[W5 Retrait legacy et release]
```

Ordre de lecture des tâches : par vague. Dans une vague, les pistes **P** (plateforme/UI), **S** (solveur), **R** (rendu) ont des jeux de fichiers disjoints et peuvent être menées par des agents distincts.

Tailles : **S** (borné), **M** (plusieurs composants), **L** (moteur + intégration), **XL** (recherche → prototype → réalisation). Ce ne sont pas des durées.

---

## 2. Vague W0 — Assainissement, cadrage, baseline

Objectif : repartir d'un dépôt lisible et d'une mesure de référence. Aucune fonctionnalité.

### RF-00 · Gel et archivage documentaire — S
- Tag Git `pre-refonte-2026-10-04`.
- Copier la section « Current execution » d'`AGENTS.md` dans `docs/archive/agents-current-execution-2026-10-03.md`, puis la remplacer par ≤ 30 lignes : état, règles Portly, pointeur vers ce plan, rappel que les campagnes historiques ne se rejouent pas, pause G1 levée par la refonte (la piste encre 3D est gelée, cf. D3).
- Déplacer les `.md` historiques de la racine (BILAN-*, HANDOFF-*, PLAN-*, AUDIT-*, CODE-REVIEW-*, REVIEW, VISUAL, FUTURE, GROK-HANDOFF, ROADMAP-ARCHIVE, ROADMAP-HISTORY, APIC, IPBF) vers `docs/archive/` ou `docs/research/` avec `git mv`.
- `scripts/check-doc-links.mjs` : vérifie les liens relatifs des `.md`, corrige automatiquement les déplacements de RF-00, échoue sinon.
- Réécrire `ROADMAP.md` en ≤ 120 lignes : vagues W0→W5 de ce plan, état, portes. L'ancien est archivé.
- Créer `docs/README.md` (index : produit, architecture, contrats, archives).
- **Acceptation :** racine ≤ 8 fichiers `.md` ; `check-doc-links` vert ; `npm run verify` vert.

### RF-01 · Hygiène du dépôt — S
- `.gitignore` : `output/` (hors exceptions « golden » explicites), `benchmarks/*` (hors `grok-r*`, déjà fait), `**/*.history-*`, `*.u32`.
- `git rm --cached` des bruts suivis uniquement après inventaire et revue des références Markdown, JSON, manifests, scripts et inputs exacts. Ne jamais supprimer sur disque, ni retirer une preuve référencée. Si l'inventaire ne trouve aucun candidat, consigner ce résultat et soumettre à G0 l'écart avec la baisse attendue.
- **Ne pas** réécrire l'historique (D5).
- **Acceptation :** `git ls-files | wc -l` baisse nettement ; aucun lien de doc cassé ; `.git` ne grossit plus avec les prochaines campagnes.

### RF-02 · Commande unique de vérification et politique de preuve — S
- `npm run verify` = `eslint . && tsc --noEmit && vitest run --maxWorkers=1 && vite build`.
- `scripts/gate-template.mjs` : squelette de campagne L2 (entrée config, sortie JSON + Markdown d'une page).
- `docs/refonte-2026-10/journal/` + `TEMPLATE.md`.
- **Acceptation :** `portly temp 'npm run verify'` vert.

### RF-03 · Baseline de l'application actuelle — M
- Jeu de **12 scènes de référence** (2D : repos, vague, jet, objets ; 3D : repos, versement, impact canard, nage, nuit, rasant ; Eau + objets : ballon/planche) exécutables par script (`scripts/baseline-capture.mjs`, Playwright, Chromium réel, GPU Apple Metal local).
- Pour chacune : capture PNG fixe (pose caméra figée, pause à N pas), temps GPU par passe (profileur existant, p50/p95 sur 600 frames), particules demandées/effectives, mémoire résidente déclarée, erreurs GPU/page.
- Sortie : `docs/refonte-2026-10/baseline/` (PNG + `baseline.json` + `README.md` d'une page : tableau fps, ms par passe, observations visuelles).
- **Acceptation :** 12/12 scènes capturées sans erreur ; chiffres reproductibles à ±10 % sur deux exécutions ; machine sans charge concurrente pendant la mesure (note dans le rapport). Ne pas arrêter un autre projet. Un relevé avec charge concurrente, timestamps absents ou passes non mesurées est explicitement non qualifié et ne clôt pas RF-03.

### RF-04 · Vision produit et système de design — M
- `PRODUCT.md` : personas (débutant mobile, joueur curieux, utilisateur clavier/lecteur d'écran, expert « Lab »), principes (cf. README §4), non-objectifs.
- `DESIGN.md` : direction visuelle, jetons (couleur en OKLCH, typographie, espacements, rayons, mouvement par ressorts, matériaux « verre »), règles de densité, mode sombre/clair, mouvement réduit, cibles tactiles ≥ 44 px.
- Protocole de test utilisateur à cinq personnes (reprendre celui du 12 septembre : ouvrir, agiter, ajouter, annuler, enregistrer, retrouver ; cible 4/5 sans aide en < 60 s).
- Utiliser les skills de design disponibles dans l'environnement (impeccable, ui-craft, emil-design-eng) pour cadrer ; ne pas produire de code UI à ce stade.
- **Acceptation :** les deux fichiers relus et validés par l'utilisateur.

### Porte G0 — baseline acceptée
Critère : RF-00→04 terminés, baseline lue par l'utilisateur, décisions D1→D7 confirmées ou modifiées dans `README.md` §7.

**Poursuite sous réserves, 4 octobre 2026 :** après ouverture de l'application pour sa revue, l'utilisateur indique « ok, très bien, continue ». Ce retour autorise la préparation W1 et valide l'incrément visible. G0 conserve les critères non acquis (RF-01, baseline isolée complète et relecture explicite PRODUCT/DESIGN) ; cette poursuite ne qualifie aucune performance et n'autorise pas la bascule du moteur par défaut. Les campagnes de porte suivantes restent obligatoires.

---

## 3. Vague W1 — Fondations et spikes (3 pistes parallèles)

### Piste P — Plateforme et squelette UI

#### RF-10 · WGSL en fichiers, inclusions, validation — M
- Chargeur Vite (`?raw` ou plugin) pour `src/next/**/*.wgsl`, directive `#include "chemin.wgsl"` et constantes injectées (`DIM`, `WORKGROUP`, `HAS_SUBGROUPS`).
- Générateur d'**uniformes depuis le registre** (RF-11) : disposition, alignement, packing, struct WGSL et writer TS à partir d'une même déclaration (supprime les erreurs d'offset).
- `npm run shaders:check` : compile tous les modules dans Chromium réel (`createShaderModule` + `getCompilationInfo`), échec sur toute erreur ou avertissement non listé.
- Porter **un** shader existant (ex. le scan hiérarchique) comme preuve, sans modifier l'ancien.
- **Acceptation :** `shaders:check` vert en L1 ; test unitaire du préprocesseur ; le shader porté produit un résultat identique à l'ancien sur un jeu de données fixe.

#### RF-11 · Registre de paramètres — L
Réalisé le4octobre ; preuves et limites dans [W1](journal/W1.md), registre dans [la documentation générée](../params.md). Aucun réglage next n'est envoyé au moteur historique.

- `src/next/params/` : `ParamDef` = `{ id, label(i18n), unit, kind(number|enum|bool|color|vec), min, max, step, default, tier('simple'|'lab'|'debug'), group, owner, uniform?{struct, field}, urlFlag?, help(i18n), requires?(capability) }`.
- Dérivations : état réactif (signals), persistance versionnée avec migrations, lecture/écriture des flags d'URL, index de recherche pour la palette, documentation générée (`docs/params.md`), validation des bornes **avec valeur appliquée affichée** (corrige F4 de la critique du 12/09).
- Migration : table de correspondance des 96 contrôles `o_*` et des flags d'URL existants → `ParamDef` (fichier `migrations/legacy-controls.ts`), les flags inutilisés sont listés pour suppression.
- **Acceptation :** tests de bornes, de pas, de migration, de collision d'identifiants ; 100 % des contrôles `o_*` actuels ont une entrée ou une décision « supprimé » motivée ; génération de `docs/params.md` reproductible.

#### RF-12 · Runtime GPU — L
- `GpuContext` : adaptateur, fonctionnalités (`subgroups`, `shader-f16`, `timestamp-query`, `immediates` si présent), limites, famille d'appareil, **paliers** (S/A/B/C) selon limites et micro-calibrage de 200 ms.
- `PipelineCache` : création asynchrone (`createComputePipelineAsync`/render), déduplication par clé (source+constantes), préchauffage progressif pendant l'écran d'accueil, statistiques de compilation.
- `ResourcePool` : reprend `resourceScope`/transactions AQ25 (budgets, scopes d'erreurs, fermeture terminale, perte de device) ; textures transitoires partagées.
- `FrameGraph` minimal : passes déclarent lectures/écritures → ordre, suppression des passes inutiles, alias de textures transitoires, jalons de profilage par passe.
- Profileur à timestamps intégré (réutiliser `gpuProfiler.ts`), export JSON.
- **Acceptation :** reprise des tests AQ25 existants en version `next` ; scénario perte de device + reprise sans fuite (L1) ; budget mémoire refusé avant allocation ; démo graphe de 5 passes avec profil.

#### RF-13 · Harnais de test à trois étages — M
- Runner GPU « conformité » (`scripts/gpu-conformance.mjs`) : charge une suite de mini-cas WGSL et compare à des oracles TypeScript.
- Outil de **comparaison d'images** (SSIM + différence perceptuelle, masques, tolérance par scène) et gestion des *goldens* par appareil.
- Rapport de budget de performance : lit le profil par passe, compare à `budgets.json`, **rapporte** (ne bloque que dans les portes L2).
- **Acceptation :** les trois outils tournent sur 3 cas triviaux ; la baseline RF-03 est rejouable par le nouvel outil d'image.

#### RF-14 · Document de scène v3 — L
- Schéma `SceneDoc3` indépendant du moteur : bac, colliders, corps (forme, masse, matériau PBR), émetteurs/drains, lumières, caméras et trajectoires, **matériaux de fluide**, zones de colorant, réglages (références `ParamDef`), vignette, version.
- Migrations depuis le format actuel (`sceneDocument.ts`, bibliothèque `localStorage`), lecture seule des anciennes scènes, tests de round-trip.
- Option **« état de l'eau »** : instantané compressé des particules (positions quantifiées f16, matériaux) lié au document, avec taille déclarée et plafond ; par défaut désactivé.
- Compression + encodage URL (`#s=`) pour partage (cf. RF-49).
- **Acceptation :** 100 % des scènes de la bibliothèque de test se migrent ; round-trip stable ; document ≤ 50 ko sans état d'eau pour une scène standard.

#### RF-40 · Design system et squelette Preact — L
- **Réalisé, 5 octobre 2026 :** [composants, références et limites](styleguide/README.md) ; shell opt-in sur image fixe, 20 variantes axe sans violation et 26 contrôles d'interaction. JS next/bootstrap 23,4 ko gzip. Preuve sur copie physique vérifiée ; RF-41 et les réserves G0 restent ouverts.
- Dépendances : `preact`, `@preact/signals` (D2). Aucune autre bibliothèque UI.
- Jetons (CSS variables, `light-dark()`, `color-mix`, OKLCH), composants : Bouton, Icône (lucide déjà présent), Curseur à saisie précise, Sélecteur, Bascule, Onglets, Popover (API `popover`), Dialogue (`<dialog>`), Toast avec région live, Barre d'outils, Inspecteur, Bottom sheet.
- Page `/#/styleguide` listant tous les composants et états ; captures de référence.
- Mouvement : ressorts (CSS `linear()` ou petite fonction), interruptibles, désactivés par `prefers-reduced-motion`.
- **Acceptation :** audit axe sans violation sur le styleguide ; navigation clavier complète ; 320 px à 1920 px sans débordement ; poids JS du shell ≤ 60 ko gzip.

#### RF-41 · Disposition v2 sur moteur factice — M
- **Livré pour revue, 6 octobre 2026 :** [atelier CPU, preuves et limites](workshop/README.md). Parcours clavier bureau/390×844 et six variantes axe verts ; chrome permanent de 8,33–12 % au bureau et 12,82 % à 844×390. Doigt physique et validation humaine de cet incrément encore ouverts ; G0 sous réserves.
Implémentée avec un moteur factice (particules CPU) pour ne pas dépendre de la piste S. Adaptation à RF-15 : `CpuMockBackend` réutilise les métadonnées de temps/commandes/leases, hors `SimBackend` v1 exclusivement GPU ; aucune vue GPU fictive, aucun changement du contrat gelé. La conformité matérielle reste RF-12/25.
- Canvas plein écran ; dock bas (6 outils) ; inspecteur contextuel (droite desktop, bottom sheet mobile) ; plateau d'objets (gauche, replié) ; pilule d'état (haut gauche : titre de scène, lecture, qualité) ; menu Scène (fichier, bibliothèque, partage) ; palette de commandes `⌘K` / `Ctrl+K` alimentée par le registre.
- **Acceptation :** parcours « ouvrir → agiter → ajouter → annuler → enregistrer → retrouver » réalisable au clavier seul et au doigt à 390×844 ; barre de chrome ≤ 12 % de la hauteur en bureau, ≤ 20 % en mobile paysage.

#### RF-42 · Système d'entrées et interface `Tool` — M
- `InputHub` : Pointer Events unifiés (souris, tactile multi-points, stylet : pression, inclinaison), molette, clavier (réutiliser `keyboardMap`), manette (Gamepad API), gestes (pincement, rotation à deux doigts, appui long).
- Interface `Tool` (§5.4), pile de contextes de raccourcis (dialogue modal ≠ canvas, corrige F2).
- Commandes undoables (réutiliser `editHistory`).
- **Acceptation :** tests simulés d'événements ; un outil factice « crayon » démontre pression et multi-touch ; aucun raccourci ne se déclenche dans un champ ou une boîte de dialogue.

### Piste S — Solveur : oracles et spikes

#### RF-20 · Suite de scénarios et métriques physiques — M
Condition préalable de toute décision de solveur.
- Scénarios : **repos** (colonne 2D/3D, 60 s simulées), **rupture de barrage**, **impact de goutte**, **ballottement** (période de seiche comparée à la théorie), **bloc flottant** (tirant d'eau ≈ ρ_corps/ρ_eau à X %), **versement continu** (conservation du volume entrant), **colonne de colorant** (conservation de masse du traceur).
- Métriques : dérive de volume, erreur de densité moyenne/max, énergie totale et dissipation, centre de masse, vitesse max (stabilité), bruit de surface (rugosité RMS d'un champ signé), temps GPU par sous-pas, octets par particule.
- Oracle de référence : MPM f64 CPU (`tests/oracles/mpmReference.ts`) 2D et 3D basse résolution ; réutiliser les harnais APIC/PBF existants pour comparaison.
- **Acceptation :** les 7 scénarios s'exécutent sur PBF actuel (CPU ou GPU) et produisent `scenarios-baseline.json` : c'est la ligne à battre.

#### RF-21 · Spike MPM-2D WebGPU — L
- MLS-MPM avec transfert APIC, noyaux B-splines quadratiques, loi d'état faiblement compressible fondée sur J, **correction de volume** par passe de densité, bornes de J.
- Sommes **entières** atomiques (i32 à virgule fixe) pour masse et quantité de mouvement : échelle et erreur de quantification documentées, bornes des contributions absolues par nœud, conversions représentables et aucun overflow admis. Séparer les passes par dispatch ; ne pas utiliser les atomiques comme barrière globale. Le déterminisme de tout l'état se vérifie à configuration, build, appareil et entrées identiques.
- Tampons de particules en double, grille dense, aucun tri.
- Interaction : force de pointeur (rayon, atténuation), parois par SDF.
- **Acceptation :** scénarios RF-20 en 2D ; à 100 000 particules ≥ 60 fps cible sur Apple Metal local (mesuré, non promis ailleurs) ; volume dérive ≤ seuil fixé par RF-20 ; deux exécutions identiques → état binaire identique sur le même appareil.

#### RF-22 · Spike MPM-3D et stratégies P2G — L
- Même cœur en 3D (génération depuis un modèle commun avec `DIM=3`).
- Comparer **trois** stratégies de P2G sur 100 k / 300 k particules : (a) atomiques globales, (b) cumul en mémoire de groupe par tuile avec tri partiel de localité tous les N pas, (c) variante à sous-groupes si disponible (optionnelle, repli portable obligatoire).
- Mesurer octets/particule, ms par étape (clear, P2G, grille, G2P), contention.
- **Acceptation :** rapport d'une page avec le choix recommandé ; scénarios RF-20 3D passent ; repli sans sous-groupes fonctionnel.

### Piste R — Rendu : spikes

#### RF-30 · Instantanés de particules pour le développement du rendu — S
- Exporter depuis l'**ancien** moteur (PBF, scènes baseline) des snapshots de particules (positions, vitesses, rayon) 12 k et 100 k : `output/snapshots/*.bin` + loader. Permet de développer le rendu sans dépendre du nouveau solveur.
- **Acceptation :** 6 snapshots (repos, versement, impact, jet…) chargés dans un harnais de rendu.

#### RF-31 · Spike du champ signé de surface — L
Comparer sur snapshots **trois constructions** à résolution et coût équivalents :
(a) splat de densité + flou + redistanciation par propagation rapide, (b) SDF par particule en bande étroite (Zhu–Bridson) avec anisotropie (`aniso.ts`), (c) masse de la grille MPM comme champ.
- Texture 3D `r16float` bornée au bac (budget déclaré), carte de bandes pour sauter le vide, mips min/max.
- Métriques : fidélité de surface (écart à un maillage de référence par marching cubes f64 CPU), stabilité temporelle (variation inter-frames sur séquence), petites gouttes conservées, coût GPU ms, mémoire.
- **Acceptation :** rapport comparatif d'une page ; une construction retenue ; coût du champ ≤ budget fixé en G0.

#### RF-32 · Spike traceur à N interfaces — L
- Porter le transport R31-b (`opticalWorldTransport.ts`, `opticalWorldGeometryWgsl.ts`) vers un **traceur plein écran** sur le champ RF-31 : traversée hiérarchique (DDA + pas sphère borné), raffinement sécante, normale par gradient, Fresnel, réfraction/TIR, Beer par segment, jusqu'à N=3 interfaces, vue **sous la surface** et franchissement sans saut.
- Verre : plaque d'épaisseur finie air→verre→eau.
- Objets : proxies analytiques (sphère, boîte, capsule) et SDF cuit 64³ pour mesh.
- Rendu à échelle réduite avec reconstruction.
- **Acceptation :** 6 vues de référence (dessus, rasant, de côté, sous l'eau, traversée, objet immergé) sans frange ni contour déchiqueté sur snapshots 12 k et 100 k ; coût rapporté par palier ; comparaison côte à côte avec SSFR.

---

## 4. Vague W2 — Intégration

### Piste S

#### RF-23 · MPM-3D produit : `SimBackend` complet — XL
- Implémente `SimBackend` (§5.1) : temps simulé fourni par une horloge à accumulation, indépendant de la cadence d'affichage ; sous-pas issus de bornes de stabilité physiques (vitesse et vitesse d'onde de la loi constitutive). Une réduction GPU peut piloter les dimensions d'un dispatch indirect, pas créer une boucle variable de kernels. Encoder une chaîne bornée de sous-pas masqués ou un autre mécanisme portable, avec refus/restitution explicite du temps non consommé ; aucune accélération ou perte silencieuse selon les FPS.
- Émetteurs (robinet, jets, versement), drains (trou, aspiration), bac redimensionnable, colliders SDF statiques et animés.
- Capacité extensible à chaud par le `ResourcePool`, sans recréer l'état.
- Snapshots/restauration (pour rewind RF-45) et garde-fous : détection NaN/explosion → restauration du dernier instantané + message.
- Télémétrie non bloquante (volume, énergie, vitesse max) via lecture asynchrone espacée.
- **Acceptation :** scénarios RF-20 3D verts aux seuils fixés ; croissance de capacité et reset sans perte ; faute injectée → récupération ; L1 sur scène bac + robinet.

#### RF-24 · Corps rigides et couplage bidirectionnel — XL
- Moteur de corps rigides (sphère, boîte, capsule, composés ; mesh via SDF cuit) : intégration, contacts bac/objets, frottement.
- Couplage par la grille : vitesse du solide imposée aux nœuds, **impulsions rendues au corps** par sommation entière par corps ; la poussée d'Archimède, la traînée et les couples **émergent** de la pression (aucune force de flottaison analytique ni double comptage).
- Propriétés : masse/densité, centre de masse, inertie ; canard et ballon issus des assets existants.
- **Acceptation :** bloc flottant dans la tolérance RF-20 ; canard stable à l'équilibre ; objet lourd coule, léger émerge ; test de conservation d'impulsion ; remplace fonctionnellement les modes « Eau + objets ».

#### RF-25 · Porte **G-SOLVER** — S (campagne L2)
`scripts/gate-solver.mjs` compare PBF actuel et MPM sur : scénarios RF-20, ms/frame et particules, mémoire, déterminisme, stabilité sur 20 min. Rapport : une page + JSON.
**Go** si : métriques de volume et de repos dans les seuils G0 ; ≥ 3× la population de PBF à cadence égale sur l'appareil local ; zéro explosion sur 20 min ; couplage solide validé.
**No-go** → exécuter le **repli S** : conserver PBF, appliquer `RF-S1` (voisinage par grille triée avec sous-groupes optionnels, itérations adaptatives à contrainte de densité, taille de cellule = h, f16 pour les attributs de rendu) et `RF-S2` (corps rigides couplés par SDF dans PBF), et poursuivre rendu/UI inchangés.

### Piste R

#### RF-33 · Service `SurfaceField` branché sur le `SimBackend` — M
- Produit le champ signé à chaque frame (ou tous les K frames si palier faible) à partir des particules du backend ; version/époque ; bornes ; budget mémoire.
- Fournit aussi un champ de vitesse (pour vecteurs de mouvement TAA).
- **Acceptation :** le même service alimente les deux backends (MPM et PBF actuel) via un adaptateur ; test de version/époque ; L1.

#### RF-34 · Traceur d'eau v1 dans l'application — XL
- Intègre RF-32 : bac en verre, eau, objets, sol, caméra extérieure et **sous l'eau** (mode nage conservant la pose au franchissement : réutiliser les contrats de `navigation3d`).
- Paramètres de matériau (IOR, absorption RGB, rugosité, teinte, F0) via le registre.
- Repli automatique : palier C → SSFR existant.
- **Acceptation :** les 6 vues RF-32 en jeu continu ; 20 cas (5 angles × jour/nuit × 2 tailles) sans erreur ; comparaison golden vs ancien rendu validée par l'utilisateur.

#### RF-35 · Éclairage v1, TAA et sortie HDR — L
- IBL réel : environnement HDR (`.hdr`/`.exr` → cube/latlong préfiltré, irradiance SH ou cube, KTX2 si possible) ; soleil analytique ; exposition automatique.
- Ombres par **traçage dans le champ** (eau → objets, objets → eau/sol) à rayons doux.
- TAA avec vecteurs de mouvement (caméra + vitesse du fluide), rejet aux désocclusions et aux changements de milieu (identifiant de surface), sans flou compensateur.
- Sortie : canvas `rgba16float` avec `toneMapping: { mode: 'extended' }` et espace P3 quand disponible, repli SDR ; mappage AgX ou ACES ; bloom en pyramide.
- **Acceptation :** travelling lent et rapide sans scintillement ni traînées mesurables (métrique de variance inter-frames sur zone statique) ; HDR vérifié sur l'écran local, repli SDR testé ; aucun doublement des franges.

### Piste P

#### RF-43 · Outils v1 sur le moteur réel — L
Outils : **Agiter** (champ de force avec rayon et atténuation, vitesse du geste), **Verser** (émetteur déplaçable avec visée), **Ajouter** (plateau → dépôt), **Saisir** (ressort souris–corps, lancer), **Sélectionner** (gizmo, inspecteur), **Matière** (pinceau : colorant, matériau). Réutiliser `stirCommand*`, `pick3d`, `gizmo` comme référence de comportement.
- **Acceptation :** latence geste → effet visible mesurée ≤ 2 frames ; chaque outil a aperçu de curseur, annulation, clavier, tactile ; tests de commandes.

#### RF-44 · Persistance, bibliothèque et capture sur v3 — M
- Bibliothèque (12 scènes → limite configurable), enregistrer/mettre à jour/dupliquer, import/export fichier `.water.json`, undo/redo, capture PNG (dont HDR en option) avec les garde-fous existants.
- Corriger F3/F7 de la critique du 12/09 : opérations atomiques ou rollback ; états disabled sans cible.
- **Acceptation :** tests de stockage indisponible/plein ; round-trip ; import d'anciennes scènes.

### Fin de vague W2
Jeu : `?engine=next` ouvre un bac 3D MPM, eau tracée, objets couplés, dock et outils v1. Journal + 6 captures + liste « à essayer » ; revue utilisateur ; **G-SOLVER** tranché.

---

## 5. Contrats d'interface v1 — RF-15 gelé

Source normative : [index des contrats](../../src/next/contracts/index.ts), avec [tests CPU](../../tests/nextContracts.test.ts). Toute évolution incompatible augmente la version et met à jour cette section. Les types et gardes CPU ne qualifient ni allocations, ni fences, ni mappings ou perte matérielle GPU ; ces preuves appartiennent à RF-12 et aux backends réels.

### 5.1 `SimBackend` — temps, publication et sauvegarde

[Signatures](../../src/next/contracts/simulation.ts), [révisions/leases](../../src/next/contracts/common.ts), [garde de publication de référence](../../src/next/contracts/publication.ts).

- `encodeFrame(encoder, request, input)` renvoie une transaction. `advance` demande des secondes simulées ; `single-step` demande exactement un quantum physique. Aucun FPS ou temps mural ne décide du timestep. Les commandes portent l'époque source : un geste peut traverser des frames, jamais un reset ou un nouveau device.
- [Règle de temps](../../src/next/contracts/time.ts) : quantum f32 arrondi vers le bas depuis la limite de stabilité physique, sous-pas entiers limités par le budget. `requestedSeconds = encodedSeconds + returnedSeconds`. La fraction inférieure au quantum et le surplus de budget reviennent à l'accumulateur du pilote ; ils ne sont pas perdus et ne raccourcissent pas un pas. Zéro sous-pas consomme zéro commande. RF-20 doit préserver cette règle avec sa propre limite de stabilité ; la relecture binaire reste une preuve RF-45.
- Encoder ou soumettre n'avance pas l'horloge publiée. Le pilote crée un unique `SubmissionTicket`, associé au bon device et à la soumission réelle ; `submit(ticket)` publie seulement après succès. Particules candidates et champ candidat peuvent alimenter le rendu dans le même encoder ; leurs leases sont limitées à cette transaction. Le ticket doit être consommé une seule fois par chaque participant de cette frame. Temps/tick ne sont avancés qu'une fois, jamais par un poll.
- Publication estampillée par owner/device/époque/révision/génération d'allocation. Tous les canaux de particules partagent le même ordre de slots/IDs ; une permutation crée une nouvelle révision. Croissance : conservation de l'époque, nouvelle allocation, refus `busy` tant que la source est empruntée. Reset/restore révoquent immédiatement les lectures, puis publient une nouvelle époque. Revalider `lease.read()` après chaque attente ; `release()` reste idempotent même après révocation. RF-12 retiendra les ressources GPU jusqu'à la fin des soumissions et leases, sans accès tardif à une zone mapped.
- Annulation avant soumission : pas de publication. Après soumission : aucun rollback d'un tampon modifié ; faute/abort invalident l'état jusqu'à un reset réussi. Annuler un reset qui a remplacé une transaction déjà soumise ne rend pas son ancien état sain. Device perdu/destruction sont terminaux ; un nouveau device reçoit une nouvelle génération. Compteurs épuisés : refus, jamais bouclage.
- `setCapacity/reset/restore/snapshot` renvoient un résultat explicite et acceptent révision attendue/AbortSignal. Admission des budgets résident/pic avant allocation ou effets, candidat détruit si refus ; comptabilité staging/retrait/coexistence à démontrer RF-12. Les stats sont non bloquantes : `pending/stale/unavailable` ne deviennent pas `current` par défaut.

[Admission des snapshots](../../src/next/contracts/snapshot.ts) : enveloppe v1/SI/backend/dimension, CAP complète et census du masque vivant, pas seulement un préfixe `liveCount`. Canaux obligatoires : position et vitesse f32×4, alive/id/material u32, masse kg, volume au repos m³, concentration, couleur linéaire f32×4 ; pour MPM, affine APIC en s⁻¹ et déformation sans unité, chacune trois colonnes f32×4. `material` indexe `scene.fluidMaterials`, IDs vivants non nuls uniques, slots inactifs et padding nuls ; en 2D, position/vitesse z=0. Les canaux persistants supplémentaires sont déclarés par le profil du backend.

État non dérivable versionné obligatoire : RNG, compteurs/allocation d'IDs et tout historique nécessaire au solveur ; pas de remplacement par un seed seul. Transforms/vitesses des corps, reste de masse à émettre et RNG des émetteurs, scène, horloge et tick sont conservés. Le profil de chaque backend validera la sémantique complète avant restore. La garde actuelle borne les octets des canaux (`maxChannelBytes`) et les métadonnées backend à64Kio ; le budget global, la copie propriétaire et le parseur complet de scène restent RF-12/RF-14. Une capture refusée n'est jamais présentée comme une sauvegarde complète.

### 5.2 `SurfaceField` — reconstruction et interfaces optiques

[Signatures et gardes](../../src/next/contracts/surface.ts). Build transactionnel depuis une lease de particules, révisions distinctes du champ et de la source. Stockage portable tampon f32 ou texture r32float ; r16float uniquement après admission réelle des capacités RF-12. Vitesse optionnelle en m/s, même révision source ; absence explicite si aucun vecteur de mouvement n'est disponible.

Convention : φ<0 dedans, φ=0 frontière. L'adaptateur R31 traduira son potentiel historique positif à l'intérieur par φ=−F, sans modifier les preuves historiques. Le certificat concerne la **reconstruction déclarée**, pas automatiquement le fluide continu : quantité distance en mètres ou potentiel signé, erreurs absolues de quantification/interpolation/évaluation, support valide et borne de Lipschitz en unités de champ/mètre. Hors domaine : inconnu sauf certificat d'air distinct.

Le producteur certifie toute la boîte `supportBounds` de chaque sample, notamment la validité de tous ses nœuds et la borne L. Pas admissible ≤½·(|φ|−somme des erreurs)/L et ≤½·distance au bord de ce support ; il ne traverse jamais une cellule de support inconnu. Absence de borne finie positive, intervalle contenant zéro, stamp périmé, limite/underflow/overflow ou support absent : refus conservateur, puis résolution de frontière DDA/racines ou repli. Aucun pas sphère à partir de |φ| seul.

Le consommateur déclare N≥4 pour air→verre→eau→verre→air. Interfaces avec distance en mètres, normale extérieure unitaire, milieux avant/après enchaînés et ordre séparé ; départ sur frontière à t=0 explicite. Budget dépassé, racines trop proches, milieu ambigu ou endpoint opaque incohérent : refus, aucune image issue d'un chemin tronqué déclaré complet. `validateRayPath` contrôle forme/ordre ; certification des racines, Snell/Beer et rendu restent RF-32/33/34.

### 5.3 `ParamDef` — registre RF-11, réexporté sans duplication

Types : `src/next/params/types.ts`. Métadonnées communes obligatoires (`id`, `label`/`help` FR+EN, `unit`, `tier`, `group`, `owner`), union discriminée des cinq types ; nombres/vecteurs portent min/max/step, enums portent leurs options traduites. Le mapping uniforme ajoute un type WGSL portable (`f32/i32/u32/vec2f/vec3f/vec4f/mat4x4f`). IDs, flags URL et champs uniformes ne peuvent entrer en collision.

Un patch est validé intégralement avant publication signals : bornage puis pas ancré à min ; valeur appliquée, valeur demandée et ajustement sont exposés. Refus des non-finis, tailles/types/options invalides et capacités absentes lors d'un changement. Les défauts normalisés sont documentés, les vecteurs publiés immuables. URLs `p.<id>` avec refus des doublons ; persistance v1 isolée `water2d.next.params`, migration v0 des `o_*`, plafond64Kio et refus des versions futures. Valeurs internes sans flag exclues de la persistance. Les bornes/unités historiques sont des données de migration ; elles ne deviennent pas des uniformes physiques SI sans adaptateur calibré RF-14/RF-25.

### 5.4 `Tool`
[Signatures](../../src/next/contracts/tools.ts) : événements unifiés indépendants du DOM (souris/tactile/stylet/manette), pixels CSS et hit monde en mètres ou `null`, pression/tilt explicites. Le timestamp du geste ne sert pas de dt physique. Le shell filtre focus/champs de saisie avant les événements clavier.

Un outil retourne noop, refus ou un lot de commandes immuables avant/après, cible, domaine et opération ; il ne modifie pas directement la scène ou le backend. Révision scène attendue obligatoire, époque simulation obligatoire pour une commande physique ; une frame ordinaire conserve cette époque. Le dispatcher RF-42/44 valide le contenu et applique/annule tout le lot atomiquement ; `toolBatchIsCurrent` vérifie uniquement sa fraîcheur. Preview géométrique séparée des effets, IDs de paramètres issus du registre unique.

### 5.5 `SceneDoc3` — unités gelées, parseur/migrations RF-14

[Schéma typé](../../src/next/contracts/scene.ts) : SI, repère droit Y vers le haut, quaternion xyzw unitaire, caméra/spot/directionnel orientés vers −Z local. La 2D est le plan XY à z=0 ; `extrusionDepthMetres` positive transforme aire en volume et masse, `null` en 3D. Choix de repère/unités compatible avec [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) ; lumière directionnelle en lux, point/spot en candela, demi-angles intérieur/extérieur en radians selon [KHR_lights_punctual](https://raw.githubusercontent.com/KhronosGroup/glTF/main/extensions/2.0/Khronos/KHR_lights_punctual/README.md).

| Donnée | Unité/convention |
|---|---|
| Position, bornes, rayon, paroi, caméra near/far | m |
| Temps, trajectoires, timestep | s |
| Masse, débit d'émetteur | kg, kg/s |
| Vitesse, gravité, vitesse angulaire | m/s, m/s², rad/s |
| Masse volumique, viscosité, tension superficielle | kg/m³, Pa·s, N/m |
| Absorption RGB, diffusion de colorant, ressort de saisie | m⁻¹, m²/s, N/m |
| Couleurs, concentration, IOR, friction, échelle | RGB linéaire/alpha, concentration [0,1], autres sans unité |

Scène v3 : bac, matériaux fluides/PBR, colliders/corps, émetteurs/drains, lampes/caméras/trajectoires, zones de colorant, paramètres, vignette et provenance. L'attachement d'eau `quantized-f16-v1` est toujours **approximatif** ; il ne remplace pas le snapshot complet pour retour/relecture. RF-14 doit parser/valider l'ensemble et migrer les versions historiques avec une échelle explicite `legacyMetresPerWorldUnit` ; aucun « 1 unité historique = 1 m » implicite. Les valeurs des fixtures CPU ne sont pas des matériaux/defaults qualifiés.

---

## 6. Vague W3 — Matière, lumière, interaction avancée

### Piste S

#### RF-26 · Matériaux et colorant — XL
- Table de matériaux par particule : `eau`, `visqueux/miel` (viscosité sur la grille), `huile` (densité et viscosité différentes ; **séparation par flottaison émergente** et netteté d'interface par terme de tension), `sable/granulaire` (Drucker–Prager), `colorant` (attribut RGBA/concentration porté par la particule + diffusion optionnelle sur la grille, conservative).
- Pinceau « Matière » (RF-43) peint le matériau/colorant ; émetteurs par matériau.
- Réutiliser comme **oracles** les invariants M1–M3 (conservation du colorant, bornes, diffusion conservative).
- **Acceptation :** colonne de colorant (RF-20) conservée ; huile sur eau → stratification stable en < T ; goutte d'huile remonte ; bilan de masse par matériau ; démonstrateur « encre dans l'eau » avec panache visible (critère visuel validé par l'utilisateur, car c'est ce qui manquait à M5).

#### RF-27 · Tension de surface et viscosité — L
Tension de surface par gradient de fonction couleur (option), viscosité Newtonienne par matériau, angle de contact aux parois (option). Paramètres dans le registre, désactivés par défaut sans coût mesuré à zéro.
**Acceptation :** goutte sphérique au repos (volume et courbure), ménisque contre une paroi, aucune dégradation de RF-20.

#### RF-28 · Particules secondaires — L
Écume, embruns, bulles émis selon critères publiés (énergie cinétique, courbure, air piégé), advectés sur la vitesse de la grille, durée de vie et fusion avec la surface.
**Acceptation :** versement et impact produisent écume/embruns plausibles ; coût plafonné par palier ; aucun effet sur la dynamique principale.

### Piste R

#### RF-36 · Caustiques et volumétrie — XL
- Photons projetés depuis la lampe à travers le champ de surface vers le fond et les objets (accumulation dans une texture de lumière, plafond de photons partagé entre lampes), occultation par les objets.
- Faisceaux : diffusion dans l'eau alimentée par la **même** densité de photons ; particules fines (« motes ») et panaches colorés.
- Budget et activation à l'usage (pas d'allocation si désactivé), qualité adaptable sans toucher la physique.
- **Acceptation :** caustiques liées aux ondes avec un spot orientable ; deux lampes à budget partagé ; coût rapporté ; captures côte à côte jour/spot.

#### RF-37 · Verre, bac et assets PBR — L
- Bac en verre épais biseauté (cadre optionnel), colles/joints, robinet ; matériaux PBR, textures **KTX2/Basis**, glTF avec compression maillage ; pack initial ballon, anneau, bois, flotteur, pierres, canard (licences consignées).
- SDF cuit des meshes pour traceur et couplage (RF-24).
- **Acceptation :** pack chargé < budget mémoire ; flottaison des assets conforme à RF-24 ; notices de licence présentes.

#### RF-38 · Rendu de l'écume, des embruns et du mouillé — M
Sprites doux avec profondeur contre le champ, bulles sous-marines, traînées mouillées sur la vitre (carte de mouillage).
**Acceptation :** aucun halo blanc générique ; captures de référence.

#### RF-39 · Paliers de qualité du rendu et suréchantillonnage — M
Reprendre `autoQuality3d` : résolution interne, échantillons de traversée, N d'interfaces, taux de rafraîchissement du champ, caustiques, volumétrie. Qualité demandée vs effective, hystérésis, aucune action sur la physique. Suréchantillonnage temporel avec TAA.
**Acceptation :** transitions réversibles sans saut visible ; intention/effectif visibles dans le HUD ; test de non-modification de la physique (états binaires identiques à qualité différente).

### Pistes P/I

#### RF-45 · Temps : pause, ralenti, pas, retour, enregistrement — L
- Horloge simulée séparée de l'horloge d'affichage ; ralenti = fraction du temps simulé par frame, **sans** modifier les critères de stabilité.
- Anneau d'instantanés **sans perte** de l'état nécessaire à la reprise : positions, vitesses, état APIC/déformation/volume, attributs/IDs/vivants, corps, émetteurs, compteurs, RNG et horloge selon le backend. Compression sans perte et budget affiché. Les positions f16 seules sont réservées à une sauvegarde approximative explicitement étiquetée.
- Journal d'entrées datées par tick simulé → relecture ; identité binaire à démontrer sur la même configuration/build/appareil, indépendamment de la cadence d'affichage.
- **Acceptation :** retour de 10 s puis relecture donne le même état binaire sur le même appareil (test) ; budget mémoire de l'anneau refusé proprement quand dépassé.

#### RF-46 · Mode Lab — M
Panneaux générés par le registre (niveau `lab`) ; **superposition de performance par passe** (graphe en temps réel) ; diagnostics physiques (volume, énergie, densité) ; vues debug (champ, vitesses, pression, rayons) ; **comparaison A/B en écran partagé** (deux jeux de paramètres, même scène déterministe).
**Acceptation :** bascule Simple↔Lab sans rechargement ; A/B sur deux paramètres de matériau.

#### RF-47 · Caméra v2 — M
Orbite/pan/zoom avec inertie (ressorts), centrage sur sélection, nage avec collisions du bac, trajectoires clés (lecture/enregistrement), cadrages automatiques ; conserver la règle : franchir l'eau ne change ni œil ni orientation.
**Acceptation :** tests de pose au franchissement ; trajectoire rejouable.

#### RF-48 · Audio procédural et retours — M
Synthèse pilotée par la simulation : débit/impact (énergie de splash), bulles (résonance selon le rayon), versement continu ; spatialisation (`PannerNode`) ; vibration tactile ; intensité réglable ; respect du silence par défaut tant qu'aucune interaction (autoplay).
**Acceptation :** pas de clics ni de saturation ; couper le son est immédiat ; réutilise `workshopAudio` si pertinent.

#### RF-49 · Partage et exports — L
- Lien de partage (`#s=` compressé), fichier `.water.json`, vignette.
- **Enregistrement vidéo** (WebCodecs/MediaRecorder, résolution et cadence choisies, option sans interface).
- Image HDR (EXR/PNG 16 bits si faisable) ; **export de maillage** de la surface (OBJ/PLY/GLB, une image ou une séquence) par extraction du champ.
- PWA : manifeste, service worker (hors-ligne du shell et des assets), installation.
- **Acceptation :** lien → scène identique (sans eau) sur un autre profil ; vidéo de 10 s lisible ; maillage ouvrable dans un viewer externe.

### Portes **G-RENDER** et **G-UX**
- **G-RENDER (L2) :** 12 scènes baseline rejouées en `next` : comparaison à l'ancien rendu (images), ms par passe vs `budgets.json`, 20 min de stabilité, zéro erreur GPU/page, TAA sans traînées. Verdict visuel par l'utilisateur.
- **G-UX :** test à cinq personnes (RF-04), cible 4/5 sans aide en < 60 s, audit axe sans violation, 320/390/768/1280 px.

---

## 7. Vague W4 — Convergence

#### RF-50 · Unification 2D — XL
- Le même `MpmBackend` instancié en `DIM=2`, renderer 2D à champ signé à la résolution écran : réfraction du décor, caustiques, écume, colorant absorbant/émissif, ménisque correct.
- Dye sur grille à résolution double de la vitesse (advection de type MacCormack/BFECC) en option pour les volutes, en complément du colorant porté par particule.
- Scènes 2D existantes migrées ; le PBF 2D reste accessible en mode « précis » temporairement.
- **Acceptation :** scénarios RF-20 2D ; 7 scènes 2D de la baseline comparées ; 100 000 particules à cadence cible sur l'appareil local ; colorant : volutes visibles.

#### RF-51 · Mobile et tactile — M
Dock au pouce, bottom sheets, gestes à deux doigts (orbite/pan/zoom), stylet, retour haptique, zones sûres, paysage ; palier de machine C par défaut sur petit écran.
**Acceptation :** parcours RF-41 sur 390×844 et 844×390 ; aucune commande hors écran ; 44 px.

#### RF-52 · Accessibilité et internationalisation — M
- Parcours clavier intégral ; focus géré dans dialogues et menus ; région live pour l'état de la simulation et un **résumé de scène** textuel ; mouvement réduit ; palettes sûres pour la daltonie ; contraste AA.
- Catalogue de textes FR/EN extraits ; pluriels et unités localisés.
- Vérifications axe dans Playwright.
- **Acceptation :** 0 violation axe sur 8 écrans clés ; bascule FR/EN sans rechargement ; essai manuel clavier + lecteur d'écran consigné (limite : lecteur réel hors qualification sauf mention contraire).

#### RF-53 · Passe de performance et budgets — L
Profilage par passe sur 3 paliers de population ; corrections ciblées (occupation, bande étroite, mips, f16, sous-groupes optionnels, sous-échantillonnage du champ) ; `budgets.json` final ; démarrage : pré-compilation progressive, chargement différé des assets ; taille du bundle JS ≤ 500 ko gzip hors assets.
**Acceptation :** rapport avant/après ; premier rendu utile < 2 s sur cache chaud (appareil local) ; aucune régression physique (RF-20).

#### RF-54 · Compatibilité et migration — M
Table flags d'URL anciens → nouveaux (avec avertissement console), import des préférences `localStorage`, anciennes scènes, redirection `?mode=` ; documentation de migration.
**Acceptation :** 20 URLs historiques ouvrent une scène équivalente ou affichent un message précis.

#### RF-55 · Jeu de références visuelles — S
Goldens par appareil pour 20 scènes (jour/nuit, 2D/3D, sous l'eau, verre, colorant), tolérances documentées, commande `npm run bench:visual-next`.
**Acceptation :** deux exécutions successives passent ; une régression volontaire est détectée.

### Porte **G-SWITCH (L2)**
Critères : G-SOLVER accepte MPM, ou son refus est suivi d'un repli PBF RF-S1/RF-S2 qualifié et accepté ; G-RENDER et G-UX passés ; RF-50→55 terminés ; `npm run verify` vert ; build de production servi par Portly, parcours complet sans erreur GPU/page ; qualification sur Apple Metal **et un second GPU** ; revue par l'utilisateur. **La bascule du défaut vers `next` est décidée par l'utilisateur.**

---

## 8. Vague W5 — Retrait du legacy et sortie

#### RF-60 · Déplacement et retrait — L
`src/next/**` → `src/**` ; retrait des modes remplacés (Flex/shape-matching, IPBF, billboards produit, encre 3D gelée) ; PBF et SSFR conservés comme options « Précis » et « Rapide » **seulement si** G-SWITCH les juge utiles, sinon déplacés sous `tests/oracles/`. Suppression des flags morts.
**Acceptation :** bundle réduit ; aucun import orphelin ; `verify` vert.

#### RF-61 · Documentation finale — M
README ≤ 200 lignes (démarrage, contrôles, architecture, limites honnêtes), `docs/architecture.md`, `docs/params.md` généré, guide d'ajout d'outil/matériau/passe, `CONTRIBUTING`-like court. Roadmap mise à jour.

#### RF-62 · Liste de sortie — S
Checklist de publication (sans déploiement) : performances par palier, matrice navigateurs/GPU marquée **qualifié / non qualifié**, licences, notices, taille, sécurité (CSP, import de fichiers), sauvegarde/migrations. Présentée à l'utilisateur.

---

## 9. Extensions (hors chemin critique)

| ID | Sujet | Condition |
| --- | --- | --- |
| X1 | Grille creuse par briques, domaines plus grands, océan ouvert | Après G-SWITCH |
| X2 | WebXR (immersif) | API stable pour WebGPU |
| X3 | Interface huile/eau de haute qualité, sang et fluides opaques | Après RF-26 |
| X4 | Déferlement et rivage (AS19-3) | Couplage MPM + heightfield |
| X5 | Styles artistiques (toon, métal, liseré) — RG26-7 | Après RF-34 |
| X6 | Créatures, sable stratifié, laser pédagogique — AQ25-8 | Après RF-26 |
| X7 | Rejeu coopératif / partage d'entrées | Après RF-45 |

---

## 10. Correspondance avec la feuille de route existante

| Lot actuel | Devient |
| --- | --- |
| AQ25-1 bac en verre | RF-37 |
| AQ25-2 caustiques | RF-36 |
| AQ25-3 assets PBR / AQ25-4 flottaison | RF-37 / RF-24 |
| AQ25-5 presets aquarium | RF-44 + RF-49 |
| AQ25-6 volume et panaches | RF-36 + RF-26 |
| AQ25-7 budgets et auto-qualité | RF-12 + RF-39 |
| AQ25-8 extensions | X6 |
| RG26-1 reconstruction | paramètres du traceur (RF-34) |
| RG26-2 matériau | RF-34 + registre |
| RG26-3 écume et bulles | RF-28 + RF-38 |
| RG26-4 buse et jets | RF-43 (Verser) |
| RG26-5 simulation avancée | RF-23 + RF-27 |
| RG26-6 objets et interaction | RF-24 + RF-43 |
| RG26-7 artistique | X5 |
| RG26-8 conservation et qualité | RF-11 + RF-14 |
| AS19-1 résilience GPU | RF-12 |
| AS19-2 traction/qualification | supplantée par RF-20/RF-25 |
| AS19-3 Shore break | X4 |
| M1–M3 encre 2D | RF-26 + RF-50 |
| M4, M5-P, G1, N1, RT3 encre 3D | gelés ; capacité par attributs MPM (RF-26) |
| R31 géométrie monde | RF-32 → RF-34 |

---

## 11. Risques et réponses

| Risque | Gravité | Réponse |
| --- | --- | --- |
| MPM trop compressible ou bruyant | Haute | RF-20 avant RF-21 ; G-SOLVER ; repli S |
| Atomiques entières lentes sur certains GPU | Moyenne | RF-22 compare 3 stratégies ; sous-groupes optionnels |
| Coût du traceur élevé | Haute | Champ borné, DDA, échelle réduite + TAA, palier SSFR |
| Petites gouttes perdues dans le champ | Moyenne | Sprites de gouttes dédiés (RF-38) ; critère visuel dans RF-31 |
| Safari/Firefox sans sous-groupes ou fonctions récentes | Moyenne | Détection par `GpuContext`, repli portable obligatoire, matrice déclarée |
| Un seul GPU de test | Haute | Toute capacité écrite « non qualifié » ailleurs ; prévoir un second GPU avant G-SWITCH (D7) |
| Dérive de périmètre | Haute | Portes, interfaces figées, extensions séparées |
| Retour de la bureaucratie de preuve | Haute | §0.3 : un journal, L0/L1/L2, incrément jouable par vague |
| Ajout de dépendance UI | Faible | D2 ; seulement Preact + signals |
| Perte des acquis (ink, R31) | Moyenne | Gelés avec tag ; oracles et transport réutilisés |

---

## 12. Premier lot à lancer maintenant

1. RF-00, RF-01, RF-02 (une session, aucune valeur produit mais débloque tout).
2. RF-03 (baseline) en parallèle de RF-04.
3. Demander à l'utilisateur la validation **G0** (décisions D1→D7).
4. Lancer ensuite en parallèle : RF-10/RF-11/RF-15 (P), RF-20 puis RF-21 (S), RF-30 puis RF-31 (R), RF-40 (UI).

Premier incrément jouable attendu à la fin de W1 : styleguide + coquille `?engine=next` avec moteur factice, MPM-2D sur un bac en test, une vue de traceur sur snapshot figé.
