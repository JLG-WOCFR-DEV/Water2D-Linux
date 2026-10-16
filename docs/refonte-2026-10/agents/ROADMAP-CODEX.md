# Roadmap Codex — file de travail complète

Version 2, 16 octobre 2026, écrite par Claude. Source : [bilan du 16 octobre](../bilan-2026-10-16.md), [plan V2](../PLAN-V2.md),
[cadre des agents v3](CADRE.md). Le cadre **prévaut** sur ce document ; en cas de contradiction, s'arrêter et le signaler.

**Poursuite autonome autorisée le 16 octobre 2026 :** sur instruction « Oui, intégrer, pousser et continuer sans Claude »,
Codex réalise aussi la revue, l'intégration et les push ordinaires, puis poursuit cette file sans attendre Claude.
Cette instruction remplace les attentes de Claude et le non-push ci-dessous ; fiches, preuves, seuils et portes
utilisateur sont conservés (voir le cadre).

**Décision de l'utilisateur du 16 octobre : Codex réalise tout**, y compris le chemin critique (solveur, flottaison, corps,
surface, optique, caustiques, matières, API). Claude écrit ces fiches, revoit et fusionne. Ce document contient donc deux
pistes : la **piste moteur** (missions `M…`, §3) et la **piste interface** (missions `A…` à `D…`, §4 et §6 à §8), réunies dans une file
unique (§1.2).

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

### 0.5 Règles propres à la piste moteur

S'ajoutent au §0.2 pour toute mission `M…`.

- **Zones de revue Claude.** `src/next/liquid/**`, `src/next/render/core/**`, `src/next/contracts/**`, `src/next/dev/**`,
  `scene-v2/{backend,types,codec}.ts` : Codex y écrit uniquement les fichiers listés par la fiche, avec un `--allow` par motif.
- **Verrou GPU.** Tout lancement de Chrome avec WebGPU se fait sous verrou. **Attention :** `scripts/liquid-spike.mjs` prend
  lui-même le verrou (sous le nom `V2-10` ou `V2-04`) : ne pas détenir le verrou quand on l'appelle, sinon il sort en code 3.
  Préparer tout le reste (build, tests CPU) **avant** de prendre le verrou ; le rendre dès la fin de la campagne.
- **Suite liquide de référence** (avant et après chaque mission moteur, chiffres « avant » et « après » dans le rapport) :

  ```text
  portly temp "node scripts/liquid-spike.mjs --suite 'counts=65536&rest=10&densities=300,600,900,2700' 1500 output/<id>-suite.json" --path <worktree> --timeout 40m
  ```

  Elle charge `src/next/dev/apicCheck.html` sur le serveur `Water2D/dev` (port 4186) : le worktree de la mission doit donc être
  servi. Lancer un serveur temporaire propre au worktree (`portly temp 'npx vite --port 4196 --strictPort' --path <worktree>`)
  et passer l'URL au script si la fiche l'autorise à ajouter une option `--base` ; sinon travailler dans le dépôt principal
  après accord de Claude. **Ne jamais arrêter `Water2D/dev`.**
- **Non-régression obligatoire** (sauf mention contraire de la fiche) : dérive au repos ≤ 1 % ; vitesse p99 au repos < 1 cm/s ;
  `deterministic.identical === true` ; zéro valeur non finie ; zéro erreur GPU ou page ; coût par quantum à 64 k ≤ +15 % par
  rapport au « avant ».
- **Physique indépendante de l'affichage.** Rien ne dépend de `requestAnimationFrame`, `performance.now()` ou de la cadence :
  tout temps de simulation vient de `completedTicks × QUANTUM_SECONDS`. Toute phase périodique (secousse, rotation) est une
  fonction du tick.
- **Déterminisme.** Aucune addition atomique en flottant. Réductions par arbre à ordre fixe dans la mémoire partagée d'un
  groupe de travail, ou atomiques entières en virgule fixe comme `faceAcc`. Aucune dépendance à l'ordre des invocations.
- **Mise en page des tampons.** La structure `Body` (5 `vec4f`, 80 octets) est partagée par `apic3d.wgsl` et
  `render/core/water.wgsl` : la changer impose de changer les deux, `BODY_STRIDE_BYTES`, `emptyBodies` du rendu, et les
  décodages de `readBodies`. Préférer un **tampon séparé** pour toute donnée nouvelle.
- **L1** (toute mission qui touche du WGSL de rendu) : `scripts/liquid-smoke.mjs` (créé par M0) sur trois routes, zéro erreur,
  captures jointes au rapport par chemin local `output/<id>/`.
- **Tolérances** : celles du plan V2 §6, jamais modifiées par Codex. Un critère non atteint après deux tentatives : arrêt et
  diagnostic, avec les mesures, pas de contournement.
- **Valeurs physiques nouvelles** : source (titre, éditeur, année, URL, date de consultation) dans le code ou le JSON, liste
  dans le rapport pour vérification par Claude.

---

## 1. Vue d'ensemble

### 1.1 Deux pistes et leurs points de rendez-vous

| Piste | Modèle | Contenu |
| --- | --- | --- |
| **Moteur `M`** (§3) | Astra / xhigh | Flottaison, ballottement, endurance, surface, bac, corps tournants et non sphériques, gravité généralisée, secousse, rembobinage, caustiques, vue sous l'eau, matières, défis mesurables, débordement, rotation, vue 2D, bascule |
| **Interface `A` à `D`** (§4, §6 à §8) | Sol / high (Astra pour C3, D3) | Atelier, temps, outils, contenu, guide, partage, audio, défis, PWA, audit |

Les points de rendez-vous sont les **publications d'API** : la piste interface ne consomme une méthode qu'une fois sa mission
de publication fusionnée (types, faux, test de contrat). La publication précède toujours l'implémentation GPU, pour que les
deux pistes avancent en parallèle.

| API | Publiée par | Débloque |
| --- | --- | --- |
| v4 (vue, champs, secousse, lumière, capture) | **M0** | B1 à B5 (sur le faux), puis réel après M6, M9, M11 |
| v5 (versement, colorant, événements) | **M15** | C1 à C4 (sur le faux), puis réel après M16, M17, M21 |
| v6 (objectifs, grille, rotation) | **M23** | D1, D2, D4 (sur le faux), puis réel après M23, M24, M25 |

Codex vérifie la condition avant de commencer : `LIQUID_API_VERSION` dans `src/next/liquid/api.ts` doit valoir au moins la version
indiquée, et le faux (`src/next/liquid/fake.ts`) doit implémenter les méthodes citées. Sinon : ne pas commencer, le signaler.

### 1.2 File unique ordonnée

Deux missions au plus en même temps : une de la piste moteur, une de la piste interface. « Fichier partagé » signale les
missions qui modifient `src/next/ui/LiquidWorkshop.ts` : une seule à la fois. Une seule campagne GPU à la fois (verrou). Les
portes sont jouées par l'utilisateur ; Codex ne commence pas une mission d'une tranche suivante tant que la porte précédente
n'est pas tranchée, **sauf** les publications d'API et les missions marquées « avance possible ».

| Ordre | Mission | Taille | Modèle | Partagé | Dépend de |
| ---: | --- | --- | --- | --- | --- |
| 1 | **M0** · V2-API4 · API v4, faux et smoke L1 | M | Astra | non | — |
| 2 | **M1** · V2-11b · Flottaison exacte | L | Astra | non | M0 |
| 3 | A1 · V2-14d · Finitions de l'atelier et accès clavier | S | Sol | oui | — |
| 4 | A2 · V2-18 · Comparaison côte à côte | S | Sol | non | — |
| 5 | **M2** · V2-11c · Ballottement et convergence de la pression | M | Astra | non | M1 |
| 6 | A3 · V2-49a · Guide utilisateur T1 | S | Sol | non | — |
| 7 | **M3** · V2-10b · Endurance, rupture de barrage, paliers | M | Astra | non | M2 |
| 8 | A4 · V2-29a · Scènes T2 réalisables | S | Sol | non | — |
| 9 | **M4** · V2-13b · Surface lisse et contour contre la vitre | L | Astra | non | M0 |
| 10 | A5 · V2-27 · Barre de temps | M | Sol | oui | A1 |
| 11 | **M5** · V2-15 · Bac et décor | M | Astra | non | M4 |
| 12 | **M6** · V2-14e · Vue : sélection, `pickWorld`, `captureImage` | S | Astra | non | M0, M5 |
| — | **Porte T1 rejouée par l'utilisateur** | | | | M1 à M6 |
| 13 | A6 · V2-25a · Gravité libre | M | Sol | oui | A5 |
| 14 | **M7** · V2-12b · Rotation des sphères | M | Astra | non | M1 |
| 15 | A7 · V2-46a · Gestes tactiles | M | Sol | oui | A6 |
| 16 | **M8** · V2-12c · Boîtes, capsules et vrai canard | L | Astra | non | M7 |
| 17 | A8 · V2-17b · Vignettes | M | Sol | non | A4, M5 |
| 18 | **M9** · V2-20 · Champs de gravité et secousse | L | Astra | non | M0, M2 |
| 19 | A9 · V2-45a · Lien de partage | S | Sol | oui | A7 |
| 20 | **M10** · V2-21 · Rembobinage sans perte | L | Astra | non | M3 |
| 21 | B1 · V2-25b · Attracteurs et répulseurs | M | Sol | oui | M0 (faux), M9 (réel) |
| 22 | B2 · V2-28 · Secouer | S | Sol | oui | M0, M9 |
| 23 | **M11** · V2-22 · Caustiques v1 et lumière | XL | Astra | non | M4, M5 |
| 24 | B3 · V2-26 · Lumière | M | Sol | oui | M0, M11 |
| 25 | B4 · V2-45b · Capture d'image | S | Sol | oui | M6 |
| 26 | **M12** · V2-23 · Sous l'eau | L | Astra | non | M11 |
| 27 | B5 · V2-29b · Scènes T2 restantes | S | Sol | non | M9, M11, M12 |
| 28 | **M13** · V2-24 · Surface monde (prototype, avance possible) | XL | Astra | non | M4 |
| — | **Porte T2** | | | | M7 à M12, A5 à B5 |
| 29 | **M14** · V2-3A · Données des liquides sourcées | S | Astra | non | — (avance possible) |
| 30 | **M15** · V2-API5 · API v5 et faux | S | Astra | non | M14 |
| 31 | **M16** · V2-30 · Multi-matériaux et versement | L | Astra | non | M15 |
| 32 | C1 · V2-37 · Verser et matière | M | Sol | oui | M15 (faux), M16-M17 (réel) |
| 33 | **M17** · V2-31 · Colorants miscibles | M | Astra | non | M16 |
| 34 | **M18** · V2-32 · Sel et sucre | M | Astra | non | M16 |
| 35 | **M19** · V2-33 · Tension, adhésion, viscosité | XL | Astra | non | M16 |
| 36 | **M20** · V2-34 · Huile immiscible | XL | Astra | non | M19 |
| 37 | **M21** · V2-35 · Particules diffuses et événements | L | Astra | non | M16 |
| 38 | C2 · V2-39 · Audio procédural | M | Sol | non | M15 (faux), M21 (réel) |
| 39 | C3 · V2-38 · Rendu des particules diffuses | L | Astra | non | M21 |
| 40 | C4 · V2-3B · Contenu T3 | S | Sol | non | M14, M16 à M20 |
| 41 | **M22** · V2-36 · Porte G-RENDER, TAA, HDR | M | Astra | non | M13, C3 |
| — | **Porte T3 et G-RENDER** | | | | M14 à M22, C1 à C4 |
| 42 | **M23** · V2-API6 + V2-41 · Objectifs mesurables | M | Astra | non | — |
| 43 | **M24** · V2-40 · Monde extérieur et débordement | L | Astra | non | M23 |
| 44 | **M25** · V2-42 · Bac tournant, vidange, siphon | L | Astra | non | M24 |
| 45 | D1 · V2-44 · Défis | M | Sol | oui | M23 |
| 46 | D2 · V2-49b · Dix défis et guide final | M | Sol | non | D1, M24, M25 |
| 47 | D3 · V2-45c · Clip vidéo | L | Astra | oui | B4 |
| 48 | D4 · V2-47 · Mode Lab | M | Sol | oui | M23 |
| 49 | D5 · V2-46b · Mobile complet | M | Sol | oui | A7 |
| 50 | D6 · V2-48 · PWA | S | Sol | non | porte T3 |
| — | **Porte T4 et G-UX** | | | | |
| 51 | **M26** · V2-43 · Extensions de matière, une par une sur demande | M–L | Astra | non | porte T3 |
| 52 | **M27** · V2-50 · Vue coupe 2D | XL | Astra | non | porte T4 |
| 53 | **M28** · V2-51 · Second GPU | M | Astra | non | matériel fourni par l'utilisateur |
| 54 | D7 · V2-52 · Audit final | M | Sol | non | tout le reste |
| 55 | **M29** · V2-53 · Dossier G-SWITCH | M | Astra | non | M28, D7 ; **décision utilisateur** |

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

## 3. Piste moteur

### 3.0 Ce qu'il faut savoir du cœur avant toute mission moteur

À lire une fois, puis seulement les fichiers listés par chaque fiche.

- **Bac produit** (`src/next/liquid/productTank.ts`) : aquarium 0,60 (x) × 0,40 (y) × 0,40 (z) m, 18 cm d'eau, g = 9,81 m/s²,
  vitres de 8 mm. Le solveur traite **les six faces** du bac comme des parois (`cellSolid` dans `apic3d.wgsl`) : le haut est
  fermé dans la simulation, quel que soit `world.tankTopBoundary`.
- **Grille** (`src/next/liquid/apic/layout.ts`) : `dx = ∛(volume d'eau × 8 / budget)`, soit environ 17 mm à 64 k particules ;
  3 cellules de garde ; 8 particules par cellule (semis 2×2×2). Unités du shader : cellules et cellules/s ; `toCells`, `toMetres`.
- **Pas** (`ApicSim3d.encodeQuanta`) : quantum fixe 1/120 s, `substepsPerQuantum = 2`. Par sous-pas : `applyImpulses` (premier
  sous-pas seulement), `p2g` (atomiques entières en virgule fixe), `faces` (vitesses de faces, gravité, faces des corps à la
  vitesse du corps), `cells` (types : 0 air, 1 fluide, 2 paroi, 3 corps ; divergence), `pressureSweep` × 40 en rouge-noir SOR
  ω = 1,6 avec démarrage à chaud, `project` (gradient ; ghost fluid à la surface libre), `accumulateBodyForces` + `integrateBodies`
  si des corps existent, `g2p` (APIC + 50 % FLIP, borne de vitesse 4 m/s, particules repoussées hors des sphères).
- **Pression en unités du shader** : `project` fait `f -= dt (pHi − pLo)` ; au repos, cela compense la gravité, donc
  **∇p = gravité** (en cellules/s², par cellule). La pression croît vers le bas quand g pointe vers −y.
- **Surface libre** : `cellPhi` = distance à la particule la plus proche moins `phiRadiusCells` (0,55) ; `ghostTheta` place
  l'interface entre une cellule fluide et une cellule d'air.
- **Corps** (structure `Body`, 80 octets, partagée avec le rendu) : sphères seulement ; cellule « corps » si son centre est dans
  la sphère (voxélisation en escalier) ; force = somme des pressions extrapolées sur les faces fluide–corps ;
  `k = ρeau dx³ / m`, accélération = `k × force + gravité` ; contacts parois et sphère–sphère dans **une** invocation
  (ordre fixe, déterministe) ; saisie par cible (`grabTarget`, réactivité 12/s).
- **Runtime** (`src/next/liquid/runtime.ts`) : au plus 4 quanta par image (si l'affichage ralentit, la simulation ralentit,
  la physique ne change pas) ; relecture des corps toutes les 120 ms ; gestes agiter (impulsions), saisir, orbite.
- **Rendu** (`src/next/render/core/WaterRenderer.ts`, `water.wgsl`) : sprites de profondeur (rayon 0,7 dx) et d'épaisseur,
  3 itérations de lissage bilatéral séparable, composition plein écran avec le bac tracé analytiquement (carrelage, vitres,
  table, ciel), Fresnel, réfraction, Beer–Lambert (préréglage `pool`), sphères tracées.
- **Banc** : `src/next/dev/apicCheck.ts` (page `apicCheck.html`) mesure repos, impulsion, apesanteur, déterminisme
  (600 pas, deux exécutions comparées octet par octet) et flottaison (sphère r = 3 cm, densités 300/600/900/2700, immersion
  déduite de la hauteur d'eau = 99,5ᵉ centile des particules + ¼ de cellule). `scripts/liquid-spike.mjs --suite` le lance.
- **Antériorité utile** : `src/next/mpm/cutCellBodyProjection2d.ts`, `scripts/rf24-variational-ghost.mjs` (faces coupées et
  ghost fluid variationnel en 2D) ; `src/next/liquid/spike/scenes.ts` (`MARTIN_MOYCE`, période de ballottement, outils de
  mesure du banc V2-04) ; `src/next/water/radialGravity.ts` et `.wgsl` (profil `softened-quadratic-v1` des champs de gravité).

### M0 · V2-API4 · API v4, faux et smoke L1 — M — Codex (Astra / xhigh)

- **Journal :** `journal/T2.md` (le créer s'il n'existe pas, en-tête `# T2 — « Gravité et lumière »`).
- **Objectif observable :** la piste interface peut écrire les outils de T2 contre un faux complet ; le runtime réel annonce
  proprement ce qu'il ne sait pas encore faire ; un smoke GPU standard existe pour toutes les missions de rendu ; la suite
  liquide peut viser un autre serveur que `Water2D/dev`.
- **Écrit :** `src/next/liquid/api.ts`, `src/next/liquid/fake.ts`, `src/next/liquid/runtime.ts` (méthodes v4 : implémentation
  réelle de `bodyAt`/`zoom` déjà présents, refus `unsupported` pour le reste), `tests/nextLiquidApi.test.ts`,
  `tests/nextLiquidFake.test.ts` (créer si absent), `scripts/liquid-smoke.mjs`, `scripts/liquidSmokeCore.mjs`,
  `scripts/liquidSmokeCore.d.mts`, `tests/liquidSmoke.test.ts`, `scripts/liquid-spike.mjs` (option `--base` seulement),
  `docs/refonte-2026-10/PLAN-CODEX.md` (§5 : ligne de version de l'API liquide), journal T2.
- **Lit :** `src/next/liquid/{api,fake,runtime,capabilities}.ts`, `src/next/contracts/common.ts`, `src/next/scene-v2/types.ts`
  (`GravityField`), `scripts/measure-startup.mjs`, `scripts/gpu-lock.mjs`, `scripts/liquid-spike.mjs`, ce document §5.
- **Interdit :** shaders, `ApicSim3d.ts`, rendu.
- **Travail :**
  1. `LIQUID_API_VERSION = 4`. Ajouter à `LiquidRuntimeHandle`, avec commentaires de contrat d'une ligne :
     `bodyAt(css: Vec2): string | null`, `zoom(factor: number): void`, `pickWorld(css: Vec2): Vec3 | null`,
     `setSelection(id: string | null): Result<void>`, `setFields(fields: readonly FieldSpec[]): Result<void>`,
     `setShake(shake: ShakeSpec | null): Result<void>`, `setLight(light: LightSpec): Result<void>`, `light(): LightSpec`,
     `captureImage(): Promise<Result<Blob>>`. Types `FieldSpec`, `ShakeSpec`, `LightSpec` exactement comme au §5.1, plus
     `DEFAULT_LIGHT` (soleil azimut 35°, élévation 55°, 5 600 K, intensité 1, sans spot) et les bornes `LIQUID_LIMITS.fields`,
     `.shake`, `.light` du §5.1, avec validateurs purs `checkFields`, `checkShake`, `checkLight`.
  2. **Faux** : implémente tout de façon déterministe ; `pickWorld` renvoie le point du plan d'eau au repos sous un pointeur
     dans un repère fictif documenté ; `captureImage` renvoie un PNG 2×2 constant ; `setShake`, `setFields`, `setLight`
     enregistrent la valeur (accesseurs de test `fake.fields`, `fake.shake`) ; refus si la capacité correspondante n'est pas
     annoncée ; option `capabilities` inchangée.
  3. **Runtime** : `bodyAt`, `zoom` existants exposés par l'interface ; `setSelection` mémorise l'id (le rendu viendra en M6) ;
     les autres renvoient `refusal('unsupported', '<méthode> arrives with <mission>')` ; `light()` renvoie `DEFAULT_LIGHT`.
  4. **Tests de contrat** : les mêmes cas tournent contre le faux et contre un double minimal du runtime (sans GPU) pour les
     refus ; bornes et validateurs.
  5. **`scripts/liquid-smoke.mjs`** : `--base`, `--routes calme,lacher-balle,vagues` (ids d'expérience), `--seconds 8`,
     `--out output/liquid-smoke/<horodatage>` ; sous verrou `liquid-smoke` ; Chrome `--headed --enable-unsafe-webgpu` 1280×800 ;
     par route : attendre la fin du chargement, laisser tourner `--seconds`, capturer le rectangle du canevas, relever erreurs
     GPU (`uncapturederror` remonté par la page) et de page ; JSON + PNG ; code 1 à la moindre erreur. Cœur pur testé
     (options, verdict).
  6. `liquid-spike.mjs` : option `--base <url>` (défaut inchangé `http://127.0.0.1:4186`), rien d'autre.
- **Acceptation :** tests de contrat et du cœur du smoke ; L0 ; un run du smoke sous verrou sur `refonte/v2` (trois routes,
  zéro erreur), chemin des captures dans le rapport ; `tests/nextLiquidWorkshop.test.ts` et `tests/nextBodyInspector.test.ts`
  inchangés et verts ; propriété avec un `--allow` par fichier écrit.
- **Pièges :** l'atelier type le runtime en classe `LiquidRuntime` : toute méthode ajoutée à l'interface doit exister dans la
  classe, sinon le typage casse ; ne pas déplacer `bodyAt`/`zoom`, seulement les déclarer dans l'interface.

### M1 · V2-11b · Flottaison exacte — L — Codex (Astra / xhigh)

- **Décision utilisateur du 17 octobre 2026 :** requalification autorisée avec la surface φ=0 et une balle neutre de densité exactement égale à celle de l'eau ; tous les seuils ci-dessous sont conservés. Cette décision remplace les références de mesure antérieures, sans modifier la densité du liquide ni ajouter de force.
- **Journal :** `journal/T1.md`.
- **Objectif observable :** une balle de pin flotte enfoncée à la bonne hauteur ; la suite mesure une immersion à l'équilibre
  égale à ρcorps/ρeau à ±5 % relatifs pour 300, 600 et 900 kg/m³ ; une balle neutre (ρcorps = ρeau de la scène) reste à sa profondeur.
- **Écrit :** `src/next/liquid/apic/apic3d.wgsl`, `src/next/liquid/apic/ApicSim3d.ts`, `src/next/liquid/apic/layout.ts`
  (champ de palier `bodyForceModel` seulement), `src/next/liquid/apic/bodyGeometry.ts` (nouveau, pur),
  `tests/nextApicBodyGeometry.test.ts`, `src/next/dev/apicCheck.ts`, journal T1.
- **Lit :** fichiers écrits, `src/next/liquid/productTank.ts`, `src/next/render/core/water.wgsl` (structure `Body` seulement, à ne
  pas casser), `src/next/mpm/cutCellBodyProjection2d.ts`, `scripts/rf24-variational-ghost.mjs`, §3.0.
- **Interdit :** rendu, runtime, API, toute force d'Archimède ajoutée (la flottaison doit rester **émergente** de la pression).
- **Diagnostic d'abord (obligatoire, chiffres dans le rapport) :**
  1. `bodyGeometry.ts` : `voxelVolumeCells(centerCells, radiusCells)` reproduit exactement le test de `bodyAt` du shader
     (centre de cellule dans la sphère). Tableau dans le rapport : volume voxélisé / volume vrai pour r = 1,47 et 1,76 cellule
     (balles de 2,5 et 3 cm à 64 k) et 12 positions de centre sous-cellule. Hypothèse à confirmer : l'écart dépasse 10 % et
     varie avec la position.
  2. **Sonde de force** dans `apicCheck.ts`, scénario `?scenario=force-probe` : corps tenu immobile (`held`, cible = sa
     position) à des enfoncements de 0, ¼, ½, ¾ et 1 diamètre ; relever la force de pression et la comparer à
     `ρ g V_immergé` analytique (calotte sphérique). Pour relire la force, ajouter un tampon `bodyForceLast` (un `vec4f` par
     corps, nouvelle liaison) écrit par `integrateBodies` **avant** la remise à zéro ; ne pas toucher la structure `Body`.
- **Correction :**
  3. **Prolongement de la pression** : nouveau tampon `pressureExt` (une valeur par cellule) et noyau `extendPressure` lancé après
     les balayages de pression. Cellules fluides : copie. Cellules d'air voisines d'une cellule fluide : valeur fantôme
     `p_fluide × (1 − 1/θ)` avec le `ghostTheta` du solveur (la pression s'annule donc à l'interface). Cellules corps : passes
     successives (au plus `ceil(rayon max en cellules) + 1`, borné à 16) remplissant chaque cellule corps dont au moins un voisin
     est rempli par la moyenne, sur ces voisins, de `p(voisin) + gravité · (c − voisin)` (∇p = gravité). Ordre de lecture et
     d'écriture en double tampon par passe : aucune course.
  4. **Force par quadrature de surface** : noyau `bodySurfaceForces`, **un groupe de travail de 256 invocations par corps**.
     Points de Fibonacci sur la sphère (`N = 256`), `x_q = c + r n_q`, aire `A_q = 4π r² / N` (cellules²) ; `p_q` = interpolation
     trilinéaire de `pressureExt` aux centres de cellules (`x − 0,5`) ; point hors du domaine ou dans une paroi : utiliser la
     cellule non paroi la plus proche. Force `F = −Σ p_q n_q A_q`, réduite par arbre à ordre fixe en mémoire partagée,
     écrite en flottant dans un tampon `bodySurfaceForce`. `integrateBodies` utilise cette force quand
     `bodyForceModel === 'surface'`, l'ancienne somme de faces sinon. Défaut produit : `'surface'` une fois l'acceptation tenue.
     Contrôle d'unités à écrire en commentaire et à tester : pression hydrostatique pure ⇒ `F = −gravité × V_immergé` (cellules),
     donc `a = k F + g` s'annule exactement quand `ρcorps V = ρeau V_immergé`.
  5. **Mesure de la surface**, révisée par décision utilisateur : moyenne des traversées verticales linéaires φ < 0 → φ ≥ 0,
     sur les colonnes à plus de 3 r du corps. Mesurer le zéro géométrique sans la borne θ ≥ 0,1 du stencil de pression ;
     placer également la sonde tenue depuis cette référence. Conserver dans le JSON le centile local + ¼ de cellule et
     l'ancienne estimation globale pour comparaison ; aucun repli silencieux vers ces valeurs si φ est invalide ou absent.
  6. Tests ajoutés au banc : `?densities=300,600,900,neutral,2700&radii=0.025,0.03,0.04` ; `neutral` prend exactement
     `scene.fluidMaterials[0].densityKgPerM3` (998,2 kg/m³ dans le bac actuel), puis mesure sa dérive sur 6 s.
- **Acceptation :**

  | Critère | Seuil | Vérification |
  | --- | --- | --- |
  | Immersion r = 3 cm et r = 4 cm, ρ = 300/600/900 | ±5 % relatifs | suite (`floating[].relativeError`) |
  | Immersion r = 2,5 cm | rapportée ; ±8 % relatifs au plus | idem |
  | Sonde de force aux cinq enfoncements | ±5 % de ρgV_immergé dès ½ diamètre ; rapportée en dessous | `force-probe` |
  | Balle neutre ρcorps = ρeau de la scène | dérive verticale < 5 mm en 6 s | suite |
  | Granite 2 700 kg/m³ | repose au fond (`onFloor`) | suite |
  | Volume voxélisé | tableau du diagnostic dans le rapport | test pur |
  | Non-régression §0.5 et déterminisme | | suite avant/après |
  | Coût ajouté | ≤ 0,3 ms par quantum à 64 k avec 8 corps | suite, scénario 8 corps |

- **Repli si le seuil n'est pas tenu après deux tentatives :** (a) N = 512 ; (b) faces coupées : fractions ouvertes des faces
  fluide–corps calculées analytiquement (aire de la face hors de la sphère) et poids variationnels dans `pressureSweep` et
  `project` (Batty, Bertails et Bridson 2007), d'après l'antériorité 2D citée ; (c) arrêt et diagnostic avec la sonde de force.
- **Pièges :** les cellules corps gardent `pressure = 0` pour le solveur : ne jamais écrire `pressureExt` dans `pressure`
  (le démarrage à chaud en serait faussé) ; corps près d'une paroi : la quadrature lit des cellules de garde ; corps tenu
  (`held`) : la force est calculée mais ignorée, comme aujourd'hui ; le rendu lit `bodies` en lecture seule, le laisser intact.

### M2 · V2-11c · Ballottement et convergence de la pression — M — Codex (Astra / xhigh)

- **Journal :** `journal/T1.md`.
- **Objectif observable :** une vague dans le bac garde sa période naturelle : premier mode du bac produit à ±5 % de la théorie,
  amplitude moins amortie ; l'eau au repos reste immobile.
- **Écrit :** `src/next/liquid/apic/apic3d.wgsl`, `src/next/liquid/apic/ApicSim3d.ts`, `src/next/liquid/apic/layout.ts`
  (`DEFAULT_TIER`, nouveaux champs de palier), `src/next/dev/apicCheck.ts`, `tests/nextApicLayout.test.ts`, journal T1.
- **Lit :** §3.0, `src/next/liquid/spike/scenes.ts` (mesure de période du banc V2-04, à réutiliser), `docs/refonte-2026-10/decisions/solveur-v2.md`.
- **Référence théorique (calculée par Claude, à recontrôler dans un test pur) :** L = 0,60 m, h = 0,18 m, k = π/L,
  ω² = g k tanh(k h) ⇒ **T₁ ≈ 1,02 s** ; fenêtre ±5 % : 0,970 à 1,073 s.
- **Travail :**
  1. Scénario `?scenario=slosh` : bac produit, gravité inclinée `[1,0, −9,81, 0]` pendant 0,5 s puis rétablie ; mesurer la
     différence de niveau entre les quarts gauche et droit du bac à chaque quantum pendant 6 s ; période par passages par zéro
     (ignorer la première demi-période), rapport d'amplitude 2ᵉ moitié / 1ʳᵉ.
  2. **Mesure du résidu** : noyau de diagnostic qui calcule `max |divergence|` des cellules fluides après `project`, réduit à
     ordre fixe, relu dans le banc. Tableau résidu / période / coût pour 40, 80, 160 balayages.
  3. Selon le tableau :
     - si la période s'améliore nettement avec les balayages, la non-convergence est la cause : réaliser un **préconditionneur
       multigrille** (V-cycle géométrique sur la grille cellulaire, lissage rouge-noir, prolongement trilinéaire, mêmes règles de
       ghost fluid au niveau fin ; McAdams, Sifakis et Teran 2010) ou un gradient conjugué préconditionné à réductions
       déterministes ; viser un résidu relatif ≤ 1e-3 à coût ≤ 6 ms par quantum à 64 k ;
     - sinon, agir sur le transport : `flipRatio` 0,5 → 0,7 avec une réduction de FLIP près de la surface (cellules à φ > −1),
       `phiRadiusCells` (0,45 à 0,65), et mesurer.
  4. Garder les réglages retenus dans `DEFAULT_TIER`, avec un commentaire qui cite la mesure.
- **Acceptation :** période dans [0,970 ; 1,073] s ; amplitude 2ᵉ moitié / 1ʳᵉ ≥ 0,6 ; repos et déterminisme intacts ; coût
  ≤ 6 ms par quantum à 64 k ; flottaison de M1 toujours dans sa tolérance ; tableau complet dans le rapport.
- **Pièges :** un multigrille doit traiter les cellules corps (type 3) et parois comme Neumann et l'air comme Dirichlet au
  niveau grossier, sinon la flottaison dérive ; ne pas laisser un balayage dépendre de l'ordre des invocations.

### M3 · V2-10b · Endurance, rupture de barrage, paliers de capacité — M — Codex (Astra / xhigh)

- **Journal :** `journal/T1.md`.
- **Objectif observable :** le moteur tourne 20 minutes sans valeur non finie ni dérive ; la rupture de barrage suit la référence ;
  une machine plus faible reçoit un budget de particules plus petit, choisi **à la création**, jamais selon la cadence.
- **Écrit :** `src/next/dev/apicCheck.ts`, `src/next/liquid/apic/layout.ts` (`TIERS`), `src/next/liquid/tier.ts` (nouveau, pur),
  `src/next/liquid/runtime.ts` (choix du palier au démarrage), `tests/nextLiquidTier.test.ts`, journal T1.
- **Lit :** `src/next/liquid/spike/scenes.ts` (`MARTIN_MOYCE`, `damBreakError` ou équivalent), `src/next/runtime/**`
  (calibration GPU existante, si elle s'y trouve : `GpuCalibration`), §3.0.
- **Travail :**
  1. Scénario `longrun` : 20 minutes simulées à 64 k (pas d'horloge murale), agitation déterministe toutes les 2 s (impulsions
     à motif fixe), relevés toutes les 60 s : non finis, niveau, vitesse p99, énergie cinétique. Lancé en lots, sans bloquer
     l'onglet.
  2. Scénario `dam` : colonne a = 0,12 m de large et 0,24 m de haut au bord gauche du bac produit (scène construite dans le banc,
     sans toucher au contenu), front mesuré chaque quantum ; erreur par rapport à `MARTIN_MOYCE` pour T ≤ 2,5.
  3. `TIERS` : `low` 32 k, `default` 64 k, `high` 128 k (sous-pas et balayages inchangés sauf mesure). `chooseTier(adapterInfo,
     limits, override)` pur : `?tier=` dans l'URL prioritaire ; sinon `low` si `maxStorageBufferBindingSize` < 128 Mo ou adaptateur
     de repli (`isFallbackAdapter`) ; sinon `default`. Le palier choisi figure dans `LiquidStatus` via un champ **existant**
     (`particles`) et dans les journaux du banc ; aucun changement de palier après la création.
- **Acceptation :** 20 min sans non fini, dérive ≤ 1 % ; rupture : erreur ≤ 10 % pour T ≤ 2,5 (sinon chiffres et diagnostic,
  sans assouplir) ; `chooseTier` testé ; L0 ; suite avant/après.
- **Pièges :** un run de 20 minutes simulées dure plusieurs minutes réelles : prendre le verrou pour la durée exacte et le
  rendre ensuite ; `liquid-spike.mjs` a un délai par défaut de 1 200 s, le passer en argument.

### M4 · V2-13b · Surface lisse et contour contre la vitre — L — Codex (Astra / xhigh)

- **Journal :** `journal/T1.md`.
- **Objectif observable :** au repos, l'eau est lisse (plus de froissement régulier) ; vue de côté, la ligne d'eau sur la vitre est
  nette au lieu d'un dégradé cyan ; une hauteur de surface par colonne est publiée pour les missions suivantes.
- **Écrit :** `src/next/liquid/apic/apic3d.wgsl` (noyau `surfaceHeight`), `src/next/liquid/apic/ApicSim3d.ts`
  (`surfaceView(): SurfaceHeightView`), `src/next/render/core/WaterRenderer.ts`, `src/next/render/core/water.wgsl`,
  `src/next/render/core/surfaceMetrics.ts` (nouveau, pur), `tests/nextRenderSurfaceMetrics.test.ts`, `src/next/dev/waterView.ts`,
  `src/next/liquid/runtime.ts` (passer la vue de surface au rendu), journal T1.
- **Lit :** §3.0, `src/next/dev/waterView.html`, `src/next/render/core/math.ts`.
- **Travail :**
  1. **Champ de hauteur** : texture `r32float` de `nx × nz` (dimensions de la grille) remplie à chaque quantum par `surfaceHeight` :
     pour chaque colonne, hauteur de l'interface la plus haute = cellule fluide la plus haute + `θ` (même `ghostTheta`), en
     mètres ; −1 si la colonne est vide. `SurfaceHeightView { texture, dims, originMetres, dxMetres }`.
  2. **Mesure avant correction** (outil `surfaceMetrics.ts`, appliqué aux sorties de la vue de diagnostic des normales de
     `waterView`) : écart angulaire moyen des normales à la verticale sur la moitié centrale de la surface visible, bac au repos
     depuis 5 s, caméra par défaut, 1280×800. Rapporter la valeur « avant ».
  3. **Lissage** : remplacer le bilatéral séparable par le filtre à plage étroite de Truong et Yuksel (2018, « A Narrow-Range
     Filter for Screen-Space Fluid Rendering »), noyau dimensionné par le rayon projeté, seuils de plage relatifs à la
     profondeur ; si l'écart angulaire reste > 2°, ajouter un lissage par flux de courbure borné (van der Laan et al. 2009) ou
     augmenter le rayon des sprites de surface seulement.
  4. **Ligne d'eau sur la vitre** : dans `compositeFs`, pour un rayon caméra qui entre dans le bac par une vitre, marcher le
     champ de hauteur (pas ½ dx) jusqu'à trouver l'entrée dans l'eau ; appliquer Fresnel verre–eau, réfraction et absorption sur
     le trajet dans l'eau ; le SSFR reste utilisé pour la surface vue d'en haut et pour les gerbes au-dessus du niveau.
  5. Vue de diagnostic `debugView = 3` : normales en couleur, pour la mesure.
- **Acceptation :** écart angulaire moyen au repos < 2° (avant/après dans le rapport) ; profil de luminance perpendiculaire à
  la ligne d'eau : transition sur ≤ 3 pixels à 1280×800 (mesure sur capture, outil pur testé) ; L1 sous verrou (trois routes) ;
  coût du rendu relevé (avant/après, chronomètre de soumission, ou requêtes d'horodatage si `timestamp-query` est disponible) ;
  captures avant/après jointes.
- **Pièges :** le champ de hauteur doit être lu après le dernier sous-pas du quantum ; en gravité inversée ou nulle la
  « hauteur » n'a pas de sens : le rendu revient au SSFR seul quand `|g| < 0,5` ou que g ne pointe pas vers −y (testé).

### M5 · V2-15 · Bac et décor — M — Codex (Astra / xhigh)

- **Journal :** `journal/T1.md`.
- **Objectif observable :** vitre épaisse biseautée et réfractive, cadre fin et sombre, sol neutre, éclairage d'ambiance doux,
  ombre douce du bac sur la table ; le cadre ne domine plus l'image.
- **Écrit :** `src/next/render/core/water.wgsl`, `src/next/render/core/WaterRenderer.ts`, `src/next/render/core/scene/**`
  (nouveau : paramètres du décor, environnement), tests purs du décor, journal T1.
- **Lit :** §3.0, `DESIGN.md`, captures de la porte T1 (`output/v2-14c/`), `docs/refonte-2026-10/bilan-2026-10-16.md` §4.
- **Travail :** verre d'indice 1,5 et 8 mm (valeur du bac produit), biseau de 1 mm aux arêtes (normale arrondie analytique),
  même modèle de Fresnel que la surface ; cadre en profilé 6 mm gris anthracite mat ; table gris neutre clair ; ciel = dégradé
  doux + deux sources étendues (fenêtre, plafonnier) ; ombre de contact du bac par occlusion analytique d'une boîte sur un plan ;
  tous les paramètres dans `scene/` avec valeurs commentées.
- **Acceptation :** masque de diagnostic « cadre » : ≤ 3 % des pixels à la caméra par défaut 1280×800 (mesuré) ; L1 ; captures
  avant/après des six scènes de porte ; verdict visuel réservé à l'utilisateur à la porte T1.

### M6 · V2-14e · Vue : sélection, `pickWorld`, `captureImage` — S — Codex (Astra / xhigh)

- **Journal :** `journal/T1.md`.
- **Objectif observable :** la balle sélectionnée est soulignée d'un liseré dans l'image ; un clic sur l'eau donne le point
  réel de la surface (pour poser des objets et des champs) ; « Photo » produit un PNG de la vue.
- **Écrit :** `src/next/liquid/runtime.ts`, `src/next/render/core/WaterRenderer.ts`, `src/next/render/core/water.wgsl`,
  `src/next/liquid/capture.ts` (nouveau, pur : conversion BGRA/RGBA, alignement des lignes à 256 octets),
  `tests/nextLiquidCapture.test.ts`, journal T1.
- **Lit :** `src/next/liquid/api.ts` (v4), `src/next/liquid/apic/ApicSim3d.ts` (`surfaceView` de M4).
- **Travail :** `setSelection` → uniforme `selectedSlot` (−1 sinon) → liseré de 2 px en espace écran sur la sphère concernée,
  couleur d'accent des jetons passée en uniforme ; `pickWorld` = intersection du rayon caméra avec le champ de hauteur (marche
  ½ dx), sinon le fond du bac, sinon `null` ; `captureImage` : rendre une image dans une texture `rgba8unorm` de la taille du
  canevas avec `COPY_SRC`, `copyTextureToBuffer` aligné, conversion pure, encodage par `OffscreenCanvas.convertToBlob('image/png')`.
- **Acceptation :** tests purs (alignement, échange de canaux, image 3×2 de référence) ; L1 avec une capture produite par
  `captureImage` comparée à la capture d'écran (écart moyen par canal < 3/255) ; L0.

### Porte T1 rejouée

Après M1 à M6 : Codex met à jour `docs/refonte-2026-10/portes/T1.md` (mesures nouvelles, limites restantes, captures) et
s'arrête. **L'utilisateur** joue et tranche.

### M7 · V2-12b · Orientation, couple et boîtes — L — Codex (Astra / xhigh)

- **Journal :** `journal/T2.md`.
- **Objectif observable :** des cubes flottent et tournent ; un cube léger reste face vers le haut ; un cube de densité moyenne
  bascule de lui-même ; la balle et le cube se cognent correctement.
- **Écrit :** `src/next/liquid/apic/apic3d.wgsl`, `src/next/liquid/apic/ApicSim3d.ts`, `src/next/liquid/apic/bodyGeometry.ts`,
  `src/next/liquid/runtime.ts` (`addBody` accepte `box`), `src/next/render/core/water.wgsl` (tracé des boîtes orientées),
  `src/next/render/core/WaterRenderer.ts`, `tests/nextApicBodyGeometry.test.ts`, `src/next/dev/apicCheck.ts`, journal T2.
- **Lit :** §3.0, M1 (quadrature), `src/next/water/massAwareBodyCollision.ts` (contacts pondérés par les masses).
- **Travail :**
  1. Tampon séparé `bodyPose` : quaternion (`vec4f`) et vitesse angulaire (`vec4f`, w = forme : 0 sphère, 1 boîte) par corps ;
     la structure `Body` garde son rôle (`posRadius.w` = rayon englobant).
  2. `bodyAt` du shader généralisé par distance signée locale (sphère, boîte orientée) ; vitesse de face = `v + ω × (x − c)`.
  3. Quadrature de surface de la boîte : 6 faces × 8 × 8 points ; couple `τ = Σ (x_q − c) × (−p_q n_q A_q)` réduit à ordre fixe.
  4. Inertie : boîte de demi-côté s : `I = (2/3) m s²` (cube) ; intégration de l'orientation par quaternion normalisé, ordre fixe.
  5. Contacts : coins de la boîte contre les parois (restitution et frottement de Coulomb simple, μ = 0,4) ; corps–corps par
     approximation en sphères (≤ 8 sphères par boîte), écrite comme approximation dans le code et le rapport.
  6. Particules repoussées hors des boîtes dans `g2p` (distance signée).
- **Acceptation :** cube de 150 kg/m³ : immersion 15 % ±5 % relatifs et face vers le haut stable 10 s ; cube de 500 kg/m³ : constat
  filmé de l'orientation d'équilibre, comparé à une source sur la stabilité des corps flottants citée par Codex ; sphères :
  toutes les mesures de M1 inchangées ; déterminisme ; L1 ; L0.

### M8 · V2-12c · Capsules et vrai canard — M — Codex (Astra / xhigh)

- **Journal :** `journal/T2.md`.
- **Objectif observable :** le canard n'est plus une sphère : un proxy composé (capsule pour le corps, sphère pour la tête) flotte
  haut sur l'eau et se redresse.
- **Écrit :** mêmes fichiers que M7, plus `src/next/content/scenes/canard.json` (forme du canard, avec `--allow` explicite).
- **Travail :** capsule (segment + rayon, distance signée, quadrature cylindre + deux hémisphères, inertie analytique) ; corps
  composé de deux primitives rigidement liées (une entrée `Body`, deux primitives dans `bodyPose` étendu ou tampon dédié) ;
  densité du canard : valeur de jeu 350 kg/m³ déjà étiquetée dans la scène.
- **Acceptation :** le canard se redresse depuis une position couchée en < 5 s ; immersion conforme à la densité à ±5 % relatifs
  (volume du proxy) ; L1 ; captures.
- **Hors périmètre :** rendu du maillage `canard_vinyle.glb` (mission séparée sur demande de l'utilisateur).

### M9 · V2-20 · Champs de gravité et secousse — L — Codex (Astra / xhigh)

- **Journal :** `journal/T2.md`.
- **Objectif observable :** « Planète d'eau » tourne sur le nouveau moteur (l'eau s'arrondit autour d'un attracteur) ; on secoue le
  bac horizontalement ou verticalement ; à la fréquence propre, la vague grandit.
- **Écrit :** `src/next/liquid/apic/apic3d.wgsl`, `src/next/liquid/apic/ApicSim3d.ts`, `src/next/liquid/forces/**` (nouveau, pur :
  emballage des champs, phase de secousse), `src/next/liquid/runtime.ts` (`setFields`, `setShake`, capacités `gravity-fields` et
  `shake`, champs de la scène appliqués au démarrage), `src/next/liquid/capabilities.ts`, `src/next/render/core/WaterRenderer.ts`
  et `water.wgsl` (décalage d'affichage du bac secoué), `tests/nextLiquidForces.test.ts`, `tests/nextCapabilities.test.ts`,
  `tests/nextPlayModel.test.ts`, `src/next/dev/apicCheck.ts`, journal T2.
- **Lit :** `src/next/water/radialGravity.ts`, `radialGravity.wgsl` (profil exact à porter), `src/next/scene-v2/types.ts`
  (`GravityField`), §3.0.
- **Travail :**
  1. **Champs** : tampon de 4 champs au plus ; dans `faces`, l'accélération ajoutée à chaque face devient
     `gravité + Σ champs(position de la face)` avec le profil `softened-quadratic-v1` **porté à l'identique** de
     `radialGravity.wgsl` (test pur qui compare les deux implémentations CPU sur 1 000 points) ; les corps reçoivent le champ
     au centre.
  2. **Secousse dans le repère du bac** : le bac est rigide et translaté ; dans son repère, la secousse équivaut à une gravité
     uniforme variable `g_eff(t) = g + A ω² sin(ω t) ê` (ê = axe). `t` vient d'un **compteur de sous-pas** sur le GPU (tampon
     `clock`, incrémenté par un noyau d'une invocation au début de chaque sous-pas), jamais de l'horloge murale. Le rendu
     translate le bac, l'eau et les corps de `A sin(ω t)` selon ê (uniforme d'affichage calculé depuis `completedTicks`).
  3. Bornes : `LIQUID_LIMITS.shake` ; `setShake(null)` arrête au sous-pas suivant (phase remise à zéro).
  4. `runtimeFor` : APIC annonce `gravity-fields` et `shake` ; « Planète d'eau » passe sur APIC (tests de routage mis à jour) ;
     l'ancien aperçu reste disponible sur `#/water` jusqu'à T5.
  5. Banc : `zero-g` (goutte libre au centre, apesanteur, impulsions internes opposées) ; `attractor` ; `resonance` (A = 2 mm,
     fréquences 0,8 / 0,9 / 0,98 / 1,05 / 1,2 Hz, amplitude de ballottement après 8 s) ; `faraday` (vertical, 5 à 7 Hz,
     A ≤ 5 mm, enregistrement d'une séquence de captures).
- **Acceptation :** apesanteur : `|Σ m v| / Σ m |v|` ≤ 1e-4 avant tout contact avec les parois ; attracteur central : l'eau se
  rassemble sans vitesse > 1 m/s ni non fini sur 20 s ; résonance : pic à 0,98 Hz ±5 % ; Faraday : constat qualitatif filmé
  (ondes à la moitié de la fréquence d'excitation attendues ; à 17 mm de maille, les longueurs d'onde < 5 cellules ne sont pas
  résolues, l'écrire) ; déterminisme avec secousse ; L1 ; L0.

### M10 · V2-21 · Rembobinage sans perte — L — Codex (Astra / xhigh)

- **Journal :** `journal/T2.md`.
- **Objectif observable :** on revient jusqu'à 10 s en arrière ; rejouer donne exactement la même eau.
- **Écrit :** `src/next/liquid/rewind/**` (nouveau : anneau, journal de commandes, pur pour la logique), `src/next/liquid/apic/ApicSim3d.ts`
  (copies GPU à GPU d'instantané, sans relecture CPU), `src/next/liquid/runtime.ts` (`rewind`, `rewindAvailableSeconds`, capacité
  `rewind`), `tests/nextLiquidRewind.test.ts`, `src/next/dev/apicCheck.ts`, journal T2.
- **Lit :** §3.0, `src/next/contracts/snapshot.ts`, `src/next/contracts/time.ts`.
- **Travail :**
  1. **Instantanés GPU** toutes les 120 ticks (1 s) dans un anneau de 11 emplacements : particules, pression (démarrage à chaud),
     corps, pose des corps, horloge de secousse, plus l'état CPU (gravité, champs, secousse, spécifications des corps, tick).
     Taille estimée à 64 k : ≈ 5,4 Mo par instantané, ≈ 60 Mo au total ; la taille réelle est calculée et refusée proprement
     (capacité `rewind` non annoncée) si elle dépasse 25 % de `maxBufferSize` cumulé ou un plafond de 128 Mo.
  2. **Journal des commandes par tick** : chaque écriture qui modifie l'état (impulsions, gravité, champs, secousse, ajout,
     retrait, densité, saisie, déplacement de saisie, remontée) est consignée **avec le tick où elle prend effet** et ses octets
     exacts. Les impulsions sont aujourd'hui appliquées au premier sous-pas de l'appel suivant à `encodeQuanta` : le tick consigné
     est `completedTicks` au moment de l'encodage. Les écritures de corps passent par `updateBody` (asynchrone) : consigner
     l'enregistrement complet écrit et le tick de l'écriture.
  3. `rewind(s)` : tick cible = tick courant − arrondi au quantum de `s × 120` ; restaurer l'instantané le plus récent ≤ cible,
     rejouer le journal en encodant les quanta par lots de 10 jusqu'à la cible, puis rester en pause ; tronquer le futur du
     journal. Pendant le rejeu, la phase reste `ready` et l'interface montre un état « rembobinage » via `TimeControl`
     (champ existant `paused`).
- **Acceptation :** test pur de l'anneau et du journal ; banc `rewind-identity` : 15 s avec agitation, saisie et changement de
  gravité, rembobinage de 10 s, rejeu jusqu'au même tick : **état binairement identique** (particules, pression, corps) ;
  mémoire affichée dans le rapport ; L0.
- **Pièges :** toute écriture d'état hors journal casse l'identité (le test doit la détecter) ; les relectures de corps toutes
  les 120 ms ne modifient rien et ne sont pas journalisées.

### M11 · V2-22 · Caustiques v1 et lumière — XL — Codex (Astra / xhigh)

- **Journal :** `journal/T2.md`.
- **Objectif observable :** des nappes lumineuses dansent au fond du bac et suivent les vagues ; déplacer le soleil les déplace.
- **Écrit :** `src/next/render/core/caustics/**` (nouveau), `src/next/render/core/WaterRenderer.ts`, `src/next/render/core/water.wgsl`,
  `src/next/liquid/runtime.ts` (`setLight`, `light`, capacité `caustics`), `tests/nextRenderCaustics*.test.ts`, journal T2.
- **Lit :** `SurfaceHeightView` (M4), §3.0, Evan Wallace « Rendering Realtime Caustics in WebGL » (2016) pour la méthode du rapport
  d'aires, Frisvad (2014) si besoin.
- **Travail :**
  1. **Maillage de surface** : grille de `nx × nz` sommets lus dans le champ de hauteur ; normales par différences centrées.
  2. **Réfraction** : pour chaque sommet, rayon solaire réfracté (Snell, n = 1,333) et projeté sur le fond du bac (plan
     `tank.min.y`) ; les rayons qui sortent par une vitre sont projetés sur la vitre (version 1 : fond seulement, vitres
     dans une version suivante si le coût le permet).
  3. **Dépôt** : rendu des triangles réfractés dans une texture d'éclairement `r16float` (512×512 sur l'empreinte du fond),
     mélange additif, intensité = aire du triangle avant réfraction / aire après (méthode de Wallace) × transmission de Fresnel
     × `cos θi` ; dérivées écran pour l'aire.
  4. **Ombrage** : le carrelage du fond multiplie son éclairage direct par la texture ; absorption de Beer–Lambert sur le trajet
     surface–fond.
  5. `LightSpec` : soleil (azimut, élévation, température de couleur → couleur linéaire par approximation de Planck citée,
     intensité) ; spot reporté à une version suivante (refus `unsupported` si `spot` non nul).
- **Acceptation :** eau plane : éclairement du fond uniforme et égal à `E cos θi T(θi)` × absorption à ±10 % (test numérique
  sur la texture relue, trois élévations) ; motif qui suit une vague (séquence capturée) ; coût par passe relevé ; L1 ; captures
  soleil haut et rasant.

### M12 · V2-23 · Sous l'eau — L — Codex (Astra / xhigh)

- **Journal :** `journal/T2.md`.
- **Objectif observable :** on plonge la caméra dans le bac ; vu d'en dessous, le dehors tient dans un disque (fenêtre de Snell),
  au-delà la surface est un miroir ; la lumière forme des faisceaux.
- **Écrit :** `src/next/render/core/underwater/**`, `WaterRenderer.ts`, `water.wgsl`, `src/next/render/core/math.ts` (caméra qui
  peut entrer dans le bac), `src/next/liquid/runtime.ts` (capacité `underwater`, zoom qui autorise l'entrée dans le bac),
  tests purs, journal T2.
- **Travail :** milieu de la caméra déterminé par le champ de hauteur à `(x, z)` de l'œil ; sous l'eau : réfraction eau→air avec
  réflexion totale au-delà de `asin(1/1,333) ≈ 48,6°`, absorption le long du rayon de vue, faisceaux volumétriques par
  échantillonnage de la texture de caustiques le long du rayon (16 pas, tramés) ; transition sans saut d'exposition ni
  d'orientation au franchissement (mélange sur ½ dx autour de la surface).
- **Acceptation :** angle de la fenêtre mesuré sur capture : 48,6° ±1° ; franchissement filmé sans saut ; L1 ; captures dessus/dessous.

### M13 · V2-24 · Surface monde (prototype) — XL — Codex (Astra / xhigh) — avance possible

- **Journal :** `journal/T2.md`.
- **Objectif observable :** une page de développement compare l'image actuelle (SSFR + champ de hauteur) et un rendu par champ
  signé tracé, sur instantanés ; rien n'est intégré au produit avant la porte T3.
- **Écrit :** `src/next/render/core/world/**`, `src/next/dev/worldSurface.html`, `src/next/dev/worldSurface.ts`, tests purs, journal T2.
- **Lit :** `src/next/contracts/surface.ts` (`SurfaceField`, `validateRayPath`), `src/next/dev/rf31GpuField.ts`, `src/next/dev/rf31Fields.ts`.
- **Travail :** champ de densité lissé (B-spline quadratique) sur une grille deux fois plus fine que la simulation, distance
  signée en bande étroite, marche de rayons avec N interfaces conforme à `SurfaceField` et `validateRayPath` ; mêmes matériaux
  que le rendu actuel.
- **Acceptation :** images côte à côte sur les six scènes de porte ; coût mesuré ; aucune intégration produit.

### Porte T2

Codex prépare `docs/refonte-2026-10/portes/T2.md` (à essayer, mesures, captures, limites) et s'arrête.

### M14 · V2-3A · Données des liquides sourcées — S — Codex (Astra / xhigh) — avance possible

- **Journal :** `docs/refonte-2026-10/journal/T3.md` (le créer, en-tête `# T3 — « Matières »`).
- **Écrit :** `src/next/content/liquids.json`, `tests/nextContentLiquids.test.ts`, journal T3.
- **Travail :** eau douce, eau salée 3,5 %, saumure saturée, sirop de sucre (préciser la concentration), miel, glycérine, huile
  d'olive, huile de tournesol, éthanol : ρ, viscosité dynamique, tension de surface, indice de réfraction, couleur indicative,
  température de référence (20 °C sauf mention) ; **chaque valeur** avec `SourceRef` (titre, éditeur, année, URL) consultée par
  Codex, date dans le rapport. Préférer les tables de référence (CRC Handbook, NIST, Engineering ToolBox, articles cités).
- **Acceptation :** `validateLiquids` ; tableau valeur/source/date dans le rapport ; **Claude vérifie au moins cinq valeurs**
  avant fusion.

### M15 · V2-API5 · API v5 et faux — S — Codex (Astra / xhigh)

- **Journal :** `journal/T3.md`.
- **Écrit :** `src/next/liquid/api.ts`, `src/next/liquid/fake.ts`, `src/next/liquid/runtime.ts` (refus `unsupported`), tests de
  contrat, PLAN-CODEX §5, journal T3.
- **Travail :** `LIQUID_API_VERSION = 5` ; méthodes et types du §5.2 (`pour`, `stopPour`, `paintDye`, `onEvents`, `LiquidEvent`) ;
  bornes `LIQUID_LIMITS.pour` (débit 0,01 à 0,5 L/s), `.dye` (rayon 0,01 à 0,1 m, quantité 0 à 1) ; le faux émet des événements
  déterministes (une bulle par 0,1 L versé) pour la piste interface.
- **Acceptation :** tests de contrat faux/double ; L0.

### M16 · V2-30 · Multi-matériaux et versement — L — Codex (Astra / xhigh)

- **Journal :** `journal/T3.md`.
- **Objectif observable :** on verse du sirop ou de l'huile dans le bac par un robinet ; la masse de chaque matière est comptée.
- **Écrit :** `src/next/liquid/apic/**`, `src/next/liquid/materials/**` (nouveau, pur : table des matériaux depuis `liquids.json`),
  `src/next/liquid/runtime.ts` (`pour`, `stopPour`), `src/next/render/core/**` (couleur par matière, provisoire), tests, banc, journal T3.
- **Travail :** identifiant de matière par particule dans `vel.w` (aujourd'hui inutilisé) ; **réserve de particules inactives** :
  capacité allouée = budget × 1,5, `dims.w` devient le nombre de particules vivantes, activation par un compteur atomique entier
  dans un noyau `emit` à ordre déterministe (indices réservés par émetteur et par tick) ; émetteur = disque à la position du
  robinet, vitesse initiale = débit / aire ; arrêt propre ; refus quand la réserve est épuisée (`budget`) ; bilan de masse par
  matière (réduction à ordre fixe) publié dans le banc.
- **Acceptation :** bilan de masse par matière ±0,5 % sur 5 min ; déterminisme avec versement ; non-régression ; L1 ; L0.
- **Pièges :** le rendu et toutes les boucles sur les particules doivent utiliser le nombre vivant, pas la capacité.

### M17 · V2-31 · Colorants miscibles — M — Codex (Astra / xhigh)

- **Écrit :** `src/next/liquid/apic/**`, `src/next/liquid/runtime.ts` (`paintDye`), `src/next/render/core/**` (absorption
  soustractive), tests, banc, journal T3.
- **Travail :** trois pigments par particule dans `c0.w`, `c1.w`, `c2.w` (inutilisés aujourd'hui) ; diffusion conservative sur la
  grille (P2G des concentrations, diffusion explicite stable `D dt / dx² ≤ 1/6`, G2P des **différences**) ; jamais de valeur
  négative (bornage conservatif) ; rendu : cible d'épaisseur pigmentée `rgba16float` accumulée comme l'épaisseur, absorption
  soustractive (cyan + jaune → vert).
- **Acceptation :** somme des concentrations ±0,1 %, aucune valeur négative sur 5 min ; panache d'encre visible (verdict
  utilisateur) ; L1 ; L0.

### M18 · V2-32 · Sel et sucre — M — Codex (Astra / xhigh)

- **Écrit :** `src/next/liquid/apic/**`, tests, banc, journal T3.
- **Travail :** salinité par particule (même mécanisme que les pigments, canal dédié) ; densité locale par `liquids.json`
  (interpolation linéaire eau douce → saumure, source citée) ; approximation de Boussinesq : accélération verticale
  supplémentaire `−g (ρ − ρ₀)/ρ₀` sur les faces, écrite comme approximation (valide pour des écarts de densité ≤ 20 %).
- **Acceptation :** eau salée colorée versée sous l'eau douce : couche stable 10 s sans agitation ; inversion → doigts de
  Rayleigh–Taylor (constat filmé) ; bilan de sel ±0,5 % ; L0.

### M19 · V2-33 · Tension de surface, adhésion, viscosité — XL — Codex (Astra / xhigh)

- **Écrit :** `src/next/liquid/apic/**`, `src/next/liquid/levelset/**` (nouveau), tests, banc, journal T3.
- **Travail :** (1) champ de distance lissé (Zhu et Bridson 2005) remplaçant la distance à la particule la plus proche pour la
  courbure ; (2) tension : saut de pression `σ κ` imposé dans la condition fantôme ; contrainte de pas `dt ≤ √(ρ dx³ / (2π σ))`
  vérifiée, sous-pas ajoutés si nécessaire (jamais selon la cadence) ; (3) adhésion : angle de contact aux parois par
  extrapolation de φ ; (4) viscosité implicite sur les faces (Jacobi pondéré ou gradient conjugué déterministe), par matière.
- **Acceptation :** goutte en apesanteur : rapport d'axes < 1,1 en 3 s ; ménisque visible contre la vitre ; miel ≈ 1 000× plus
  visqueux qui s'étale lentement ; suite T1 sans régression ; L0.

### M20 · V2-34 · Huile immiscible — XL — Codex (Astra / xhigh)

- **Écrit :** `src/next/liquid/apic/**`, `src/next/liquid/levelset/**`, `src/next/render/core/**` (optique par milieu), tests,
  banc, journal T3.
- **Travail :** projection à densité variable (deux phases, ρ par face), tension interfaciale huile–eau (source citée), second
  champ de distance pour l'interface huile–eau ; rendu : indice 1,47 et absorption propre à l'huile dans la composition.
- **Acceptation :** vinaigrette agitée : 90 % de l'huile au-dessus de l'interface en ≤ 20 s ; masse de chaque phase ±0,5 % ; L1 ; L0.

### M21 · V2-35 · Particules diffuses et événements — L — Codex (Astra / xhigh)

- **Écrit :** `src/next/liquid/diffuse/**`, `src/next/liquid/runtime.ts` (`onEvents`, capacités `diffuse` et `audio-events`),
  `docs/refonte-2026-10/missions/C3-spec.md` (spécification du rendu pour C3 : tampons, formats, budget), tests, banc, journal T3.
- **Travail :** émission selon air piégé, énergie cinétique et crêtes (Ihmsen et al. 2012) depuis la grille ; classes embruns /
  écume / bulles ; advection par la vitesse de grille ; poussée et traînée des bulles ; vieillissement ; plafond par palier ;
  tampon d'événements (naissance de bulle avec rayon, impact avec énergie, versement) relu une fois par image, sans bloquer.
- **Acceptation :** état principal binairement identique avec et sans diffuses ; comptage plafonné ; événements cohérents avec un
  versement (test du banc) ; L0.

### M22 · V2-36 · Porte G-RENDER, TAA, HDR — M — Codex (Astra / xhigh)

- **Écrit :** `src/next/render/core/**`, `docs/refonte-2026-10/portes/T3.md`, journal T3.
- **Travail :** si M13 tient image et budget, proposer la bascule (décision utilisateur à la porte) ; TAA avec invalidation de
  l'historique au franchissement de la surface et aux coupures de caméra ; sortie HDR/P3 (`toneMapping: { mode: 'extended' }`)
  quand le canevas la propose, repli SDR identique en composition.
- **Acceptation :** aucune traînée sur un splash à ×1 (séquence capturée) ; captures SDR/HDR ; L1.

### Porte T3 et G-RENDER

Codex prépare la page de porte et s'arrête.

### M23 · V2-API6 + V2-41 · Objectifs mesurables — M — Codex (Astra / xhigh)

- **Journal :** `docs/refonte-2026-10/journal/T4.md` (le créer).
- **Écrit :** `src/next/liquid/api.ts`, `fake.ts`, `runtime.ts`, `src/next/liquid/objectives/**`, `src/next/content/schema.ts`
  (`ChallengeDef` figé, `CONTENT_SCHEMA_VERSION` incrémentée, migration des données existantes), tests, PLAN-CODEX §5, journal T4.
- **Travail :** `LIQUID_API_VERSION = 6` ; méthodes du §5.3 ; réductions GPU par région à ordre fixe : volume par matière dans une
  boîte, présence d'un corps dans une boîte, hauteur maximale, volume renversé ; lecture différée d'au plus une image ;
  `acquireGrid` (vues vitesse, vorticité, pression, densité en textures 3D lisibles par le mode Lab).
- **Acceptation :** chaque objectif testé sur scène construite (volume connu à ±1 %) ; faux complet ; L0.

### M24 · V2-40 · Monde extérieur et débordement — L — Codex (Astra / xhigh)

- **Écrit :** `src/next/liquid/apic/**` (domaine plus grand que le bac, parois du bac comme obstacle mince), `runtime.ts`,
  `render/core/**` (plateau, eau hors du bac), tests, banc, journal T4.
- **Travail :** domaine `world.bounds` de `SceneDoc4` ; vitres en obstacle d'épaisseur 8 mm sur la grille (fraction de face
  fermée) ; ouverture du haut du bac quand `tankTopBoundary === 'open'` ; plateau inférieur ; inclinaison du bac par la gravité
  de M9 ; bilan dans/hors bac.
- **Acceptation :** bac incliné jusqu'au débordement : volume total ±1 % ; « Eurêka » jouable (capacité `overflow`) ; L1 ; L0.

### M25 · V2-42 · Bac tournant, vidange, siphon — L — Codex (Astra / xhigh)

- **Écrit :** `src/next/liquid/apic/**`, `src/next/liquid/forces/**`, `runtime.ts` (`setRotation`, capacité `rotation`), tests,
  banc, journal T4.
- **Travail :** rotation dans le repère du bac : forces fictives centrifuge `ω² r` et de Coriolis `−2 ω × v` sur les faces, ω
  fonction du tick ; bac cylindrique (paroi en distance signée) pour le seau de Newton ; drains (puits de masse comptabilisés) ;
  tuyaux comme obstacles.
- **Acceptation :** profil paraboloïde `z = ω² r² / 2g` ±5 % à vitesse constante (banc) ; bilan de masse avec drains ; L1 ; L0.

### M26 · V2-43 · Extensions de matière — M à L — Codex (Astra / xhigh) — une fiche par extension, sur demande

Ordre par défaut, une mission à la fois, chacune avec sa fiche écrite par Claude au lancement : non newtonien, température et
lampe à lave, arc-en-ciel et dispersion, laser et fontaine de Colladon, fluorescence, bulles de savon, ferrofluide, glace qui
fond, sable humide. Les matériaux élastoplastiques demandent un terme de contrainte MPM ajouté à APIC : prototype sur le banc
avant toute intégration.

### M27 · V2-50 · Vue coupe 2D — XL — Codex (Astra / xhigh)

Même cœur avec une épaisseur d'une cellule (`DIM = 2` effectif : axe z réduit, parois avant/arrière), rendu de coupe ; la 2D
devient une vue de l'atelier. Fiche détaillée écrite par Claude après la porte T4.

### M28 · V2-51 · Second GPU — M — Codex (Astra / xhigh)

Sur le matériel fourni par l'utilisateur : L1, suite liquide complète, mesures de démarrage et de cadence ; écarts rapportés
sans conclusion au-delà des mesures.

### M29 · V2-53 · Dossier G-SWITCH — M — Codex (Astra / xhigh)

Comparaison ancien/nouveau, risques, liste de sortie, plan de retrait de l'historique. **Décision de l'utilisateur** ; ensuite
seulement, fusion dans `main` (par Claude, avec l'accord explicite de l'utilisateur) et retrait de l'historique.

---

## 4. Piste interface — vague A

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
- **Hors périmètre :** surbrillance de la balle sélectionnée dans l'image (rendu : livrée par M6, qui consomme `setSelection`) ;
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
     Le solveur APIC traite déjà le haut du bac comme une paroi (§3.0) : l'eau reste dans le bac. M24 rendra ce champ effectif.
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

## 5. Forme des API à venir (publiées par M0, M15, M23)

Codex publie ces API lui-même, **avant** leur implémentation GPU : types, faux et test de contrat (missions M0, M15, M23). Le
runtime réel renvoie `unsupported` jusqu'à la mission moteur qui les réalise. Les formes ci-dessous sont celles à publier ; un
écart nécessaire est justifié dans le rapport de la mission API. **Une fois publiées, les signatures font foi dans
`src/next/liquid/api.ts`.**

### 5.1 API v4 — publiée par M0, réalisée par M6, M9, M11

`setSelection(id: string | null): Result<void>` (rendu par M6) s'ajoute à la liste ci-dessous.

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

### 5.2 API v5 — publiée par M15, réalisée par M16, M17, M21

```ts
pour(request: { readonly materialId: string; readonly positionMetres: Vec3; readonly rateLitresPerSecond: number }): Result<string>;
stopPour(id: string): Result<void>;
paintDye(request: { readonly positionMetres: Vec3; readonly radiusMetres: number;
  readonly pigment: 'cyan' | 'magenta' | 'yellow'; readonly amount: number }): Result<void>;
onEvents(listener: (events: readonly LiquidEvent[]) => void): () => void;   // capacité 'audio-events', par lot et par image
type LiquidEvent = { readonly kind: 'bubble'; readonly tick: number; readonly radiusMetres: number; readonly positionMetres: Vec3 }
  | { readonly kind: 'impact'; readonly tick: number; readonly energyJoules: number; readonly positionMetres: Vec3 }
  | { readonly kind: 'pour'; readonly tick: number; readonly rateLitresPerSecond: number; readonly positionMetres: Vec3 };
// Vues GPU des particules diffuses pour V2-38 : spécification écrite par M21 (missions/C3-spec.md).
```

### 5.3 API v6 — publiée par M23, réalisée par M23, M24, M25

```ts
evaluate(objective: ObjectiveSpec): Result<ObjectiveReading>;   // réduction GPU, résultat différé d'une image au plus
subscribeObjective(objective: ObjectiveSpec, listener: (reading: ObjectiveReading) => void): () => void;
acquireGrid(view: 'velocity' | 'vorticity' | 'pressure' | 'density'): Result<GridView>;  // pour le mode Lab
setRotation(radiansPerSecond: number): Result<void>;           // capacité 'rotation'
// ObjectiveSpec reprend OBJECTIVE_KINDS de content/schema.ts, figé par V2-41 (version de schéma incrémentée).
```

---

## 6. Piste interface — vague B (après M0, API v4)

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
  projection, ajouter `projectWorld(p: Vec3): Vec2 | null` à l'API dans une mini-mission moteur avant B1 : ne pas recalculer la
  caméra côté UI) ; annulation (`Ctrl/Cmd+Z`) des ajouts, déplacements et
  suppressions par une pile de commandes `UndoableCommand` locale.
- **Acceptation :** modèle (ajout borné à 4, déplacement, suppression, pile d'annulation, sérialisation vers `FieldSpec`) ; faux ;
  clavier (Tab entre champs, flèches pour déplacer de 1 cm, Suppr) ; L0.
- **Interdit :** calcul de la force côté UI.

### B2 · V2-28 · Secouer — S — Sol / high

- **Objectif :** outil « Secouer » : axe (horizontal, vertical), amplitude, fréquence, bouton « Arrêter » toujours visible, arrêt
  immédiat par `Échap` ; préréglage « Ondes de Faraday » (vertical, valeurs retenues par M9 dans son rapport, scénario `faraday`).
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
  proposées par Codex dans le rapport, sources citées pour les températures de couleur (vérifiées par Claude) ; aperçu de la couleur par pastille et nom (« blanc chaud ») ; clavier sur le dôme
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
- **Valeurs physiques :** celles mesurées par M9, M11, M12 (rapports) et indice de l'eau 1,333 ; toute autre valeur sourcée
  par Codex dans le rapport et vérifiée par Claude.
- **Acceptation :** `validateSceneDoc4` ; outils de chaque expérience tous visibles avec les capacités annoncées ; L0.

---

## 7. Piste interface — vague C (après M15, API v5)

### C1 · V2-37 · Verser et matière — M — Sol / high

- **Objectif :** choisir un liquide (cartes avec pastille et nom depuis `liquids.json`), placer un robinet sur le bord du bac,
  régler le débit, ouvrir/fermer ; pinceau de colorant (trois pigments, rayon, intensité).
- **Écrit :** `src/next/tools/{pour,matter}/**`, `src/next/ui/LiquidPicker.ts`, `src/next/ui/PourPanel.ts`, `src/next/ui/DyeBrush.ts`,
  CSS, `LiquidWorkshop.ts` (≤ 30 lignes), nouvel export `matterCopy` autorisé, `tests/nextToolsPour.test.ts`,
  `tests/nextToolsMatter.test.ts`, guide, journal T3.
- **API :** `pour`, `stopPour`, `paintDye`, `pickWorld`, contenu `liquids.json` (M14).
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
- **Spécification :** `docs/refonte-2026-10/missions/C3-spec.md`, écrite par M21 (vues GPU consommées, format des tampons,
  cibles de rendu, budget par palier, ordre dans le frame graph). Sans elle, ne pas commencer.
- **Acceptation :** L1 sous verrou (smoke ≤ 60 s, zéro erreur GPU/page, captures sous trois éclairages) ; coût par passe relevé ;
  état principal de la simulation binairement identique avec et sans le rendu diffus ; revue visuelle Claude.
- **Interdit :** `src/next/liquid/**`, `src/next/render/core/**`.

### C4 · V2-3B · Contenu T3 — S — Sol / high

- **Objectif :** scènes et fiches « Encre dans l'eau », « Tour de densité », « Vinaigrette », « Miel », « Écume et bulles »,
  « Doigts de Rayleigh–Taylor ».
- **Écrit :** `src/next/content/scenes/*.json` correspondants, `scenes/index.ts`, `experiences.json` (scènes, outils), tests de
  contenu, journal T3.
- **Valeurs physiques :** uniquement `liquids.json` (M14) ; fiches ≤ 120 mots, sources de la liste blanche du schéma, relues par
  Claude.

---

## 8. Piste interface — vague D (après M23, API v6)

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
- **API :** `acquireGrid` (M23) ; coût par passe : à ajouter au faux et au runtime par M23 (`passTimings(): readonly
  { name: string; ms: number }[]`, vide sans `timestamp-query`).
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

## 9. Suivi

| Date | Changement |
| --- | --- |
| 16 octobre 2026 | Version 1 (Claude), après fusion de V2-14c et le [bilan du jour](../bilan-2026-10-16.md) |
| 16 octobre 2026 | Version 2 (Claude) : tout est confié à Codex, y compris la flottaison et le cœur ; piste moteur M0–M29 ajoutée (§3) |
