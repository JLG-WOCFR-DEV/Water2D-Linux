# Plan d'exécution Codex — refonte Water2D

> **13 octobre 2026 :** l'ordre de travail est remplacé par [PLAN-V2](PLAN-V2.md). Restent en vigueur : règles §0.1, stratégie d'étranglement §0.2 et contrats d'interface §5. La politique de preuve §0.3 est remplacée par PLAN-V2 §3.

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

<a id="ia-effort-physique"></a>

### IA / effort — cohérence physique (11 octobre 2026)

Intégration de l'audit de l'[atelier eau GPU](workshop/water-preview.md), à la demande de l'utilisateur. Les constats sont issus du code ; leur ampleur reste à mesurer. L'état livré demeure une **prévisualisation fonctionnelle à couplage approché**, hors `SimBackend` v1. Tous les lots ci-dessous sont **ouverts** ; les tests fonctionnels précédents ne valent pas qualification physique.

Répartition actuelle de la [roadmap IA / effort](../../ROADMAP.md#ia--effort--refonte-complète-w0w5) : **Astra** ouvre les diagnostics et contrats difficiles ; **Sol** implémente, valide et prend aussi les tâches UI/documentaires après validation des API. La [décision historique du 27 septembre](../archive/ROADMAP-2026-10-03.md#ordre-actif-ia--effort--validé-le-27-septembre) reste archivée. Le raisonnement et la complexité S/M/L/XL sont deux axes distincts ; aucune taille ne constitue une durée ou un budget de tokens. Chaque XL commence par un prototype borné et une revue avant extension.

| Ordre | Lot / rattachement existant | IA et raisonnement | Taille | Preuve attendue |
| --- | --- | --- | --- | --- |
| 0 | Mesurer les défauts — RF-20 | Astra très élevé : protocole ; Sol élevé : harnais | M | Cas reproductibles avant correction : impulsion, immersion, période des vagues, volume |
| 1 | Collisions respectant les masses — sous-lot RF-24 | Sol élevé ; revue Astra élevée | M | Masses égales/différentes ; conservation de quantité de mouvement ; dissipation cohérente |
| 2 | Flottabilité cohérente — sous-lot RF-24 | Astra très élevé, puis Sol élevé | L | Équilibre densité/volume immergé ; léger/neutre/lourd ; absence de double comptage |
| 3 | Échanges réciproques eau–corps — sous-lot RF-24 | Astra très élevé, puis Sol élevé | XL | Impulsions opposées et forces externes comptabilisées ; impact et déplacement continu |
| 4 | Propagation et réflexion des vagues — RF-20/23 | Astra très élevé : modèle/frontières ; Sol élevé : réalisation | L | Période de ballottement, profondeur/gravité, réflexion aux parois, travail du piston |
| 5 | Surface fidèle au fluide simulé — RF-31/33/34 | Astra très élevé, puis Sol élevé | XL | Surface issue du même état physique ; volume, contacts et mouvement ; fin de la divergence guide–particules |
| 6 | Grandes vagues et débordement — RF-20/23/31/34 | Astra très élevé : prototype ; Sol élevé : intégration | XL | Crêtes, nappes et gouttes sans écrêtage servant de modèle physique ; bilan dans/hors bac |

**Dépendances :** ordre 0 avant les correctifs, puis 1 → 2 → 3 → 4 → 5 → 6 pour les incréments intégrés. Cet ordre concerne les sous-lots de l'audit : le socle backend RF-23 précède RF-24, son complément vagues vient à l'ordre 4. Les travaux préparatoires RF-31 sur snapshots restent possibles dès RF-30. RF-12 (runtime/budgets), RF-14 (unités/scènes), RF-15 et les spikes RF-21/22 restent préalables à l'intégration backend RF-23/24 ; les essais préparatoires W1 restent autorisés sous les réserves G0. Les références à RF-31/33/34 n'ouvrent pas une deuxième file de missions.

**Choix du moteur :** G-SOLVER (RF-25) conserve la décision MPM/PBF ; en cas de repli, RF-S2 doit satisfaire les mêmes critères de corps et de conservation. La clôture de RF-24 reste liée au couplage complet, même si un sous-lot passe seul. Les critères 0–5 alimentent les portes existantes ; le lot 6 est une extension bornée, pas une condition nouvelle de choix du solveur.

**Priorité produit :** établir la cohérence physique avant l'enrichissement des caustiques RF-36, de l'écume RF-28 et des mélanges RF-26. L'encre historique reste gelée. Le présent audit n'a pas corrigé le moteur ; l'évolution de scène nécessaire au monde extérieur et aux champs radiaux passe par une version distincte (§5.6). G0 et G-SWITCH conservent leurs réserves, preuves matérielles et décisions utilisateur.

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
- **12 octobre, préparatoire :** [cache de pipelines](../../src/next/runtime/ComputePipelineCache.ts), [pool de ressources](../../src/next/runtime/ResourcePool.ts), [contexte](../../src/next/runtime/GpuContext.ts), [graphe](../../src/next/runtime/FrameGraph.ts) et [exécuteur à fence](../../src/next/runtime/FrameGraphExecutor.ts) vérifiés par tests CPU et smokes Apple Metal. Deux plans à cinq passes réutilisent les deux slots transitoires et produisent chacun cinq timestamps ; les leases restent retenues jusqu'à la fence ou à la perte de device. Perte du contexte avec sortie louée, puis nouvelle génération exécutée sans fuite ([preuve bornée](baseline/rf12-framegraph-executor-2026-10-12.md)). Admission nominale démontrée ; intégration au backend, budgets et profil réels, paliers portables, faute en vol et autre GPU restent ouverts. RF-12 non accepté ([journal W1](journal/W1.md)).
- **12 octobre, ticket de soumission borné :** [émission après `queue.submit` pour l'encodeur exact](baseline/rf23-exterior-publication-2026-10-12.md), avec identité vérifiée par le propriétaire RF-23, fence rejetée retenue jusqu'à perte du device et deux trajets Metal inchangés. Le [frame graph](baseline/rf12-framegraph-executor-2026-10-12.md) utilise le même émetteur et expose son ticket, avec deux frames Metal et reprise après perte. Partage d'une soumission entre simulation et rendu, multi-participants et leases GPU encore ouverts avant RF-12.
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
- **13 octobre, comparateur préparatoire :** [SSIM locale, distance OKLab et manifeste des 11 PNG historiques](rf13-image-comparison.md) validés côté CPU ; aucun seuil visuel approuvé, douzième scène absente. [Runner WGSL de trois cas](rf13-gpu-conformance.md) validé L0/L1 sur Apple M4/Metal, sans erreur et à sorties exactes ; [export réel des cinq passes RF-12](rf13-performance-budget.md) obtenu sur deux frames, insuffisant pour un budget L2. Les cas ne qualifient ni le solveur ni le rendu ; RF-13 non accepté.

#### RF-14 · Document de scène v3 — L
- Schéma `SceneDoc3` indépendant du moteur : bac, colliders, corps (forme, masse, matériau PBR), émetteurs/drains, lumières, caméras et trajectoires, **matériaux de fluide**, zones de colorant, réglages (références `ParamDef`), vignette, version.
- **Version suivante sans rupture de v1 :** introduire `SceneDoc4`/contrat v2 (§5.6) avec bornes du **monde** distinctes du bac, plateau extérieur et champs radiaux persistants. Migrations v3→v4 et lecture des scènes antérieures ; un ancien fichier ou lien conserve sa signification et son échelle. Le parseur valide les bornes, identifiants, unités, forces finies et limites de taille avant tout import ; le backend v1 continue de lire v3 tant que son remplacement n'est pas qualifié.
- Migrations depuis le format actuel (`sceneDocument.ts`, bibliothèque `localStorage`), lecture seule des anciennes scènes, tests de round-trip.
- Option **« état de l'eau »** : instantané compressé des particules (positions quantifiées f16, matériaux) lié au document, avec taille déclarée et plafond ; par défaut désactivé.
- Compression + encodage URL (`#s=`) pour partage (cf. RF-49).
- **Acceptation :** 100 % des scènes de la bibliothèque de test se migrent ; round-trip stable ; document ≤ 50 ko sans état d'eau pour une scène standard.
- **13 octobre, pont spatial v0/v1 :** [calibration explicite](rf14-legacy-spatial-calibration.md) des bornes/objets en SI sur trois fixtures historiques ; le canvas 2D manquant des fichiers impose une entrée externe. Caméra orthographique XY ajoutée au contrat v2 et projetée uniquement dans v4 ; caméra perspective 3D enregistrée convertie en pose/frustum SI avec base vérifiée contre `camBasis`. Le recensement séparé reproduit le nombre initial de particules et son éventuel écrêtage par la grille, sans le convertir en hauteur ou volume ; état physique de l'eau, masse/lumière et paramètres restent à représenter et migrer. RF-14 non accepté.

- **13 octobre, condition initiale RF-14 :** [régions fluides SI et semis déterministe](rf14-initial-fluid-seed-2026-10-13.md) ajoutés sans rendre les fichiers v4 antérieurs illisibles. Eau et huile gardent leur matériau, leur volume et leur masse prescrits à deux résolutions ; capacité et chevauchement refusés. Le semis n'est pas encore `SimBackendV2.init` ni une interface huile–eau, et RF-14/23/26 restent ouverts.
- **13 octobre, pont RF-14/23 sur Metal :** [une région d'eau de scène, une session GPU et une reprise de checkpoint](baseline/rf23-initial-water-gpu-2026-10-13.md) gardent huit identités, `1 kg`, `0,001 m³` et le colorant sans erreur GPU/page ; le second pas rejoué après restauration reproduit les 12 canaux. Le checkpoint refuse aussi les phases et densités incompatibles avec le pilote. Chemin à capacité fixe et mono-liquide, hors `SimBackendV2.init` ; scènes longues, corps, huile, surface et portes restent ouverts.
- **13 octobre, horloge RF-23 bornée :** [dette publiée et frames 60/120 Hz sur Metal](baseline/rf23-session-frame-clock-2026-10-13.md) : le temps inférieur au quantum survit au checkpoint, puis 54 sous-pas donnent les mêmes 12 canaux aux deux cadences sur huit porteurs. Lecture GPU par pas, hors `SimBackendV2.encodeFrame` et budgets produit ; RF-23/G-SOLVER/G0 ouverts.
- **13 octobre, commande impulsion RF-23 :** [impulsion nodale réelle et bilan sur Metal](baseline/rf23-impulse-command-gpu-2026-10-13.md) : commande SI transitoire appliquée à l'eau, comptée une fois au premier sous-pas, impulsion reçue et registre externe concordant à `1,03×10⁻⁷` relatif sur huit porteurs. Pilote à quatre commandes maximum et lecture GPU par pas ; UI, backend v2, corps, grandes vagues et portes ouverts.
- **13 octobre, ticket partagé RF-23 :** [préparation du candidat et remise d'un ticket du runtime](baseline/rf23-shared-submission-ticket-2026-10-13.md) : même encodeur et même propriétaire de soumission, publication après fence ; le chemin autonome et le chemin partagé donnent les mêmes 12 canaux sur Metal. Intégration automatique au frame graph, backend v2 complet et portes encore ouverts.
- **13 octobre, soumission RF-23 par le frame graph :** [passe MPM bornée et ticket partagé sur Metal](baseline/rf23-framegraph-step-2026-10-13.md) : préparation transactionnelle avant queue, abandon explicite en cas d'échec, 12 canaux identiques au témoin. Une seule passe de simulation sans rendu ni chaîne GPU multipas ; `SimBackendV2`, RF-23 et portes ouverts.
- **13 octobre, champ RF-31 dans le frame graph :** [passe dépendante et texture louée](baseline/rf23-rf31-framegraph-volume-2026-10-13.md) : le champ du candidat MPM est bit-identique sur 32 768 voxels au témoin direct Metal, son intégrale rejoint `ΣV₀J` à `1,37×10⁻⁷` relatif et la lease revient au pool. L'isosurface, le rendu, le coût produit, RF-23/31 et les portes restent ouverts.

- **13 octobre, deux pas RF-23 sur Metal :** le [chaînage GPU borné](baseline/rf23-two-step-gpu-batch-2026-10-13.md) obtient deux candidats bit-identiques au témoin séquentiel dans une soumission, sans lecture CPU intermédiaire. Le paquet fixe ne recalcule pas la borne ni l'admission du premier candidat avant le second ; `encodeFrame`, RF-23 et G-SOLVER restent ouverts.

- **13 octobre, borne de lot RF-23 :** la [limite fixe et le contrôle de masse/volume](baseline/rf23-fixed-slot-batch-bound-2026-10-13.md) permettent de refuser les candidats altérés avant publication et de borner deux pas sans lecture CPU intermédiaire. Sur huit porteurs, la borne universelle est 6,4× plus petite que celle de l'état courant et requiert deux pilotes : elle reste un prototype, hors `encodeFrame`/G-SOLVER ; chercher une validation intermédiaire GPU plus serrée.

- **13 octobre, lot spéculatif RF-23 :** l'[admission atomique post-fence](baseline/rf23-speculative-batch-admission-2026-10-13.md) refuse un second pas si la borne de l'état intermédiaire se resserre et n'expose aucun préfixe ; Metal donne deux candidats identiques au témoin à `0,001 s`, au-dessus de la borne fixe universelle. Le propriétaire v1 actuel ne peut pas récupérer un tel refus après soumission : concevoir un propriétaire v2 à sortie détachée, régler commandes et mémoire avant `encodeFrame`/G-SOLVER.

- **13 octobre, publication détachée RF-23 :** le [propriétaire v2 borné](baseline/rf23-detached-publication-v2-2026-10-13.md) admet après la fence, conserve source/révision/dette sur refus physique et retente sur Metal sans altérer la source. Le ticket externe exact fonctionne aussi avec le frame graph et les deux pas Metal ; `SimBackendV2.encodeFrame`, durée de vie GPU, reset/restore, commandes et G-SOLVER restent ouverts.
- **13 octobre, reprise physique RF-23 sur le pilote :** [refus de checkpoint après fence et scellement tardif de la lecture GPU](baseline/rf23-publication-physical-recovery-2026-10-13.md) : Metal conserve 12 canaux, révision et dette après un NaN encodé dans le candidat, puis publie un pas valide. La transaction v2 documente cette exception au gel v1 ; leases multi-soumissions, backend complet et portes ouverts.
- **13 octobre, durée de vie RF-23 :** la [réservation avant ticket](baseline/rf23-ticket-window-lifetime-2026-10-13.md) empêche la destruction du pilote entre `queue.submit` et settlement ; un échec sans ticket attend la queue ou la perte du device. Metal teste `dispose()` dans cette fenêtre et le trajet extérieur 525 pas. Pool backend, reset/restore et G-SOLVER restent ouverts.
- **13 octobre, lease publiée RF-23 :** la [source GPU louée](baseline/rf23-published-gpu-lease-2026-10-13.md) reste vivante après `dispose()` jusqu'à la fence du consommateur et la libération de la lease ; Metal compare 1 152 octets exacts. Pool backend, capacité, reset/restore et `encodeFrame` restent ouverts.
- **13 octobre, frame sans sous-pas RF-23 :** la [transaction temporelle GPU](baseline/rf23-zero-step-frame-2026-10-13.md) conserve la dette sous le quantum physique, expose la source au rendu du même encodeur et ne publie qu’après la fence. Metal vérifie 1 152 octets inchangés, `0,0001 s` de dette et la reprise physique à `0,0031 s`. Le backend v2 complet, reset/restore, multi-sous-pas et G-SOLVER restent ouverts.
- **13 octobre, point d’entrée de frame RF-23 :** la [session v2 bornée](baseline/rf23-bounded-v2-frame-2026-10-13.md) accepte `advance` et `single-step`, refuse une époque périmée et encode au plus un quantum issu de l’état ; le pilote séquentiel utilise la publication sous fence pour ses frames sous-quantum. Metal garde 54 pas et 12 canaux identiques à 60/120 Hz. `SimBackendV2` complet, multi-sous-pas, corps et G-SOLVER ouverts.
- **13 octobre, cycle de vie RF-23 :** le [remplacement étagé](baseline/rf23-staged-lifecycle-2026-10-13.md) prépare reset/restore avant de révoquer l’ancien pilote, contrôle leases, transaction en vol, révision et budget de coexistence. Metal retrouve les 12 canaux exacts après restore en époque 2 ; capacité extensible, pool commun et backend v2 complet restent ouverts.

#### RF-40 · Design system et squelette Preact — L
- **Réalisé, 5 octobre 2026 :** [composants, références et limites](styleguide/README.md) ; shell opt-in sur image fixe, 20 variantes axe sans violation et 26 contrôles d'interaction. JS next/bootstrap 23,4 ko gzip. Preuve sur copie physique vérifiée ; RF-41 et les réserves G0 restent ouverts.
- Dépendances : `preact`, `@preact/signals` (D2). Aucune autre bibliothèque UI.
- Jetons (CSS variables, `light-dark()`, `color-mix`, OKLCH), composants : Bouton, Icône (lucide déjà présent), Curseur à saisie précise, Sélecteur, Bascule, Onglets, Popover (API `popover`), Dialogue (`<dialog>`), Toast avec région live, Barre d'outils, Inspecteur, Bottom sheet.
- Page `/#/styleguide` listant tous les composants et états ; captures de référence.
- Mouvement : ressorts (CSS `linear()` ou petite fonction), interruptibles, désactivés par `prefers-reduced-motion`.
- **Acceptation :** audit axe sans violation sur le styleguide ; navigation clavier complète ; 320 px à 1920 px sans débordement ; poids JS du shell ≤ 60 ko gzip.

#### RF-41 · Disposition v2 sur moteur factice — M
- **10 octobre — premier lot du bilan, opt-in GPU :** [eau, balles saisissables/lançables et piston périodique](workshop/water-preview.md) sur `#/water`, par réutilisation PBF historique. Pont expérimental hors `SimBackend` v1 ; RF-12/25 et G0 restent ouverts. Recette du monde extérieur préparée, débordement et mélanges restant à implémenter.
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
- **Complément de l'audit physique, ordre 0 :** mesurer séparément collisions entre masses égales/différentes, immersion des corps léger/neutre/lourd, transfert eau–corps à l'impact et en mouvement continu, propagation à plusieurs profondeurs/gravités et réflexion sur paroi. Le guide actuel impose une vitesse constante et une hauteur nulle aux bords : comparer période et réflexion à la théorie applicable au régime déclaré, avant correction.
- **12 octobre, sonde de période :** la [matrice f64 RF-21](baseline/rf21-slosh-scaling-2026-10-12.md) suit cinq profondeurs/gravités pendant 5 s : écart observé de +0,65 % à −1,95 % face à la relation linéaire, volume reconstruit à moins de 0,35 % de son état initial. Mesure exploratoire sans tolérance préfixée : refaire sur résolution, GPU, réflexion et piston avant preuve RF-20.
- **12 octobre, ligne de base PBF du ballottement :** [mesure SI 2D sur les particules de l'ancien solveur](baseline/rf20-pbf-sloshing-si-2026-10-12.md), deux impulsions et 3/4 itérations, 2 s de repos puis 5 s de réponse. Avant l'impulsion, le centre de masse vertical descend de 0,25 à 0,211/0,213 m et l'aire reconstruite candidate baisse de 11,26/10,50 % ; la médiane de trois périodes varie de 1,09 à 1,14 s selon itérations/élan. Ce défaut de repos interdit de déclarer la période qualifiée à la profondeur nominale. Refaire profondeur effective, réflexion, piston, GPU/3D et comparaison homogène avec RF-21 avant RF-20/G-SOLVER.
- **12 octobre, ligne de base eau–bille :** [sous-pas SI isolé du PBF CPU](baseline/rf20-pbf-body-transfer-si-2026-10-12.md) sans gravité ni parois : la bille gagne/perd `0,3245994 kg·m/s` selon le sens du courant et l'eau reçoit `0`. Masse du corps inférée, pas de transport ni d'équilibre ; l'échange réciproque RF-24 et RF-20 restent ouverts. La pression RF-21 ne peut être transférée directement au corps avant une frontière solide commune à la projection et au transfert particulaire.
- **12 octobre, volume transitoire MPM 3D :** l'[audit des deux trajets Metal RF-23](baseline/rf23-volume-transient-audit-2026-10-12.md) distingue masse constante, `ΣV₀J` et volume d'isoseuil. Huit particules : −8,54 % avant effet du sol, +30,84 % à l'atterrissage ; une particule : −39,29 % à l'atterrissage. Isoler loi volumétrique, APIC et contacts avant de fixer les seuils RF-31 ou de conclure sur G-SOLVER.
- **12 octobre, ablation de frontière :** le [contrôle f64/Metal du même trajet RF-23](baseline/rf23-volume-boundary-control-2026-10-12.md) garde huit particules à `0,999961×` le volume initial au pas 400 quand le bac est éloigné, contre `0,914573×` avec sa frontière originale ; l'oracle libre conserve aussi son volume tandis que les cas avec paroi se déforment. Le prochain prototype doit traiter ensemble transfert, contrainte de divergence et réaction de paroi ; ni RF-20 ni G-SOLVER ne sont acquis.
- **12 octobre, projection nodale 3D f64 bornée :** le [premier prototype avec réaction de paroi comptabilisée](baseline/rf23-nodal-pressure3d-prototype-2026-10-12.md) maintient `ΣV₀J/V₀` du cas à huit particules entre `0,999670–1,005350` sur 400 pas et `0,997394–1,001736` sur 800 demi-pas, contre un minimum inférieur à `0,899` sans projection. Les canaux bac/extérieur ne partagent pas encore leur pression ; jusqu'à 14,7 % de la masse cellulaire est hors masque. Mesurer convergence, flux de rebord, plateau et coût GPU avant RF-20/G-SOLVER.
- Comptabiliser masse/volume, quantité de mouvement et énergie avec les contributions externes (gravité, parois, piston, saisie, émetteurs/drains). Distinguer volume nominal des particules et volume reconstruit ; une population constante ne suffit pas à qualifier l'incompressibilité. Fixer unités, résolution, tolérances et durée de chaque cas avant les résultats ; conserver mesures avant/après et oracle indépendant.
- Ajouter, avant activation des champs radiaux, les cas attracteur/répulseur : accélération/portée observées, stabilité au centre, action hors bac selon la scène, travail et impulsion externes intégrés au bilan ; aucune conservation d'impulsion interne revendiquée lorsque le champ agit.
- **Acceptation :** les 7 scénarios et les cas complémentaires ci-dessus s'exécutent sur PBF actuel (CPU ou GPU) et produisent `scenarios-baseline.json` : c'est la ligne à battre, sans transformer un défaut observé en critère acquis. Le lot 6 ajoute ensuite un cas de débordement avec bilan de l'eau dans le bac, hors bac, injectée et retirée.

#### RF-21 · Spike MPM-2D WebGPU — L
- **11 octobre, diagnostic de repos :** [60 s SI sur le pas GPU actuel](baseline/rf21-rest-gpu-2026-10-11.md) conserve 500 kg et répète l'état, mais replie la maille matérielle et abaisse fortement le niveau/surface à 50 et 200 kPa ; le plafond d'occupation 16 refuse à 2,311 s, 32 permet la mesure 1/32 sans corriger la physique. À 1/64 avec pas réduit, le défaut apparaît plus tôt et l'occupation refuse à 10,7605 s. RF-21 et G-SOLVER non acquis.
- **12 octobre, prototype de pression :** [comparaison f64/GPU](baseline/rf21-rest-projection-2026-10-12.md) : l'oracle sans projection replie aussi la maille ; une projection nodale f64 avec réaction de paroi garde le repos symétrique 60 s (0,49927 m³ reconstruits, aucune inversion, bilan d'impulsion fermé). Un élan horizontal de 0,35 m/s garde le volume 5 s ; la [matrice profondeur/gravité](baseline/rf21-slosh-scaling-2026-10-12.md) suit la période linéaire sur cinq cas exploratoires. Dissipation, réflexion, piston, résolutions et GPU non qualifiés. Masque de surface par seuil, extérieur/corps/3D encore ouverts ; ne pas intégrer au shader avant ces essais. RF-21 et G-SOLVER restent ouverts.
- **12 octobre, champ commun expérimental :** le [raster RF-31 et le masque de pression f64](baseline/rf21-rf31-shared-field-2026-10-12.md) interrogent le même potentiel particulaire. Repos 60 s et ballottement 5 s sans maille inversée, goutte libre 100 pas ; le potentiel n'est pas encore un SDF qualifié, les désaccords avec le masque de masse sont mesurés. Pas de portage GPU ou d'acceptation RF-21/31.
- **12 octobre, opérateur GPU :** [application transactionnelle de pression sur Metal](baseline/rf21-pressure-apply-gpu-2026-10-12.md), alimentée pour ce spike par l'oracle f64 sur la vraie grille P2G ; deux cas à erreur de vitesse ≤2,53×10⁻⁷ m/s, refus sans altération de la grille publiée. Construire encore le champ et résoudre la pression sur GPU, puis intégrer G2P et mesurer le coût. Aucun choix G-SOLVER.
- **12 octobre, préparation GPU bornée :** [masque particulaire, masse cellulaire et RHS](baseline/rf21-pressure-prepare-gpu-2026-10-12.md) issus de la vraie grille P2G sur Metal ; trois cas dont surface déformée, zéro désaccord de masque face à f64, RHS à ≤9,54×10⁻⁷ s⁻¹, répétition binaire et refus au-delà de 4 096 particules. Balayage `O(cellules × particules)` non qualifié en coût : accélérer le champ, résoudre la pression sur GPU et chaîner G2P avant RF-21/G-SOLVER.
- **12 octobre, première chaîne de pression GPU complète :** [CG matriciel, vrai résidu, G2P sur candidate et publication conditionnelle](baseline/rf21-pressure-solve-gpu-2026-10-12.md) sur cinq états 2D de la vraie grille P2G ; erreur de vitesse nodale ≤7,27×10⁻⁶ m/s face à f64, vrais résidus ≤1,33×10⁻⁵, quatre refus sans publication et une soumission intégrale bit identique. Champ `O(cellules × particules)`, itérations encodées fixes, coût/100 k, plusieurs pas et 3D ouverts ; RF-21/G-SOLVER non acquis.
- **12 octobre, chaîne multipas GPU exploratoire :** [repos et vague sur 5 000 pas](baseline/rf21-pressure-multistep-gpu-2026-10-12.md) sur Apple Metal, sans refus ni maille inversée ; repos inchangé, élan à 0,49829 m² reconstruits à 5 s, trajectoire échantillonnée reproductible bit à bit. Écart maximal de hauteur face à l'oracle f64 projeté : 1,24 mm aux 51 points communs. Hors backend et sans qualification de coût, 100 k, frontières, corps, débordement ou 3D ; RF-21/G-SOLVER restent ouverts.
- **12 octobre, index spatial GPU préparatoire :** [listes par cellule](baseline/rf21-pressure-bins-gpu-2026-10-12.md) bâties et triées sur Metal ; champ/RHS/masse/masque identiques bit à bit au balayage sur cinq états, vague 5 000 pas identique ; refus d'un amas dépassant 128 voisins sans publication. Préparation seule à 100 k particules : 102 708 cellules, 53,00 Mo de listes, 1,19–1,38 ms GPU additionnés sur deux mesures locales. Le pas MPM complet, les amas, 3D et le coût qualifié restent ouverts ; aucune décision G-SOLVER.
- **12 octobre, pas complet de grande taille :** [réduction CG étendue et diagnostic chronométré](baseline/rf21-pressure-large-step-gpu-2026-10-12.md) ; 8 192 particules acceptées en un pas, vrai résidu `1,19×10⁻⁴`, mais 29,66 ms GPU dont 29,42 ms CG. À 100 k, 1 024 itérations laissent `1,68×10⁻³` de vrai résidu : refus sans publication, 98,34 ms GPU dont 96,49 ms CG. Préconditionnement/multigrille ou repli PBF à étudier ; ni cible 60 fps ni RF-21/G-SOLVER acquis.
- **12 octobre, structure de l'opérateur nodal :** [sonde GPU sur trois tailles](baseline/rf21-pressure-parity-gpu-2026-10-12.md) ; stencil exclusivement diagonal, deux parités découplées sur grille uniforme et mode damier de pression sans réponse intérieure. Son rôle dans le coût CG réel reste à mesurer ; comparer une projection à flux de faces ou une stabilisation cohérente avant un multigrille. RF-21/G-SOLVER restent ouverts.
- **12 octobre, conditionnement sur les vrais états :** [capture masque/RHS/masses/parois et comparaison f64](baseline/rf21-pressure-conditioning-2026-10-12.md) ; le damier est peu excité, MAC uniforme prend plus d'itérations, le nodal f64 avec masses mesurées reproduit 278 itérations à 8 192 et en requiert 1 282 à 100 k. Jacobi ne réduit pas le coût. Tester une accélération multi-niveau sur l'opérateur réel ou le repli PBF ; vrai résidu, impulsions et coût complet restent obligatoires avant G-SOLVER.
- **12 octobre, prototype multi-niveau borné :** [PCG f64/Galerkin à parités conservées](baseline/rf21-pressure-multilevel-2026-10-12.md) sur les captures GPU ; 100 k converge en 202 itérations avec 4×4 initial et un balayage, vrai résidu `8,88×10⁻⁶`, contre 1 282 sans préconditionnement. Proxy minimal ≈953 applications fines contre 1 282 ; construction, transferts, réductions et coût GPU inconnus. Prototyper/mesurer sur Metal avant toute intégration RF-21 ou décision G-SOLVER ; étendre aux fronts/corps/3D.
- **12 octobre, coût réel d'un cycle sur Metal :** [sonde CSR GPU](baseline/rf21-pressure-multilevel-gpu-2026-10-12.md) numériquement conforme au f64 (`≤1,21×10⁻⁷` d'erreur relative), répétable bit à bit sur quatre essais par taille. À 100 k, 36 passes/cycle et `0,525 ms` au mieux : 202 cycles f64 impliqueraient environ 106 ms pour les seuls cycles, sans PCG, construction ni pas MPM. Écarter **cette** implémentation multi-niveau comme solution de cadence ; comparer un solveur plus compact au repli PBF RF-S1/S2, sans trancher G-SOLVER ni déclarer RF-21 acquis.
- **12 octobre, première sonde PBF 100 k :** [A/B 2/3/4 itérations et subgroup/ping-pong](baseline/rf25-pbf-scale-100k-2026-10-12.md) sur l'ancien PBF 3D rendu : maximum de densité final ≈1,33/0,87/0,71, avec coût GPU de résolution croissant ; les variantes à trois itérations ont le même état physique final, mais les temps de frame ne sont pas stables sous charge. Une scène courte ne compare ni les sept cas SI ni les 20 minutes du RF-25 ; grille triée/cellule `h`/scan optionnel déjà présents, adaptation par contrainte et f16 de rendu à qualifier si repli. Aucun choix G-SOLVER.
- **12 octobre, prototype conjoint RF-24 revu :** [pression/corps et stencil P2G coupé par le disque](baseline/rf24-joint-solid-projection-2026-10-12.md) en f64 2D : 132 particules/33 kg passent de `0,296875 kg` déposés dans le solide à zéro ; masse et impulsion linéaire conservées, pression+contact à impulsions opposées (`≤1,10×10⁻¹⁵ kg·m/s` de résidu). La revue Astra a fait corriger l'accélération d'une translation uniforme et l'instabilité des contacts sous translation du repère ; elle a exposé un défaut du premier moment de `0,006203 m` et un défaut orbital isolé de `0,001551 kg·m²/s`. APIC/MLS sur stencil coupé, stabilité multipas, flottabilité hydrostatique, GPU/3D et backend restent requis. Prototype XL revu, RF-24/G-SOLVER non acquis.
- **12 octobre, prolongement RF-24 :** [poids P2G reproduisant le premier moment](baseline/rf24-positive-first-moment-2026-10-12.md) sur les stencils géométriquement faisables : 360 positions comparées à un oracle convexe, zéro faux classement ; conservation orbitale P2G et translation uniforme, avec repli barycentrique contre les faux refus numériques. À 1/5/12,5/25/50 mm du disque, 32/32/64/72/72 positions sur 72 sont couvertes : une frontière enrichie demeure indispensable, ainsi qu'APIC/G2P, multipas, hydrostatique et GPU. Aucun backend produit ni G-SOLVER qualifié.
- **12 octobre, oracle RF-24 sans dépôt nodal :** [projection f64 particules–bille](baseline/rf24-particle-disk-oracle-2026-10-12.md) à masse particulaire unique et contraintes de pression locale/contact communes ; 360/360 contacts de la même campagne, impulsion et moment orbital conservés sur ce pas fixe. La revue Astra a décelé puis fait corriger un seuil global qui masquait un contact indépendant ; deux régressions de conditionnement et de grand boost sont couvertes. L'admission du contact n'est pas une preuve de pression hydrostatique, de flux volumique ni d'intégration GPU/backend ; RF-24/G-SOLVER ouverts.
- **12 octobre, trajectoire RF-24 bornée :** [pas f64 mobile eau–bille](baseline/rf24-moving-disk-oracle-2026-10-12.md), contact unilatéral balayé, forces et impulsions réciproques ; impact axial à `0,2 s` identique à `dt` et `dt/2`, force continue 240 pas, nuage de 133 particules/une ligne MLS 12 pas. La revue Astra a fait corriger la dissipation du contact anticipé et l'admissibilité duale aux petites masses ; répétition JSON identique. Pas de preuve hydrostatique, de volume, de stabilité immergée, de GPU ni de backend ; RF-20/24 et G-SOLVER ouverts.
- **12 octobre, frontière hydrostatique RF-24 :** [diagnostic f64 sur trois résolutions](baseline/rf24-joint-hydrostatic-boundary-2026-10-12.md) : parois à vitesse normale imposée et cellules coupées reliées au corps dans le solveur conjoint, réactions des parois séparées des impulsions internes. La bille neutre descend encore de `0,017–0,021 m/s` après un pas ; déficit de poussée de `25,6 %` à `dx=1 cm`, sans convergence observée sur ces trois grilles. Ne pas porter cet opérateur tel quel au GPU ni déclarer le sous-lot flottabilité acquis ; revoir le flux/volume des cellules coupées et comparer une discrétisation à faces, puis répéter léger/neutre/lourd et multipas.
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
- **Audit, ordres 5/6 :** comparer aussi le volume reconstruit, les contacts et la continuité temporelle au même snapshot physique. La nappe indépendante du pont actuel ne constitue pas une source physique supplémentaire. Étendre ensuite le domaine au liquide hors bac et aux nappes/gouttes ; l'écrêtage historique à ±32 ne sert ni de modèle de déferlement ni de preuve de stabilité physique.
- **Raccordement préparatoire 2D :** le [champ partagé RF-21/31](baseline/rf21-rf31-shared-field-2026-10-12.md) évite deux noyaux divergents pour la pression et la surface candidate ; il reste à comparer au SDF/maillage de référence 3D et aux critères de RF-31.
- **12 octobre, diagnostic multiparticle hors bac :** [huit particules Metal et champs RF-31 sur grille fixe](baseline/rf23-rf31-exterior-multiparticle-2026-10-12.md) révèlent un volume de densité brut `2,844×` la cible au départ malgré la masse conservée. Une isovaleur CPU tirée de `masse/densité` ferme le volume aux checkpoints, sans qualifier continuité/topologie ni coût GPU ; comparer les interfaces sur séquence avant de retenir une méthode.
- **12 octobre, champ du candidat GPU partagé :** [prototype RF-23/31 dans la même soumission](baseline/rf23-rf31-shared-candidate-volume-2026-10-12.md) : noyau de densité 3D normalisé par `V₀J`, 64³ voxels, deux scènes Metal. L'intégrale du champ rejoint le volume courant à 0,0035 % près au pire ; l'ancien état diffère nettement du champ produit. L'isosurface, le mouvement entre frames, les contacts, le coût, les leases et le choix comparatif de RF-31 restent ouverts avant G-RENDER.
- **12 octobre, correction de la quadrature :** [normalisation discrète du même champ candidat](baseline/rf31-discrete-volume-gpu-2026-10-12.md) sur le réseau complet, avant dépôt GPU, après [bilan CPU](baseline/rf23-rf31-material-volume-grid-2026-10-12.md). Cinq cas Metal couvrent centre, sommet, bord du monde, origine décalée et grands voxels ; deux trajets RF-23 (8/1 particules) restent verts et utilisent maintenant l'oracle conservatif. La revue Astra a fermé trois contre-exemples f32. Cela corrige l'amplitude déposée, sans fournir un masque eau/air, un SDF, une surface retenue, le coût exclusif ou un couplage aux parois ; RF-31/G-RENDER restent ouverts.
- **12 octobre, seuil temporel :** sur [les mêmes états acceptés](baseline/rf23-volume-transient-audit-2026-10-12.md), un seuil fixe tombe de 64 cellules initiales à zéro dès le pas 200 dans le cas à huit particules ; le seuil ajusté au volume initial change fortement. Ce diagnostic sur grille fixe ne qualifie ni maillage ni continuité ; corriger et mesurer le volume du solveur avant de choisir l'isovaleur.
- **13 octobre, premier maillage du candidat GPU :** [isosurface tétraédrique bornée](baseline/rf31-density-isosurface-mesh-2026-10-13.md) : seuil calé sur `ΣV₀J` courant, 600 triangles/900 arêtes appariées sur huit porteurs Metal, volume du maillage à `7,05×10⁻⁷` relatif du snapshot. Ce calage ne masque pas la dérive du solveur ; fidélité, continuité, contact, coût et comparaison des trois constructions restent ouverts avant RF-31/G-RENDER.
- **13 octobre, propriété de la texture RF-31 :** [noyau à cible externe](baseline/rf31-external-target-2026-10-13.md) pour le frame graph, sans doublon interne ; 32 768 voxels identiques à huit porteurs et 8 000 dans la voie dense à 27 sur Metal, statuts GPU nuls. Le pool facture la texture séparément ; champ signé, mouvement, rendu, RF-31/33 et G-RENDER restent ouverts.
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
- **Audit, ordre 4 :** relier les ondes au modèle physique retenu et à sa profondeur/gravité ; parois imperméables avec vitesse normale relative nulle, piston selon sa vitesse réelle et son travail. Valider les cas RF-20 plutôt que conserver la hauteur de surface forcée à zéro au bord ou l'excitation empirique du guide actuel.
- **Extension, ordre 6 après 0–5 :** distinguer domaine du monde et géométrie du récipient, représenter rebord/sol/plateau extérieur, conserver l'eau sortie et alimenter RF-31/33/34 hors bac. Prototype borné et revue avant extension ; toute incompatibilité de scène/contrat passe par RF-14 et une version au §5.
- **Champs radiaux RF-14/43/44 :** intégrer attracteurs et répulseurs persistants sur les mêmes sous-pas que la physique, avec accélération maximale, portée et adoucissement bornés. Leur contribution à l'impulsion et au travail est une **force externe** enregistrée par RF-20 ; le centre et la frontière de portée ne produisent ni infini ni saut. Versionner l'entrée de scène/backend au §5.6 sans modifier `SimBackend` v1.
- **12 octobre, passe GPU 3D bornée :** [force radiale nodale SI](baseline/rf23-radial-grid-gpu-2026-10-12.md) comparée à l’oracle f64, avec séparation bac/extérieur et bilan d’impulsion/travail externe. Une seule passe, sans P2G/G2P 3D produit ni performance backend ; RF-23 et G-SOLVER ouverts.
- **12 octobre, oracle champ/débordement :** [référence f64 bornée](baseline/rf23-radial-spill-oracle-2026-10-12.md) à 27 particules, 0,2 s, deux pas ; masse dans/hors bac et impulsion externe fermées, mais loi constitutive et stabilité dépendantes du cas. Comparaison GPU, bilan d’énergie, surface et grands déversements restent ouverts.
- **12 octobre, transfert MPM 3D borné :** [un pas P2G → pression volumétrique → champ radial → G2P sur Metal](baseline/rf23-transfer3d-gpu-2026-10-12.md) comparé à l'oracle f64, y compris une particule sous contrainte et une hors bac. Prototype sans contact, stabilité multipas ni backend publié ; RF-23 et G-SOLVER ouverts.
- **12 octobre, multipas GPU borné :** [douze pas MPM 3D et refus de candidat sans changer la source](baseline/rf23-transfer3d-multistep-gpu-2026-10-12.md) sur Metal ; le seuil commun de masse quantifiée au comptage/P2G supprime un nœud occupé sans masse observé au deuxième pas. Preuve exploratoire sans longue stabilité, contacts, backend ni décision G-SOLVER.
- **12 octobre, admission temporelle préparatoire :** [borne SI dépendant de l'état, candidats contrôlés et dette restituée](baseline/rf23-stability-time3d-2026-10-12.md) pour le transfert MPM 3D ; douze pas Metal fixes sous une borne recalculée ≥`0,007856742 s`, puis replay `0,05 s` à 60/120 Hz : six sous-pas et état GPU identiques, `0,002859551 s` restituées. Le pilote CPU lit le GPU entre pas ; backend transactionnel, frontières complètes, scènes longues, surface libre, réduction GPU et budgets restent ouverts avant RF-23/G-SOLVER.
- **12 octobre, parois statiques et rebord :** [cinq cas Metal + oracle f64](baseline/rf23-wall-contact-gpu-2026-10-12.md) distinguent côté intérieur/extérieur, couvercle et eau au-dessus du rebord ; impulsions nodales/particulaires séparées des champs. Deux cadences sur `0,1 s` donnent douze pas et le même état, erreur d'impulsion paroi ≤`1,25×10⁻⁶ kg·m/s` ; `J = det(F)` supprime la divergence constitutive du candidat. Sol extérieur, parois mobiles, longues scènes RF-20, surface et budget encore ouverts : ni RF-23 ni G-SOLVER acquis.
- **12 octobre, prévol du sol extérieur :** [plateau boîte statique et bilan CPU](baseline/rf23-exterior-box-preflight-2026-10-12.md) testés ; un collider extérieur demandé par la scène est désormais refusé par le transfert GPU et la prévisualisation, qui l'ignoraient. Porter ensuite contact nodal et balayage particulaire sur Metal, puis mesurer un trajet rebord → plateau avec masse et impulsions. Prototype borné sans débordement produit ; RF-23/G-SOLVER ouverts.
- **12 octobre, plateau Metal borné :** [passes nodale/particulaire et trajet intérieur → rebord → plateau](baseline/rf23-exterior-box-gpu-2026-10-12.md) mesurés avec une particule ; masse monde constante, réaction et bilan d'impulsion suivis, refus de coin/intérieur, sous-pas bornés par l'état. Étendre à un volume multiparticle et une surface, puis intégrer au backend v2 ; RF-23/G-SOLVER ouverts.
- **12 octobre, huit particules hors bac :** [trajet Metal et bilan bac/extérieur](baseline/rf23-rf31-exterior-multiparticle-2026-10-12.md) sur `0,757 s`, masse `0,512 kg` conservée à l'arrondi près et six particules dehors/deux revenues dans le bac. Le champ de surface dérivé des mêmes positions expose un défaut volumique brut ; backend, scène longue, fluide dense et rendu restent ouverts.
- **12 octobre, admission du plateau extérieur :** [pilote temporel v2 borné](baseline/rf23-exterior-time-admission-2026-10-12.md) avec paquet transfert/champ/contact à chaque candidat, plafond numérique, dette restituée et masse/volume par slot préservés. Les 510 sous-pas Metal du trajet multiparticle y passent sans changer la trajectoire ; après le trajet, 60/120 Hz donnent 53 pas et le même état sur `0,1 s`, un refus après soumission garde le buffer source exact. Horloge produit, leases, backend/snapshot et G-SOLVER ouverts.
- **12 octobre, accumulateur de frame préparatoire :** [état SI et budget de sous-pas dans `src/next/mpm`](baseline/rf23-frame-accumulator-2026-10-12.md), avec dette, tick, arrêt et état avant/après acceptés. Le harnais Metal 60/120 Hz réutilise ce module sans changer ses résultats ; stockage GPU, leases, snapshots et intégration `SimBackendV2` restent ouverts.
- **12 octobre, pilote GPU extérieur extrait :** [pipelines, buffers bornés, passes, lecture de statut et encodage externe](baseline/rf23-exterior-gpu-pilot-2026-10-12.md) sont désormais sous `src/next/mpm`. Le candidat peut alimenter les passes du même encodeur ; son ticket de soumission est à usage unique, sans publication implicite. Les trajets Metal à une et huit particules sont identiques aux témoins complets avant extraction ; provenance du ticket, leases, snapshots, surface GPU et backend v2 restent ouverts avant RF-23/G-SOLVER.
- **12 octobre, checkpoint extérieur préparatoire :** [canaux complets du snapshot v2 et reprise GPU](baseline/rf23-exterior-snapshot-2026-10-12.md) conservent exactement l'état f32 MPM, le `J` non dérivé, les IDs et l'histoire du solveur pour le pilote à capacité fixe ; deux trajets Metal reprennent le même sous-pas. Croissance, leases, publication, émetteurs et backend v2 restent ouverts avant RF-23/G-SOLVER.
- **12 octobre, publication transactionnelle préparatoire :** [propriétaire à capacité fixe](baseline/rf23-exterior-publication-2026-10-12.md) reliant admission physique, candidat GPU, ticket réellement soumis et checkpoint v2 ; lease source bloquante, révision après fence, faute soumise terminale. Un sous-pas Metal à une et huit particules reproduit exactement le candidat direct même avec le ticket lié à l'encodeur. Intégration au contexte/frame graph, leases GPU, croissance, commandes et `SimBackendV2` complet restent ouverts avant RF-23/G-SOLVER.
- **13 octobre, lease GPU RF-23/31 :** [candidat encodé et source publiée](baseline/rf23-rf31-gpu-particle-lease-2026-10-13.md) portent révision/stride/capacité ; soumission refusée pendant l'emprunt candidat, puis champ volumique et buffer publié vérifiés sur Metal à un/huit porteurs. Canaux GPU complets, rétention RF-12, surface rendue, corps et `SimBackendV2` restent ouverts ; ni RF-23/31 ni G-SOLVER/G-RENDER acquis.
- **13 octobre, canaux GPU à slots fixes RF-23/31 :** [paquet physique intercalé et métadonnées distinctes](baseline/rf23-gpu-particle-channels-2026-10-13.md) sous les mêmes leases, contrôlés sur Metal à 1/8 porteurs sans changer les résultats physiques. Colorant/couleur encore statiques, sans advection RF-26 ; `SurfaceField`, croissance, corps et backend v2 complet ouverts.
- **13 octobre, bilan matériel publié RF-23/31 :** [répartition à la demande sur la révision GPU acceptée](baseline/rf23-published-material-balance-2026-10-13.md) de masse et `ΣV₀J` entre bac/extérieur/monde, avec classification par centre séparée et refus pendant la fence. Le trajet à huit particules conserve sa masse mais perd environ 3,19 % de volume matériel : corriger pression/frontières avant RF-20/23/31 ou G-SOLVER ; le dépôt reste un proxy, sans surface physique.
- **13 octobre, ablation du plateau RF-20/23 :** le [cas minimal Metal à une particule](baseline/rf23-plateau-volume-ablation-2026-10-13.md) passe de `ΣV₀J/V₀=0,9997–1,0003` sans impact à `0,5567–1,5286` avec le plateau ; éloigner le bac ne change pas l'oscillation. À 25 kPa, l'écart reste `0,7641–1,1928`. Conserver le seuil de dérive du harnais comme reproduction rouge ; projeter pression, transfert APIC et réaction sur une frontière commune, puis vérifier volume et impulsion sur GPU avant RF-23/G-SOLVER.
- **13 octobre, projection volumique RF-20/23 bornée :** le [prototype GPU facultatif à 1/8 particules](baseline/rf23-apic-volume-projection-gpu-2026-10-13.md) joint `D M⁻¹ Dᵀ` APIC, degrés nodaux de paroi et intégration liquide de `J` ; les deux cas Metal traversent rebord et plateau avec un écart maximal de volume matériel `2,53×10⁻⁸`/`2,53×10⁻⁹` en relatif, sous bilan d'impulsion. Le trajet antérieur est strictement inchangé sans le drapeau. Étendre la projection hors système dense, qualifier énergie/travail des parois, topologie et convergence, puis l'intégrer au backend v2 avant RF-23/G-SOLVER ; surface et corps restent ouverts.
- **13 octobre, trajet dense et champ RF-23/31 :** [preuve Metal bornée](baseline/rf23-rf31-dense-route-and-field-2026-10-13.md) : dépôt local déterministe à 64/100 000 porteurs (champ seul à 100 000), trajet complet à 27 porteurs avec volume matériel conservé et masque de normales actives. Le trajet 64 refusait une particule hors du monde fermé au pas 520 ; la [suite](baseline/rf23-closed-world-contact-gpu-2026-10-13.md) ajoute les six contacts et mène 8/27/64 porteurs du rebord au plateau sous bilan de masse, impulsion et énergie nodale. L’isosurface physique, le coût, les corps, le backend v2 et les portes restent ouverts.
- **13 octobre, énergie nodale RF-20/23 :** [mesure Metal et contrôle indépendant](baseline/rf23-apic-volume-projection-gpu-2026-10-13.md#énergie-nodale-des-passes-paroi-et-projection) à chaque pas sur 1/8 porteurs : aucune injection à la paroi statique, retrait cumulé de projection `0,03334/0,18531 J`, identité variationnelle à `1,96×10⁻⁷ J` près au pire. Le bilan complet incluant gravité, G2P, pression matérielle et corps reste à établir avant RF-20/G-SOLVER.
- **12 octobre, même soumission simulation/champ :** le [candidat RF-23 alimente directement le champ volumique RF-31](baseline/rf23-rf31-shared-candidate-volume-2026-10-12.md) avant l'émission du ticket, sans copie CPU intermédiaire ; parité f32 du pas physique conservée sur les scènes Metal à une et huit particules. Ce champ n'est pas encore le rendu de surface ni le backend v2 ; intégration au frame graph, leases et qualifications restent ouvertes.
- **12 octobre, défaut mesuré du volume courant :** [trajets Metal instrumentés RF-20/23/31](baseline/rf23-volume-transient-audit-2026-10-12.md) : `ΣV₀J` diverge du volume initial malgré la masse conservée, y compris avant le premier effet du plateau extérieur. Prototyper séparément loi de pression, transfert et frontière ; ne pas cacher cette dérive par un calibrage de l'isosurface. RF-23/G-SOLVER restent ouverts.
- **12 octobre, frontière isolée avant impact :** [ablation f64 puis Metal sur 400 sous-pas](baseline/rf23-volume-boundary-control-2026-10-12.md) : sans paroi proche, le volume du candidat GPU à huit particules reste à `99,996 %` de son état initial ; avec la frontière du bac, `91,457 %`. Les résultats f64 relient cette différence à la projection nodale/frontière, sans isoler encore le transfert inter-canaux de la pression. Prototype 3D borné et revue avant intégration ; rebord, plateau, coût et backend restent à qualifier.
- **12 octobre, premier prototype 3D pression/paroi :** [opérateur f64 massique et CG en deux canaux](baseline/rf23-nodal-pressure3d-prototype-2026-10-12.md) corrige fortement `ΣV₀J` sur le trajet à huit particules, avec bilans masse/impulsion et énergie de projection contrôlés à deux pas. Le flux/pression inter-canaux au rebord, le masque RF-31, l'impact du plateau, la convergence en résolution et le portage GPU restent ouverts ; ce résultat n'est pas le backend RF-23 ni une décision G-SOLVER.
- **12 octobre, plateau dans le prototype f64 :** [trajet rebord → plateau à deux pas et deux grilles](baseline/rf23-plateau-pressure3d-2026-10-12.md) ; la projection réduit la dérive de `ΣV₀J` à grille fixe et comptabilise la réaction statique, mais le cas huit particules atteint encore `+6,30 %` à `dx=0,1 m`, le masque exclut jusqu'à `32,3 %` de la masse cellulaire et la grille fine ne converge pas. Le saut de volume au changement instantané de canal reste ≤`0,0400 %` sur le trajet témoin : pression/flux inter-canaux, géométrie résolue, fluide dense et portage GPU ouverts avant RF-23/G-SOLVER.
- **12 octobre, déformation APIC cohérente en f64 :** le [prototype borné à 27 particules](baseline/rf23-apic-volume-integrator-2026-10-12.md) relie le gradient contraint à G2P et intègre `F` par exponentielle ; sur cinq trajets rebord → plateau, `ΣV₀J/V₀` reste à `1` à l'arrondi f64 près. La divergence des trajectoires entre deux grilles, la pression inter-canaux, l'énergie physique, le fluide dense et le GPU f32 restent à qualifier avant RF-20/23/G-SOLVER ; aucune intégration produit n'est déclarée.
- **12 octobre, trajectoire et frontière du bac :** l'[ablation sur trois grilles](baseline/rf23-tank-boundary-trajectory-2026-10-12.md) mesure `11,2 cm` RMS d'écart à `0,6 s` avec bac, contre moins de `2×10⁻¹⁵ m` sans bac avant impact du plateau. La demi-bande nodale réduit d'abord l'écart, puis ne converge pas à l'impact sur la troisième grille ; prototyper une condition de paroi située à la face réelle et cohérente avec transfert/pression/G2P avant portage GPU. Volume seul insuffisant pour RF-20/23/G-SOLVER.
- **12 octobre, face réelle du bac (prototype RF-20/23) :** [ablation et contrainte f64](baseline/rf23-geometric-tank-face-2026-10-12.md) : une face décalée entre nœuds garde le flux normal ≤`8,89×10⁻¹⁶ m/s`, l'impulsion par pas ≤`8,84×10⁻¹⁶ kg·m/s` de résidu et `ΣV₀J/V₀≈1`. À `0,9 s`, l'écart RMS entre `dx=0,1/0,075 m` baisse de `40,64` à `11,51 cm`, mais remonte à `18,35 cm` entre `0,075/0,06 m` ; aucune convergence ni portage GPU. Échantillonnage adapté à la grille, pression/flux au rebord, énergie et surface commune restent requis avant RF-20/23/31 et G-SOLVER.
- **12 octobre, raffinement conjoint RF-20/23 :** [trois grilles × 8/27/64 particules à masse et volume fixes](baseline/rf23-refined-cloud-boundary-2026-10-12.md) : sans bac, la distribution garde son écart d'échantillonnage initial jusqu'à `0,6 s` ; avec bac, l'écart croît avant le plateau (`16,07→20,20 mm` entre paires successives). Le CG du gradient APIC nécessite jusqu'à 465 itérations et une garde absolue contre un mode nul à `10⁻¹⁴ s⁻¹` ; parcours clairsemé à résultat bit exact. Coupler pression/flux au rebord et refaire volume/surface/trajectoires avant RF-20/23/31 et G-SOLVER ; aucun portage GPU de ce prototype.
- **12 octobre, raccord de canaux RF-20/23 revu :** [prototype f64 et revue Astra](baseline/rf23-rim-channel-pressure-2026-10-12.md) : continuité normale locale et impulsion interne fermée, mais aucun rapprochement spatial après impact. Une mesure **après** la projection APIC retrouve jusqu'à `9,97/68,90/257,47 s⁻¹` de divergence cellulaire sur 8/27/64 particules raccordées, alors que la pression seule annonçait `<10⁻⁶ s⁻¹`. Interface artificielle loin du bac : translation/cisaillement invariants, mais le mode compressif diffère encore du canal unique. Raccord non retenu ; projection conjointe cellule–particule et transport à flux communs sont prérequis avant GPU/backend, surface et décision G-SOLVER.
- **12 octobre, intersection des contraintes RF-20/23 :** [alternance f64 et revue Astra](baseline/rf23-alternating-constraints-2026-10-12.md) : les deux divergences atteignent `10⁻⁶ s⁻¹` en 58 cycles avec raccord, 60 en canal unique ; les canaux séparés passent en un cycle tout en gardant deux vitesses non communicantes. Après convergence, le raccord diffère encore de `0,01198 m/s` du canal unique au G2P. La revue préconise un oracle conjoint massique révélateur de rang, avec idempotence/identité énergétique et masses actives cohérentes ; la représentation et le flux de traversée restent à corriger **en plus**. Ne pas porter cette alternance coûteuse sur GPU.
- **12 octobre, oracle conjoint RF-20/23 :** [projection massique unique f64](baseline/rf23-joint-constraint-projection-2026-10-12.md) à QR pivotée et rang publié : contraintes cellule/APIC/rebord ≤`7,05×10⁻¹⁶ s⁻¹` ou `1,06×10⁻¹⁷ m/s` sur l'interface artificielle, énergie orthogonale et impulsion fermées sur ce cas. Une revue Astra a exposé une fausse dépendance à masses très contrastées ; une garde sur les résidus physiques abaisse le seuil de rang ou rejette la solution. Mais le raccord garde `0,011976 m/s` d'écart G2P au canal unique. Le solveur conjoint corrige l'ordre des contraintes, **pas** la représentation du flux ; paroi/extérieur, traversées dynamiques, surface/volume, coût et GPU encore ouverts avant RF-23/G-SOLVER.
- **12 octobre, transfert commun hors paroi RF-23 :** [prototype f64 et revue Astra](baseline/rf23-common-free-space-2026-10-12.md) : réunir les masses et impulsions P2G avant pression/G2P reproduit le canal unique sur huit particules et trois modes à `≤6,36×10⁻¹⁷ m/s` au G2P, là où le raccord post-transfert gardait `0,011976 m/s`. Admission conservatrice par support cubique `L∞>1,5dx`, refus près des faces ; deux défauts de revue (coin diagonal et débordement intermédiaire) reproduits puis corrigés. Transition locale commune/séparée, évolution au rebord, réactions, convergence et GPU restent préalables à RF-23/G-SOLVER.
- **12 octobre, rebord proche RF-23 :** [alias mixte, provenance et collision balayée f64](baseline/rf23-hybrid-rim-transfer-2026-10-12.md) : 9 nœuds communs/18 séparés, masses/impulsions et PIC à masses inégales fermés sur un état à huit particules. L'écart G2P maximal au canal unique reste `0,147059 m/s` près de la lèvre ; la revue Astra a trouvé un mélange intérieur/sus-rebord déjà présent dans le canal 0, désormais refusé par l'admission. Un pas opt-in détecte et arrête la traversée de face que le test aux seules extrémités manquait, avec réaction `0,384 kg·m/s`. Construire trois régions avant P2G, la pression sur les colonnes aliasées et un trajet multipas avant RF-23/G-SOLVER ; aucun portage GPU.
- **12 octobre, trois régions avant P2G RF-23 :** [oracle f64 et revue Astra](baseline/rf23-three-region-transfer-2026-10-12.md) : la fuite intérieur/sus-rebord passe de `0,359449` à `0 m/s` avec masse et impulsion fermées ; le coin extérieur non convexe fuit encore dans les anciens canaux (`0,248875 m/s`) et est désormais **refusé** si deux contributeurs au même slot sont séparés par une face. À l'inverse, une liaison libre verticale près de la lèvre ne transmet plus (`0` contre `0,480769 m/s` si la paroi latérale s'éloigne) : les trois régions fixes ne sont **pas** une topologie physique complète. Étape suivante : composantes visibles locales, pression et réaction sur les mêmes DOF, adjointeté, APIC complet et trajet multipas avant GPU, RF-23/G-SOLVER.
- **12 octobre, fragments du support RF-23 :** [prototype f64 et revue Astra](baseline/rf23-geometric-fragment-topology-2026-10-12.md) : sous-cellules du cube nodal connectées par faces libres positives, patchs solides à flux nul et divergence/pression transposées par les mêmes aires. Le graphe de particules a été écarté (un traceur infinitésimal fusionnait les vitesses) ; la fusion par composante géométrique reste écartée car une fente de `1 µm` provoque `+0,216019 m/s` au PIC avant pression. Le mode **fragment** conserve ces vitesses distinctes, avec bilans fermés ; l'alias des supports libres retrouve le canal unique, mais traverser le rebord à `±1 µm` saute encore de `0` à `0,495035 m/s` au PIC. Le flux correctif de face pour pression fixée varie avec l'aire (`0→1,667×10⁻¹¹→1,667×10⁻¹⁰ m³/s` de `0` à `1` puis `10 µm`). Prochaine preuve : poids continus, reconstruction `T` des slots vers faces, `Dface·T` et transposée avec masses P2G, puis projection complète et réaction ; occupation eau/air, APIC, trajet multipas et GPU restent ouverts avant RF-23/G-SOLVER.
- **12 octobre, poids continus RF-23 :** [recouvrement convexe f64 et revue Astra](baseline/rf23-convex-cover-transfer-2026-10-12.md) : le fondu séquentiel par faces est écarté (saut `0,197714 m/s` près du coin, mélange via lèvre et cuve mince refusée). Sept régions convexes libres et un canal commun progressif donnent des poids P2G/PIC continus sur l'espace libre, sans contributeurs partageant un slot à travers le solide ; le témoin latéral proche de la lèvre donne `0,330104→0,330205 m/s` à `±1 µm`, le mur fermé reste à zéro et l'eau loin des parois retrouve le canal unique. Un gradient O(1/ε) subsiste quand une particule de masse fixe approche le coin, et le détour inférieur attend la pression. Cellules physiques disjointes, occupation, face-DOF/pression et transposée, volume particulaire, APIC, multipas et GPU restent nécessaires avant RF-23/G-SOLVER.
- **12 octobre, pression sur cellules disjointes RF-23 :** [oracle f64 et revue Astra](baseline/rf23-disjoint-world-pressure-2026-10-12.md) : 27 cellules couvrent une fois le monde de `8 m³`, paroi étanche sous le rebord et trajet ouvert au-dessus. Occupation eau/air fixe, projection `D M⁻¹Dᵀ` avec masses de faces humides et pression d'air nulle à l'interface : résidu `7,77×10⁻¹⁶ m³/s`, énergie de face non croissante ; l'essai eau–air retrouve `−12 600 Pa` à la face et reste indépendant de la taille de la cellule sèche. Trois défauts de revue (inertie d'air, test SI vacu, énergie des faces sèches) corrigés. Les bords du monde restent fermés implicitement ; relier maintenant les slots P2G aux vitesses/masses de faces, advecter l'occupation et vérifier volume/impulsion/surface et multipas avant GPU ou RF-23/G-SOLVER.
- **12 octobre, raccord P2G–faces RF-23 :** [prototype f64 et revue Astra](baseline/rf23-visible-face-coupling-2026-10-12.md) : la trace `T` relie les slots P2G vérifiés aux faces disjointes, avec `D·T` et transposée. Projeter seulement les slots laisse `0,005512 m³/s` de divergence après PIC→P2G ; contraindre `D·T·P` dans la métrique particulaire la ramène à `2,73×10⁻¹⁸ m³/s` à pose fixe. La revue a corrigé un faux rang zéro si la trace fournie était altérée. Les masses de face et premiers moments divergent encore du modèle géométrique ; occupation, APIC, changement de rang, volume transporté, réactions, multipas et GPU restent ouverts avant RF-23/G-SOLVER.
- **12 octobre, affines APIC au même raccord :** [prototype f64, harnais et revue Astra](baseline/rf23-visible-face-apic-2026-10-12.md) : projection `D·T·P_APIC` sur vitesses et coefficients affines dans l'énergie exacte des stencils ; après nouveau P2G, flux maximal `0,012372→2,05×10⁻¹⁸ m³/s` pour quatre cellules humides. Un faux succès par topologie vidée de faces est refusé après reconstruction du cube local ; énergie indépendante, impulsion nodale, masque eau–air et deuxième orientation contrôlés. Occupation/volume advectés, premier moment de `T`, `tr(Cₚ)`, réactions, continuité lors des changements de rang, multipas et Metal restent ouverts avant RF-23/G-SOLVER.
- **12 octobre, volume matériel RF-23/31 :** [dépôt CPU borné et revue Astra](baseline/rf23-rf31-material-volume-grid-2026-10-12.md) : `ΣV₀J`/masse conservés sur la grille complète, catégories bac/extérieur/monde et sur-remplissage explicites. À `r=h`, la formule GPU brute échantillonne `1,56668×` à un centre de voxel contre `0,195835×` à un sommet ; le dépôt conservatif est donc une référence distincte, pas l'occupation du solveur. Il faut aligner le champ GPU, transporter le volume à travers des parois communes, définir l'eau/air et mesurer surface/pression/multipas avant RF-23/31/G-SOLVER.
- **12 octobre, transport de volume RF-23 :** [oracle f64 conservatif et revue Astra](baseline/rf23-world-volume-transport-2026-10-12.md) : sept tests sur le même monde disjoint, flux d'eau et de masse du bac vers l'extérieur, gardes CFL sommé/sur-remplissage et refus des faces solides. Les fractions partielles ne localisent pas l'interface ; la projection actuelle garde son masque binaire fixe. Initialisation compatible avec les parois, reconstruction d'interface, flux commun pression/transport/APIC, réaction, multipas et GPU restent ouverts avant RF-23/31/G-SOLVER.
- **12 octobre, interface géométrique RF-23 :** [prototype PLIC f64 borné](baseline/rf23-plic-interface-2026-10-12.md) : normale analytique fournie, plan reproduisant le volume, flux de prisme au rebord et distance axiale à l'interface. À même demi-volume, le flux du balayage au rebord vaut `0` ou `0,0309 m³` selon la position de l'eau, contre `0,01545 m³` avec la fraction homogène. Les sorties multi-axes, le mauvais conditionnement et les traces sous la résolution du prototype sont refusés ; normales depuis particules, aire humide et pression commune, APIC, multipas, RF-31/GPU restent ouverts avant RF-23/G-SOLVER/G-RENDER.
- **12 octobre, normales depuis les fractions RF-23 :** [prolongement du prototype et revue Astra](baseline/rf23-plic-interface-2026-10-12.md#normales-tirées-des-fractions-transportées) : le volume des cellules disjointes donne une pente à travers les seules faces ouvertes ; une paroi masque les directions qu'elle cache. Un contre-exemple oblique au rebord transfère `0,01245 m³` avec la vraie normale contre zéro avec la première estimation : ce stencil sous-déterminé est désormais refusé. Une cellule extérieure observable retrouve une direction oblique à cosinus >`0,9` ; le bruit transversal à `f=0,1` a été borné à l'arrondi. Dépôt particulaire compatible paroi, aire humide/pression commune, surface après pas, multi-axes, multipas et GPU restent nécessaires avant RF-23/31/G-SOLVER/G-RENDER.
- **12 octobre, volume particulaire et parois RF-23 :** [dépôt f64 borné et revue Astra](baseline/rf23-wall-aware-material-remap-2026-10-12.md) de `V₀J` et masse sur cellules disjointes, avec visibilité par segment face aux cinq parois, ouverture supérieure et conservation par poids communs. La quadrature à 16 échantillons/axe s'écarte de `0,000656` du noyau libre et de `0,006233` d'une référence analytique près d'une paroi ; à quatre échantillons, elle manque largement le noyau. L'oracle refuse support sorti du monde, segment non fini et contribution sous-normale ; il n'est ni occupation physique, ni pression, ni surface. Continuité, premier moment, état advecté, faces humides, multipas et GPU restent ouverts avant RF-23/31/G-SOLVER/G-RENDER.
- **12 octobre, traces humides RF-23/31 :** [géométrie produit et oracle du bac](baseline/rf23-plic-wet-faces-2026-10-12.md) découpent chaque face ouverte en eau–eau, eau–air, air–eau et air–air à partir des plans PLIC initiaux ; deux demi-faces humides disjointes ne créent aucun passage eau–eau. Au rebord, une aire initiale sèche laisse pourtant passer `0,0515 m³` pendant un balayage fini. Le branchement direct de ces aires dans la divergence existante manquerait la facette libre intérieure et figerait une translation ; interface continue après pas, pression/flux sur DOF communs, contact solide, APIC, multipas et GPU restent ouverts avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, facette libre RF-23/31 :** [géométrie PLIC et oracle sur le bac](baseline/rf23-plic-free-facet-2026-10-13.md) ferment le vecteur aire des six faces mouillées avec la facette intérieure du même plan. La couche `2×1×3 m` expose `6 m²` de facette et ferme le flux sous translation uniforme ; neuf cellules sous `y=1,6 m` exposent `4 m²` de facettes intérieures dans le monde du bac. La cinématique de cette facette, les vitesses/pressions sur DOF communs, l'interface après transport, les réactions, APIC, multipas et GPU restent ouverts avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, moment de la facette RF-23/31 :** le [centre géométrique et son oracle](baseline/rf23-plic-free-facet-centroid-2026-10-13.md) relient la facette intérieure du même plan PLIC au flux d'une vitesse affine. Le pentagone `x+y+2z=1,5` donne `(19/42,19/42,25/84) m` et `25/96 m³/s` pour `u=(0,0,z)` ; deux sous-débordements de barycentre sont corrigés. Les moments des faces ouvertes, la cinématique après transport et l'opérateur pression/masse adjoint restent à intégrer avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, flux affine de cellule RF-23/31 :** les [centres des six faces mouillées et de la facette libre](baseline/rf23-plic-affine-boundary-flux-2026-10-13.md) donnent le flux sortant du même polyèdre PLIC. Une couche partielle donne `7,5 m³/s = 3 m³ × 2,5 s⁻¹` ; trois coupes obliques rejoignent leur volume indépendant fois la divergence affine. L'assemblage des faces entre cellules, la cinématique de la facette après transport et la pression/masse adjointe restent à réaliser avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, géométrie des faces communes RF-23/31 :** les [quatre catégories eau/air](baseline/rf23-plic-shared-face-moments-2026-10-13.md) portent aire et centre dans le même repère tangentiel, avec bilan des premiers moments normalisé ; le nouveau chemin refuse les bandes qui disparaissent ou subissent une erreur relative de traversée excessive. Sept nouveaux cas ciblés passent avec typage et lint ; L0 est consigné au [journal W1](journal/W1.md). Avant pression, assembler un unique flux eau–eau par face et reconstruire les interfaces unilatérales après transport.
- **13 octobre, flux des faces communes RF-23/31 :** l'[opérateur affine borné](baseline/rf23-plic-shared-face-flux-2026-10-13.md) emploie une seule vitesse normale pour les quatre portions, comptabilise le flux eau–eau une fois avec signes opposés et garde les portions eau–air distinctes. Les oracles couvrent bandes, triangle oblique, inversion, traces disjointes, rebord ouvert et paroi fermée ; une variation affine perdue par arrondi est refusée. Ce flux statique ne remplace pas le balayage fini : reconstruire l'interface après transport, puis coupler pression et masses sur les mêmes DOF avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, pression sur patchs RF-23/31 :** le [premier oracle algébrique à masses explicites](baseline/rf23-plic-patch-pressure-2026-10-13.md) projette une liaison eau–eau unique, les portions unilatérales et la facette libre avec divergence et pression adjointes. Translation inchangée, perturbation corrigée avec énergie décroissante, pression SI et absence de couplage entre traces disjointes sont testées. Les longueurs duales restent hypothétiques : déterminer leur géométrie physique, reconstruire après transport et intégrer APIC/multipas avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, trace cinétique PLIC RF-23/31 :** la [revue et le prototype D·T](baseline/rf23-plic-traced-pressure-2026-10-13.md) écartent la masse/vitesse autonome de la facette : les patchs lisent les mêmes degrés cinétiques, avec masse ρV pour la translation de cellule. Deux cellules obliques au rapport de volumes 122 révèlent un rang 1 ; la projection à rang révélé conserve la translation, corrige la perturbation sans gain d’énergie et refuse un slot commun à des liquides disjoints. La construction depuis P2G/APIC fait l’objet du prototype borné suivant ; transporter l’interface et qualifier le rang en mouvement avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, pont PLIC–P2G/APIC RF-23/31 :** le [prototype f64 à pose fixe et sa revue Astra](baseline/rf23-plic-apic-bridge-2026-10-13.md) composent la trace des patchs humides et de la facette avec les slots du vrai P2G, puis projettent les coefficients particulaires dans leur énergie de stencil APIC. Coupe oblique : flux `V·tr(A)`, correction analytique de la compression et énergie correspondante ; deux cellules liées à volumes 122:1 gardent une seule face commune et un rang 1, deux particules à masses 1:9 exercent la fusion P2G. Fermeture/volume de chaque frontière, provenance, support complet et éloignement des parois sont exigés ; la facette omise est refusée. Quadrature au centroïde et pose fixe seulement : porter l’interface transportée, le contact, le rang en mouvement, le GPU et le backend avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, frontières PLIC issues des cellules RF-23/31 :** l'[assemblage f64 borné et sa revue Astra](baseline/rf23-plic-boundary-assembly-2026-10-13.md) reconstruisent les plans depuis les volumes, partagent une seule aire eau–eau, distinguent les portions unilatérales et vérifient fermeture et neuf moments par cellule après conversion en coordonnées monde. Sous-débordement de face pleine et facette effacée par grand décalage sont refusés. La géométrie alimente le pont APIC à pose fixe ; transport, contact, GPU et backend restent ouverts avant RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, nappe PLIC mobile au rebord RF-23/31 :** le [pas axial f64 et sa revue Astra](baseline/rf23-plic-rim-slab-transport-2026-10-13.md) transporte le volume et la masse du monde disjoint par un balayage géométrique, puis reconstruit les deux facettes depuis les volumes après le pas. Deux pas sortants et un retour ferment l'eau dans/hors du bac ; un flux sous l'ULP ou une facette immobile malgré le volume modifié est refusé. L'extension multi-axes, la pression/APIC sur les mêmes flux, les contacts, GPU et backend restent préalables à RF-23/31/G-SOLVER/G-RENDER.
- **13 octobre, transport PLIC multi-axes libre RF-23 :** la [translation géométrique bornée](baseline/rf23-plic-multiaxis-translation-2026-10-13.md) transfère volume et masse vers les huit voisins, dont le diagonal, sans double compter les coins ; sorties du monde et mouvements non résolus sont refusés. Espace libre et vitesse uniforme seulement : visibilité aux parois/rebord, reconstruction après pas, pression/APIC commune, revue, multipas et GPU restent ouverts.
- **13 octobre, adaptateur de contrat RF-23 :** le [backend v2 à slots fixes](baseline/rf23-backend-v2-contract-2026-10-13.md) relie scène, frames, leases, ticket partagé, stats et reset/restore étagés sur Metal ; 12 canaux survivent à la restauration. La capacité doit égaler le semis, la grille publiée vaut `null`, et la croissance est refusée. RF-23, RF-24 et G-SOLVER restent ouverts.
- **Acceptation :** scénarios RF-20 3D verts aux seuils fixés ; croissance de capacité et reset sans perte ; faute injectée → récupération ; L1 sur scène bac + robinet.

#### RF-24 · Corps rigides et couplage bidirectionnel — XL
- Moteur de corps rigides (sphère, boîte, capsule, composés ; mesh via SDF cuit) : intégration, contacts bac/objets, frottement.
- Les billes ordinaires de l'atelier sont des corps de ce moteur : masse, densité, inertie, collisions et flottaison qualifiées ; une sphère de champ radial est un outil/objet de scène distinct, pas une correction implicite de masse.
- Couplage par la grille : vitesse du solide imposée aux nœuds, **impulsions rendues au corps** par sommation entière par corps ; la poussée d'Archimède, la traînée et les couples **émergent** de la pression (aucune force de flottaison analytique ni double comptage).
- Propriétés : masse/densité, centre de masse, inertie ; canard et ballon issus des assets existants.
- **Sous-lot 1, collisions — M :** remplacer dans le chemin next les échanges de vitesse et corrections de pénétration à poids égaux par une résolution tenant compte des masses/inerties et contraintes de saisie. Le code hérité ignore actuellement les masses dans les chocs entre boules. Preuve : masses égales/différentes, quantité de mouvement et dissipation selon la restitution/frottement déclarés.
- **Sous-lot 2, flottabilité — L :** qualifier le volume immergé et l'équilibre des corps léger/neutre/lourd. L'approximation actuelle combine comptage de particules dans une coque et correction géométrique de vague ; elle n'est pas la cible du couplage. L'oracle d'Archimède valide l'équilibre, sans ajouter une seconde force analytique au moteur cible.
- **12 octobre, comparaison de discrétisation :** le [prototype de flux aux faces](baseline/rf24-face-flux-hydrostatic-2026-10-12.md) ferme le repos neutre pour sa géométrie rasterisée quand une face eau–corps possède une masse fluide et un contact réciproque dans la résolution conjointe. La masse du vrai cercle conserve une erreur dépendante des cellules ; qualifier fractions de volume/face, repos prolongé et déplacement avant toute intégration GPU. Le solveur nodal actuel et ce prototype ne clôturent pas le sous-lot 2.
- **12 octobre, cellules coupées :** la [géométrie et le solveur bornés](baseline/rf24-cut-cell-hydrostatic-2026-10-12.md) retrouvent le volume exact et une traction hydrostatique linéaire intégrée, mais le solveur à pression constante par cellule fait encore dériver le corps neutre ; la demi-masse de contact du raster aggrave le cas courbe. Prototyper une pression qui conserve le premier moment d'interface et un bilan de masse/flux cohérent avant qualification ou GPU.
- **12 octobre, masse des faces :** la [comparaison des volumes duaux](baseline/rf24-dual-mass-hydrostatic-2026-10-12.md) réduit fortement l'erreur du neutre à géométrie inchangée et confirme que la demi-masse de contact raster surcompte l'inertie courbe. Les décalages sous-maille et le premier moment de pression restent en défaut ; aucun de ces essais ne valide un repos prolongé ni le portage backend.
- **12 octobre, premier moment hydrostatique :** le [repro et la comparaison de forces](baseline/rf24-hydrostatic-moment-2026-10-12.md) isolent deux erreurs : traction du corps à pression constante (`+0,003439 N·s` à 1 cm décalé) et incompatibilité masse duale/gradient actuel (`0,02951 N·s` de défaut L1 aux faces). Un premier moment ajouté au seul corps annule presque la dérive du neutre avec masse par ouverture mais rompt la réciprocité du même montant ; variante écartée. Concevoir une unique discrétisation conservative des faces et de l'interface avant tout GPU ou qualification RF-24.
- **12 octobre, candidat variationnel RF-24 :** la [projection eau–bille à aires duales complémentaires](baseline/rf24-variational-hydrostatic-2026-10-12.md) retrouve le repos neutre sur 24 cas, le sens léger/lourd et un bilan d'impulsion fermé. Les pressions libres à l'intérieur du disque ont créé un mode quasi nul non physique ; fixer leur correction au profil hydrostatique le supprime, mais la réponse léger/lourd varie encore fortement avec la phase de grille. Tester un prolongement intérieur dynamique et les flux/multipas avant backend ou G-SOLVER.
- **12 octobre, prolongement intérieur RF-24 :** le [prototype variationnel à pression prolongée](baseline/rf24-variational-ghost-2026-10-12.md) lie chaque correction intérieure à la cellule d'eau la plus proche, avec opérateur et transposée communs. Sur 96 cas, la dispersion sous-maille léger/lourd passe sous `0,64 %` à 1 cm et `0,27 %` à 5 mm, neutre au repos et impulsion fermée ; le repro initial de 38,4 % devient 0,38 %. Règle discrète à éprouver en mouvement, immersion partielle et multipas avant portage ou acceptation RF-24.
- **12 octobre, immersion partielle RF-24 :** le [même opérateur sous surface libre fixe](baseline/rf24-partial-immersion-2026-10-12.md) conserve la masse du corps entier et tire la poussée `Jp` du volume immergé : erreur d'impulsion hydrostatique ≤`1,67×10⁻¹³ N·s` sur 60 cas, équilibre de la bille légère à moitié immergée et chute libre hors eau. Un balayage supplémentaire de 306 cas garde l'impulsion fermée mais relève une petite non-monotonie près de l'immersion complète ; surface mobile, transport/remapping et multipas encore nécessaires avant RF-24/G-SOLVER.
- **12 octobre, corps mobile et remappage RF-24 :** le [test de 24 sous-pas](baseline/rf24-moving-cut-cells-2026-10-12.md) garde la bille neutre au repos et ferme l’impulsion **de chaque projection**, mais le réemploi des vitesses aux faces dont l’aire coupée change crée jusqu’à `0,406 N·s` d’impulsion de remappage non compensée par pas. Concevoir un transport/remappage conservatif de l’eau et de sa quantité de mouvement, puis vérifier le bilan de l’évolution complète et la surface libre mobile avant intégration GPU ou acceptation du sous-lot.
- **12 octobre, localité du remappage RF-24 :** la [mise en correspondance conservatrice](baseline/rf24-remap-locality-2026-10-12.md) ferme le bilan global mais transporte directement une impulsion sur `38–49` mailles en un pas : candidat rejeté. Le routage glouton par arêtes excède l’aire d’une cellule coupée puis échoue sous borne de capacité ; ce n’est pas une preuve d’impossibilité physique. Prototyper flux de volume balayé/ouvertures d’arêtes et transport local de l’impulsion, ou P2G/G2P aux faces avec les **mêmes masses duales** que la projection ; qualifier la continuité et le coût avant GPU.
- **12 octobre, flux géométrique local RF-24 :** le [prototype aux ouvertures de cellules coupées](baseline/rf24-swept-volume-flux-2026-10-12.md) route la variation exacte d’aire duale et transporte l’impulsion par arêtes avant la projection réciproque. Sur 24/48/96 pas, volume/impulsion et repos neutre tiennent ; 16 cas gardent un champ uniforme à l’arrondi. Le CFL des petites cellules et la divergence des deux graphes de composantes restent à résoudre par sous-pas physiques, stabilisation et un transport P2G/G2P compatible, avec surface libre mobile ; aucun backend/G-SOLVER validé.
- **12 octobre, masse commune cellules/faces RF-24 :** le [transfert volumique de référence](baseline/rf24-cut-cell-mac-transfer-2026-10-12.md) inclut les demi-faces aux parois et donne aux deux axes MAC la même masse d’eau issue de chaque cellule. Sur six géométries, masses de faces exactes à `1,87×10⁻¹² kg` et aller/retour d’impulsion à `9,17×10⁻¹³ kg·m/s` ; refus des géométries périmées. Ce ne sont pas encore des particules MPM mobiles : relier P2G/G2P, projection et corps avec une masse unique, puis APIC/FLIP, surface et GPU avant acceptation.
- **12 octobre, pression eau–bille sur masse commune RF-24 :** [référence CPU à géométrie fixe](baseline/rf24-cut-cell-body-projection-2026-10-12.md) : 18 disques × résolution/phase/densité, repos neutre, léger ascendant, lourd descendant, bilan complet eau–corps–gravité–parois ≤`3,11×10⁻¹² N·s` et retour faces→cellules ≤`7,11×10⁻¹⁵ kg·m/s`. Raccorder ensuite le flux balayé au transfert, les particules mobiles, les petites cellules, la surface libre et le GPU ; RF-24 et G-SOLVER ouverts.
- **12 octobre, déplacement eau–bille RF-24 :** [chaîne multipas à géométrie mobile](baseline/rf24-cut-cell-body-moving-2026-10-12.md) : flux balayé des faces MAC puis projection et retour aux cellules, quatre trajectoires ×0,2 s à trois pas. Bilans globaux ≤`7,74×10⁻¹² N·s`, volume local ≤`4,44×10⁻¹⁵ m²`, variation de masse totale ≤`1,14×10⁻¹² kg` ; le défaut numérique à 1/240 s venait d’une source sous seuil sans arête, désormais retirée avec budget explicite `10⁻¹¹ m²` (observé `4,44×10⁻¹⁵ m²`). CFL, petites cellules, quadrature, transport particulaire, surface mobile et GPU restent ouverts ; RF-24/G-SOLVER non acquis.
- **12 octobre, port du flux balayé RF-24 :** [module CPU `src/next/mpm` et parité](baseline/rf24-swept-volume-product-2026-10-12.md) : cinq géométries bit exactes face par face contre la référence, cas sous seuil reproduit, trois campagnes multipas identiques aux bruts pré-port. Validation d’aire et de volume non routable, quatre tests nouveaux ; particules, petites cellules, surface mobile, 3D/GPU et coût encore ouverts avant RF-24/G-SOLVER.
- **12 octobre, pas eau–bille CPU intégré RF-24 :** [géométrie, transport et projection sous `src/next`](baseline/rf24-disk-water-step-product-2026-10-12.md) : état MAC avec masses vérifiées, réaction des parois et bilan complet ; quatre trajectoires × trois pas, 672 enregistrements bit exacts face au harnais indépendant, masse d’eau ≤`1,14×10⁻¹² kg` de variation. Un seul disque immergé/surface fixe ; particules, APIC/FLIP, surface mobile, 3D/GPU et backend v1 restent ouverts avant RF-24/G-SOLVER.
- **Sous-lot 3, échanges eau–corps — XL :** attribuer une contre-impulsion au fluide pour chaque impulsion interne reçue par le solide ; mesurer le bilan avec forces externes et couples. La passe actuelle de vague écrit les vitesses des corps sans contre-impulsion équivalente dans l'eau. Couvrir impact et mouvement immergé continu, au-delà de la seule perturbation d'entrée dans l'eau ; prototype borné revu avant généralisation.
- **Acceptation :** bloc flottant dans la tolérance RF-20 ; canard stable à l'équilibre ; objet lourd coule, léger émerge ; test de conservation d'impulsion ; remplace fonctionnellement les modes « Eau + objets ».

#### RF-25 · Porte **G-SOLVER** — S (campagne L2)
`scripts/gate-solver.mjs` compare PBF actuel et MPM sur : scénarios RF-20, ms/frame et particules, mémoire, déterminisme, stabilité sur 20 min. Rapport : une page + JSON.
**Go** si : métriques de volume et de repos dans les seuils G0 ; ≥ 3× la population de PBF à cadence égale sur l'appareil local ; zéro explosion sur 20 min ; couplage solide validé.
**No-go** → exécuter le **repli S** : conserver PBF, appliquer `RF-S1` (voisinage par grille triée avec sous-groupes optionnels, itérations adaptatives à contrainte de densité, taille de cellule = h, f16 pour les attributs de rendu) et `RF-S2` (corps rigides couplés par SDF dans PBF), et poursuivre rendu/UI inchangés.

### Piste R

#### RF-33 · Service `SurfaceField` branché sur le `SimBackend` — M
- Produit le champ signé à chaque frame (ou tous les K frames si palier faible) à partir des particules du backend ; version/époque ; bornes ; budget mémoire.
- Fournit aussi un champ de vitesse (pour vecteurs de mouvement TAA).
- **Audit, ordre 5 :** la surface et les contacts consomment une source physique cohérente, identifiée par époque/révision ; vérifier le volume et le mouvement contre cette source. Un guide d'onde autonome ne peut remplacer cette preuve. Étendre la publication au domaine extérieur lorsque le lot 6 est intégré.
- **Acceptation :** le même service alimente les deux backends (MPM et PBF actuel) via un adaptateur ; test de version/époque ; L1.

#### RF-34 · Traceur d'eau v1 dans l'application — XL
- Intègre RF-32 : bac en verre, eau, objets, sol, caméra extérieure et **sous l'eau** (mode nage conservant la pose au franchissement : réutiliser les contrats de `navigation3d`).
- Paramètres de matériau (IOR, absorption RGB, rugosité, teinte, F0) via le registre.
- Repli automatique : palier C → SSFR existant.
- **Audit, ordres 5/6 :** vérifier en mouvement le raccord eau/corps/parois à état physique égal ; les crêtes et l'eau hors bac suivent RF-33. Les changements optiques ne doivent pas masquer une divergence guide–particules ou un écrêtage physique ; ajouter les vues de débordement après qualification du prototype de volume libre.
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
- Ajouter/éditer une **sphère de gravité** : attraction ou répulsion, position, portée et intensité réglables ; aperçu de la zone d'effet, annulation et clavier/tactile. L'état est dans SceneDoc4, pas dans la commande transitoire « Agiter ».
- **Acceptation :** latence geste → effet visible mesurée ≤ 2 frames ; chaque outil a aperçu de curseur, annulation, clavier, tactile ; tests de commandes.

#### RF-44 · Persistance, bibliothèque et capture sur v3 — M
- Bibliothèque (12 scènes → limite configurable), enregistrer/mettre à jour/dupliquer, import/export fichier `.water.json`, undo/redo, capture PNG (dont HDR en option) avec les garde-fous existants.
- Sauvegarder et restaurer SceneDoc4 avec domaine extérieur et champs radiaux ; migrer v3 et plus anciens vers v4 sans perdre leur contenu. Export/import et lien de partage RF-49 conservent les paramètres de champ et le monde, avec round-trip et ancien format lisible.
- Corriger F3/F7 de la critique du 12/09 : opérations atomiques ou rollback ; états disabled sans cible.
- **Acceptation :** tests de stockage indisponible/plein ; round-trip ; import d'anciennes scènes.

### Fin de vague W2
Jeu : `?engine=next` ouvre un bac 3D MPM, eau tracée, objets couplés, dock et outils v1. Journal + 6 captures + liste « à essayer » ; revue utilisateur ; **G-SOLVER** tranché.

---

## 5. Contrats d'interface v1 — RF-15 gelé

API liquide produit : `LIQUID_API_VERSION = 6` ([types et bornes](../../src/next/liquid/api.ts), [faux CPU](../../src/next/liquid/fake.ts), [tests v4](../../tests/nextLiquidFake.test.ts), [tests v5](../../tests/nextLiquidApi5.test.ts), [tests v6](../../tests/nextLiquidApi6.test.ts)), publiée par la partie V2-API6 de M23, après M15 / V2-API5 et M0 / V2-API4. Les méthodes v4/v5 sont conservées. Le runtime expose `bodyAt`/`zoom`, conserve la sélection et fournit `pickWorld`/`captureImage` depuis M6 ; les champs, la secousse et la lumière restent refusés `unsupported` jusqu'à M9/M11. Les capacités réelles restent inchangées.

La v5 ajoute `pour(PourRequest): Result<string>`, `stopPour(id): Result<void>`, `paintDye(DyeRequest): Result<void>` et `onEvents(listener): () => void`, avec `LiquidEvent` discriminé `bubble | impact | pour` (signatures de la [roadmap §5.2](../archive/ROADMAP-CODEX-2026-10-16.md#52-api-v5--publiée-par-m15-réalisée-par-m16-m17-m21)). Débit inclusif 0,01–0,5 L/s ; rayon du colorant 0,01–0,1 m, quantité 0–1 ; positions finies en mètres, pigments cyan/magenta/jaune. Le runtime réel refuse les trois mutations `unsupported` jusqu'à M16/M17 ; l'abonnement est silencieux avant M21. Aucun drapeau de versement supplémentaire n'est inventé ; le faux accepte les neuf identifiants de M14, `paintDye` exige `dye`, les événements exigent `audio-events`.

Le faux copie les entrées, attribue des identifiants d'émetteur stables et émet une bulle fictive de 3 mm par 0,1 L versé, aux ticks fixes de 1/120 s. Les transitions `pour` portent le débit demandé au démarrage et zéro à l'arrêt ; elles sont livrées avec les bulles au prochain `advance`/`step`, en un lot trié par tick et sans replay aux abonnés tardifs. Pause et ralenti règlent le volume simulé, pas la cadence d'affichage ; un abonnement renvoie un retrait idempotent, la destruction coupe tous les canaux. Le rembobinage du faux est refusé tant qu'un émetteur est actif. Aucun impact physique ni effet GPU n'est simulé par cette publication.

La v6 ajoute les quatre méthodes de la [roadmap §5.3](../archive/ROADMAP-CODEX-2026-10-16.md#53-api-v6--publiée-par-m23-réalisée-par-m23-m24-m25) : `evaluate(ObjectiveSpec): Result<ObjectiveReading>`, `subscribeObjective(objective, listener): () => void`, `acquireGrid(GridField): Result<GridView>` et `setRotation(radiansPerSecond): Result<void>`. Les objectifs exigent `objectives`, la rotation `rotation` ; le faux fournit ses grilles synthétiques sans nouveau drapeau. Le runtime réel refuse les lectures/mutations `unsupported` et garde l'abonnement silencieux jusqu'à l'implémentation GPU M23 et la rotation M25. **Cette publication CPU n'achève pas M23** : réductions GPU, lectures différées d'une image au plus, textures 3D et critère des scènes construites ±1% restent à prouver après les portes applicables.

Le complément M23 demandé par [D4](../archive/ROADMAP-CODEX-2026-10-16.md#d4--v2-47--mode-lab--m--sol--high) publie aussi `passTimings(): readonly PassTiming[]` (`name: string`, `ms: number`) dans cette API v6 : copie des coûts GPU de la dernière image terminée, dans l'ordre des passes, noms non vides et durées finies positives ou nulles en millisecondes. Les noms répétés sont permis. La liste est vide avant les résultats, sans `timestamp-query` activé sur le device, pendant chargement/erreur ou après destruction ; aucun temps CPU ou mural ne remplace une mesure GPU. Le runtime réel renvoie actuellement toujours `[]`. Le faux fournit uniquement des valeurs synthétiques explicites via `passTimingFixture` et `timestampQuery: true`, copiées à l'entrée et à chaque lecture, sans modifier temps, événements ni leases. La collecte GPU et le graphe Lab restent à réaliser ; [tests de contrat](../../tests/nextLiquidPassTimings.test.ts).

`ObjectiveSpec` est figé sur les quatre `OBJECTIVE_KINDS` du [schéma de contenu](../../src/next/content/schema.ts). Les paramètres utilisent des boîtes 3D finies et non vides en mètres : `regionMetres` et `materialId` (identifiant ou `null` pour toutes les matières) pour volume et hauteur ; `bodyId` et `regionMetres` pour la présence du **centre** du corps, bornes incluses ; `tankBoundsMetres` et `materialId` pour le volume de liquide hors du bac. Les lectures instantanées portent `kind`, `tick`, `simSeconds`, `unit` et `value` : litres pour volume/renversement, mètres pour le maximum spatial de y (`null` si région vide), 0/1 pour présence. Il ne s'agit pas de maxima temporels ; un résultat GPU en cours de lecture sera `busy`, jamais un zéro fabriqué.

`GridView` reprend la lease commune `revision/read/release` : lecture revalidée après attente, retrait idempotent, invalidation à une nouvelle publication ou à la destruction. Métadonnées : champ, tick, boîte SI, dimensions xyz, cellules centrées, x variant le plus vite ; `velocity` et `vorticity` en `rgba32float` avec xyz utiles et w=0, `pressure`/`density` en `r32float` ; unités m/s, s⁻¹, Pa (compression positive), kg/m³. Le payload est discriminé `cpu` (`Float32Array`) ou `gpu` (`GPUTextureView` 3D). Le faux ne crée aucun objet GPU : `objectiveFixture` contient des boîtes uniformes statiques, mesurées par intersections géométriques à ordre fixe ; `gridFixture` contient des canaux synthétiques copiés (zéro par défaut), au plus un million de cellules, avec copie à chaque `read()`. `subscribeObjective` publie une lecture initiale puis à chaque publication, y compris après chargement, et nettoie les abonnements ; le faux mémorise la vitesse signée en rad/s sans simuler la rotation.

Le contenu passe à `CONTENT_SCHEMA_VERSION = 2` : objectifs typés et `comparison: 'at-least' | 'at-most'` obligatoire ; `stars` représente les seuils d'une/deux/trois étoiles, strictement croissants ou décroissants selon ce sens, dans l'unité de la lecture. Les catalogues v1 expériences/liquides/solides existants sont migrés à la lecture, avec export canonique v2 par `migrateContentDocument`, sans changer leurs fichiers ni leurs valeurs sourcées. Aucun catalogue de défis n'est actuellement livré ; les anciens défis v1 provisoires, sans région ni sens explicites, sont refusés avec diagnostic et doivent être complétés. [Tests de migration](../../tests/nextContentV2.test.ts).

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

### 5.6 `SceneDoc4` et backend v2 — extension à qualifier par RF-14/23/44

Le contrat v1 (§5.1–5.5) reste gelé. [`SceneDoc4`](../../src/next/scene-v2/README.md) (`version: 4`, `contractVersion: 2`) introduit des bornes de monde contenant le bac, une ouverture supérieure du bac indépendante de la frontière externe et des références aux colliders SI du plateau extérieur. Le codec préparatoire valide et migre v3 sans inventer un couvercle ; le backend v1 continue de lire `SceneDoc3` et les versions historiques antérieures restent à migrer par RF-14. Un champ radial persistant a un ID stable, un centre, une portée, une direction attraction/répulsion, une accélération maximale et une longueur d'adoucissement en SI ; son accélération est finie, continue, nulle au centre et à la portée, avec extinction continue aux bords du bac s'il y est limité. La force sur chaque masse vaut masse × accélération ; le bilan la classe comme externe. Le ciblage fluide/corps et l'action hors bac sont explicites. Avant branchement GPU, définir une interface backend v2 distincte et les tests de contrat, sans modifier le type `SceneDoc3` ni les commandes/snapshots de `SimBackend` v1. L'effet physique, la sauvegarde UI, les migrations de toute la bibliothèque et les preuves de stabilité restent RF-23/44/20/14.

**Contrat backend v2 préparatoire (12 octobre) :** [`SimBackendV2` et `SimSnapshotV2`](../../src/next/scene-v2/backend.ts) sont distincts de v1. L'admission v3 crée un domaine v4 par défaut ; v4 garde monde et champs, sans projection v3. La garde du checkpoint v2 valide la scène complète et les canaux/états partagés par profil, sans produire de scène rétrogradée. Tests de versions et de perte sémantique ajoutés ; aucun backend GPU n'implémente encore v2, et les bilans hors bac/forces externes restent RF-20/23/44.

**Publication v2, exception explicite au §5.1 :** `SimFrameTransactionV2` prépare la soumission externe de l'encodeur exact. Après fence réussie, un refus de validation **physique** d'un buffer candidat distinct rend la source, sa révision et sa dette sans avancer le tick ; un nouvel essai peut repartir de cette source. Une erreur de queue, de fence, de lecture, de statut GPU ou d'identité fixe reste terminale. La copie de contrôle du candidat est encodée en dernier avant la soumission partagée. Cela ne modifie pas les règles de `SimBackend` v1.

**Lecteur transitoire RF-14 (12 octobre) :** `readSceneDuringMigration` conserve le texte source des v0/v1 en lecture seule sur le moteur historique, admet v3 au backend v1 et garde une v4 complète même lorsque son monde ou ses champs interdisent une projection v3. `projectSceneDoc4ToV3` refuse toute perte sémantique. Trois exemples historiques et les branches v3/v4 sont testés ; conversion SI explicite des anciennes scènes, bibliothèque entière, UI et backend v2 restent ouverts.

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
