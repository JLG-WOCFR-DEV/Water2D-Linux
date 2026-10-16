# Roadmap Codex — file de travail détaillée

Version 1, 16 octobre 2026, écrite par Claude. Source : [bilan du 16 octobre](../bilan-2026-10-16.md), [plan V2](../PLAN-V2.md),
[cadre des agents](CADRE.md). Le cadre **prévaut** sur ce document ; en cas de contradiction, s'arrêter et le signaler.

Ce document remplace, pour Codex, la lecture du plan V2 mission par mission : chaque fiche ci-dessous est complète et fait foi
pour sa mission. Claude la copie telle quelle dans `docs/refonte-2026-10/missions/V2-xx.md` au lancement et y ajoute
éventuellement des précisions ; la copie dans `missions/` prévaut alors sur celle-ci.

---

## 0. Mode d'emploi

### 0.1 Avant toute mission

1. Lire `AGENTS.md`, [CADRE.md](CADRE.md), le §0 et le §1 de ce document, puis **uniquement** la fiche de la mission.
2. Créer le worktree depuis `refonte/v2` à jour :
   `git worktree add /Volumes/Dev/Code/Water2D-wt/<id> -b codex/<id>-<mot> refonte/v2` (par exemple `v2-14d`, `codex/v2-14d-polish`).
3. Ne lire que les fichiers de la ligne « Lit », plus ceux importés directement par eux. Toute autre lecture est déclarée dans le
   rapport.

### 0.2 Pendant la mission

- Écrire **seulement** les fichiers de la ligne « Écrit ». Un besoin hors liste : s'arrêter et le signaler, ne pas l'improviser.
- Vitest n'a pas de DOM : toute logique testable va dans des **fonctions pures exportées** (modèle), le composant Preact ne
  fait que câbler. Chaque comportement nouveau a au moins un test.
- Textes visibles : FR **et** EN, vouvoiement, dans `src/next/ui/copy/index.ts`. Règles du test `tests/nextUiCopy.test.ts` :
  60 caractères au plus (160 pour les clés finissant par `Hint`, `Body` ou `Explanation`), pas d'espace en bord, aucun des mots
  `MPM APIC SSFR WebGPU shader pipeline particule particle GPU` (sauf clés `gpuUnavailable…`). Un nouvel export de textes oblige à
  mettre à jour la liste attendue de ce test : la fiche le dit quand c'est permis ; sinon, ajouter les clés à un export existant.
- Cibles tactiles ≥ 44 px, focus visible, `aria-live` pour les changements d'état, mouvement réduit respecté
  (`prefers-reduced-motion`), aucun texte en dur dans les composants.
- Physique : **aucune** force, vitesse ou pas de simulation calculé côté interface ; tout passe par l'API du runtime. Le temps
  mural (`performance.now()`, `Date.now()`, horodatages d'événements) ne sert qu'à l'interface (animations, anti-rebond), jamais
  à la simulation.
- Taille indicative : ≤ 800 lignes hors tests et données. Au-delà, s'arrêter et proposer un découpage.
- Aucune dépendance npm, aucune modification de `package.json`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`.

### 0.3 Avant le rapport

Toutes les commandes passent par Portly, dans le worktree :

```text
portly temp 'npx vitest run --maxWorkers=1 tests/<fichiers de la fiche>' --path <worktree> --timeout 30m   → portly wait <id>
portly temp 'npm run verify' --path <worktree> --timeout 30m                                            → portly wait <id>
portly temp 'node scripts/check-ownership.mjs --agent codex --mission <ID> --base refonte/v2 <--allow de la fiche>' --path <worktree> --timeout 5m
```

Une mission qui lance un navigateur avec WebGPU (scripts de capture) prend le verrou : `node scripts/gpu-lock.mjs acquire <ID>`
avant, `release <ID>` après, même en cas d'échec. Verrou occupé : attendre, ne jamais le voler sauf expiration (`--steal-expired`).

### 0.4 Rapport

Section `## <ID> — <titre> (Codex, <modèle>)` ajoutée **à la fin** du journal de la tranche indiquée par la fiche, au format du
cadre §8, dix lignes au plus. Commits `<ID>: <résumé>` avec `Co-Authored-By: Codex <noreply@openai.com>`. Pas de push, pas de
fusion. Le dernier message reprend le rapport.

Après deux échecs sur un même critère sans information nouvelle : arrêt, diagnostic (symptôme, hypothèses éliminées, sortie
exacte). Jamais de test assoupli, supprimé, `.skip` ou `.only`.

---

## 1. Vue d'ensemble

### 1.1 Les quatre vagues

| Vague | Condition de démarrage | Contenu |
| --- | --- | --- |
| **A** | **Maintenant** : n'utilise que l'API v3 et le faux existants | Finitions et accessibilité de l'atelier, temps, gravité libre, tactile, comparaison, partage par lien, scènes T2 simples, guide, vignettes |
| **B** | Claude a publié l'**API v4** et son faux (§4.1) | Attracteurs, secouer, lumière, capture d'image, scènes T2 restantes |
| **C** | Claude a publié l'**API v5** (matières, événements) et `liquids.json` | Verser et matière, rendu des particules diffuses, audio, contenu T3 |
| **D** | Claude a publié l'**API v6** (objectifs, grille Lab) | Défis, clip vidéo, mobile complet, mode Lab, PWA, guide final, audit |

Codex vérifie la condition avant de commencer : `LIQUID_API_VERSION` dans `src/next/liquid/api.ts` doit valoir au moins la version
indiquée, et le faux (`src/next/liquid/fake.ts`) doit implémenter les méthodes citées. Sinon : ne pas commencer, le signaler.

### 1.2 File ordonnée

« Fichier partagé » signale les missions qui modifient `src/next/ui/LiquidWorkshop.ts` : **une seule à la fois** est en cours
pour éviter les conflits ; les autres missions de la même vague peuvent tourner en parallèle.

| Ordre | Mission | Taille | Modèle | Fichier partagé | Dépend de | État |
| ---: | --- | --- | --- | --- | --- | --- |
| A1 | V2-14d · Finitions de l'atelier et accès clavier aux objets | S | Sol / high | oui | — | Prête |
| A2 | V2-18 · Comparaison côte à côte | S | Sol / high | non | — | Prête |
| A3 | V2-49a · Guide utilisateur T1 | S | Sol / high | non | — | Prête |
| A4 | V2-29a · Scènes T2 réalisables | S | Sol / high | non | — | Prête |
| A5 | V2-27 · Barre de temps | M | Sol / high | oui | A1 | Prête après A1 |
| A6 | V2-25a · Gravité libre | M | Sol / high | oui | A5 | Prête après A5 |
| A7 | V2-46a · Gestes tactiles | M | Sol / high | oui | A6 | Prête après A6 |
| A8 | V2-17b · Vignettes des expériences | M | Sol / high | non | A4 | Prête après A4 |
| A9 | V2-45a · Lien de partage | S | Sol / high | oui | A7 | Prête après A7 |
| B1 | V2-25b · Attracteurs et répulseurs | M | Sol / high | oui | API v4 | Bloquée |
| B2 | V2-28 · Secouer | S | Sol / high | oui | API v4 | Bloquée |
| B3 | V2-26 · Lumière | M | Sol / high | oui | API v4 | Bloquée |
| B4 | V2-45b · Capture d'image | S | Sol / high | oui | API v4 | Bloquée |
| B5 | V2-29b · Scènes et contenu T2 restants | S | Sol / high | non | API v4 | Bloquée |
| C1 | V2-37 · Verser et matière | M | Sol / high | oui | API v5 | Bloquée |
| C2 | V2-39 · Audio procédural | M | Sol / high | non | API v5 | Bloquée |
| C3 | V2-38 · Rendu des particules diffuses | L | **Astra / xhigh** | non | API v5 + spécification Claude | Bloquée |
| C4 | V2-3B · Contenu T3 | S | Sol / high | non | API v5, `liquids.json` | Bloquée |
| D1 | V2-44 · Défis | M | Sol / high | oui | API v6 | Bloquée |
| D2 | V2-49b · Dix défis et guide final | M | Sol / high | non | D1 | Bloquée |
| D3 | V2-45c · Clip vidéo | L | **Astra / xhigh** | oui | B4 | Bloquée |
| D4 | V2-47 · Mode Lab | M | Sol / high | oui | API v6 | Bloquée |
| D5 | V2-46b · Mobile complet | M | Sol / high | oui | A7 | Bloquée (fin de T4) |
| D6 | V2-48 · PWA | S | Sol / high | non | — | Bloquée (après la porte T3) |
| D7 | V2-52 · Audit final accessibilité, langues, performance | M | Sol / high | non | tout le reste | Bloquée |

### 1.3 Pièges connus du dépôt

- Les jobs Portly peuvent échouer en `getcwd` si le worktree est sur un volume démonté : relancer avec `--path` absolu.
- `tests/nextUiCopy.test.ts` attend une liste fermée d'exports de textes (§0.2).
- Le journal de tranche est écrit par plusieurs agents : n'ajouter qu'à la fin, ne jamais reformater les sections des autres.
- La vue WebGPU ne se relit pas par `drawImage` vers un canevas 2D (image uniforme) : pour une capture, utiliser la capture
  d'écran de Playwright limitée au rectangle du canevas (voir `scripts/measure-startup.mjs`), ou l'API `captureImage` en vague B.
- Un onglet masqué ralentit `requestAnimationFrame` : les scripts de capture tournent en `--headed` et vérifient
  `document.visibilityState === 'visible'`.
- Le serveur de développement Portly `Water2D/dev` (port 4186) est partagé : ne jamais l'arrêter. Un aperçu propre à la mission se
  lance par `portly temp 'npx vite --port <libre>' …` et s'arrête à la fin.
- Hors liste « Écrit », `src/next/ui/WaterWorkshop.ts` et `GravityControls.ts` servent l'ancien aperçu : ne pas les modifier.

---

## 2. API disponibles aujourd'hui (v3)

Tout ce que la vague A peut consommer. Les signatures font foi dans les fichiers cités.

| API | Fichier | Rôle |
| --- | --- | --- |
| `LiquidRuntimeHandle` v3 | `src/next/liquid/api.ts` (interface `LiquidRuntimeHandle`) | `status`, `subscribe`, `onProgress`, `pointer(event, 'stir' \| 'grab' \| 'orbit')`, `addBody`, `setBody`, `removeBody`, `liftBody`, `makeWave(0..1)`, `setGravity(Vec3)`, `time`, `setTime({ paused, rate })`, `step`, `rewind(seconds)`, `dispose` |
| Bornes | `LIQUID_LIMITS` (même fichier) | densité 50–20 000 kg/m³, taille 0,005–0,25 m, 8 corps, rembobinage 10 s |
| Prédiction | `floatPrediction(ρcorps, ρliquide)` | « flotte / neutre / coule » à ±5 % |
| Runtime GPU | `src/next/liquid/runtime.ts`, classe `LiquidRuntime` | en plus de l'interface : `start()`, `resize(w, h, dpr)`, `zoom(facteur)`, `bodyAt([x, y]) → id \| null`, `camera` |
| Faux | `src/next/liquid/fake.ts`, `createLiquidRuntimeFake({ capabilities, schedule, failAt })` | CPU, déterministe ; capacités par défaut `bodies`, `waves`, `rewind` ; `advance(displaySeconds)` ; `events` |
| Capacités | `src/next/liquid/capabilities.ts` | `runtimeFor(requires)`, `supports` ; le runtime APIC annonce `bodies`, `waves`, `gravity-vector` |
| Contenu | `src/next/content/schema.ts`, `experiences.json`, `solids.json`, `scenes/index.ts` | `ExperienceDef`, `SolidDef`, `ChallengeDef` (provisoire), `GATE_SCENE_IDS`, `T1_SCENES` |
| Scènes | `src/next/scene-v2/codec.ts` | `validateSceneDoc4`, `serializeSceneDoc4`, `parseSceneDoc4` (registre : `createParamRegistry` de `src/next/params/registry.ts`, voir l'usage dans `content/scenes/index.ts`) |
| Outils | `src/next/contracts/tools.ts` | `ToolPointerEvent` ; `timestampSeconds` n'est jamais un pas de simulation |
| Atelier | `src/next/ui/LiquidWorkshop.ts` | `visibleTools`, `pointerToolFor`, `toPointerEvent`, `shortcutFor`, `nextRate`, `GRAVITY_PRESETS` |
| Accueil | `src/next/play/model.ts`, `PlayHome.ts` | `loadExperiences`, `experienceState`, `experienceRuntime`, `experienceScene`, `routeOf` |
| Primitives UI | `src/next/ui/{primitives,overlays,composites,state}.ts` | `Icon`, `Inspector`, `Dialog` (feuille `sheet`), `Toast`, `say` |

---

## 3. Vague A — prête maintenant

### A1 · V2-14d · Finitions de l'atelier et accès clavier aux objets — S — Codex (Sol / high)

- **Journal :** `docs/refonte-2026-10/journal/T1.md`.
- **Dépend de :** V2-14c (fusionné).
- **Objectif observable :** au clavier seul, on peut ajouter une balle, passer d'une balle à l'autre, ouvrir son inspecteur, la
  retirer et désélectionner ; après « Balle », l'inspecteur ne montre plus « Sélectionnez un objet » ; les boutons d'action de
  l'inspecteur sont alignés et de même style.
- **Écrit :** `src/next/ui/LiquidWorkshop.ts`, `src/next/ui/liquidWorkshop.css`, `src/next/ui/BodyInspector.ts`,
  `src/next/ui/bodyInspector.css`, `src/next/ui/copy/index.ts` (ajouts dans `liquidWorkshopCopy` et `inspectorCopy`),
  `tests/nextLiquidWorkshop.test.ts`, `tests/nextBodyInspector.test.ts`, section `## V2-14d` du journal.
- **Lit :** les fichiers écrits, `src/next/liquid/api.ts`, `src/next/liquid/runtime.ts` (méthodes `bodyAt`, `addBody`,
  `removeBody`), `src/next/content/solids.json`, `src/next/ui/overlays.ts`, `src/next/ui/primitives.ts`, `src/next/ui/state.ts`,
  `tests/nextUiCopy.test.ts`, `DESIGN.md`.
- **Interdit :** `src/next/liquid/**`, `src/next/render/**`, `WaterWorkshop.ts`, nouvel export de textes.
- **Travail :**
  1. **Sélection en attente.** Modèle pur `selectionView(selectedId, bodies, pending)` → `'body' | 'pending' | 'empty'` :
     `'pending'` quand `selectedId` vient d'être créé par l'atelier et n'apparaît pas encore dans `status.bodies`. L'atelier passe
     `pending = true` entre le succès de `addBody` et la première apparition de l'id, avec un plafond d'une seconde d'horloge
     d'interface ; au-delà, retour à `'empty'`. `BodyInspector` affiche en `'pending'` une ligne `inspectorCopy.adding`
     (« Ajout de la balle… » / « Adding the ball… ») au lieu de l'état vide. Ajouter une prop optionnelle `pending?: boolean` à
     `BodyInspector`, sans changer ses autres props.
  2. **Liste des objets.** En tête de l'inspecteur (et dans la feuille mobile), une liste « Objets dans le bac » : un bouton par
     corps, libellé `Balle n · <matière ou densité> · <flotte|coule|entre deux>` (matière retrouvée dans `solids.json` par densité
     exacte, sinon « Personnalisée »), `aria-pressed` sur la sélection. Quand aucun corps n'est sélectionné mais qu'il en existe,
     le panneau ne s'ouvre pas : la liste reste accessible par le raccourci `O` qui ouvre le panneau sur la première balle.
  3. **Raccourcis** (étendre `shortcutFor`, jamais quand le focus est dans un champ) : `B` ajoute une balle si l'outil Balle est
     visible et la limite non atteinte ; `[` et `]` sélectionnent la balle précédente ou suivante (ordre de `status.bodies`,
     bouclage) ; `O` ouvre l'inspecteur ; `Suppr` et `Retour arrière` retirent la balle sélectionnée puis annoncent
     `inspectorCopy.removed` (« Balle retirée » / « Ball removed ») ; `Échap` désélectionne et rend le focus au canevas.
     Modèle pur : `cycleSelection(ids, currentId, direction)` → id ou `null`.
  4. **Aide visible.** Ajouter sous le dock, quand l'outil Saisir ou Balle est visible, une ligne d'aide clavier courte
     (`liquidWorkshopCopy.keyboardHint`) : « B : balle · [ ] : changer · Suppr : retirer ».
  5. **Mise en page des actions.** Dans `bodyInspector.css`, rangée d'actions en grille à deux colonnes égales ; « Remonter à la
     surface » et « Retirer » au même style secondaire, hauteur ≥ 44 px, texte sur deux lignes au plus à 300 px de large ;
     « Retirer » en ton d'alerte discret (couleur de texte d'erreur des jetons, pas de fond rouge).
  6. **Annonces.** `say`/`aria-live` : sélection (« Balle 2 sélectionnée »), retrait, limite atteinte.
- **Acceptation :**

  | Critère | Vérification |
  | --- | --- |
  | `selectionView` : body, pending, empty, expiration du pending | `tests/nextLiquidWorkshop.test.ts` |
  | `cycleSelection` : suivant, précédent, bouclage, liste vide, id inconnu | idem |
  | `shortcutFor` : `B`, `[`, `]`, `O`, `Suppr`, `Retour arrière`, `Échap` ; rien quand le focus est dans un champ | idem |
  | Libellé de la liste d'objets (matière connue, personnalisée, prédiction) | `tests/nextBodyInspector.test.ts` |
  | Textes | `tests/nextUiCopy.test.ts` |
  | L0 | `npm run verify`, code 0 |
  | Propriété | `--allow 'src/next/ui/LiquidWorkshop.ts' --allow 'src/next/ui/liquidWorkshop.css' --allow 'src/next/ui/BodyInspector.ts' --allow 'src/next/ui/bodyInspector.css' --allow 'src/next/ui/copy/index.ts' --allow 'tests/nextLiquidWorkshop.test.ts' --allow 'tests/nextBodyInspector.test.ts' --allow 'docs/refonte-2026-10/journal/T1.md'` → 0 |

- **Preuve :** L0. Pas de GPU. Capture et parcours clavier vérifiés par Claude à la revue.
- **Hors périmètre :** surbrillance de la balle sélectionnée dans l'image (rendu, zone Claude : la signaler comme besoin) ;
  annulation (undo) du retrait.
- **Pièges :** `Retour arrière` ne doit pas agir dans le champ de densité ; `B` ne doit pas déclencher sur `Meta+B` ou `Ctrl+B`.

### A2 · V2-18 · Comparaison côte à côte — S — Codex (Sol / high)

- **Journal :** `journal/T1.md`.
- **Dépend de :** V2-14 (fusionné), V2-02 (verrou).
- **Objectif observable :** une commande produit une page HTML locale qui montre, pour chacune des six scènes de porte T1, la
  capture du nouveau moteur à côté de la capture de référence de l'ancien bassin 3D, avec métadonnées.
- **Écrit :** `scripts/compare-sims.mjs`, `scripts/compareSimsCore.mjs`, `scripts/compareSimsCore.d.mts`,
  `tests/compareSims.test.ts`, section `## V2-18` du journal.
- **Lit :** `scripts/measure-startup.mjs`, `scripts/measureStartupCore.mjs` (lancement Playwright/WebGPU, capture du rectangle du
  canevas), `scripts/gpu-lock.mjs`, `src/next/content/scenes/index.ts` (`GATE_SCENE_IDS`), `src/next/content/experiences.json`.
- **Interdit :** `src/**`, scripts existants (lecture seule), dépendances.
- **Travail :**
  1. Options : `--base http://127.0.0.1:4186`, `--chromium <chemin>`, `--settle-seconds 5`, `--legacy-route '/?mode=3d'`,
     `--out output/compare`, `--only <id>` répétable.
  2. Prend le verrou GPU `V2-18` au début, le rend dans un `finally`.
  3. Pour chaque id de `GATE_SCENE_IDS` : ouvre `<base>/?engine=next#/play/<id>` à 1280×800 en `--headed`, attend que la vue
     de chargement ait disparu (`.loading-view` absente) puis `--settle-seconds`, vérifie `visibilityState`, capture le rectangle
     du canevas en PNG. Collecte les erreurs de page et de console de niveau `error`.
  4. Capture **une fois** la route historique `--legacy-route` après le même délai (l'ancien bassin ne charge pas ces scènes :
     la page doit l'écrire, « référence historique, scène non équivalente »).
  5. Écrit `output/compare/<horodatage>/index.html` : une ligne par scène (titre FR de l'expérience, deux images de même largeur,
     route, délai, erreurs), plus `report.json`. HTML statique, sans script, images en chemins relatifs.
  6. Code de sortie 1 si une route n'atteint pas l'état prêt en 30 s ou produit une erreur de page.
  7. Cœur pur (`compareSimsCore.mjs`) : analyse des options, liste des captures à faire, génération du HTML et du JSON à partir
     d'une liste de résultats ; c'est lui qui est testé.
- **Acceptation :** tests du cœur (options par défaut et invalides, HTML contenant six lignes, échappement des titres, mention
  « non équivalente », code d'échec) ; L0 ; **un run complet sous verrou** sur M4, identifiant du job et chemin de la page dans
  le rapport ; propriété `--allow 'scripts/compare-sims.mjs' --allow 'scripts/compareSimsCore.mjs' --allow 'scripts/compareSimsCore.d.mts' --allow 'tests/compareSims.test.ts' --allow 'docs/refonte-2026-10/journal/T1.md'`.
- **Preuve :** L0 + run sous verrou. Aucune conclusion visuelle dans le rapport : le verdict appartient à l'utilisateur.
- **Pièges :** tenir le verrou le moins longtemps possible (tout préparer avant de l'acquérir) ; ne pas lancer de serveur, utiliser
  `Water2D/dev` déjà en marche (vérifier par `portly status`).

### A3 · V2-49a · Guide utilisateur T1 — S — Codex (Sol / high)

- **Journal :** `journal/T1.md`.
- **Objectif observable :** un guide court, FR et EN, qu'un joueur lit en trois minutes pour tout savoir faire dans l'atelier T1.
- **Écrit :** `docs/user/guide.md`, `docs/user/guide.en.md`, section `## V2-49a` du journal.
- **Lit :** `src/next/ui/copy/index.ts`, `src/next/ui/LiquidWorkshop.ts` (outils, raccourcis), `src/next/ui/BodyInspector.ts`,
  `src/next/content/experiences.json`, `docs/refonte-2026-10/portes/T1.md`, `docs/refonte-2026-10/bilan-2026-10-16.md` §2.
- **Interdit :** tout fichier hors `docs/user/**` et du journal.
- **Travail :** sections : Ouvrir l'application (adresse, navigateur compatible, que faire si « indisponible ») ; L'accueil ;
  Les outils (un paragraphe par outil, **avec exactement les libellés de l'interface**) ; Les objets et l'inspecteur ; Le temps ;
  Raccourcis clavier (tableau) ; Sur téléphone ; Ce qui n'est pas encore là (reprendre honnêtement les limites de la porte T1,
  sans jargon) ; Revenir à l'ancienne version. Vouvoiement, phrases courtes, pas de terme de la liste de jargon du §0.2.
  La version anglaise est une traduction fidèle, mêmes sections, libellés anglais de l'interface.
- **Acceptation :** `npm run docs:check` sans lien nouveau cassé (job Portly) ; chaque libellé d'outil cité existe dans
  `ui/copy` (vérification à la main, liste dans le rapport) ; propriété `--allow 'docs/user/**' --allow 'docs/refonte-2026-10/journal/T1.md'`.
- **Note :** les missions A1, A5, A6, A7, A9 ajoutent des raccourcis et des outils ; chacune met à jour le guide dans sa propre
  fiche (ligne `docs/user/**` de leur « Écrit » quand c'est indiqué).

### A4 · V2-29a · Scènes T2 réalisables — S — Codex (Sol / high)

- **Journal :** `docs/refonte-2026-10/journal/T2.md` (le créer s'il n'existe pas, avec l'en-tête `# T2 — « Gravité et lumière »`).
- **Objectif observable :** « Gravité lunaire », « Gravité inversée » et « Planète d'eau » ouvrent leur **propre** scène au lieu
  de la scène de base.
- **Écrit :** `src/next/content/scenes/{gravite-lunaire,gravite-inversee,planete-eau}.json`, `src/next/content/scenes/index.ts`,
  `src/next/content/experiences.json` (champ `scene` de ces trois expériences seulement), `src/next/play/model.ts`
  (`experienceScene`), `tests/nextContentScenes.test.ts` (existant, étendre), `tests/nextPlayModel.test.ts`, journal T2.
- **Lit :** `src/next/content/scenes/*.json` existants (modèle), `src/next/content/scenes/index.ts`, `src/next/scene-v2/types.ts`
  (`SceneDoc4`, `GravityField`, `SceneWorld`), `src/next/scene-v2/codec.ts` (`validateSceneDoc4`), `src/next/content/solids.json`,
  `src/next/play/model.ts`, `src/next/liquid/productTank.ts`.
- **Interdit :** `src/next/liquid/**`, `src/next/scene-v2/**`, toute valeur physique non fournie ci-dessous.
- **Valeurs physiques fournies et vérifiées par Claude :** gravité lunaire en surface **1,62 m/s²** (NASA, *Moon Fact Sheet*,
  `https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html`, vérifiée le 16 octobre 2026) ; gravité terrestre 9,81 m/s²
  (valeur déjà utilisée par le bac produit). Densités : uniquement celles de `solids.json`.
- **Travail :**
  1. `gravite-lunaire.json` : bac produit identique aux scènes T1, gravité `[0, -1.62, 0]`, deux balles (pin r = 2,5 cm à 10 cm
     au-dessus de l'eau, granite r = 2,5 cm à côté), même caméra que `lacher-balle`.
  2. `gravite-inversee.json` : bac produit, gravité initiale terrestre `[0, -9.81, 0]` (le joueur l'inverse avec le menu, comme
     le dit le résumé), `world.tankTopBoundary: "closed"` pour que l'eau tombe « au plafond » sans sortir ; une balle de pin.
     Signaler dans le rapport que la prise en compte du couvercle par le moteur APIC est **à vérifier par Claude**.
  3. `planete-eau.json` : apesanteur `[0, 0, 0]`, un `GravityField` `attractor` centré au milieu du bac, `rangeMetres` 0,30,
     `softeningMetres` 0,03, `maxAccelerationMPerSecond2` 9,81, profil `softened-quadratic-v1`, `contribution: "external"`,
     fluide et corps affectés, une balle de pin. Cette scène reste servie par l'ancien aperçu jusqu'à V2-20 ; elle doit seulement
     valider.
  4. `scenes/index.ts` : exporter `T2_SCENES` (mêmes conventions que `T1_SCENES`, validation au chargement) et une fonction
     `sceneById(id)` qui cherche dans T1 puis T2 ; `GATE_SCENE_IDS` inchangé.
  5. `play/model.ts` : `experienceScene` utilise `sceneById`, repli `productBaseScene()` inchangé.
  6. `experiences.json` : `scene` de ces trois expériences = leur id.
- **Acceptation :** `validateSceneDoc4` vert pour les trois ; aucune clé hors schéma ; `experienceScene` renvoie la bonne scène
  pour chacune ; tests T1 inchangés ; L0 ; propriété avec un `--allow` par fichier écrit.
- **Hors périmètre :** Faraday, caustiques, Snell (vague B).

### A5 · V2-27 · Barre de temps — M — Codex (Sol / high)

- **Journal :** `journal/T2.md`.
- **Dépend de :** A1 (fichier partagé).
- **Objectif observable :** une barre de temps compacte remplace les boutons Pause et Vitesse du dock : lecture/pause, un pas,
  vitesses ×1 ×½ ×¼ ×⅒ en sélecteur segmenté, temps simulé affiché ; quand le moteur annonce `rewind`, une frise de 10 s permet
  de revenir en arrière. Sur le moteur actuel (sans `rewind`), la frise est absente, sans place vide.
- **Écrit :** `src/next/tools/time/timeModel.ts`, `src/next/ui/TimeBar.ts`, `src/next/ui/timeBar.css`,
  `src/next/ui/LiquidWorkshop.ts` (remplacer Pause/Vitesse par `TimeBar`, ≤ 30 lignes modifiées), `src/next/ui/copy/index.ts`
  (nouvel export `timeCopy` **autorisé**), `tests/nextUiCopy.test.ts` (ajouter `timeCopy` à la liste attendue, rien d'autre),
  `tests/nextToolsTime.test.ts`, `docs/user/guide.md`, `docs/user/guide.en.md` (section « Le temps »), journal T2.
- **Lit :** `src/next/liquid/api.ts` (`TimeControl`, `PLAYBACK_RATES`, `SIM_QUANTUM_SECONDS`, `LIQUID_LIMITS.rewindMaxSeconds`),
  `src/next/liquid/fake.ts` (rembobinage simulé), `src/next/ui/LiquidWorkshop.ts`, `src/next/ui/primitives.ts`, `src/next/ui/state.ts`,
  `src/next/ui/tokens.css`, `DESIGN.md`.
- **Interdit :** `src/next/liquid/**` ; tout calcul de temps simulé hors `status().simSeconds` et `time()`.
- **Travail :**
  1. **Modèle pur** (`timeModel.ts`) :
     - `formatSimTime(seconds, locale)` → « 12,3 s » / « 12.3 s » (une décimale ; minutes au-delà de 60 s : « 1 min 05 s ») ;
     - `rateLabel(rate)` → « ×1 », « ×½ », « ×¼ », « ×⅒ » ; `rateAccessibleName(rate, locale)` → « vitesse normale », « moitié »… ;
     - `timeShortcut(key, focusInField)` → `'toggle' | 'step' | 'step-back' | 'rate-down' | 'rate-up' | null` :
       Espace, `.`, `,`, `-`, `+` (et `=`) ;
     - `rewindTarget(available, sliderValue)` → secondes à remonter, bornées à `[0, available]`, arrondies au quantum ;
     - `timeAnnouncement(previous, next, locale)` → texte à annoncer quand pause, vitesse ou rembobinage change, sinon `null`.
  2. **`TimeBar`** (props : `runtime: LiquidRuntimeHandle`, `capabilities`) : bouton lecture/pause, bouton « Un pas » (actif
     seulement en pause ; `step()`), bouton « Un pas en arrière » (seulement si `rewind` ; `rewind(SIM_QUANTUM_SECONDS)`),
     sélecteur segmenté des quatre vitesses (`role="radiogroup"`, flèches gauche/droite), temps simulé en chiffres tabulaires,
     frise `input type="range"` de `-rewindAvailableSeconds` à 0 : pendant le glissement, l'interface met en pause ; au relâché,
     `rewind(rewindTarget(...))` puis reste en pause ; affichage « −3,2 s ».
  3. Abonnement à `runtime.subscribe` nettoyé au démontage ; rafraîchissement de l'affichage du temps limité à 10 fois par seconde
     (horloge d'interface).
  4. **Raccourcis** : les touches de `timeShortcut` sont gérées par `TimeBar` ; retirer Espace et `.` de `shortcutFor` de
     l'atelier pour éviter le double traitement (mettre à jour son test).
  5. Mobile : la barre se place au-dessus du dock à < 420 px, sans débordement à 390 px ; libellés masqués, noms accessibles
     conservés.
- **Acceptation :**

  | Critère | Vérification |
  | --- | --- |
  | Formatage FR/EN, libellés de vitesse, raccourcis, cible de rembobinage, annonces | `tests/nextToolsTime.test.ts` |
  | Avec le faux (`rewind` annoncé) : pause → glisser à −2 s → `rewind` appelé avec 2 s arrondies au quantum, temps simulé recule | idem, sur le faux |
  | Sans `rewind` (capacités du runtime APIC) : aucun contrôle de rembobinage rendu | test du modèle de visibilité |
  | Raccourcis non doublés avec l'atelier | `tests/nextLiquidWorkshop.test.ts` |
  | Textes | `tests/nextUiCopy.test.ts` |
  | L0, propriété | comme d'habitude, un `--allow` par fichier écrit |

- **Preuve :** L0. Claude vérifie au navigateur.
- **Pièges :** `step()` est refusé hors pause : désactiver le bouton plutôt qu'afficher une erreur ; ne jamais appeler `rewind`
  pendant le glissement (seulement au relâché).

### A6 · V2-25a · Gravité libre — M — Codex (Sol / high)

- **Journal :** `journal/T2.md`.
- **Dépend de :** A5 (fichier partagé).
- **Objectif observable :** le menu Gravité devient un panneau où l'on choisit un préréglage **ou** une direction libre (cadran)
  et une intensité ; la valeur appliquée est affichée en clair (« 9,81 m/s² vers le bas ») ; sur téléphone ou tablette, un bouton
  permet d'incliner le bac en inclinant l'appareil.
- **Écrit :** `src/next/tools/gravity/gravityModel.ts`, `src/next/ui/GravityDial.ts`, `src/next/ui/gravityDial.css`,
  `src/next/ui/LiquidWorkshop.ts` (remplacer le menu `details` par `GravityDial`, ≤ 30 lignes modifiées),
  `src/next/ui/copy/index.ts` (nouvel export `gravityCopy` **autorisé** ; les clés de gravité existantes de `liquidWorkshopCopy`
  restent), `tests/nextUiCopy.test.ts` (ajout de `gravityCopy` à la liste), `tests/nextToolsGravity.test.ts`, guide (section
  Gravité), journal T2.
- **Lit :** `src/next/liquid/api.ts` (`setGravity`), `src/next/ui/LiquidWorkshop.ts` (`GRAVITY_PRESETS`), `src/next/ui/overlays.ts`,
  `src/next/ui/primitives.ts`, `src/next/ui/NumberControl.ts`, `src/next/ui/navigation.ts` (`parseNumberDraft`), `DESIGN.md`.
- **Interdit :** `src/next/liquid/**`, `GravityControls.ts` (ancien aperçu), toute valeur de préréglage nouvelle (pas de Mars ni
  de Jupiter sans source vérifiée par Claude).
- **Travail :**
  1. **Modèle pur** :
     - convention : x vers la droite du bac, y vers le haut, z vers l'observateur ; angle `θ` dans le plan xy, 0 = vers le bas,
       positif dans le sens horaire vu de face ; inclinaison `φ` vers l'avant/l'arrière, bornée à ±60° ;
     - `gravityVector(magnitude, θ, φ)` → `[m·sinθ·cosφ, −m·cosθ·cosφ, m·sinφ]` ; `gravityPolar(vec)` → `{ magnitude, θ, φ }`
       (aller-retour testé à 1e-9) ;
     - `matchPreset(vec)` → id de `GRAVITY_PRESETS` à 1e-6 près, sinon `'custom'` ;
     - `describeGravity(vec, locale)` → « 9,81 m/s² vers le bas », « 1,62 m/s² vers le bas », « apesanteur »,
       « 9,81 m/s² vers la droite et le bas »… (huit directions nommées par secteurs de 45°, plus « vers l'avant / l'arrière »
       si |φ| > 15°) ;
     - `fromDeviceOrientation(beta, gamma, screenAngle, magnitude)` → vecteur : appareil à plat écran vers le haut = gravité vers
       le bas du bac ; incliner vers la droite = gravité vers la droite ; tenir compte de l'orientation de l'écran (0, 90, 180,
       270) ; borner à ±60° ;
     - `quantizeDial(θ, stepDeg)` pour le clavier (15°, ou 5° avec Maj).
  2. **`GravityDial`** : préréglages (boutons radio) ; cadran circulaire 160 px (élément `role="slider"`, `aria-valuetext` =
     `describeGravity`), glisser au pointeur, flèches au clavier ; intensité par `NumberControl` 0 à 19,62 m/s² (graduations
     9,81 et 1,62) ; inclinaison avant/arrière par curseur ; valeur appliquée affichée **après** le succès de `setGravity`
     (contrat du registre : on montre ce qui est appliqué) ; erreur lisible si le runtime refuse.
  3. Envoi des changements continus (glisser, inclinaison de l'appareil) limité à 20 par seconde (horloge d'interface) ; la valeur
     finale est toujours envoyée.
  4. **Inclinaison de l'appareil** : bouton visible seulement si `DeviceOrientationEvent` existe ; sur iOS, appeler
     `DeviceOrientationEvent.requestPermission()` au clic ; refus → message clair, bouton désactivé ; arrêt automatique quand
     l'onglet est masqué ou le panneau fermé ; bouton « Arrêter » toujours visible pendant le suivi ; annonce au démarrage et à
     l'arrêt.
  5. Mouvement réduit : pas d'animation du cadran.
- **Acceptation :** tests du modèle (aller-retour polaire, préréglages, descriptions FR/EN, orientation de l'appareil dans les
  quatre orientations d'écran, bornes, quantification) ; avec le faux annonçant `gravity-vector`, `setGravity` reçoit le vecteur
  attendu ; textes ; L0 ; propriété.
- **Preuve :** L0. Inclinaison réelle : **non simulable**, à tester par l'utilisateur sur appareil (le rapport le dit).
- **Pièges :** `beta`/`gamma` peuvent être `null` : ignorer l'événement ; ne pas oublier `removeEventListener`.

### A7 · V2-46a · Gestes tactiles — M — Codex (Sol / high)

- **Journal :** `journal/T2.md`.
- **Dépend de :** A6 (fichier partagé).
- **Objectif observable :** au doigt, un doigt utilise l'outil actif ; deux doigts tournent autour du bac (glisser) et zooment
  (pincer), sans que le premier doigt ait agité l'eau ; une courte vibration confirme la saisie d'une balle quand l'appareil le
  permet ; l'interface respecte les zones sûres en portrait et en paysage.
- **Écrit :** `src/next/tools/gestures/gestureModel.ts`, `src/next/ui/LiquidWorkshop.ts` (brancher le reconnaisseur, ≤ 40 lignes),
  `src/next/ui/liquidWorkshop.css`, `src/next/ui/timeBar.css`, `src/next/ui/gravityDial.css` (zones sûres),
  `tests/nextToolsGestures.test.ts`, guide (section « Sur téléphone »), journal T2.
- **Lit :** `src/next/ui/LiquidWorkshop.ts`, `src/next/liquid/runtime.ts` (`pointer`, `zoom`), `src/next/contracts/tools.ts`.
- **Interdit :** `src/next/liquid/**`.
- **Travail :**
  1. **Reconnaisseur pur** : machine à états `idle → single(tool) → dual → (attente de relâche de tous les doigts) → idle`,
     alimentée par des événements `{ pointerId, phase, x, y, pointerType }`, qui produit des actions :
     `{ kind: 'tool', event, tool }`, `{ kind: 'cancel-tool', pointerId }`, `{ kind: 'orbit', event }` (événement synthétique au
     centroïde des deux doigts, `pointerId` réservé `-1`, phases start/move/end), `{ kind: 'zoom', factor }` (rapport des
     distances, borné à [0,8 ; 1,25] par événement), `{ kind: 'haptic' }`.
  2. Le deuxième doigt annule le geste du premier (`phase: 'cancel'` envoyé au runtime) **seulement si** le premier a bougé de
     moins de 12 px ou depuis moins de 150 ms ; sinon le deuxième doigt est ignoré (on n'interrompt pas un lancer en cours).
  3. Après un geste à deux doigts, rien ne se passe tant que tous les doigts ne sont pas levés (pas de saut d'outil).
  4. Souris et stylet : comportement actuel inchangé (le reconnaisseur ne s'applique qu'à `pointerType === 'touch'`).
  5. Vibration : `navigator.vibrate?.(8)` à la saisie réussie d'une balle, dans un `try`, désactivée si
     `prefers-reduced-motion: reduce`.
  6. Zones sûres : `env(safe-area-inset-*)` sur le bandeau, le dock, la barre de temps et la feuille ; paysage 844×390 : dock et
     barre de temps sur une seule ligne, feuille d'inspecteur limitée à 70 % de la hauteur.
- **Acceptation :** tests du reconnaisseur (un doigt ; deux doigts rapides → annulation puis orbite et zoom ; deuxième doigt
  tardif ignoré ; relâche partielle sans saut ; souris non affectée ; bornes du zoom) ; L0 ; propriété.
- **Preuve :** L0. **Test au doigt sur appareil réel par l'utilisateur** (non simulable), noté comme limite.

### A8 · V2-17b · Vignettes des expériences — M — Codex (Sol / high)

- **Journal :** `journal/T2.md`.
- **Dépend de :** A4 (scènes T2 pour les vignettes de gravité).
- **Objectif observable :** chaque carte jouable de l'accueil montre une image réelle de son expérience ; l'écran de chargement
  affiche la même image en fond pendant le chargement ; les cartes « bientôt » gardent un fond neutre.
- **Écrit :** `scripts/capture-thumbnails.mjs`, `scripts/captureThumbnailsCore.mjs`, `scripts/captureThumbnailsCore.d.mts`,
  `public/next/thumbs/*.webp`, `src/next/play/thumbnails.ts` (fichier généré par le script), `src/next/play/PlayHome.ts`,
  `src/next/play/play.css`, `src/next/play/model.ts` (`experienceThumbnail(id)`), `src/next/ui/Loading.ts` (prop optionnelle `posterSrc`), `src/next/ui/loading.css`,
  `src/next/ui/LiquidWorkshop.ts` (passer `posterSrc`, 1 ligne), `tests/captureThumbnails.test.ts`, `tests/nextPlayModel.test.ts`,
  `tests/nextLoading.test.ts`, journal T2.
- **Lit :** `scripts/measure-startup.mjs`, `scripts/gpu-lock.mjs`, `src/next/play/*`, `src/next/ui/Loading.ts`,
  `src/next/content/experiences.json`.
- **Interdit :** `src/next/liquid/**`, `src/next/render/**`, tout autre fichier de `public/`.
- **Travail :**
  1. Script sous verrou GPU `V2-17b` : pour chaque expérience jouable (`experienceState === 'playable'`, liste calculée par le cœur
     à partir de `experiences.json` et des capacités publiées dans `capabilities.ts`, lues comme texte si l'import TypeScript est
     impossible), ouvre `#/play/<id>` à 1280×800, attend l'état prêt + 3 s, capture **le rectangle du canevas seulement**
     (l'interface est hors de l'image sans toucher au CSS produit ; si le dock chevauche le canevas, le signaler plutôt que de le
     masquer par script), redimensionne en 640×400 et écrit
     `public/next/thumbs/<id>.webp` (qualité 0,8, ≤ 60 ko ; échec si plus gros). Conversion WebP par le navigateur lui-même
     (`canvas.toBlob('image/webp')` sur l'image PNG capturée rechargée dans une page vierge), sans dépendance.
  2. `experienceThumbnail(id)` → `/next/thumbs/<id>.webp` si l'id figure dans `THUMBNAIL_IDS`, exporté par le fichier généré
     `src/next/play/thumbnails.ts` (réécrit par le script à chaque run), sinon `null`.
  3. Cartes : `<img loading="lazy" decoding="async" alt="">` (image décorative, le titre suffit), rapport 16:10, coins des jetons,
     pas de décalage de mise en page (dimensions réservées).
  4. `Loading` : `posterSrc` en fond, voilé à 70 % par la surface des jetons pour garder le contraste du texte ; absent → rendu
     actuel.
- **Acceptation :** tests du cœur (liste des captures, nommage, refus au-delà de 60 ko), de `experienceThumbnail`, du rendu de
  `Loading` avec et sans affiche ; un run du script sous verrou, poids total des vignettes dans le rapport ; L0 ; propriété.
- **Pièges :** les vignettes sont des fichiers binaires versionnés : ne pas les régénérer dans d'autres missions.

### A9 · V2-45a · Lien de partage — S — Codex (Sol / high)

- **Journal :** `journal/T2.md`.
- **Dépend de :** A7 (fichier partagé).
- **Objectif observable :** un bouton « Partager » du bandeau copie un lien ; ouvert dans un profil vierge, le lien rouvre la même
  expérience avec la même gravité et les mêmes balles (forme, taille, densité), lâchées au-dessus du bac. L'état de l'eau et les
  positions ne sont pas partagés, et l'interface le dit.
- **Écrit :** `src/next/capture/shareLink.ts`, `src/next/ui/ShareButton.ts`, `src/next/ui/LiquidWorkshop.ts` (appliquer la recette
  au premier `ready`, ≤ 25 lignes), `src/next/ui/App.ts` (bouton dans le bandeau d'expérience), `src/next/play/model.ts`
  (`routeOf` accepte `#/play/<id>?r=<recette>`), `src/next/ui/copy/index.ts` (clés dans `playCopy`), `tests/nextCaptureShareLink.test.ts`,
  `tests/nextPlayModel.test.ts`, guide, journal T2.
- **Lit :** `src/next/liquid/api.ts` (`checkBodyRequest`, `LIQUID_LIMITS`), `src/next/play/model.ts`, `src/next/ui/App.ts`,
  `src/next/ui/overlays.ts` (`Toast`).
- **Interdit :** `src/next/liquid/**`, `src/next/scene-v2/**`, dépendances (compression par `CompressionStream('deflate-raw')`
  natif ; repli sans compression si absent).
- **Travail :**
  1. Format de recette v1 : `{ v: 1, g: [x, y, z], b: [[shape, sizeMetres, densityKgPerM3], …] }`, nombres arrondis à 4 chiffres
     significatifs, au plus 8 corps ; encodage JSON → deflate-raw → base64url.
  2. `encodeRecipe`, `decodeRecipe` (asynchrones) ; `decodeRecipe` **refuse** : version inconnue, clé inconnue, plus de 8 corps,
     corps hors `checkBodyRequest`, gravité non finie ou de norme > 19,62 m/s², charge utile > 2 000 caractères ; refus → toast
     « Ce lien de partage n'est pas valide » et ouverture normale de l'expérience.
  3. Application au premier état `ready` : `setGravity` si la capacité existe, puis `addBody` pour chaque corps, **après** avoir
     retiré les corps de la scène d'origine (`removeBody`) ; échec partiel → toast et on garde ce qui a réussi.
  4. `ShareButton` : `navigator.clipboard.writeText` ; repli : champ en lecture seule sélectionné et message « Copiez ce lien » ;
     toast de confirmation qui précise « l'eau repart de zéro ».
- **Acceptation :** tests (aller-retour, chaque cas de refus, arrondis, repli sans `CompressionStream`, `routeOf` avec et sans
  recette) ; avec le faux : recette appliquée → corps et gravité attendus ; L0 ; propriété.
- **Hors périmètre :** partage d'une scène complète `#s=` (après l'éditeur de scène), image, clip.

---

## 4. Ce que Claude publie avant les vagues B, C et D

Codex ne réalise pas ces API. Elles sont listées ici pour que Codex sache ce qui viendra et pour que Claude s'engage sur une
forme. **Les signatures feront foi dans `src/next/liquid/api.ts` une fois publiées**, avec le faux et un test de contrat.

### 4.1 API v4 — T2 (après V2-20, V2-21, V2-22)

```ts
// Ajouts à LiquidRuntimeHandle, LIQUID_API_VERSION = 4
bodyAt(canvasCss: Vec2): string | null;               // promu depuis la classe LiquidRuntime
zoom(factor: number): void;                           // idem
pickWorld(canvasCss: Vec2): Vec3 | null;              // point de la surface libre ou du fond sous le pointeur
setFields(fields: readonly FieldSpec[]): Result<void>;            // capacité 'gravity-fields'
setShake(shake: ShakeSpec | null): Result<void>;                  // capacité 'shake' ; null = arrêt immédiat
setLight(light: LightSpec): Result<void>; light(): LightSpec;     // capacité 'caustics'
captureImage(): Promise<Result<Blob>>;                            // PNG de la dernière image, sans interface

interface FieldSpec { readonly id: string; readonly kind: 'attractor' | 'repulsor'; readonly centerMetres: Vec3;
  readonly rangeMetres: number; readonly strengthMPerSecond2: number }
interface ShakeSpec { readonly axis: 'x' | 'y'; readonly amplitudeMetres: number; readonly frequencyHz: number }
interface LightSpec { readonly sun: { readonly azimuthDeg: number; readonly elevationDeg: number;
  readonly colorTemperatureK: number; readonly intensity: number };
  readonly spot: null | { readonly positionMetres: Vec3; readonly targetMetres: Vec3; readonly coneDeg: number; readonly intensity: number } }
// LIQUID_LIMITS.fields { max: 4, rangeMetres 0.02–0.5, strength 0–30 } ; .shake { amplitudeMetres ≤ 0.02, frequencyHz 0.2–20 }
// .light { elevationDeg 5–90, colorTemperatureK 2000–10000, intensity 0–2 }
```

### 4.2 API v5 — T3 (après V2-30, V2-31, V2-35, V2-3A)

```ts
pour(request: { readonly materialId: string; readonly positionMetres: Vec3; readonly rateLitresPerSecond: number }): Result<string>;
stopPour(id: string): Result<void>;
paintDye(request: { readonly positionMetres: Vec3; readonly radiusMetres: number;
  readonly pigment: 'cyan' | 'magenta' | 'yellow'; readonly amount: number }): Result<void>;
onEvents(listener: (events: readonly LiquidEvent[]) => void): () => void;   // capacité 'audio-events', par lot et par image
type LiquidEvent = { readonly kind: 'bubble'; readonly tick: number; readonly radiusMetres: number; readonly positionMetres: Vec3 }
  | { readonly kind: 'impact'; readonly tick: number; readonly energyJoules: number; readonly positionMetres: Vec3 }
  | { readonly kind: 'pour'; readonly tick: number; readonly rateLitresPerSecond: number; readonly positionMetres: Vec3 };
// Vues GPU des particules diffuses pour V2-38 : spécification écrite par Claude dans la fiche C3.
```

### 4.3 API v6 — T4 (après V2-40, V2-41, V2-42)

```ts
evaluate(objective: ObjectiveSpec): Result<ObjectiveReading>;   // réduction GPU, résultat différé d'une image au plus
subscribeObjective(objective: ObjectiveSpec, listener: (reading: ObjectiveReading) => void): () => void;
acquireGrid(view: 'velocity' | 'vorticity' | 'pressure' | 'density'): Result<GridView>;  // pour le mode Lab
setRotation(radiansPerSecond: number): Result<void>;           // capacité 'rotation'
// ObjectiveSpec reprend OBJECTIVE_KINDS de content/schema.ts, figé par V2-41 (version de schéma incrémentée).
```

---

## 5. Vague B — après l'API v4

Chaque fiche ci-dessous suit les mêmes règles que la vague A ; seules les différences sont écrites. **Condition commune :**
`LIQUID_API_VERSION >= 4` et le faux implémente les méthodes citées.

### B1 · V2-25b · Attracteurs et répulseurs — M — Sol / high

- **Objectif :** dans « Planète d'eau » (désormais sur APIC), poser jusqu'à quatre attracteurs ou répulseurs dans le bac, les
  déplacer, régler portée et force ; sens lisible sans couleur (icône flèches entrantes/sortantes et libellé).
- **Écrit :** `src/next/tools/gravity/fieldsModel.ts`, `src/next/ui/FieldsPanel.ts`, `src/next/ui/fieldsPanel.css`,
  `src/next/ui/LiquidWorkshop.ts` (outil `fields`, ≤ 30 lignes), `gravityCopy`, `tests/nextToolsFields.test.ts`, guide, journal T2.
- **API :** `setFields`, `pickWorld`, `LIQUID_LIMITS.fields`.
- **Travail :** outil « Champ » dans le dock (si `gravity-fields` et l'expérience liste `gravity`) ; clic sur l'eau → `pickWorld`
  → nouveau champ ; glisser un champ existant (sélection par distance écran au centre projeté, rayon 24 px) ; panneau : type,
  portée, force, supprimer ; chaque modification envoie la **liste complète** à `setFields` ; superposition 2D des champs
  dessinée en SVG au-dessus du canevas à partir de positions projetées fournies par le runtime (si l'API v4 ne fournit pas la
  projection, la demander à Claude : ne pas recalculer la caméra côté UI) ; annulation (`Ctrl/Cmd+Z`) des ajouts, déplacements et
  suppressions par une pile de commandes `UndoableCommand` locale.
- **Acceptation :** modèle (ajout borné à 4, déplacement, suppression, pile d'annulation, sérialisation vers `FieldSpec`) ; faux ;
  clavier (Tab entre champs, flèches pour déplacer de 1 cm, Suppr) ; L0.
- **Interdit :** calcul de la force côté UI.

### B2 · V2-28 · Secouer — S — Sol / high

- **Objectif :** outil « Secouer » : axe (horizontal, vertical), amplitude, fréquence, bouton « Arrêter » toujours visible, arrêt
  immédiat par `Échap` ; préréglage « Ondes de Faraday » (vertical, valeurs données par Claude dans la fiche de lancement).
- **Écrit :** `src/next/tools/shake/shakeModel.ts`, `src/next/ui/ShakePanel.ts`, CSS, `LiquidWorkshop.ts` (≤ 20 lignes), clés
  `liquidWorkshopCopy`, `tests/nextToolsShake.test.ts`, guide, journal T2.
- **API :** `setShake`, `LIQUID_LIMITS.shake` (bornes **lues** depuis l'API, jamais codées en dur).
- **Acceptation :** bornes ; `setShake(null)` à l'arrêt, au démontage, à l'onglet masqué ; mouvement réduit : avertissement avant
  de démarrer (« l'image va trembler ») ; L0.

### B3 · V2-26 · Lumière — M — Sol / high

- **Objectif :** saisir le soleil sur un dôme (glisser azimut/élévation), température de couleur, intensité, préréglages d'heure
  (matin, midi, soir, nuit avec lampe) ; spot déplaçable si l'API le propose.
- **Écrit :** `src/next/tools/light/lightModel.ts`, `src/next/ui/LightPanel.ts`, CSS, `LiquidWorkshop.ts` (≤ 20 lignes),
  déclarations dans `src/next/params/registry*.ts` (paramètres `light.sun.azimuthDeg`, `elevationDeg`, `colorTemperatureK`,
  `intensity`, niveau `simple`), nouvel export `lightCopy` autorisé, `tests/nextToolsLight.test.ts`, guide, journal T2.
- **API :** `setLight`, `light()`, `LIQUID_LIMITS.light`.
- **Travail :** les valeurs passent par le registre (bornes, valeur appliquée affichée) ; préréglages d'heure = combinaisons fixes
  de la fiche de lancement (fournies par Claude) ; aperçu de la couleur par pastille et nom (« blanc chaud ») ; clavier sur le dôme
  (flèches = 5°).
- **Acceptation :** modèle (dôme ↔ angles, préréglages, conversion température → nom) ; registre (`tests/nextParams*.test.ts`
  existants verts) ; faux ; L0.

### B4 · V2-45b · Capture d'image — S — Sol / high

- **Objectif :** bouton « Photo » : image PNG de la vue sans interface, téléchargée sous `water2d-<expérience>-<date>.png` ;
  option « avec l'interface » par capture DOM **non** demandée (hors périmètre).
- **Écrit :** `src/next/capture/image.ts`, `src/next/ui/ShareButton.ts` (menu Partager : lien, photo), clés `playCopy`,
  `tests/nextCaptureImage.test.ts`, guide, journal T2.
- **API :** `captureImage()`.
- **Acceptation :** nommage (caractères sûrs, date locale ISO), refus géré (toast), aucun appel pendant le chargement ; L0 ;
  capture réelle vérifiée par Claude.

### B5 · V2-29b · Scènes et contenu T2 restants — S — Sol / high

- **Objectif :** scènes `ondes-faraday`, `soleil-caustiques`, `fenetre-snell` ; relecture des trois fiches scientifiques T2
  existantes contre la version livrée (outils réellement disponibles).
- **Écrit :** `src/next/content/scenes/{ondes-faraday,soleil-caustiques,fenetre-snell}.json`, `scenes/index.ts`, `experiences.json`
  (champ `scene` et, si besoin, `tools`), tests de contenu, journal T2.
- **Valeurs physiques :** fournies par Claude dans la fiche de lancement ; aucune autre.
- **Acceptation :** `validateSceneDoc4` ; outils de chaque expérience tous visibles avec les capacités annoncées ; L0.

---

## 6. Vague C — après l'API v5

### C1 · V2-37 · Verser et matière — M — Sol / high

- **Objectif :** choisir un liquide (cartes avec pastille et nom depuis `liquids.json`), placer un robinet sur le bord du bac,
  régler le débit, ouvrir/fermer ; pinceau de colorant (trois pigments, rayon, intensité).
- **Écrit :** `src/next/tools/{pour,matter}/**`, `src/next/ui/LiquidPicker.ts`, `src/next/ui/PourPanel.ts`, `src/next/ui/DyeBrush.ts`,
  CSS, `LiquidWorkshop.ts` (≤ 30 lignes), nouvel export `matterCopy` autorisé, `tests/nextToolsPour.test.ts`,
  `tests/nextToolsMatter.test.ts`, guide, journal T3.
- **API :** `pour`, `stopPour`, `paintDye`, `pickWorld`, contenu `liquids.json` (Claude).
- **Acceptation :** annulation du placement du robinet ; arrêt de tous les versements au démontage ; débit borné par l'API ;
  pastilles accompagnées du nom (pas d'information par la couleur seule) ; L0 ; capture par Claude.

### C2 · V2-39 · Audio procédural — M — Sol / high

- **Objectif :** les bulles chantent, les impacts claquent, le versement ruisselle ; muet par défaut tant que l'utilisateur n'a pas
  activé le son ; coupure immédiate.
- **Écrit :** `src/next/audio/**`, `src/next/ui/SoundToggle.ts`, clés `liquidWorkshopCopy`, `tests/nextAudio*.test.ts`, journal T3.
- **Lit en plus :** `src/workshopAudio.ts` (lecture seule, idées seulement).
- **API :** `onEvents`.
- **Travail :** fréquence de Minnaert `f ≈ 3,26 / r` Hz (r en mètres), enveloppe courte ; impacts : bruit filtré dont le gain suit
  `log(énergie)` ; versement : bruit rose filtré continu proportionnel au débit ; `PannerNode` selon la position projetée ;
  plafond de 24 voix (les plus anciennes coupées par fondu de 5 ms) ; limiteur `DynamicsCompressorNode` en sortie ; aucun son si
  l'onglet est masqué ; préférence mémorisée (`localStorage` sous `try/catch`).
- **Acceptation :** rendu hors ligne `OfflineAudioContext` : crête < −1 dBFS sur un scénario de 200 bulles en 1 s, pas de
  discontinuité > 0,1 entre deux échantillons aux démarrages et arrêts de voix, nombre de voix plafonné ; L0.

### C3 · V2-38 · Rendu des particules diffuses — L — **Astra / xhigh**

- **Objectif :** embruns (petites gouttes réfractives avec flou de mouvement), écume (plaques blanches diffusantes testées en
  profondeur contre la surface), bulles (bord lumineux, réflexion totale, teinte du milieu) ; aucune tache blanche générique.
- **Écrit :** `src/next/render/fx/diffuse/**` (TypeScript et WGSL), `tests/nextRenderFxDiffuse*.test.ts`, journal T3.
- **Spécification :** jointe par Claude au lancement (vues GPU consommées, format des tampons, cibles de rendu, budget par palier,
  ordre dans le frame graph). Sans elle, ne pas commencer.
- **Acceptation :** L1 sous verrou (smoke ≤ 60 s, zéro erreur GPU/page, captures sous trois éclairages) ; coût par passe relevé ;
  état principal de la simulation binairement identique avec et sans le rendu diffus ; revue visuelle Claude.
- **Interdit :** `src/next/liquid/**`, `src/next/render/core/**`.

### C4 · V2-3B · Contenu T3 — S — Sol / high

- **Objectif :** scènes et fiches « Encre dans l'eau », « Tour de densité », « Vinaigrette », « Miel », « Écume et bulles »,
  « Doigts de Rayleigh–Taylor ».
- **Écrit :** `src/next/content/scenes/*.json` correspondants, `scenes/index.ts`, `experiences.json` (scènes, outils), tests de
  contenu, journal T3.
- **Valeurs physiques :** uniquement `liquids.json` (Claude) ; fiches ≤ 120 mots, sources de la liste blanche du schéma, relues par
  Claude.

---

## 7. Vague D — après l'API v6

### D1 · V2-44 · Défis — M — Sol / high

- **Objectif :** route `#/play/defis` : liste des défis, objectif affiché en clair, jauge en direct, une à trois étoiles,
  « Réessayer », progression locale.
- **Écrit :** `src/next/play/challenges/**`, `src/next/ui/ChallengeHud.ts`, `play/model.ts` (route), nouvel export
  `challengeCopy` autorisé, `tests/nextPlayChallenges*.test.ts`, journal T4.
- **API :** `subscribeObjective`, `ChallengeDef` figé par V2-41.
- **Travail :** progression dans `localStorage` sous `try/catch`, rendu correct sans stockage ; étoiles calculées par le modèle à
  partir des seuils `stars` ; réussite annoncée ; défi verrouillé tant que le précédent n'a pas une étoile (sauf les trois
  premiers) ; clavier et 390 px.
- **Acceptation :** modèle (étoiles, déverrouillage, stockage absent ou corrompu) ; faux ; L0.

### D2 · V2-49b · Dix défis et guide final — M — Sol / high

- **Écrit :** `src/next/content/challenges.json`, fiches d'expériences T4 (Archimède, seau de Newton, Faraday, Snell, Colladon,
  Rayleigh–Taylor) dans `experiences.json`, `docs/user/guide.md`, `docs/user/guide.en.md`, tests de contenu, journal T4.
- **Acceptation :** `validateChallenges` ; difficulté croissante argumentée en une ligne par défi ; guide à jour de toutes les
  fonctions livrées ; fiches relues par Claude.

### D3 · V2-45c · Clip vidéo — L — **Astra / xhigh**

- **Objectif :** enregistrer 10 s de la vue en MP4 (WebCodecs H.264) avec repli `MediaRecorder` (WebM) ; lisible dans QuickTime et
  Chrome.
- **Écrit :** `src/next/capture/clip/**`, menu Partager, clés `playCopy`, tests, journal T4.
- **API :** `captureImage` ou flux du canevas (`captureStream`) selon la fiche de lancement.
- **Acceptation :** multiplexage MP4 maison testé sur des trames synthétiques (aucune dépendance) ; fichier réel vérifié dans
  QuickTime par Claude ; mémoire bornée (pas plus de 10 s en tampon).

### D4 · V2-47 · Mode Lab — M — Sol / high

- **Objectif :** bascule Simple ↔ Lab sans rechargement ; vues vitesse, vorticité, pression, densité ; volume et énergie ; graphe
  du coût par passe.
- **Écrit :** `src/next/render/fx/lab/**`, `src/next/ui/LabPanel.ts`, CSS, `LiquidWorkshop.ts` (≤ 20 lignes), clés, tests, journal T4.
- **API :** `acquireGrid`, profileur publié par Claude.
- **Acceptation :** L1 sous verrou ; légendes de couleurs avec valeurs et unités ; palettes lisibles en daltonisme (viridis,
  cividis) ; L0.

### D5 · V2-46b · Mobile complet — M — Sol / high

- **Objectif :** revue de toutes les surfaces à 320, 390, 768 px et en paysage ; feuille basse à crans ; retour haptique cohérent ;
  aucune fonction réservée au bureau.
- **Acceptation :** audit `?audit` (axe) sans violation sur chaque route à 390 px ; pas de débordement horizontal ; test au doigt par
  l'utilisateur.

### D6 · V2-48 · PWA — S — Sol / high

- **Écrit :** `public/manifest.webmanifest`, `public/next/icons/*`, `public/sw.js`, enregistrement dans `src/next/ui/App.ts`
  (production seulement), tests du cœur du service worker (liste des ressources, stratégie), journal T4.
- **Acceptation :** installable dans Chrome ; ouverture hors ligne de l'accueil après une visite ; **aucun cache en développement** ;
  mise à jour du service worker sans rester bloqué sur une ancienne version (test de la stratégie). Aucun déploiement.

### D7 · V2-52 · Audit final — M — Sol / high

- **Objectif :** rapport unique : axe sur toutes les routes à 320/390/768/1280 px, parcours clavier complet, textes FR/EN complets,
  budgets par passe mesurés sur M4 et sur le second GPU fourni par l'utilisateur.
- **Écrit :** `scripts/final-audit.mjs` (+ cœur et tests), corrections UI **listées une par une** dans la fiche de lancement,
  journal T5.
- **Acceptation :** zéro violation axe ; chaque défaut restant documenté avec sa raison ; mesures, jamais de déduction.

---

## 8. Suivi

| Date | Changement |
| --- | --- |
| 16 octobre 2026 | Version 1 (Claude), après fusion de V2-14c et le [bilan du jour](../bilan-2026-10-16.md) |
