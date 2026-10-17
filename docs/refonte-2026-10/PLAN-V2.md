# Plan V2 — Water2D jouable

> **17 octobre 2026 :** ce plan n'est plus la file de travail. Il reste la référence des tranches, du contenu et des
> tolérances (§6). La file est le [plan du bilan du 17 octobre](bilan-2026-10-17.md#8-plan-proposé) ; les règles sont le
> [cadre v4](agents/CADRE.md).

Version 1, 13 octobre 2026. **File de travail active.** Remplace l'ordre de
travail de [PLAN-CODEX](PLAN-CODEX.md) ; ses contrats d'interface (§5) et ses
règles d'engagement (§0.1) restent en vigueur, sauf la politique de preuve,
remplacée par le §3 ci-dessous.

Origine : [bilan du 13 octobre](bilan-2026-10-13.md), dont l'utilisateur a validé
toutes les remarques le même jour : livrer par tranches jouables, alléger la
preuve entre deux portes, avancer réalisme **et** jeu (eau, gravité, lumière,
caustiques, mélanges, bulles, mousse). Codex réalise les parties les
moins critiques, dans le [cadre des agents](agents/CADRE.md).

---

## 1. Ce que l'on construit

> Un bac d'eau qu'on a envie de toucher : on lâche, on verse, on renverse la
> gravité, on déplace le soleil, on mélange l'encre et l'huile, on écoute les
> bulles — et chaque geste répond tout de suite, avec une eau crédible.

### 1.1 Critères de réussite globaux

| Axe | Critère final (fin T4) | Mesure |
| --- | --- | --- |
| Réalisme | Côte à côte, l'utilisateur préfère `next` à l'historique sur 6 scènes sur 6 | Porte T1 puis T3 |
| Physique | Repos 60 s, ballottement, rupture de barrage, flottaison : tolérances du §6 tenues | Suite `liquid` (V2-10/12) |
| Jeu | 12 expériences et 10 défis jouables sans aide | Porte T4, test à 5 personnes (4/5 en < 60 s) |
| Réactivité | Première image visible ≤ 2 s, interactif ≤ 5 s sur Apple M4, onglet visible | `scripts/measure-startup.mjs` (V2-03) |
| Fluidité | Simulation + rendu tenus dans 16,7 ms au palier par défaut sur M4 | Profileur par passe ; mesure, jamais déduction |
| Accessibilité | Zéro violation axe ; parcours clavier ; cibles 44 px ; mouvement réduit | Audits existants |
| Honnêteté | Ce qui est approché est étiqueté ; qualité de rendu adaptative sans toucher la physique | Revue |

### 1.2 Non-objectifs

FFT océan, ciel Hillaire, DOF cinématique, déploiement, GitHub Actions,
multijoueur, comptes, télémétrie produit. Encre 3D historique gelée au tag
`ink-3d-freeze` ; aucune campagne historique rejouée.

---

## 2. Organisation

| Agent | Part du travail | Missions |
| --- | --- | --- |
| **Claude** (Opus) | Chemin critique : solveur, couplage, surface, optique, caustiques, matériaux, contrats, données physiques sourcées, revue, fusion, portes | V2-00, 01, 04, 10–15, 20–24, 30–36, 3A, 40–43, 50, 53 |
| **Codex** (Sol / high ; Astra / xhigh si difficile) | Interface, outils, temps, audio, capture, scripts, passes de rendu secondaires spécifiées, textes, scènes et défis JSON, documentation utilisateur | V2-02, 03, 16–19, 1B, 25–29, 37–39, 3B, 44–49, 52 |
| **Utilisateur** | Joue et tranche chaque porte ; fournit le second GPU | Portes T1–T5 |

**14 octobre :** Grok est retiré à la demande de l'utilisateur. Ses livraisons fusionnées (V2-05, V2-1A, V2-1C)
restent en place après revue. V2-1B, V2-29, V2-3B et V2-49 passent à Codex ; V2-3A (données physiques sourcées)
passe à Claude, qui vérifie chaque source. Codex n'utilise que Sol ou Astra.

Règles détaillées, carte de propriété des fichiers, checklist de revue et
modèles : [agents/CADRE.md](agents/CADRE.md).

**16 octobre :** l'utilisateur confie **toutes** les missions à Codex, y compris le chemin critique (solveur, corps,
surface, optique, caustiques, matières, API). Claude écrit les fiches, revoit et fusionne. La file complète est détaillée,
fiche par fiche, dans la [roadmap Codex](../archive/ROADMAP-CODEX-2026-10-16.md), issue du [bilan du 16 octobre](bilan-2026-10-16.md) ; ses
fiches précisent ou découpent les missions de ce plan et font foi pour Codex. La colonne « Claude » du tableau ci-dessus
désigne désormais le **réviseur** de ces missions.

### 2.1 Branches

- Intégration : `refonte/v2`, créée par Claude depuis le HEAD courant de
  `codex/refonte-w0-2026-10-04` (V2-00).
- Missions : `claude/v2-xx-<mot>`, `codex/v2-xx-<mot>`,
  chacune dans son worktree. Seul Claude fusionne dans `refonte/v2`.
- `main` ne reçoit rien avant la porte G-SWITCH (T5) et la décision utilisateur.

### 2.2 Parallélisme

Dans chaque tranche, Codex travaille sur des **API factices typées**
publiées par Claude en début de tranche, pendant que Claude réalise le moteur.
Les trois pistes écrivent dans des zones disjointes (carte §2 du cadre). Les jobs
GPU passent par le verrou `scripts/gpu-lock.mjs` : jamais deux campagnes GPU
simultanées.

---

## 3. Politique de preuve V2

Remplace PLAN-CODEX §0.3 entre deux portes.

| Niveau | Contenu | Quand |
| --- | --- | --- |
| **L0** | `npm run verify` via Portly | Toute mission avant revue |
| **L1** | Smoke GPU Chromium ≤ 60 s, une scène, zéro erreur GPU/page, une capture | Mission qui modifie du WGSL ou du code GPU |
| **Suite liquide** | `vitest run tests/nextLiquid` (oracles CPU) + `scripts/liquid-suite.mjs` (GPU, ≤ 5 min) | Missions solveur, puis à chaque porte |
| **Porte de tranche** | Build de prévisualisation Portly, liste « À essayer », 6 captures, mesures V2-03, verdict de l'utilisateur | Fin de tranche |

Supprimé entre deux portes : rapports `baseline/` par micro-étape, campagnes à
huit porteurs, comparaisons bit-exactes hors contrat de déterminisme. Un journal
par tranche, `journal/T<n>.md`, dix lignes par mission (modèle §8 du cadre).
Les preuves historiques restent intactes et référencées.

---

## 4. Architecture cible de `src/next`

```mermaid
flowchart TD
  PLAY[play/ accueil, expériences, défis] --> UI[ui/ shell, inspecteur, dock]
  UI --> TOOLS[tools/ agiter, saisir, verser, gravité, lumière, temps]
  TOOLS --> RT[liquid/runtime LiquidRuntime]
  CONTENT[content/ scènes, liquides, solides, expériences, défis] --> PLAY
  CONTENT --> RT
  RT --> SIM[liquid/ backend APIC + projection 3D]
  SIM --> CORE[render/core surface, absorption, caustiques, sous l'eau]
  SIM --> FX[render/fx particules diffuses, vues Lab]
  SIM --> AUDIO[audio/ synthèse]
  CORE --> POST[render/core post, TAA, HDR]
  RT --> CAP[capture/ image, clip, lien]
  RUNTIME[runtime/ GpuContext, FrameGraph, pool, cache] --> SIM
  RUNTIME --> CORE
```

| Dossier | Statut | Propriétaire |
| --- | --- | --- |
| `liquid/` | Nouveau : backend produit, runtime, API pour l'UI | Claude |
| `render/core/` | Nouveau : surface, optique, absorption, caustiques, post | Claude |
| `render/fx/` | Nouveau : particules diffuses, vues Lab | Codex |
| `tools/`, `audio/`, `capture/`, `play/` | Nouveaux | Codex |
| `content/`, `ui/copy/` | Nouveaux | Codex (valeurs physiques : Claude) |
| `mpm/`, `rf20/` | Recherche et oracles, gelés hors Claude | Claude |
| `water/` | Aperçu PBF actuel ; remplacé en T1, conservé derrière `?sim=pbf` jusqu'à T5 | Claude |
| `contracts/`, `scene-v2/`, `runtime/`, `params/`, `ui/` | Existants | Voir cadre §2 |

Contrat de backend unique : `SimBackendV2` (`src/next/scene-v2/backend.ts`).
Toute évolution incompatible est versionnée au §5 de PLAN-CODEX.

---

## 5. Tranches et missions

Format de chaque fiche : modèle §7 du cadre. Les tests suivent la convention plate du dépôt :
`tests/next<Zone><Sujet>.test.ts` (dossier `tests/`, aucun sous-dossier). **Taille** : S borné, M plusieurs
composants, L moteur + intégration, XL recherche → prototype → réalisation.
Ce ne sont pas des durées.

### T0 — Remise à plat

Objectif : rendre le travail parallèle possible et choisir le cœur du solveur.

#### V2-00 · Plan, cadre, branche d'intégration — S — Claude

- Écrit : `docs/refonte-2026-10/{PLAN-V2.md,agents/CADRE.md,bilan-2026-10-13.md}`, `AGENTS.md`, `ROADMAP.md`, `docs/README.md`, en-tête de `PLAN-CODEX.md`.
- Travail : 1) ce plan et le cadre ; 2) pointeurs dans AGENTS/ROADMAP/docs ;
  3) branche `refonte/v2` ; 4) journal `journal/T0.md`.
- Acceptation : `npm run docs:check` sans lien nouveau cassé ; l'utilisateur relit le plan.

#### V2-01 · API publiées pour les agents de T1 — S — Claude

- Dépend de : V2-00.
- Écrit : `src/next/liquid/api.ts`, `src/next/liquid/fake.ts`, `src/next/content/schema.ts`, `tests/nextLiquidApi.test.ts`, `tests/nextContentSchema.test.ts`.
- API à produire (esquisse ; **les signatures font foi dans `src/next/liquid/api.ts`**, livré le 13 octobre) :

```ts
// src/next/liquid/api.ts
export type LoadStage = 'adapter' | 'pipelines' | 'scene' | 'first-frame' | 'ready';
export interface LoadProgress { readonly stage: LoadStage; readonly fraction: number } // 0..1, monotone
export type LiquidPhase = 'loading' | 'ready' | 'fault';
export interface BodyInfo { readonly id: string; readonly shape: 'sphere' | 'box' | 'capsule';
  readonly massKg: number; readonly densityKgPerM3: number; readonly held: boolean }
export interface LiquidStatus { readonly phase: LiquidPhase; readonly particles: number;
  readonly bodies: readonly BodyInfo[]; readonly simSeconds: number; readonly error?: string }
export interface TimeControl { readonly paused: boolean; readonly rate: 1 | 0.5 | 0.25 | 0.1;
  readonly rewindSeconds: number } // disponible en arrière, borné par l'anneau (V2-21)
export interface LiquidRuntimeHandle {
  status(): LiquidStatus; subscribe(listener: (status: LiquidStatus) => void): () => void;
  onProgress(listener: (progress: LoadProgress) => void): () => void;
  pointer(event: ToolPointerEvent, tool: 'stir' | 'grab' | 'orbit'): void; // contracts/tools.ts
  command(command: SimCommand): void;                                       // contracts/simulation.ts
  setBody(id: string, patch: { densityKgPerM3?: number }): Result<void>;
  addBody(shape: BodyInfo['shape'], radiusMetres: number, densityKgPerM3: number): Result<string>;
  time(): TimeControl; setTime(patch: Partial<Pick<TimeControl, 'paused' | 'rate'>>): void;
  step(): void; rewind(seconds: number): Result<void>;
  dispose(): void;
}
```

- `content/schema.ts` : `ExperienceDef`, `LiquidDef`, `SolidDef`, `ChallengeDef`,
  `SourceRef` et leurs validateurs (refus de clé inconnue, unités SI, FR+EN obligatoires).
- `fake.ts` : `createLiquidRuntimeFake()` déterministe, CPU, sans GPU, qui émet
  les cinq étapes de chargement et accepte toutes les commandes.
- Acceptation : tests de contrat verts ; le faux est utilisable dans un test UI.

#### V2-02 · Garde-fous : propriété des fichiers et verrou GPU — S — Codex (Sol / high)

- Dépend de : V2-00.
- Écrit : `scripts/check-ownership.mjs`, `scripts/gpu-lock.mjs`, `docs/refonte-2026-10/agents/ownership.json`, `tests/ownershipCheck.test.ts`, `tests/gpuLock.test.ts`.
- Lit : `agents/CADRE.md` §2 et §4.
- Interdit : tout fichier de `src/`.
- Travail :
  1. `ownership.json` : transcription exacte du tableau du cadre §2 en
     `{ glob, owner }`, ordre du plus spécifique au plus général.
  2. `check-ownership.mjs --mission V2-xx --agent codex --base refonte/v2` :
     liste les fichiers modifiés (`git diff --name-only base...HEAD`), refuse
     tout fichier dont le propriétaire n'est pas l'agent, ou absent des globs
     listés dans la fiche (`--allow '<glob>'` répétable). Code de sortie 1 + liste.
  3. `gpu-lock.mjs acquire|release|status <mission>` : fichier
     `output/.gpu-lock.json` créé atomiquement (`fs.openSync(..., 'wx')`),
     propriétaire, PID, horodatage, expiration 45 min ; `status` affiche le
     détenteur ; un verrou expiré peut être repris avec `--steal-expired`.
- Acceptation : tests (fichier autorisé, interdit, glob plus spécifique,
  verrou concurrent refusé, expiration) ; L0 vert.
- Hors périmètre : hooks Git, CI.

#### V2-03 · Mesure du démarrage et de la cadence — M — Codex (Sol / high)

- Dépend de : V2-02 (verrou).
- Écrit : `scripts/measure-startup.mjs`, `tests/measureStartup.test.ts` (parsing uniquement).
- Lit : `scripts/navigation-smoke.mjs`, `scripts/production-lifecycle-smoke.mjs` (configuration Playwright/WebGPU existante).
- Travail : pour `/` → Bassin 3D, `/` → 2D, `/?engine=next#/water`, et toute
  route passée en argument : 1) temps jusqu'à la première image non uniforme
  du canvas (échantillon 16×16 du `drawImage` vers un canvas 2D, écart-type > seuil) ;
  2) temps jusqu'à `data-ready="true"` ou statut `ready` ; 3) p50/p95 du temps
  entre deux `requestAnimationFrame` sur 600 frames après stabilisation ;
  4) erreurs GPU/page. Trois répétitions, onglet visible (`--headed` si
  nécessaire), sortie `output/measure-startup/<horodatage>.json` + `.md`.
- Acceptation : un run complet sur M4 sous verrou GPU, chiffres et
  dispersion dans le rapport ; aucune conclusion de performance au-delà.
- Pièges : l'onglet masqué ralentit `requestAnimationFrame` ; vérifier
  `document.visibilityState === 'visible'` et l'écrire dans le JSON.

#### V2-04 · Choix du cœur du solveur : PB-MPM ou MLS-MPM — L — Claude

> **Fait le 14 octobre : [décision](decisions/solveur-v2.md).** Ni MLS-MPM explicite (trop coûteux, bruité au repos)
> ni PB-MPM (perte de volume de 12 à 23 % en 3D profond) : le backend sera un **APIC sur grille MAC avec
> projection de pression et ghost fluid**, mesuré 2 à 25× plus rapide et calme au repos. Les missions
> ci-dessous qui disent « MPM » désignent désormais ce backend hybride.

- Dépend de : V2-01.
- Écrit : `src/next/liquid/spike/**`, `tests/nextLiquidSpike*.test.ts`, `docs/refonte-2026-10/decisions/solveur-v2.md`.
- Lit : [electronicarts/pbmpm](https://github.com/electronicarts/pbmpm) (branche SIGGRAPH 2024, BSD-3, notice de licence si code repris), `src/next/mpm/{p2g3d.wgsl,transfer3d.ts,exteriorGpuPilot3d.ts}`.
- Travail : 1) noyau 3D minimal des deux variantes sur le même harnais (grille
  uniforme, APIC, pas fixe, parois du bac) ; 2) trois scènes : repos, rupture
  de barrage, ballottement ; 3) 16 k, 64 k, 128 k particules ; 4) relevés :
  dérive de volume, bruit de surface au repos, stabilité au pas 1/120 s,
  coût GPU par passe (profileur) ; 5) décision écrite d'une page.
- Acceptation : décision argumentée par les mesures ; si aucune variante ne
  tient le repos 60 s à 64 k, repli explicite (PBF actuel en produit T1) et
  plan B écrit.
- Hors périmètre : intégration UI.

#### V2-05 · Inventaire des expériences — S — Grok (paquet fermé) · livré le 14 octobre

- Dépend de : V2-01 (`ExperienceDef`).
- Paquet : `content/schema.ts`, §3.7 du bilan, ce §5 (liste des tranches).
- Sortie : `src/next/content/experiences.json`, douze entrées au minimum, chacune
  avec `id`, `tranche`, titres et résumés FR/EN (≤ 90 caractères), outils,
  capacités requises (`surface-tension`, `oil`, `caustics`…), et, pour les
  expériences scientifiques, `science` FR/EN ≤ 120 mots + `SourceRef`.
- Acceptation : `schema.test.ts` vert ; aucune capacité inventée hors de la
  liste fournie ; relecture de Claude sur l'exactitude scientifique.

**Fin de T0 :** décision solveur écrite, garde-fous actifs, mesures de départ
connues. Pas de porte utilisateur.

---

### T1 — « De l'eau qui donne envie »

Objectif : la route `#/water` tourne sur le backend APIC + projection (décision V2-04), avec une eau plus
crédible que l'historique, des balles qui flottent ou coulent d'elles-mêmes,
un chargement sans écran noir et un accueil par expériences.

Parallélisme : Claude V2-10 → 11 → 12 et V2-13 (sur instantanés RF-30) en
parallèle ; Codex V2-16, 17, 19 sur le faux puis V2-1B ; V2-1A/1C livrés par Grok avant son retrait.

#### V2-10 · Backend liquide 3D produit — XL — Claude

- Dépend de : V2-04.
- Écrit : `src/next/liquid/{backend,grid,p2g,g2p,boundary,capacity}.ts`, `src/next/liquid/shaders/*.wgsl`, `tests/nextLiquid*.test.ts`, `scripts/liquid-suite.mjs`.
- Réalise `SimBackendV2` : quantum fixe 1/120 s et sous-pas, transferts APIC,
  accumulation entière atomique déterministe, gravité vectorielle uniforme,
  parois du bac et sol du monde en SDF, capacité choisie à la création par
  palier de machine (`GpuCalibration`), commandes `impulse` et `grab`,
  instantané/restauration, statistiques.
- Acceptation (§6 pour les tolérances) : repos, ballottement, rupture de
  barrage, déterminisme, absence de NaN sur 20 min ; coût par passe relevé à
  32 k/64 k/100 k sans seuil bloquant.
- Pièges : la cadence d'affichage ne doit jamais modifier `substeps` au-delà
  de la dette de temps ; refuser proprement si la capacité dépasse le budget.

#### V2-11 · Correction de volume — M — Claude

- Dépend de : V2-10.
- Projection de densité sur la grille (Kugelstadt et al.) ou terme de pression
  équivalent selon V2-04 ; réglage dans le registre, niveau `lab`.
- Acceptation : dérive de volume au repos et après 10 agitations ≤ 1 % ;
  aucun gonflement visible en rupture de barrage.

#### V2-12 · Corps rigides couplés par la grille — XL — Claude

- Dépend de : V2-10.
- Écrit : `src/next/liquid/bodies/**`.
- Sphère, boîte, capsule (proxy du canard) ; échange d'impulsion bidirectionnel
  par les faces solides de la grille MAC (vitesse imposée, projection variationnelle ou faces coupées), flottabilité **émergente** (aucune force
  d'Archimède ajoutée), contacts corps–corps repris de
  `water/massAwareBodyCollision.ts`, saisie par `grab`.
- Acceptation : fraction immergée à l'équilibre = ρ_corps/ρ_eau ± 5 % pour
  0,3 / 0,5 / 0,9 ; corps de densité 2 coule et repose au fond ; bilan de
  quantité de mouvement eau + corps conservé à 10⁻³ relatif hors gravité et parois ;
  une balle lâchée de 20 cm produit une gerbe.

#### V2-13 · Rendu de surface palier 1 — L — Claude

- Dépend de : V2-01 ; instantanés RF-30 pour démarrer avant V2-10.
- Écrit : `src/next/render/core/{ssfr,absorption,composite}.ts` et WGSL.
- Travail : SSFR narrow-range sur `ParticleViews` (port propre de
  `src/shaders/3d/ssfrPass.ts`, sans dépendance au moteur historique),
  épaisseur, Fresnel, réfraction du fond et des parois, réflexion de
  l'environnement, absorption de Beer–Lambert par canal.
- **Correction du bilan** : avec les coefficients de l'eau pure (Pope & Fry
  1997 : ≈ 0,34 m⁻¹ à 650 nm, 0,057 à 550 nm, 0,009 à 450 nm), un bac de
  30 cm reste presque incolore ; c'est physiquement juste. La « pâleur »
  observée vient surtout du manque de contraste réfraction/réflexion. Donc :
  coefficients physiques à l'échelle SI de la scène, plus des préréglages
  **étiquetés** (« eau de piscine », « eau de mer », « eau teintée ») qui
  ajoutent diffusion et absorption de matières dissoutes.
- Acceptation : 6 captures côte à côte avec l'historique (V2-18) ; aucun
  grain blanc sur la surface au repos ; contour net contre la vitre.

#### V2-14 · `LiquidRuntime` et bascule de la route `#/water` — L — Claude

- Dépend de : V2-10, V2-13, V2-01.
- Écrit : `src/next/liquid/runtime.ts`, raccord dans `src/next/ui/WaterWorkshop.ts` (une ligne d'injection, le reste de l'UI reste à Codex).
- Réalise `LiquidRuntimeHandle` sur le frame graph : simulation et rendu dans
  la même soumission, étapes de chargement réelles, préchauffage asynchrone
  des pipelines (`ComputePipelineCache`) pendant l'accueil, image d'attente
  rendue dès que la scène est prête. `?sim=pbf` conserve l'aperçu actuel pour
  comparaison.
- Acceptation : la route s'ouvre sur MPM ; les mesures V2-03 sont relevées
  avant/après ; aucune régression des tests UI existants.

#### V2-15 · Bac et décor plus justes — M — Claude

- Écrit : `src/next/render/core/scene/**`.
- Vitre épaisse biseautée réfractive, cadre fin et sombre au lieu du rebord
  blanc, sol neutre, environnement lumineux doux ; même modèle de verre que
  la surface.
- Acceptation : capture de revue ; le cadre ne domine plus l'image.

#### V2-16 · Chargement progressif — M — Codex (Sol / high)

- Dépend de : V2-01.
- Écrit : `src/next/ui/Loading.ts`, `src/next/ui/loading.css`, `tests/nextLoading.test.ts`.
- Lit : `liquid/api.ts`, `liquid/fake.ts`, `ui/primitives.ts`, `ui/overlays.ts`, `ui/tokens.css`, `DESIGN.md`.
- Travail : affiche immédiatement la vignette de l'expérience (`content`), une
  barre de progression par étape (`LoadProgress`), un texte d'étape (clé
  `ui/copy`), un état d'erreur avec « Réessayer » et « Version précédente »,
  un état « GPU indisponible ». Annonce `aria-live` une fois par étape.
  Mouvement réduit respecté.
- Acceptation : avec le faux, transitions des cinq étapes testées ; jamais de
  zone noire non habillée > 300 ms (mesure V2-03 après V2-14) ; axe sans
  violation à 390 et 1280 px.
- Interdit : `liquid/**`, `runtime/**`.

#### V2-17 · Accueil par expériences — M — Codex (Sol / high)

- Dépend de : V2-01, V2-05.
- Écrit : `src/next/play/**`, `tests/nextPlay*.test.ts`, ajout de la route dans `src/next/ui/navigation.ts`.
- Travail : route `#/play` (grille de cartes) et `#/play/<id>` (ouvre la scène et
  sélectionne les outils de l'expérience) ; cartes depuis
  `content/experiences.json` ; filtre « disponible maintenant » selon les
  capacités déclarées par le runtime ; lien discret « Version précédente » vers
  l'historique ; clavier (flèches dans la grille, Entrée), 390×844.
- Acceptation : tests de routage, de filtrage et de focus ; axe ; capture.

#### V2-18 · Comparaison côte à côte pour les portes — S — Codex (Sol / high)

- Dépend de : V2-02, V2-14.
- Écrit : `scripts/compare-sims.mjs`.
- Travail : pour chaque scène de `content/scenes/` marquée `gate: true`,
  capture la même pose de caméra en `?sim=pbf` et en MPM après N pas fixes,
  assemble les paires en une page `output/compare/<horodatage>/index.html`.
- Acceptation : une page avec 6 paires, sous verrou GPU.

#### V2-19 · Inspecteur d'objet v2 — M — Codex (Sol / high)

- Dépend de : V2-01, V2-1C.
- Écrit : `src/next/ui/BodyInspector.ts`, tests.
- Travail : sélection d'une balle → masse, densité, matériau (préréglages de
  `content/solids.json`), étiquette « flotte / coule / entre deux » calculée
  par ρ_corps/ρ_liquide avec le liquide courant, bouton « Remonter » ; saisie
  exacte, valeur appliquée affichée (contrat du registre).
- Acceptation : tests ; parcours clavier ; capture.

#### V2-1A · Textes T1 — S — Grok (paquet fermé) · livré le 14 octobre

- Sortie : `src/next/ui/copy/{play,loading,inspector,errors}.ts` (clés fournies
  dans le paquet, FR et EN), ton direct, phrases ≤ 90 caractères, aucun jargon
  technique visible (« MPM », « SSFR » interdits dans l'UI simple).

#### V2-1B · Six scènes T1 — S — Codex (Sol / high)

- Paquet : `scene-v2/types.ts`, `scene-v2/codec.ts` (validation), deux scènes exemples.
- Sortie : `src/next/content/scenes/{calme,lacher-balle,bois-pierre,vagues,grand-splash,canard}.json`, `gate: true`.
- Acceptation : `validateSceneDoc4` vert pour chacune ; unités SI ; aucune
  clé hors schéma.

#### V2-1C · Données des solides — S — Grok (paquet fermé), complété par Claude · livré le 14 octobre

- Sortie : `src/next/content/solids.json` : liège, pin, chêne, polyéthylène,
  PVC, verre, granite, acier ; densité en kg/m³ avec `SourceRef` par valeur.
- Acceptation : schéma ; vérification croisée par Claude de trois valeurs.

#### Porte T1 — à jouer par l'utilisateur

À essayer : ouvrir l'accueil, choisir « Lâcher une balle » ; lâcher bois et
pierre ; agiter fort ; créer une vague ; comparer la page V2-18 ; relancer
pour juger le chargement. Techniques : L0, suite liquide, mesures V2-03
avant/après. **Décision** : le backend APIC + projection devient le moteur de `next` (ancien G-SOLVER),
ou repli PBF documenté.

---

### T2 — « Gravité et lumière »

Objectif : retourner la gravité, créer une planète d'eau, secouer le bac,
déplacer le soleil et voir les caustiques suivre, plonger sous l'eau, rejouer
un splash au ralenti.

#### V2-20 · Gravité généralisée et bac animé — L — Claude

- Écrit : `src/next/liquid/forces/**`.
- Vecteur de gravité quelconque (y compris nul), attracteurs/répulseurs
  sphériques adoucis et bornés au centre (portage de `water/radialGravity` sur
  la grille), bac animé cinématiquement (translation oscillante horizontale
  ou verticale, inclinaison) avec vitesse de paroi transmise au fluide.
- API : `setGravity({ vector })`, `setFields(GravityField[])`, `setShake({ axis, amplitudeMetres, frequencyHz })` ajoutées à `LiquidRuntimeHandle` (version de l'API incrémentée, faux mis à jour).
- Acceptation : en gravité nulle, quantité de mouvement totale conservée
  à 10⁻⁴ ; un attracteur central rassemble l'eau sans explosion ; résonance de
  ballottement à la fréquence théorique ± 5 % ; vibration verticale au-dessus
  du seuil → ondes sous-harmoniques (Faraday), constat qualitatif filmé.

#### V2-21 · Temps : instantanés et rembobinage — L — Claude

- Anneau d'instantanés **sans perte** sur GPU (copies tampon à tampon), budget
  mémoire affiché et refus propre au-delà, journal des commandes par tick.
- Acceptation : rembobiner 10 s puis rejouer donne le même état binaire sur
  le même appareil ; le ralenti divise le temps simulé par frame sans changer
  le quantum.

#### V2-22 · Caustiques v1 — XL — Claude

- Écrit : `src/next/render/core/caustics/**`.
- Champ de surface supérieur grossier depuis la densité de la grille (hauteur
  + normale), photons émis depuis la lampe, réfraction à l'interface,
  marche jusqu'au sol, aux parois et aux corps (SDF), dépôt gaussien pondéré
  par la différentielle d'aire (Frisvad 2014) dans une texture d'éclairement ;
  deux lampes à budget partagé ; démarrage par la méthode du rapport d'aires
  (Wallace) si plus simple sur le heightfield.
- Acceptation : eau plane → éclairement uniforme égal au flux transmis
  ± 10 % ; motif qui suit les vagues ; coût par passe relevé ; captures soleil
  / spot.

#### V2-23 · Sous l'eau — L — Claude

- Détection du milieu de la caméra, fenêtre de Snell (cercle à 48,6°),
  réflexion totale au-delà, absorption le long du rayon de vue, faisceaux
  volumétriques échantillonnant la texture de caustiques.
- Acceptation : franchir la surface ne saute ni l'exposition ni l'orientation ;
  captures dessus/dessous.

#### V2-24 · Surface monde (piste R, démarre en T2) — XL — Claude

- Champ signé borné depuis la grille, traceur à N interfaces conforme à
  `SurfaceField` et `validateRayPath` ; remplace le SSFR à la porte T3 si
  elle tient image et budget. Réutilise les preuves R31 et RF-31.
- Acceptation de T2 : prototype sur instantanés, comparaison d'images avec
  V2-13 ; aucune intégration produit avant la porte T3.

#### V2-25 · Outil Gravité — M — Codex (Sol / high)

- Dépend de : V2-20 (API), faux mis à jour.
- Écrit : `src/next/tools/gravity/**`, extension de `src/next/ui/GravityControls.ts`, tests.
- Travail : flèche orientable dans la vue (glisser), préréglages Terre 9,81 /
  Lune 1,62 / zéro / inversée, intensité ; inclinaison par
  `DeviceOrientationEvent` avec bouton de permission iOS et désactivation
  claire ; placement, déplacement et réglage des attracteurs/répulseurs
  (portée, force, sens lisibles sans couleur).
- Acceptation : tests d'outil (`Tool.onPointer` → commandes undoables) ;
  clavier ; mobile ; capture.
- Interdit : toute force calculée côté UI.

#### V2-26 · Outil Lumière — M — Codex (Sol / high)

- Dépend de : V2-22 (paramètres de lampe).
- Écrit : `src/next/tools/light/**`, déclarations dans `src/next/params/registry*.ts`.
- Travail : saisir le soleil sur un dôme, déplacer/orienter un spot,
  température de couleur, préréglages d'heure.
- Acceptation : tests ; les valeurs passent par le registre (bornes, valeur
  appliquée affichée).

#### V2-27 · Contrôles du temps — M — Codex (Sol / high)

- Dépend de : V2-21.
- Écrit : `src/next/tools/time/**`, `src/next/ui/TimeBar.ts`.
- Pause, ×0,5/×0,25/×0,1, pas, frise de rembobinage 10 s, raccourcis
  (Espace, `,` `.`), état visible et annoncé.
- Acceptation : tests avec le faux ; parcours clavier.

#### V2-28 · Outil Secouer — S — Codex (Sol / high)

- Dépend de : V2-20. Axe, amplitude, fréquence ; arrêt immédiat ; borne
  d'amplitude venant du runtime.

#### V2-29 · Contenu T2 — S — Codex (Sol / high) ; fiches scientifiques relues par Claude

- Scènes et fiches : Planète d'eau, Lune, Gravité inversée, Ondes de Faraday,
  Soleil et caustiques, Fenêtre de Snell. Fiches ≤ 120 mots avec sources.

#### Porte T2 — à jouer

Retourner la gravité ; poser deux attracteurs ; secouer jusqu'aux vagues de
Faraday ; déplacer le soleil ; plonger ; rembobiner un splash au ×0,1.

---

### T3 — « Matières »

Objectif : encre et sirop qui se mélangent, eau salée qui se stratifie, huile
qui se sépare, miel qui coule lentement, gouttes rondes, écume, embruns et
bulles qui chantent. Porte G-RENDER à la fin.

#### V2-30 · Table de matériaux et multi-matériaux — L — Claude

- Par particule : identifiant de matériau ; par matériau : ρ, viscosité,
  tension, coefficients optiques. Émetteurs par matériau (robinet).
- API : `pour({ materialId, position, rateLitresPerSecond })`, `stopPour()`.
- Acceptation : bilan de masse par matériau ± 0,5 % sur 5 min.

#### V2-31 · Colorants miscibles — M — Claude

- Concentration de trois pigments par particule, diffusion conservative sur
  la grille, absorption soustractive dans le rendu (cyan + jaune → vert).
- Acceptation : somme des concentrations conservée ± 0,1 % ; aucune valeur
  négative ; panache d'encre visible (verdict utilisateur).

#### V2-32 · Densité variable : sel et sucre — M — Claude

- Densité fonction de la concentration ; stratification, doigts de
  Rayleigh–Taylor quand le lourd est au-dessus.
- Acceptation : eau salée colorée versée sous l'eau douce reste en couche
  10 s sans agitation ; inversion → doigts.

#### V2-33 · Tension de surface, adhésion, viscosité — XL — Claude

- Tension par champ de couleur sur la grille (ou cohésion de type Akinci),
  adhésion aux parois, viscosité par matériau (implicite si le pas l'exige).
- Acceptation : goutte en apesanteur ronde (rapport d'axes < 1,1 en 3 s) ;
  ménisque visible contre la vitre ; miel 1 000× plus visqueux qui s'étale
  lentement et s'enroule ; suite liquide T1 sans régression.

#### V2-34 · Huile immiscible — XL — Claude

- Tension interfaciale huile–eau, séparation, lentilles en surface ; optique
  par milieu (indice 1,47) dans le rendu à interfaces multiples.
- Acceptation : vinaigrette agitée → 90 % de l'huile au-dessus de
  l'interface en ≤ 20 s ; masse de chaque phase conservée.

#### V2-35 · Particules diffuses : simulation — L — Claude

- Émission selon air piégé, énergie cinétique et crêtes (Ihmsen 2012) depuis
  la grille ; classes embruns / écume / bulles ; advection par la vitesse de
  grille ; poussée et traînée des bulles ; vieillissement ; plafond par palier.
- Tampon d'événements publié pour l'audio et le rendu : naissances de bulles
  (rayon), impacts (énergie).
- Acceptation : état principal binairement identique avec ou sans diffuses ;
  comptage plafonné ; captures versement et impact.

#### V2-36 · Porte G-RENDER, bascule de surface, TAA et HDR — M — Claude

- Si V2-24 tient image et budget, il devient le rendu par défaut ; sinon SSFR
  reste palier et le motif est écrit.
- TAA avec invalidation de l'historique au franchissement de la surface et aux
  coupures de caméra ; sortie HDR/P3 (`toneMapping: 'extended'`) quand le
  canvas la propose, repli SDR identique en composition.
- Acceptation : aucune traînée sur un splash au ×1 ; captures SDR/HDR.

#### V2-37 · Outils Verser et Matière — M — Codex (Sol / high)

- Dépend de : V2-30, V2-31, V2-3A.
- Écrit : `src/next/tools/{pour,matter}/**`, `src/next/ui/LiquidPicker.ts`.
- Choix du liquide (cartes avec pastille et nom), robinet déplaçable, débit ;
  pinceau de colorant avec palette, rayon, intensité.
- Acceptation : tests d'outil ; undo du placement du robinet ; capture.

#### V2-38 · Rendu des particules diffuses — L — Codex (Astra / xhigh)

- Dépend de : V2-35 (vues publiées), spécification jointe par Claude.
- Écrit : `src/next/render/fx/diffuse/**`.
- Embruns : petites gouttes réfractives avec flou de mouvement ; écume :
  plaques diffusantes blanches avec test de profondeur contre la surface ;
  bulles : bord lumineux et réflexion totale, teinte du milieu ; aucune
  tache blanche générique ; budget par palier.
- Acceptation : L1 ; captures sous trois éclairages ; coût par passe relevé ;
  revue visuelle Claude avant porte.
- Interdit : `liquid/**`, `render/core/**`.

#### V2-39 · Audio procédural — M — Codex (Sol / high)

- Dépend de : V2-35 (événements).
- Écrit : `src/next/audio/**` (réutilise `src/workshopAudio.ts` en lecture).
- Bulles : fréquence de Minnaert f ≈ 3,26 / r (Hz, r en m), enveloppe courte ;
  impacts selon énergie ; versement continu ; spatialisation `PannerNode` ;
  muet par défaut tant qu'aucune interaction ; coupure immédiate.
- Acceptation : pas de clic ni de saturation (test de crête sur rendu hors
  ligne `OfflineAudioContext`) ; nombre de voix plafonné.

#### V2-3A · Données des liquides — S — Claude (sources vérifiées sur le web)

- `src/next/content/liquids.json` : eau douce, eau salée 3,5 %, saumure
  saturée, sirop de sucre, miel, glycérine, huile d'olive, huile de
  tournesol, éthanol ; ρ, viscosité dynamique, tension de surface, indice,
  couleur indicative ; `SourceRef` par valeur, température de référence.
- Acceptation : schéma ; Claude vérifie cinq valeurs.

#### V2-3B · Contenu T3 — S — Codex (Sol / high) ; fiches scientifiques relues par Claude

- Scènes et fiches : Encre dans l'eau, Mélange de couleurs, Tour de densité,
  Vinaigrette, Miel, Lentilles d'huile, Écume et bulles.

#### Porte T3 — à jouer (et G-RENDER)

Verser trois encres ; empiler sirop/eau/huile ; agiter la vinaigrette ;
verser du miel ; écouter les bulles d'un versement ; comparer V2-13 et V2-24.

---

### T4 — « Jeu et partage »

#### V2-40 · Monde extérieur et débordement — L — Claude

- Domaine plus grand que le bac (SceneDoc4), plateau inférieur, collisions du
  rebord, bilan du volume dans/hors bac.
- Acceptation : bac incliné jusqu'au débordement ; volume total conservé ± 1 %.

#### V2-41 · Objectifs mesurables — M — Claude

- Réductions GPU par région : volume par matériau, présence d'un corps,
  hauteur maximale, volume renversé ; interface `Objective` et évaluateur
  publié pour Codex, avec faux.

#### V2-42 · Bac tournant, vidange, siphon — L — Claude

- Rotation du bac (seau de Newton : paraboloïde), drains et puits de masse
  comptabilisés, tuyaux comme colliders.
- Acceptation : profil de surface paraboloïde ± 5 % à vitesse constante.

#### V2-43 · Extensions de matière (réserve P2) — Claude

Une mission par extension, ouverte seulement après la porte T3, dans cet
ordre sauf demande contraire : liquides non newtoniens (M), température et
lampe à lave (M), arc-en-ciel et dispersion (M), laser et fontaine de
Colladon (M), fluorescence sous UV (S), bulles de savon irisées (M),
ferrofluide et aimant (L), glace qui fond (L), sable humide (L).

#### V2-44 · Défis — M — Codex (Sol / high)

- Dépend de : V2-41, V2-49.
- Écrit : `src/next/play/challenges/**`.
- Liste, objectif affiché, étoiles, réessayer, progression locale
  (`localStorage` sous `try/catch`, rendu correct sans stockage).

#### V2-45 · Capture et partage — L — Codex (Astra / xhigh)

- Écrit : `src/next/capture/**`.
- Image avec ou sans interface ; clip de 10 s (WebCodecs, repli
  `MediaRecorder`) ; lien `#s=` compressé de la scène sans état de l'eau,
  validé à l'import par `validateSceneDoc4`.
- Acceptation : clip lisible dans QuickTime et Chrome ; lien → même scène dans
  un profil vierge ; import refusé pour un document invalide.

#### V2-46 · Mobile et tactile — M — Codex (Sol / high)

- Deux doigts pour tourner/zoomer, feuille basse, vibration courte quand
  disponible, zones sûres, paysage ; test au doigt sur appareil réel par
  l'utilisateur (non simulable).

#### V2-47 · Mode Lab — M — Codex (Sol / high)

- Dépend de : `acquireGrid` (V2-10).
- Écrit : `src/next/render/fx/lab/**`, `src/next/ui/LabPanel.ts`.
- Vues vitesse, vorticité colorée, pression, densité ; volume, énergie ;
  graphe du coût par passe ; bascule Simple ↔ Lab sans rechargement.

#### V2-48 · PWA — S — Codex (Sol / high)

- Manifeste, icônes, service worker du shell et des assets, sans déploiement.

#### V2-49 · Contenu T4 — M — Codex (Sol / high) ; fiches scientifiques relues par Claude

- Dix défis (`ChallengeDef`) progressifs ; fiches d'expériences Archimède,
  seau de Newton, Faraday, Snell, Colladon, Rayleigh–Taylor ;
  `docs/user/guide.md` FR et `guide.en.md`.

#### Porte T4 — à jouer (et G-UX)

Dix défis ; un clip partagé ; un lien ouvert sur un autre profil ; test à cinq
personnes (protocole RF-04, cible 4/5 sans aide en < 60 s).

---

### T5 — Convergence et bascule

| Mission | Agent | Contenu |
| --- | --- | --- |
| V2-50 · Vue coupe 2D — XL | Claude | Même cœur avec `DIM = 2` ; la 2D devient une vue de l'atelier |
| V2-51 · Second GPU | Utilisateur + Claude | Matériel fourni par l'utilisateur ; L1 + suite liquide + mesures V2-03 |
| V2-52 · Audit final a11y, i18n, performance | Codex (Sol / high) | Axe, clavier, 320/390/768/1280 px, budgets par passe |
| V2-53 · Dossier G-SWITCH | Claude | Comparaison, risques, liste de sortie ; **décision utilisateur** ; ensuite seulement fusion dans `main` et retrait de l'historique (ancien W5) |

---

## 6. Tolérances physiques de référence

| Cas | Référence | Tolérance |
| --- | --- | --- |
| Repos 60 s | Volume initial | Dérive ≤ 1 % ; vitesse max < 1 cm/s après 2 s |
| Ballottement, premier mode | ω² = g·k·tanh(k·h), k = π/L | Période ± 5 % |
| Rupture de barrage | Martin & Moyce, 1952 (front adimensionné) | ± 10 % pour t* ≤ 2,5 |
| Flottaison | Fraction immergée = ρ_corps / ρ_liquide | ± 5 % |
| Échange eau–corps | Somme des impulsions hors forces externes | 10⁻³ relatif |
| Déterminisme | Même build, appareil, scène, entrées | État binaire identique après 600 pas |
| Colorant | Somme des concentrations | ± 0,1 %, aucune valeur négative |
| Masse par matériau | Bilan initial | ± 0,5 % sur 5 min |
| Goutte en apesanteur | Sphère | Rapport d'axes < 1,1 en 3 s |
| Seau de Newton | z = ω²r² / 2g | ± 5 % |

Ces tolérances sont des critères de mission, pas des résultats.

---

## 7. Traçabilité bilan → missions

| Bilan (§3) | Missions |
| --- | --- |
| L1–L3, L11 solveur, volume, corps, pas fixe | V2-04, 10, 11, 12, 21 |
| L4 monde et débordement | V2-40 |
| L5–L6 tension, viscosité | V2-33 |
| L7–L10 non newtonien, température, glace, sable | V2-43 |
| M1–M4 colorants, densité, huile, optique par milieu | V2-30, 31, 32, 34 |
| M5–M6 savon, réactions | V2-43 (savon) ; réactions hors plan jusqu'à demande |
| B1–B2 diffuses et rendu | V2-35, 38 |
| B3, B5 grosses bulles, mousse dense | Réserve après T3, à ouvrir sur demande |
| B4 bulles de savon | V2-43 |
| B6 son des bulles | V2-39 |
| G1–G2, G5 gravité, attracteurs, secouer | V2-20, 25, 28 |
| G3–G4 bac tournant, vortex, siphon | V2-42 |
| G6 vent | Réserve |
| G7 ferrofluide | V2-43 |
| O1, O11–O12 absorption, post, bac | V2-13, 15 ; TAA/HDR dans V2-36 |
| O2 surface monde | V2-24, 36 |
| O3–O4, O6 caustiques, lampe, faisceaux | V2-22, 23, 26 |
| O5, O8–O10 dispersion, arc-en-ciel, laser, UV | V2-43 |
| O7 fenêtre de Snell | V2-23 |
| U1–U3 une app, expériences, chargement | V2-14, 16, 17, 53 |
| U4–U5 dock, inspecteur | V2-19, 25, 26, 37 |
| U6 temps | V2-21, 27 |
| U7 retours sensoriels | V2-39, 46 |
| U8 partage | V2-45 |
| U9 caméra | V2-23 ; cadrage automatique dans V2-17 |
| U10 Lab | V2-47 |
| U11 mobile | V2-46 |
| U12 accessibilité | Toutes les missions UI ; V2-52 |
| P1–P4 processus | §3, cadre, V2-02, 03, 51 |
| Jeu §3.7 | V2-05, 17, 41, 44, 49 |

Correspondance avec PLAN-CODEX, pour l'historique : V2-10/11 ≈ RF-23,
V2-12 ≈ RF-24, V2-13 ≈ RF-33/34 (palier SSFR), V2-24 ≈ RF-31/32/34,
V2-22/23 ≈ RF-36, V2-30–34 ≈ RF-26/27, V2-35/38 ≈ RF-28/38, V2-21/27 ≈ RF-45,
V2-39 ≈ RF-48, V2-45 ≈ RF-49, V2-47 ≈ RF-46, V2-50 ≈ RF-50.

---

## 8. Risques

| Risque | Signal | Réponse |
| --- | --- | --- |
| Volume ou amortissement d'APIC + projection | Tassement > 1 %, ballottement trop amorti (mesuré en V2-04 : −8,5 %, période +12 %) | V2-11 : correction de densité lissée, mélange FLIP ; sinon repli PBF décidé à la porte T1 |
| Matériaux non newtoniens et granulaires hors d'APIC | Prototype V2-43 instable | Terme de contrainte MPM ajouté à APIC, prototypé avant engagement |
| Coût à 100 k particules | Simulation > 8 ms sur M4 | Palier 64 k par défaut, capacité choisie à la création, jamais selon les FPS |
| Surface monde trop chère | > budget à la porte T3 | SSFR reste palier par défaut, surface monde en qualité haute |
| Safari sans sous-groupes | Échec de compilation | Chemins portables obligatoires, sous-groupes en option |
| Dérive de périmètre d'un agent | `check-ownership` rouge | Refus en revue, mission reprise par Claude au troisième tour |
| Données de contenu inventées | Valeur sans source | Refus par le schéma (`SourceRef` obligatoire) ; valeurs physiques fournies et vérifiées par Claude |
| Deux campagnes GPU simultanées | Verrou occupé | Attendre ; jamais contourner `gpu-lock` |
| Conflits de fusion | Même fichier touché par deux agents | Carte de propriété ; raccords UI d'une ligne seulement par Claude |
| Retour au « tout prouver » | Rapports par micro-étape | Politique §3 ; la revue les refuse |
