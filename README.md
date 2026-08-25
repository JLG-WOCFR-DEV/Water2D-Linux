# Water2D

Simulation de fluide **Position-Based Fluids (PBF)** temps réel dans le navigateur, en **2D et 3D**, calculée et rendue intégralement en **WebGPU** — zéro dépendance runtime.

- **2D** — bac avec robinet, trou de vidange, rochers posables, corps flottants (canard/balle), rendu stylisé : sprites anisotropes étirés par la vitesse, flou bilatéral, caustiques, réfraction/dispersion, écume animée, bloom, tonemapping ACES. Parité CPU/GPU : le même solveur tourne en JavaScript pur (secours) ou en compute shaders.
- **3D** (`?mode=3d`) — bac 440×300×440, orbite caméra, robinet, rochers, corps flottants saisisables, vidange du sol ; rendu **SSFR** (sphères instanciées → profondeur → flou bilatéral → ombrage Fresnel/spéculaire/absorption).

## Démarrage

```bash
npm install
npm run dev        # http://localhost:8000
```

| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement Vite |
| `npm run build` | vérification TS + build production dans `dist/` |
| `npm run preview` | sert le build |
| `npm test` | tests Vitest (invariants physiques CPU + garde-fous WGSL) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript strict |
| `npm run format` | formatage Prettier |

Prérequis : Node ≥ 20.19 et un navigateur WebGPU (Chrome/Edge 113+, Safari 26+). Sans GPU matériel identifié, la 2D bascule automatiquement sur la sim CPU (ou `?force`) et la 3D se désactive (sécurité machine) sauf `?force`.

## Contrôles

| Action | Effet |
|---|---|
| Glisser | agiter l'eau (2D) / orbiter (3D) |
| Molette | zoom (2D) / distance caméra (3D) |
| O / C | mode rochers / tout effacer |
| D / B | canard / balle |
| Espace | réinitialiser l'eau |
| V (3D) | ouvrir/fermer le sol (vidange) |

Le panneau « Options graphiques » regroupe qualité, physique (gravité, vorticité, cohésion), rendu eau, vues debug (particules, vitesse, pression λ, vorticité, voisins) — persisté en `localStorage` par mode.

## Flags URL

Sim : `?mode=3d` · `?cpu` · `?force` · `?pcount=N` · `?fps=N` · `?fast` · `?novort` · `?nocoh` · `?vort=X`
Scène : `?duck` · `?ball` · `?tap` · `?rock` · `?zoom=Z&zx=X&zy=Y`
Auto-test headless : `?selftest=N` (+ `?splash`, `?stage=K` pour borner les passes, `?scopes` pour les readbacks, `?noshade`), `?prof` (latences p50/p95/max + heap), `?bisect` (3D : isole la passe fautive). Résultat JSON exposé sur `window.__result` / `window.__done`.

## Architecture

```
src/
├─ main.ts / main3d.ts     bootstraps 2D/3D, UI, boucle à pas fixe, harnais self-test
├─ sim.ts                  solveur PBF de référence (CPU JS)
├─ simGpu.ts / wgslComp.ts orchestration + kernels compute 2D
├─ sim3d.ts / wgsl3d.ts    idem 3D + shaders SSFR
├─ renderer.ts / render3d.ts  graphes de rendu 2D / 3D
└─ persist.ts              sauvegarde des réglages
```

**Solveur (PBF, Macklin & Müller 2013)** : prédiction gravité+souris → contrainte de densité λ (poly6/spiky, s_corr anti-cluster) en itérations Jacquelin relaxées **adaptatives** (3→1 quand ρ→ρ₀) → XSPH, confinement de vorticité, cohésion d'Akinci. Voisinage par counting sort atomique sur grille régulière (scan préfixe mono-workgroup, scatter atomique). Corps flottants : accumulation atomique bornée (virgule fixe 1/256, ≤2048 contributeurs) puis intégration — entièrement parallèle. Émission/compaction sans trous via scan des vivants + insertion hashée au robinet.

**Rendu** : 2D = screen-space fluids (sprites additifs anisotropes → champ rgba16float → blur bilatéral → bloom quart de résolution → shade procédural). 3D = SSFR (icosphères instanciées, depth+normales packées, blur bilatéral séparable, Fresnel Schlick, atténuation en profondeur, écume par écart de profondeur).

## Limites connues

- WebGPU requis (pas de repli WebGL).
- Grille 3D plafonnée à 16 383 cellules (~boîte 4600 unités à HRAD 28) — refus propre.
- Adaptateurs non identifiés/logiciels traités comme non fiables (protection machine).

## Évolutions envisagées

IPBF (descente Newton 2ᵉ ordre, TOG 2025) · particules de bord d'Akinci · whitewater spray/écume/bulles · passe d'épaisseur Beer-Lambert + filtre Narrow-Range en SSFR · solveur hybride PIC/FLIP.

## Crédits

- Macklin & Müller, *Position Based Fluids*, ACM TOG 2013 ; *Unified Particles* 2014
- Van der Laan et al., *Screen Space Fluid Rendering*, GDC 2010
- Akinci et al. 2012 (cohésion/bordes) · Fedkiw (confinement de vorticité) · XSPH (Monaghan)
- Inspirations open source : [jeantimex/fluid](https://github.com/jeantimex/fluid), [matsuoka-601/WebGPU-Ocean & Splash](https://github.com/matsuoka-601/webgpu-ocean), [dli/fluid](https://github.com/dli/fluid), [SebLague/Fluid-Sim](https://github.com/SebLague/Fluid-Sim)

## Licence

[MIT](./LICENSE)
