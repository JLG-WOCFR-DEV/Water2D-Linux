# Revue, concurrence et roadmap — Water2D

Document historique de direction et de pistes. [`ROADMAP.md`](ROADMAP-2026-10-03.md)
est l’unique plan actif ; les anciennes preuves V/F sont dans
[`ROADMAP-HISTORY.md`](ROADMAP-HISTORY.md). Les priorités ci-dessous ne
déclenchent pas de nouveau chantier et ne remplacent pas la politique IA actuelle.
Il dit **où le code n'est pas encore professionnel**, **ce que font les
meilleurs**, et **toutes les pistes** — y compris celles à risque élevé.

Périmètre : 2D stylisé conservé ; 3D PBF, PBF + solides, SSFR, heightfield,
hybride.

---

## 1. Verdict

Water2D est un **laboratoire de physique WebGPU exceptionnellement
instrumenté** (gates, self-tests, timestamps, régression visuelle) et un
**produit 3D encore artisanal** : un fichier shader de 4 300 lignes, des
uniforms magiques `env[12]`, un décor procédural, une écume écran, un
underwater incomplet.

La concurrence « belle image » (Jean `webgpu-water`, Wallace, Splash,
océans FFT Three.js) gagne la photographie. La concurrence « physique »
(SPlisHSPlasH, DualSPHysics, PhysX PBD, Niagara Fluids) gagne l'échelle
et l'unification des matériaux. Water2D gagne la **preuve reproductible
dans le navigateur**. La roadmap vise à garder cette preuve tout en
montant le code et l'image au niveau d'une démo studio.

---

## 2. Revue du code

### 2.1 Taille et couplage

| Fichier | Lignes | Rôle réel | Problème |
| ---: | ---: | --- | --- |
| `src/wgsl3d.ts` | **4 346** | Tous les kernels 3D + SSFR + bloom + shade | Un module = une compilation ; un swizzle cassé (`xz.z`) a failli la campagne visuelle. Aucune carte source WGSL → TS. |
| `src/main3d.ts` | **2 246** | Boot GPU, UI, boucle, self-test, bisect, persist | God object. Impossible de tester la boucle sans Chromium. |
| `src/sim3d.ts` | **1 910** | Solveur PBF/IPBF, grille, resize, WW | Mélange allocation, orchestration, physique. |
| `src/main.ts` | **1 577** | Idem 2D | Duplication du pattern 3D. |
| `src/wgslComp.ts` | **1 406** | Kernels 2D | Même anti-pattern que `wgsl3d.ts`. |
| `src/render3d.ts` | **1 290** | Pipelines SSFR + IBL + hybrid | Trop de responsabilités pour un renderer. |
| `src/heightfieldRender3d.ts` | **619** | Décor Wallace | Déjà plus sain, mais optique encore dupliquée. |

Les kernels 3D sont ~40 `export const k*` concaténés à un `HEAD` commun.
C'est honnête pour un proto, inacceptable pour un moteur : pas de
fichiers `.wgsl`, pas de `naga`/`tint` en CI hors Chromium, pas de
modules WGSL (la spec les a, WebGPU les déploie progressivement).

### 2.2 Contrats fragiles

- **`env[12] = sunAz`** (`main3d.ts` ~1508–1518, `render3d.ts` ~942–948).
  L'environnement est un `Float32Array(32)` dont les indices sont la
  documentation. `writeRenderSceneCounts` borne `[20..23]` ; le reste
  est de la mémoire collective. Un décalage d'un float et le soleil
  devient un cutaway.
- **`gpuParams.ts`** type déjà les uniforms 2D et SSFR. L'Env 3D et
  beaucoup de `sph[]` n'ont pas suivi.
- **`ssfr.ts`** est le bon modèle (slots nommés, vues debug, `writeSsfr`).
  Il n'a pas d'équivalent pour la caméra, l'IBL, le heightfield, les
  lampes.
- **Hybride** : flag `ENV.hf.z` + buffer `waveState` binding 17. Si le
  dummy n'est pas assez grand et `hf.x > 1.5` par erreur, lecture OOB.
- **Stringly WGSL** : tests `expect(shade3Program).toContain('fn latlong')`
  cassés au rename `envLatlong`. C'est de la non-régression de texte, pas
  de sémantique.

### 2.3 Ce qui est déjà professionnel

- Bornes GPU (`renderSafety.ts`) : une frame en vol, caps, pause sur
  device lost, pas de SwiftShader silencieux.
- Profil par passe (`gpuProfiler.ts`) avec `timestamp-query`.
- Self-test `?selftest`, `?bisect` (isole la passe), `?prof`, JSON
  `window.__result`.
- 21 vues SSFR, y compris diagnostics nappe / overlap.
- Qualification 12 portes, visuel médoïde, long-runs 10 k pas.
- Séparation `Sim3D` / `FluidRenderer3D` (V20) : le switch ne reset pas.

Le projet a une **culture de preuve** rare dans les démos WebGPU. Le
code de produit n'a pas la même discipline que les runners.

### 2.4 Debug : ce qui manque pour un studio

| Besoin | Aujourd'hui | Cible professionnelle |
| --- | --- | --- |
| Erreur shader | `getCompilationInfo` + message Tint `shade 199:21` | Overlay : fichier WGSL, ligne, extrait, passe fautive |
| Validation GPU | `uncapturederror` → `lastErr` | `?debuggpu` : timestamp + label de chaque encodeur, fail-fast |
| Capture | `--screenshot` Playwright | Bouton in-app PNG + dump des 21 vues + GPU timings de la frame |
| Replay | graines bench | Enregistrement des inputs 2 s + rejeu bit-exact |
| HUD perf | `?prof` | Graphe p50/p95 par passe, budget 16,7 ms, heat des kernels |
| Physique live | readback 15 Hz | Overlay densité cœur/surface, λ, WW count, sans casser vsync |
| Visuel | baselines hors process | Mode `?diff=v26` : split-screen vs médoïde, RMSE live |
| Hybride | invisible | Vue debug masque splash vs nappe |
| Heightfield | peu de vues | Hauteur, normale, caustiques, AO isolés comme SSFR |

`?bisect` est excellent et sous-documenté dans l'UI. Un ingénieur
nouveau ne le trouve que dans le README.

### 2.5 Professionnalisation du code (sans changer la physique)

Ordre recommandé. Risque = casse visuelle / gates.

| ID | Chantier | Effort | Risque | Pourquoi |
| --- | --- | ---: | --- | --- |
| **Q1** | Découper `wgsl3d.ts` en `shaders/3d/*.wgsl` + assembleur TS | 5–8 j | Moyen | Chaque kernel devient diffable ; Tint pointe un fichier. |
| **Q2** | `Env3` struct TypeScript ↔ WGSL généré (plus `env[12]`) | 3–5 j | Moyen | Une source de vérité ; tests de taille/alignement. |
| **Q3** | Extraire `main3d.ts` : `loop3d`, `selftest3d`, `ui3d` | 4–6 j | Bas | Testable ; bisect isolé. |
| **Q4** | Compile WGSL headless (Dawn/tint CLI ou Chromium `?selftest=1&noshade`) en CI pour **tous** les entry points | 2–3 j | Bas | Attrape `xz.z` et « entry point cannot be called » avant Pascal. |
| **Q5** | Labels WebGPU partout (`label: 'ssfr.shade'`) + overlay erreurs | 2 j | Bas | DevTools / RenderDoc lisibles. |
| **Q6** | Logger structuré (`debug.ts`) : ring buffer 2 s, export JSON | 2–3 j | Bas | Remplace `lastErr` unique. |
| **Q7** | Feature flags typés (`flags3d.ts`) à la place de 40 `qs.has` | 3–4 j | Moyen | `?cutaway` vs `?opencutaway` ne se reproduisent plus. |
| **Q8** | Tests de contrat renderer : compile + 1 dispatch dummy (SwiftShader CI) | 3–5 j | Bas | Couvre heightfield/hybrid, pas seulement SSFR strings. |
| **Q9** | Source map WGSL : commentaire `// src/shaders/shade.wgsl:4280` injecté | 1–2 j | Bas | Tint 199:21 → fichier réel. |
| **Q10** | Interdire les `expect(src).toContain('fn foo')` sauf API publique ; préférer snapshots de structs | 2 j | Bas | Moins de tests cassés au rename. |

Q1+Q2+Q4 sont le seuil « on peut embaucher quelqu'un sur le shade ».

---

## 3. État de l'art — concurrence

Trois ligues distinctes. Comparer un FPS PBF à un FFT océan reste interdit.

### 3.1 Démos navigateur (même rayon que Water2D)

| Projet | Force | Ce qu'ils ont et pas nous | À ne pas copier |
| --- | --- | --- | --- |
| **Jean Timex `fluid`** | 4 renderers SPH, foam simulée, shadow map fluide→sol, dashboard | Foam GPU (air piégé + énergie), ombre fluide, raymarch / marching cubes | Reset au switch ; optique SSFR plus pauvre ; pas de gates |
| **Jean `webgpu-water` / Wallace** | Cubemap, caustiques d'aire 1024², AO, bassin fermé | Déjà visé V32 ; eux : cubemap 6 faces HDR, verre épais | Heightfield seul |
| **Jean `threejs-water`** | GLTF, bassin SDF, mesh ≠ proxy | Scène habillée, objets réels | Three.js runtime |
| **matsuoka Splash / Ocean** | MLS-MPM 100–300 k, NR, ombres raymarch densité | MPM unifié fluide/élastique, ombre volumique | Pas d'objets couplés riches ni de preuve |
| **dli/fluid** | PIC/FLIP WebGL, AO sphérique | Volume qui a du poids | WebGL, 2015 |
| **Evan Wallace** | Référence photographique heightfield | Toujours le gold standard caustiques/verre | Pas de volume |
| **ABYSSAL / web-ocean-3d / WaterThreeJS / real_water** | FFT JONSWAP, foam jacobienne, underwater, godrays monde, SSR, lentille | **Sous l'eau** (Snell, fog spectral, particulates), textures/flow, TAA, grade | Océan infini ≠ bac PBF |

### 3.2 Moteurs / recherche (autre ligue, idées transférables)

| Projet | Ligues | Transfert |
| --- | --- | --- |
| **SPlisHSPlasH** (~1,9 k★) | DFSPH, IISPH, PBF, tension, viscosité, CPU/GPU | Catalogue de contraintes ; pas le rendu |
| **DualSPHysics** | SPH ingénierie, millions de particules, mDBC | Parois no-slip ; hors temps réel navigateur |
| **FluidX3D** (~5 k★) | LBM OpenCL, très rapide | Rien à copier pour un bac PBF ; montre l'échelle GPU |
| **NVIDIA Flex / PhysX PBD** | Unification fluide/granulaire/tissu/rigide | Cible P3 historique « vrai Flex » |
| **UE 5.8 Niagara Fluids** | 1,3 M GPU particles/s, foam/splash séparés, force fields | Système de particules **secondaires** de production |
| **NVIDIA SSFR GDC 2010 / Flex Fluid Surface** | Anisotropie, smooth radius, material | On a Yu–Turk ; eux un material artist-friendly |
| **kuriishi PBF** | Caustiques photon mapping temps réel, cartoon foam | Photon map légère ; style optionnel |

### 3.3 Ce que « professionnel » veut dire en 2026 pour l'eau temps réel

1. **Textures** : albedo/normal/rough fond et parois, flow map, wet map,
   cubemap HDR, pas seulement du `vnoise`.
2. **Deux eaux** : nappe (heightfield/FFT) + volume (particules),
   composées, déjà ébauchées en hybride.
3. **Underwater** : fenêtre de Snell (on l'a), fog spectral, caustiques
   projetées sur **ce qu'on voit**, godrays liés au même champ, particules
   en suspension, bulles, transition de lentille (gouttes).
4. **Foam / splash** : champs persistants (jacobien, sillage, contact) +
   GPU particles classées (spray/foam/bubble), pas une somme écran.
5. **Objets** : mesh PBR, proxy collision, ligne d'eau, sillage, gouttes.
6. **Perf** : 6 k @ 60 fps 1080p sur Pascal ; 100 k interactif ; LOD
   déterministe pour que le visuel 100 k *calibre*.
7. **Debug** : vues nommées, capture, replay, budgets.

Water2D a 1 partiel, 2 ébauche, 3 partiel (Snell + beer + shafts 5
samples), 4 partiel (WW 4 000 + foam écran), 5 CSG, 6 presque (100 k
~19 ms mais visuel instable), 7 fort hors process / faible in-app.

---

## 4. Roadmap large

Effort en j-i. Risque : **bas** (isolé, gates existants), **moyen**
(touche l'image défaut), **élevé** (nouveau solveur ou pipeline),
**extrême** (peut invalider des années de preuves ou le runtime WebGPU).

Les lots **Q\*** (qualité code) peuvent courir en parallèle des lots
visuels. Ne pas mixer Q1 (split shaders) et un rewrite optique dans la
même PR.

### 4.1 Code, debug, observabilité

| ID | Priorité | Risque | Livrable | Critère de sortie |
| --- | --- | --- | --- | --- |
| Q1 | P0 | Moyen | `shaders/3d/*.wgsl` | Tint cite un fichier ; `wgsl3d.ts` < 400 lignes d'assemblage |
| Q2 | P0 | Moyen | `Env3` généré | 0 `env[12]` ; test d'alignement 32 floats |
| Q4 | P0 | Bas | CI compile tous les entry points | `xz.z` et « cannot call entry point » = rouge CI |
| Q5–Q6 | P0 | Bas | Labels + ring log + overlay | Une erreur GPU affiche passe + extrait |
| D1 | P0 | Bas | HUD debug 3D : 21 vues + masque hybride + timings | Un artiste isole nappe/écume sans README |
| D2 | P1 | Bas | Capture in-app (PNG + 11 diagnostics + JSON timings) | Remplace un aller-retour Playwright pour un bug d'image |
| D3 | P1 | Moyen | Replay 2 s d'inputs | Un crash `?bisect` rejoue la souris |
| D4 | P1 | Bas | `?diff=baseline` split RMSE | Recalage visuel sans quitter la page |
| D5 | P2 | Moyen | Export RenderDoc / PIX via WebGPU traces si dispo | Optionnel, vendor-specific |
| Q3 Q7 Q8 | P1 | Bas–moyen | Split main3d, flags typés, compile dummy CI | `main3d.ts` < 800 lignes |

### 4.2 Graphique et visuel — nappe, volume, optique

| ID | Priorité | Risque | Piste | Détail | Critère |
| --- | --- | --- | --- | --- | --- |
| V-NAPPE | P0 | Moyen | Finir les nappes −80 % | Stencil domaine + NR qui ne lisse pas les parois ; V26 à 19 % | Nappe ≤ 7 % vs V25 sur le même protocole 30/30 |
| V-TEX | P0 | Moyen | Textures PBR réelles | Atlas fond/parois (albedo, normal, roughness, maybe AO). Procédural reste le fallback zéro-asset. Flow map optionnelle. | Parois lisibles à 30 cm ; 0 répétition 64 px |
| V-HDRI | P1 | Moyen | Cubemap 6 faces `rgba16float` 256 + `.hdr` Poly Haven | Le latlong 256×128 reste le défaut | Reflets nets, soleil > 8 linéaire |
| V-CAU | P1 | Moyen | Caustiques d'aire 512² (déjà heightfield) **reçues** par SSFR, parois, corps | Un seul champ, comme web-ocean | Corrélation azimut sur 3 scènes |
| V-UW | P0 | Moyen | **Sous l'eau réaliste** | Fog spectral distance, in-scattering, Snell (déjà), caustiques sur fond **vu**, godrays du **même** champ, particulates, bulles, fade lentille à la surface | Un vol F dans le bac ne ressemble plus à un beer 5 samples |
| V-FOAM | P1 | Élevé | Foam persistante (jacobien / crête / contact / sillage) + WW classé | Abandonner la somme écran comme source ; WW 4 k devient le visible | Écume qui **dure** 0,5–2 s sur un impact |
| V-SPLASH | P1 | Élevé | Second système GPU : spray (ballistique), foam (surface), bubbles (archimède) | Niagara Fluids / Ihmsen ; budget 8–16 k secondaires | Splashes lisibles à 6 k primaires |
| V-MESH | P1 | Moyen | Canard/balle glTF ou mesh lissé ; cluster sprites jamais défaut | V28 | Aucune sphère proxy visible |
| V-WET | P1 | Moyen | Wet map objets + ménisque (bande distance, pas capillaire) | | Ligne d'eau continue 95 % du contour |
| V-HYB | P1 | Élevé | Hybride défaut après V-NAPPE | Hystérésis 64 frames, masque vitesse/courbure | Pas de popping ; p95 ≤ 8 ms @ 6 k |
| V-TAA | P2 | Élevé | Stabilisation temporelle profondeur/normale | Peut traîner l'écume | Scintillement −50 % sans ghost > 2 frames |
| V-SSR | P2 | Élevé | SSR du robinet/canard dans l'eau (pas seulement IBL) | Coût, fuites | Reflet d'objet proche visible |
| V-GLASS | P2 | Moyen | Verre à deux faces, épaisseur, cubemap | Wallace | Plus un overlay 10–64 % |
| V-POST | P2 | Bas | Grade (ACES déjà), bloom conservé, vignette légère, grain | Ne pas « Instagram » | |

### 4.3 Système de particules (primaire + secondaire)

Le primaire **est** le PBF. Le « meilleur système de particules » est
surtout **secondaire** (eau blanche) et **émission**.

| ID | Priorité | Risque | Piste | Commentaire |
| --- | --- | --- | --- | --- |
| P-WW | P1 | Moyen | Classer WW par voisins + énergie + air piégé (Jean / Ihmsen) | On a déjà 4 k slots spray/foam/bubble |
| P-EMIT | P1 | Moyen | Émission turbulente (wavecrest + kinetic, Jean hybrid FLIP 2D) | Moins de WW « partout » |
| P-SPLIT | P2 | Élevé | Splitting/merging adaptatif (grosses gouttes ↔ fine spray) | Change le compte ; gates volume à réécrire |
| P-ANISO | P1 | Moyen | Yu–Turk **toujours** sur la surface rendue, pas omis aux sous-pas | Qualité filets |
| P-SORT | P2 | Élevé | Depth sort WW (order-independent ou tiles) | Transparence correcte |
| P-100K | P1 | Moyen | LOD surface **déterministe** (hash stable, pas atomics visibles) | Permet de recalibrer le visuel 100 k |
| P-MPM | P3 | **Extrême** | MLS-MPM à la Splash pour fluide+neige+élastique | Autre solveur ; ratios nuls ; 15–30 j |
| P-APIC3 | P3 | **Extrême** | APIC 3D WebGPU | Oracle 2D V16 a **différé** le port ; rouverture seulement avec besoin produit |
| P-DFSPH | P3 | **Élevé** | DFSPH / IISPH à la SPlisHSPlasH | Meilleure incompressibilité, autre graphe |
| P-XPBD | P3 | **Extrême** | Contraintes unifiées (vrai Flex) | 20–35 j historiques ; invalide « PBF + clusters » |

### 4.4 Performance

Cible produit : **6 000 @ 60 fps 1080p Pascal** (déjà proche), **100 k
interactif déterministe**, shade p95 ≤ 8 ms.

| ID | Priorité | Risque | Piste | Note |
| --- | --- | --- | --- | --- |
| F1 | P0 | Bas | Budget HUD + flame des passes | Sans ça on optimise à l'aveugle |
| F2 | P1 | Moyen | Shade SSFR : early-out pixels non-eau, moins de ray-AABB | Dominant à 6 k |
| F3 | P1 | Moyen | Caustiques 256² défaut, 512² high | Heightfield 0,125 ms a de la marge |
| F4 | P1 | Bas | IBL bake GPU (compute) au lieu du CPU 256×128×24 samples | Resize soleil sans hitch |
| F5 | P2 | Moyen | Subgroups auto si A/B famille ≥ 8 % @ 100 k | Déjà opt-in ; Pascal non justifié |
| F6 | P2 | Élevé | Mesh shaders / workgraphs (très peu de navigateurs) | Prototype derrière flag |
| F7 | P2 | Moyen | Async compute : vague heightfield // PBF | Contenu WebGPU encore capricieux |
| F8 | P2 | Élevé | Réduire 2 sous-pas → 1 (Splash γ=1) | Qualité densité ; gate V7 a **rejeté** 2 itérations |
| F9 | P3 | **Extrême** | Compute-only SSFR (pas de raster billboards) | Réécrire le graphe |
| F10 | P3 | **Extrême** | Port native wgpu / Dawn embed | Hors navigateur ; tue la raison d'être Web |

Ne **pas** rouvrir ping-pong Jacobi ni 2 itérations sans nouveau
matériel : V7/V8/V18 ont tranché sur Pascal.

### 4.5 Simulation et matériaux (hors image)

| ID | Priorité | Risque | Piste |
| --- | --- | --- | --- |
| S1 | P2 | Élevé | Tension de surface Akinci **visible** (gouttes, pincement) |
| S2 | P2 | Élevé | Parois no-slip / friction (mDBC DualSPHysics, version cheap) — aide les nappes |
| S3 | P2 | Moyen | Two-way solide plus conservatif (impulsions, pas seulement poussée) |
| S4 | P3 | **Extrême** | Multiphase (huile/eau) |
| S5 | P3 | **Extrême** | Granulaire Macklin (tas de grains) |
| S6 | P3 | Élevé | Déformables clusters chevauchants (déjà backlog P3) |
| S7 | P1 | Bas | IPBF clampé : ne pas promouvoir tant que AMD/Intel/Apple absents |

### 4.6 Pistes à risque élevé / extrême (on les nomme)

À n'ouvrir que derrière un flag et un gate. Aucune n'est le défaut.

| Piste | Risque | Pourquoi on en parle | Pourquoi ce n'est pas demain |
| --- | --- | --- | --- |
| Marching cubes / raymarch Jean | Élevé | Look gelée / metaball ; debug densité | Quatrième look ; coût ; pas « eau » |
| Path tracing / ReSTIR eau | **Extrême** | Caustiques vraies, GI | 1–10 fps ; autre produit |
| Gaussian / Radiant Foam | **Extrême** | Surface continue trendy | Pas un fluide dynamique |
| FFT océan (ABYSSAL) dans le bac | Élevé | Nappe infinie belle | Genre différent ; hybride HF suffit |
| Neural denoise / foam ML | **Extrême** | Image magique | Poids, perf mobile, reproductibilité |
| Rewrite Rust/wgpu | **Extrême** | Types, perf | Perd le zéro-install navigateur |
| MLS-MPM unifié | **Extrême** | Splash, neige, gel | Jette PBF + 2 ans de gates |
| APIC 3D WebGPU | **Extrême** | PIC dissipe, FLIP bruit (V16) | Oracle 2D a explicitement différé |
| Sparse VDB / nanoVDB | Élevé | Volumes 512³ | API WebGPU buffers, pas OpenVDB |
| Hardware RT caustics | **Extrême** | Photon map GPU | Feature WebGPU encore fragmentaire |
| 1 M particules navigateur | **Extrême** | Niagara / DualSPH | Mémoire + SSFR O(pixels×N) |

---

## 5. Séquence proposée (18 mois, 1 personne)

Les preuves Pascal restent la loi : pas de ratio inter-solveurs, pas de
promotion sans 30/30 ou équivalent.

```
Trimestre 1  Q1 Q2 Q4 Q5 D1     code + debug studio
             V-NAPPE V-TEX V-UW  nappes, textures, underwater
Trimestre 2  V-CAU V-FOAM P-WW P-100K F2
             Hybride défaut si nappes ≤ 7 %
Trimestre 3  V-MESH V-WET V-SSR?  V-TAA
             Q3 Q7 ; AMD/Intel/Apple si machines
Trimestre 4+ P-XPBD ou P-MPM seulement si produit « solides vrais »
             sinon polish océanique (HDRI, grade) et 100 k visuel
```

**Ne pas faire en T1** : MPM, APIC 3D, path tracing, rewrite, 1 M
particules.

### Règles

1. Une PR = un graphe (code **ou** optique **ou** solveur), jamais les
   trois.
2. Toute optique nouvelle a une vue debug **avant** d'être dans le
   défaut.
3. Toute texture a un fallback procédural (zéro-asset, CI).
4. Le 2D stylisé ne reçoit pas le photoréalisme 3D.
5. Un candidat solveur qui casse V10 (traction) ou V18 (100 k / densité)
   reste opt-in.

---

## 6. Décisions

1. **Professionnaliser le shade avant d'ajouter un cinquième renderer.**
   Q1/Q4 auraient évité deux campagnes visuelles ratées.
2. **Le plus gros gain image restant n'est pas plus de particules** :
   nappes, underwater, textures, foam persistante, WW classé.
3. **Le hybride est le bon produit**, pas le heightfield seul ni le SSFR
   seul, une fois les nappes fermées.
4. **Le vrai Flex (XPBD unifié) et le MPM restent des paris** : les
   nommer, ne pas les commencer sans un besoin « solides / neige /
   gelée » explicite.
5. **La concurrence à battre visuellement** est Wallace + Splash + un
   underwater type WaterThreeJS, pas DualSPHysics.

## 7. Questions ouvertes

1. Pack de textures maison (procédural haute reso) ou assets CC0
   (Poly Haven) dès V-TEX ?
2. L'underwater T1 vise-t-il le **vol dans le bac** (gameplay) ou
   seulement une caméra sous la ligne d'eau ?
3. Le hybride devient-il le défaut 3D dès que nappe ≤ 7 %, ou reste-t-il
   `?renderer=hybrid` jusqu'à AMD/Apple ?
4. Ouvre-t-on XPBD / MPM dans les 18 mois, ou on gèle le solveur sur
   PBF+IPBF clampé ?
