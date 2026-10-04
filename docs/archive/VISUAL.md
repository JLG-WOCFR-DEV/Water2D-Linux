# Rendu 3D et environnement — état de l'art, audit, roadmap

> **Audit historique.** L’ordre et les statuts actuels sont dans
> [ROADMAP.md](ROADMAP-2026-10-03.md) ; les jalons V/F cités ci-dessous sont conservés
> dans [ROADMAP-HISTORY.md](ROADMAP-HISTORY.md). Les anciens diagnostics
> de rendu ne qualifient pas les assets et shaders du workspace courant.

Ce document complète l’historique. Il ne rejoue pas les gates
physiques Terra/Sol. Il répond à un constat produit : **les deux modes 3D
(PBF et PBF + solides) ont un fluide lisible mais un rendu et un décor trop
pauvres** face aux meilleures démos open source, Jean Timex en tête.

Périmètre :

| Surface | Rôle | Renderer par défaut |
| --- | --- | --- |
| **3D PBF** | Volumes, jets, impacts, 6 000 particules | SSFR (Yu–Turk + NR + CF) |
| **3D PBF + solides** | Même fluide + clusters 12 pts, canards/balles | SSFR, mêmes shaders |
| **Heightfield 256²** | Eau calme, ondes, impacts d'objets | Maillage procédural, voie séparée |
| **Billboards** | Diagnostic particulaire | Hors cible « beau » |

Le 2D stylisé n'est pas concerné. Les billboards restent un outil de debug.

---

## 1. Constat — pourquoi ça paraît faiblard

Le solveur et le pipeline SSFR sont déjà plus riches que la plupart des
démos WebGPU. Le sentiment de pauvreté vient **du décor et de la cohérence
optique**, pas du nombre de particules.

Mesures V25 (Pascal, 6 000 particules, 5 scènes × 2 angles) :

| Artefact | Valeur brute | Lecture |
| --- | ---: | --- |
| Nappe verticale de paroi | 33,90 % | Le fluide « grimpe » en nappe blanche |
| Eau derrière opaque | 26,24 % | Canard/verre/tap percés par l'eau |
| Écume surexposée | 7,11 % | Halo additif silhouette + coupe + robinet |
| Pinholes | 0,238 % | Trous de reconstruction |
| Variation temporelle p95 | 1,79 % | Scintillement encore gérable |

Ce que l'œil voit en plus, et que V25 ne mesure pas :

1. **Ciel boueux.** L'IBL est un latlong procédural **128×64 en `rgba8unorm`**,
   clampé à 1.0 avant bake (`src/ibl.ts`). Le disque solaire `pow(s, 260) * 1.7`
   est écrasé. Les reflets de l'eau échantillonnent cette texture LDR, pas un
   cubemap HDR.
2. **Deux mondes visuels.** SSFR a studio plâtre, bac vitré, carrelage PBR 512,
   robinet, lampes, IBL. Le heightfield a un damier sombre, un ciel 4 lignes,
   pas de murs, pas d'IBL, des corps en billboards sphériques, `bloomOk = false`.
3. **Aquarium découpé + studio.** Le cutaway (`cutaway` / `ENV.sun.z`) retire
   le mur côté caméra. Derrière : six plans de plâtre à ±580 / 420. Ni un
   aquarium fermé crédible, ni un skybox, ni un plateau photo.
4. **Caustiques décoratives.** SSFR : bruit `vnoise` + laplacien de profondeur
   3×3. Heightfield : `1.05 - curvature * k`. Aucune projection d'aire
   (Wallace). Les motifs ne suivent pas le soleil ni la géométrie du bac.
5. **Réflexions d'environnement seulement.** L'eau SSFR mélange
   `envMap(reflect)` (IBL 128×64) et une réfraction AABB du bac. Elle ne voit
   pas le robinet, le canard, ni les murs du studio dans le miroir, sauf s'ils
   sont déjà dans le rayon primaire opaque.
6. **Objets jouets.** Canard = union d'ellipsoïdes/sphères dans le shade
   (`wgsl3d.ts` ~4041). En heightfield : un seul quad sphérique. En PBF +
   solides, option sprites des 12 points. Jean `threejs-water` charge un GLTF
   et un SDF de bassin.

---

## 2. État de l'art — ce que les meilleures références font vraiment

Les ratios de FPS entre solveurs différents restent interdits (voir
`ROADMAP.md`). Ici on compare **image, optique, décor**.

### 2.1 Jean Timex — trois dépôts, trois visées

| Dépôt | Ce que c'est | Ce qui fait « beau » | Ce qu'il ne faut pas copier tel quel |
| --- | --- | --- | --- |
| [`jeantimex/fluid`](https://github.com/jeantimex/fluid) commit homologué `9daf3ae` + HEAD actuel | SPH / PIC/FLIP WebGPU, dashboard Particles / Marching Cubes / Raymarch / Screen-Space | **Environnement partagé** (`environment.wgsl`) : ciel horizon/zénith/sol, disque solaire non clampé, damier 4 quadrants, obstacle unique, **shadow map fluide → sol**, foam **simulée** (air piégé + énergie cinétique). Composite SSFR ~180 lignes, lisible. | Chaque adaptateur a son propre solveur et `reset()` au switch Particles. Composite SSFR **sans** IBL, **sans** IOR/Snell, **sans** NR, réfraction = offset d'UV. Scène volontairement SebLague (sol + ciel). |
| [`jeantimex/webgpu-water`](https://github.com/jeantimex/webgpu-water) | Port WebGPU d'Evan Wallace | **Cubemap skybox**, réflexions/réfractions **raytracées** (Snell), caustiques **1024²** par compression d'aire (`dpdx`/`dpdy`), AO analytique, bassin fermé, une sphère. C'est la démo qui « claque ». | Heightfield seul : pas de jets, pas de retournement, pas de volume. |
| [`jeantimex/threejs-water`](https://github.com/jeantimex/threejs-water) | Même physique, Three.js + GLTF | Géométrie **visible** ≠ proxy de déplacement (24 sphères pour un torus knot). Bassins rectangulaires **ou arrondis** (SDF). Caustiques projetées sur les parois courbes. | Le proxy sphérique n'est jamais montré comme mesh final. |

Le composite SSFR de Jean (`composite_final.wgsl`) est instructif par ce qu'il
**simplifie** :

- fond = `getEnvironmentColor()` (ciel **ou** sol, un seul code path) ;
- fluide = Beer-Lambert `exp(-thickness * extinction)` entre `waterColor` et
  `deepWaterColor` ;
- spec Blinn-Phong × Fresnel `pow(1-n·v, 5)` ;
- réfraction = sample UV décalé par `normal.xy * refractionStrength` ;
- foam texture mixée en overlay ;
- ombre fluide sur le sol via shadow map.

Water2D a **plus** de termes physiques (Yu–Turk, NR, CF, IOR 1,333, TIR,
fenêtre de Snell, ACES). Jean a **plus** de punch visuel parce que le ciel et
le sol sont contrastés, le soleil n'est pas LDR, et le fluide se pose dans un
décor unique.

### 2.2 Références open source du même rayon

| Référence | Technique | Transfert utile |
| --- | --- | --- |
| [Evan Wallace — WebGL Water](https://madebyevan.com/webgl-water/) | Heightfield + cubemap + caustiques différentielles | **Cible visuelle du mode heightfield.** Article [Rendering Water Caustics](https://medium.com/@evanwallace/rendering-water-caustics-a3a7aae5b247). |
| [matsuoka-601/Splash](https://github.com/matsuoka-601/Splash) | MLS-MPM + SSFR + **Narrow-Range** + ombres raymarchées | Confirme NR vs bilatéral. Ombres fluide→particules par densité. Démo très « liquide » parce que le fond est sombre et les reflets nets. |
| [matsuoka-601/WebGPU-Ocean](https://github.com/matsuoka-601/WebGPU-Ocean) | SSFR GDC 2010, ~100–300 k particules | Même leçon : surface lisse + environnement contrasté. |
| [dli/fluid](https://github.com/dli/fluid) | PIC/FLIP WebGL, AO sphérique | Occlusion ambiante des particules : le volume a du poids. |
| [rlguy/GridFluidSim3D](https://github.com/rlguy/GridFluidSim3D) | Spray / foam / bubbles (Ihmsen) | Jean l'a porté en 2D hybride. Water2D a déjà 4 000 secondaires ; les classer par énergie plutôt que par silhouette écran. |
| [SebLague/Fluid-Sim](https://github.com/SebLague/Fluid-Sim) | SPH Unity, ombres, couleurs | Origine du look Jean particles. Sol damier + soleil fort = lisibilité, pas photoréalisme. |
| [SPlisHSPlasH](https://github.com/InteractiveComputerGraphics/SPlisHSPlasH) | SPH recherche, surfaces anisotropes | Yu–Turk + marching cubes offline. Inutile en temps réel navigateur, utile comme référence de nappe. |
| Imai et al. — *Complex Refractions for SSFR* | Profondeur avant/arrière, plusieurs traversées | Déjà listé V27. |
| Truong & Yuksel 2018 | Narrow-range 1D + cleanup | Déjà dans Water2D ; manque le **cleanup** et le masque domaine (V26). |

### 2.3 Ce que l'état de l'art « beau » a en commun

Indépendamment du solveur (SPH, PBF, heightfield, MPM) :

1. **Un seul environnement HDR**, partagé par le fond, les reflets et les
   réfractions (cubemap ou latlong 16-bit, pas 8-bit clampé).
2. **Un bassin fermé lisible** (verre + carrelage **ou** skybox), pas un
   mix studio/aquarium/cutaway.
3. **Caustiques liées aux rayons** (aire projetée ou photon map légère),
   pas un bruit.
4. **Objets dont le mesh visible n'est pas le proxy de collision.**
5. **Écume simulée** (énergie, air piégé, voisinage), pas une somme de
   termes écran.
6. **Exposition et tonemap** qui laissent le soleil > 1.0 jusqu'à l'ACES.

Water2D a 1 partiel (IBL LDR), 2 conflictuel, 3 faux, 4 partiel (CSG canard),
5 partiel (whitewater Ihmsen + foam écran), 6 partiel (ACES mais bake 8-bit).

---

## 3. Analyse du code — mode PBF 3D (SSFR)

Fichiers : `src/render3d.ts`, `src/wgsl3d.ts` (shade ~3000–4316), `src/ssfr.ts`,
`src/ibl.ts`, `src/tileTex.ts`, `src/main3d.ts`.

### 3.1 Pipeline (ce qui est déjà solide)

```
ellipsoïdes Yu–Turk + frag_depth
  → profondeur brute
  → épaisseur additive (corde)
  → gaussienne d'épaisseur
  → narrow-range H/V (Truong & Yuksel)
  → curvature flow (van der Laan)
  → upsample bilatéral si demi-résolution (>500 kpx)
  → shade fullscreen (ray-AABB studio/bac/objets + optique eau)
  → whitewater profondeur logicielle
  → bloom quart de résolution + ACES
```

Défauts optiques déjà nommés : IOR 1,333, σ Beer (0,008 / 0,004 / 0,002),
Fresnel Schlick, TIR, fenêtre de Snell sous l'eau, godrays 5 samples.
Chaque terme a un poids et une vue debug (21 vues, dont nappe / overlap).

C'est **plus** que Jean SSFR. Le problème n'est pas l'absence de formules.

### 3.2 Environnement SSFR — graphe réel d'un pixel

Dans `fs` du shade (`wgsl3d.ts` ~3962) :

1. Couleur initiale = `hdrEnv(rd)` = **irradiance 32×16**, pas le spec.
   Un pixel de ciel « vide » est donc plus terne que le latlong spéculaire.
2. Plancher du bac : `floorCol` (tiles 512, GGX, caustiques projetées).
3. Tablier `apronCol` (boîte sombre −20…−0,5).
4. Studio `plasterCol` (plans ±580 / H=420), ignoré si la caméra est dehors
   d'un plan — d'où des murs qui apparaissent/disparaissent selon l'orbite.
5. Opaques : canard CSG, balle, 12 sphères cluster si sprites, rochers,
   cadre métal, robinet AABB, lampes.
6. Eau si `depthSm < tOpaque` et `inTankLiquid`.
7. Overlay verre `applyGlass` : mix 10–64 % selon Fresnel, pas un volume
   de verre (pas de deuxième face, pas d'épaisseur, pas de cubemap scene).
8. `filmicOut` = glow local + ACES + gamma 2,2.

Caméra défaut : `yaw=0.7`, `pitch=-0.45`, `dist=900`, cible `[0,110,0]`.
Le cutaway retire le mur proche : on voit souvent le **montant central**
et une nappe verticale (V25, V28).

### 3.3 IBL — le goulot visuel n°1

```1:6:src/ibl.ts
/** IBL latlong procédural (ciel + soleil + sol), pas un fichier .hdr. */
export const IBL_SPEC_W = 128;
export const IBL_SPEC_H = 64;
export const IBL_IRR_W = 32;
export const IBL_IRR_H = 16;
```

- Bake CPU, `Uint8Array`, `Math.min(1, c)` → **aucune énergie solaire HDR**.
- Irradiance : 24 samples cosine, 32×16. Suffisant pour un fill, pas pour
  un reflet d'eau.
- `envMap` (spec) et `sky()` procédural **coexistent**. Le shade utilise
  `sky()` pour la réfraction sous-marine et `envMap` pour le Fresnel.
  Deux ciels, deux soleils (azimut 129°, élévation 59° vs `sky()` qui
  relit `sunDir()` — OK — mais le heightfield a un troisième soleil
  `(-0.42, 0.78, 0.32)`).

### 3.4 Eau — mélange qui grisaille

```4284:4291:src/wgsl3d.ts
    let Fcl = clamp(F, 0.0, 1.0);
    var wcol = mix(absorb * wrap + refr * beer * S.wRefr, through, 0.62);
    wcol += hdrEnv(n) * 0.05 * (1.0 - Fcl);
    wcol = mix(wcol, envMap(refl), Fcl);
    wcol += spec * keyI() * Fcl;
    ...
    wcol = mix(wcol, vec3f(0.9, 0.95, 0.98), clamp(foam, 0.0, 1.0) * 0.7);
    wcol = mix(wcol, colOpaque, poke * 0.92);
```

- `mix(..., through, 0.62)` force 62 % de l'opaque vu à travers **même
  hors silhouette**. Ça aplatit la couleur de l'eau.
- Foam écran (silhouette + crête + sillage + ménisque + coupe + robinet)
  est **sommée** puis mixée vers du blanc 70 %. D'où le halo V25.
- `poke` recouvre l'eau par l'opaque dès que le gap < 20 unités : utile
  pour les émergences, fatal sur les nappes de paroi.

### 3.5 Mode PBF + solides — mêmes shaders, pire lisibilité

Le shade 3D est **commun**. Différences visuelles :

- jusqu'à 8 corps × 12 sphères de cluster (`ENV.light.z`, `solids[]`)
  dessinées comme des billes de 5,6 si l'option sprites est on ;
- `clusterScale` squash le mesh CSG selon le RMS du cluster ;
- contacts visibles, mais **pas de ménisque géométrique** ni de sillage
  mesh (seulement `bodyWakeFoam` écran).

Le mode solides hérite donc de tous les défauts SSFR, plus le risque
« tas de raisins » si les sprites cluster sont actifs. V28 (mesh visible
≠ proxy) est encore plus urgent ici.

---

## 4. Analyse du code — heightfield (eau calme)

Fichiers : `src/heightfieldRender3d.ts`, `src/heightfieldSurface3d.ts`.

Physique : équation d'onde amortie 256² GPU, persistante, découplée de
`Sim3D`. Gate V21 : 0,0885 ms p95 combiné. Excellent budget.

Rendu (`heightfieldSurfaceProgram`) :

| Élément | Implémentation actuelle | Écart vs Jean `webgpu-water` / Wallace |
| --- | --- | --- |
| Ciel | `mix(zenith, haze) + sun^420`, soleil **en dur** | Cubemap 6 faces HDR |
| Fond | Damier 18×, pierre sombre, joints | Carrelage + caustiques 1024² |
| Murs | **Absents** | Bassin fermé, AO analytique |
| Réflexion | `sky(reflect)` | Raytrace cubemap + parois + sphère |
| Réfraction | `refract` + UV décalé × profondeur | Ray-bassin + objets |
| Caustiques | `1.05 - curvature * k` sur le fond | Aire projetée `dA/dA'` additive |
| Corps | Billboard sphère, wet par Y | Sphère raytracée dans l'optique |
| IBL / bloom / studio / verre | Non branchés (`bloomOk = false`) | Scène unique |

Le heightfield n'appelle **jamais** `ibl.ts` ni `tileTex.ts`. Basculer
SSFR → heightfield (contrat V20/V21, même `Sim3D`) est physiquement
continu et **visuellement un autre produit**.

C'est le plus grand écart « environnement pas beau », et le plus
facile à fermer : la physique d'onde est déjà là, il manque le décor
Wallace.

---

## 5. Tableau comparatif synthétique

Légende : ● présent et crédible · ◐ présent mais faible · ○ absent.

| Capacité | Water2D SSFR (PBF / solides) | Water2D heightfield | Jean `fluid` SSFR | Jean `webgpu-water` |
| --- | :---: | :---: | :---: | :---: |
| Surface lisse (NR / CF / Yu–Turk) | ● | n/a (mesh) | ◐ bilatéral | n/a |
| IOR / Snell / TIR | ● | ◐ IOR seul | ○ | ● |
| Beer-Lambert spectral | ● | ● | ● | ● |
| IBL / cubemap HDR | ◐ 128×64 8-bit | ○ ciel 4 lignes | ○ ciel procédural fort | ● cubemap |
| Environnement unique partagé | ◐ shade monolithique | ○ fork | ● `environment.wgsl` | ● |
| Bassin fermé + verre | ◐ overlay + cutaway | ○ dalle seule | ○ sol infini | ● |
| Caustiques liées aux rayons | ◐ bruit + 3×3 | ◐ courbure | ○ | ● 1024² |
| Shadow map fluide → sol | ○ disks 8 rochers | ○ | ● | AO analytique |
| Foam simulée (énergie) | ◐ whitewater + écran | ○ | ● spawn GPU | n/a |
| Mesh objet ≠ proxy | ◐ CSG canard | ○ sphère | ○ AABB/sphère | ● GLTF (`threejs-water`) |
| Switch renderer sans reset | ● | ● | ○ reset Particles | n/a |
| Debug termes / gates visuels | ● 21 vues, V25 | ◐ | ○ | ○ |

**Lecture :** Water2D gagne l'ingénierie (continuité, debug, optique
nommée, qualification). Jean / Wallace gagnent **la photographie**
(ciel, bassin, caustiques, un seul monde).

---

## 6. Axes d'amélioration (par levier visuel)

Ordre = ce que l'œil corrige d'abord, pas la complexité GPU.

### Axe A — Un environnement unique HDR (P0)

**Pourquoi le rendu paraît plat.** Trois soleils, deux ciels, un IBL
LDR, un studio qui pop selon l'orbite.

Livrable :

- Module `src/env3d.ts` + `env3d.wgsl` partagé par SSFR, heightfield,
  billboards.
- Ciel procédural **HDR** (Hosek–Wilkie ou préetham + disque solaire
  non clampé) baké en `rgba16float` 512×256 latlong **ou** cubemap 256.
- Irradiance et spec GGX préfiltrés (roughness 0 et ~0,25 pour l'eau).
- Option chargement d'un `.hdr` (Poly Haven) derrière `?hdri=`, défaut
  procédural zéro-asset.
- Un seul `sunDir`, une seule exposition, un seul ACES.

Fichiers : `src/ibl.ts` (remplacer le bake 8-bit), `src/wgsl3d.ts`
(`sky` / `envMap` / `hdrEnv`), `src/heightfieldRender3d.ts` (`sky`).

Critère : le soleil reste > 4 en linéaire avant ACES ; SSFR et
heightfield ont le même horizon ; bascule renderer sans saut de teinte.

### Axe B — Bassin Wallace pour le heightfield (P0)

**Pourquoi l'eau calme est moche.** Pas de murs, damier, pas de
cubemap, caustique-courbure.

Livrable, calqué sur `jeantimex/webgpu-water` sans quitter WebGPU natif :

1. Parois + fond du bac (même domaine PBF 440×300×440, ou un inset).
2. Réflexion = cubemap + ray-paroi + ray-corps (sphère/ellipsoïde déjà
   dans `wgsl3d.ts`).
3. Réfraction = même rays, absorption Beer partagée (`sigmaR/G/B`, IOR
   1,333).
4. Passe caustiques 512² (1024² en ultra) : réfracter le soleil à
   travers le heightfield, accumuler `dA/dA'` additif, recevoir sur
   fond **et** parois.
5. AO analytique des arêtes (formule Wallace, quelques lignes).

Le heightfield cesse d'être une démo isolée : c'est le **même bac**
que le SSFR, vu comme nappe.

Critère : capture heightfield au repos comparable (RMSE/SSIM) à une
référence Wallace interne ; p95 rendu + caustiques ≤ 2 ms (marge vs
4 ms V21).

### Axe C — Fermer les artefacts SSFR (P0, déjà V26)

Masque domaine eau/bassin, NR/CF qui ne traversent plus paroi/opaque,
foam en **union bornée** au lieu d'une somme, A/B `range` / CF / `wFoam`.
Sans ça, un meilleur ciel se reflète dans une nappe blanche.

Critère : inchangé vs `ROADMAP.md` V26 (−80 % nappes, −50 % écume,
p95 ≤ 8 ms).

### Axe D — Optique de volume cohérente (P1, V27 + caustiques vraies)

- Profondeur arrière pour les agrégats (Imai), splashes bruts.
- Rejeter toute réfraction devant `tOpaque`.
- Remplacer `termCaustics` + `projectedCaustics` 3×3 par la **même**
  texture de caustiques que le heightfield, projetée sur fond/parois
  depuis les normales SSFR (ou depuis un heightfield basse fréquence
  dérivé de la surface libre).
- Retirer le `mix(..., through, 0.62)` constant : l'opaque transparaît
  seulement selon Beer × gap.

### Axe E — Objets et ligne d'eau (P1, V28)

- Mesh canard/balle (procédural lissé ou glTF) ; collision reste
  sphère/cluster.
- Désactiver les sprites 12 pts par défaut en PBF + solides.
- Ménisque et sillage depuis immersion réelle, pas `cutPlaneFoam`.
- Recadrer la caméra défaut (V28 : < 10 % du sujet masqué, plus de
  montant central).

### Axe F — Scène photographiable (P1)

Choisir **un** contrat de plateau, pas trois :

| Option | Look | Coût | Recommandation |
| --- | --- | --- | --- |
| **Bac fermé type Wallace** | Aquarium photo, cubemap dehors | Moyen | **Défaut heightfield et SSFR « beauté »** |
| **Cutaway aquarium** | Pédagogique, on voit le volume | Déjà là | Opt-in `?cutaway`, plus le défaut |
| **Studio plâtre** | Plateau intérieur | Faible une fois cubemap là | Remplacé par le cubemap ; garder un sol infini optionnel façon Jean particles |

Le cutaway actuel se bat avec le studio et produit la nappe de paroi.
Le défaut visuel doit être **bassin fermé + cubemap**, le cutaway
reste un outil debug / pédagogique.

### Axe G — Hybride nappe + volume (P2, V29)

Heightfield = basses fréquences ; PBF = jets, gouttes, corps. Même
optique A/B/D. Ne pas activer par défaut avant A–E, sinon on compose
deux laideurs.

### Axe H — Hors scope volontaire

- Marching cubes / raymarch Jean : coût élevé, look metaball ou gelée,
  pas un plus « eau » pour ce produit. Garder en backlog P3.
- FFT océan (Tessellarity / ABYSSAL) : autre genre (large étendue).
- Path tracing. Trop cher ; le cubemap + caustiques raster suffisent.

---

## 7. Roadmap visuelle — V31 à V35

Ces jalons **s'ajoutent** à V26–V30. Ils peuvent avancer en parallèle
de V26 (masques SSFR) parce qu'ils touchent surtout `ibl.ts`, le
heightfield et un module d'environnement partagé.

| Jalon | Priorité | Livraison | Fichiers | Effort | Critère de sortie |
| --- | --- | --- | --- | ---: | --- |
| **V31 — Environnement unique HDR** | P0 code livré | SSFR, heightfield et billboards partagent ciel, soleil, exposition. | `src/ibl.ts` bake `rgba16float` 256×128 ; `src/env3d.ts` ; `sky`/`envMap` = `envSky` ; heightfield sample le même IBL. Gates visuels V9/V21 à recalibrer. | 4–6 j-i | Code : latlong HDR non clampé, un `sunDir`. Recalibrer les PNG Pascal. |
| **V32 — Heightfield Wallace** | P0 | L'eau calme a un bac, un cubemap, des caustiques d'aire et de l'AO. | `heightfieldRender3d.ts` (parois, rays, passe caustiques) ; réutiliser IOR/Beer V31 ; tests `tests/heightfieldGate.test.ts` + captures. | 6–10 j-i | Parois visibles ; caustiques corrélées au soleil (A/B azimut) ; p95 rendu+caustiques ≤ 2 ms ; gate V21 toujours vert. |
| **V33 — Plateau produit** | P1 | Le défaut 3D est un bassin fermé, le cutaway devient option. | `wgsl3d.ts` `cutaway` / `studioHit` / `applyGlass` ; `main3d.ts` caméra ; persist. | 3–5 j-i | Défaut = bac fermé ; `?cutaway` restaure l'aquarium ouvert ; cadre masque < 10 % (reprise V28) ; pas de mur studio qui pop. |
| **V26** (inchangé) | P0 | Nappes / écume SSFR. | `render3d.ts`, `wgsl3d.ts` | 5–8 j-i | Voir `ROADMAP.md`. |
| **V27′ — Caustiques communes** | P1 | Une texture de caustiques pour heightfield **et** SSFR. | Sortie V32 bindée dans le shade SSFR à la place de `termCaustics`/`projectedCaustics`. | 3–5 j-i | 0 fuite sur opaque ; caustiques bougent avec les normales sur 3 scènes ; +≤1,5 ms p95. |
| **V28** (inchangé) | P1 | Meshes, ligne d'eau, caméra. | shade corps, `main3d.ts` | 5–8 j-i | Voir `ROADMAP.md`. |
| **V34 — Foam énergétique** | P2 | Réduire le blanc écran ; s'appuyer sur le whitewater déjà simulé. | `wgsl3d.ts` `termFoam*` ; spawn whitewater ; composite. | 3–5 j-i | Écume surexposée −50 % **sans** perdre les crêtes d'impact ; whitewater visible sur splash. |
| **V29–V30** | P2 | Hybride + promotion preset. | Comme `ROADMAP.md`, après V31–V33. | 13–22 j-i | Inchangé. |

Effort **nouveau** (V31–V34) : **16–26 j-i**.  
Effort **déjà planifié** V26–V30 : 31–51 j-i dont V25 livré.

### Ordre recommandé

```
V31 (ciel HDR partagé) ─┬─► V32 (heightfield Wallace)
                        │
V26 (nappes SSFR)    ───┴─► V33 (bac fermé défaut)
                              ├─► V27′ (caustiques communes)
                              ├─► V28 (objets / caméra)
                              └─► V34 (foam)
                                    └─► V29 hybride → V30 preset
```

V31 d'abord : c'est le plus petit patch pour que **les deux modes 3D**
et **les deux renderers** cessent d'avoir l'air de démos différentes.
V32 ensuite, parce que le heightfield est aujourd'hui le plus loin du
SOTA visuel alors que sa physique est déjà payée.

### Règles de promotion (en plus de `ROADMAP.md`)

1. Ne pas « monter le bloom / le foam / le CF » pour faire plus beau :
   ça aggrave V25.
2. Tout nouveau ciel se branche dans SSFR **et** heightfield la même PR.
3. Interdiction d'un quatrième soleil ou d'un second IOR.
4. Une capture heightfield au repos doit pouvoir se lire à côté d'une
   capture `webgpu-water` (même genre d'image : bassin, cubemap,
   caustiques), pas à côté d'un damier flottant dans le vide.
5. PBF + solides n'a pas de renderer séparé : il hérite V31–V34. Les
   sprites cluster restent off par défaut après V28.

### Preuves

- Recalibrer les baselines V9 (SSFR) et V21 (heightfield) **après** V31
  (changement de ciel = RMSE hors enveloppe, c'est attendu).
- Étendre `--realism-audit` : luminance du disque solaire, corrélation
  caustique/azimut, ΔE horizon SSFR vs heightfield.
- Aucun ratio de perf vs Jean. Comparer des captures et des métriques
  d'image, pas des ms de solveur.

---

## 8. Décisions

1. **Le défaut visuel 3D vise Wallace/Jean `webgpu-water` pour le décor,
   et le SSFR actuel (NR + Yu–Turk) pour les volumes** — pas le damier
   SebLague de `jeantimex/fluid`.
2. **Un module d'environnement unique**, HDR, partagé. Le heightfield
   n'a plus le droit d'avoir son propre `sky()`.
3. **Bassin fermé par défaut**, cutaway opt-in. Le studio plâtre disparaît
   au profit du cubemap.
4. **Ne pas ajouter marching cubes / raymarch** tant que A–E ne sont pas
   verts : ce serait un quatrième look, pas une correction du décor.
5. **PBF et PBF + solides restent le même shade.** Le mode solides se
   corrige en héritage + V28 (mesh), pas par un renderer dédié.

## 9. Questions ouvertes

1. Ciel procédural HDR seul, ou aussi chargement `.hdr` Poly Haven dès V31 ?
2. Résolution caustiques défaut : 512² (budget Pascal) ou 1024² comme Wallace ?
3. Le bac fermé doit-il montrer le **verre** (Fresnel cubemap, plus cher)
   ou seulement des parois carrelées opaques + eau (plus simple, déjà un
   bond) ?
