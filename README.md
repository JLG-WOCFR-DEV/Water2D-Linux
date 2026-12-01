<!-- readme-explicatif-fr -->

# Water 2D · De la particule à la surface du bassin

Tester des scènes de fluide 2D et 3D avec obstacles, interactions et modes de reconstruction de la surface.

*Version documentée sur la branche `main`, révision `4889274e`.*

![Banc 3D PBF avec l’encre passive activée](docs/readme/01-apercu.webp)

*Banc 3D PBF avec l’encre passive activée* [Source](https://github.com/JLG-WOCFR-DEV/Water2D-Linux/blob/4889274e5ae172c6bc254e6d4a949c12591c7977/docs/reviews/2026-10-03-passive-ink-3d/images/pbf-12000-on.png)

![Contre-épreuve avec l’encre passive désactivée](docs/readme/02-apercu.webp)

*Contre-épreuve avec l’encre passive désactivée* [Source](https://github.com/JLG-WOCFR-DEV/Water2D-Linux/blob/4889274e5ae172c6bc254e6d4a949c12591c7977/docs/reviews/2026-10-03-passive-ink-3d/images/pbf-12000-off.png)

## L’idée centrale

PBF corrige des positions pour rapprocher la densité particulaire d’une cible. Le rendu reconstruit ensuite une surface lisible, ce qui permet de diagnostiquer séparément solveur, surface et optique.

## Suivre le code

- [`src/main.ts`](https://github.com/JLG-WOCFR-DEV/Water2D-Linux/blob/4889274e5ae172c6bc254e6d4a949c12591c7977/src/main.ts)
- [`prototypes/gpui-basin/src/physics.wgsl`](https://github.com/JLG-WOCFR-DEV/Water2D-Linux/blob/4889274e5ae172c6bc254e6d4a949c12591c7977/prototypes/gpui-basin/src/physics.wgsl)
- [`prototypes/gpui-basin/src/water_surface.wgsl`](https://github.com/JLG-WOCFR-DEV/Water2D-Linux/blob/4889274e5ae172c6bc254e6d4a949c12591c7977/prototypes/gpui-basin/src/water_surface.wgsl)
- [`docs/reviews/2026-09-30-water-audit/README.md`](https://github.com/JLG-WOCFR-DEV/Water2D-Linux/blob/4889274e5ae172c6bc254e6d4a949c12591c7977/docs/reviews/2026-09-30-water-audit/README.md)

## Stack technique

TypeScript, WebGPU et WGSL, Vite, Vitest, outils Playwright et prototype natif expérimental Rust/GPUI.

## Trois opérations à distinguer

1. **Correction particulaire.** Le PBF estime la densité d’une particule à partir de ses voisines. La contrainte `Cᵢ = ρᵢ/ρ₀ − 1` compare cette estimation à la densité cible `ρ₀`. Les itérations corrigent les positions prédites, ce qui rapproche le matériau d’un liquide peu compressible.
2. **Reconstruction de surface.** Les contributions des particules sont transformées en une enveloppe visible. Un défaut de surface peut dépendre de la reconstruction même si le mouvement des particules reste cohérent.
3. **Optique et matière.** Reflets, absorption, transparence et encre aident à lire le volume. Les deux captures du banc encre passive sont des vues d’un scénario daté et illustrent le réglage associé.

Le prototype GPUI a ses propres shaders et son propre périmètre de validation. Utiliser les rapports correspondant à la scène et au mode testés.

## Essayer

Dans un bassin, perturber le liquide sans changer la caméra. Comparer la vue des particules, la surface finale et l’effet d’un réglage d’optique. Consulter la scène de banc qui correspond au mode testé.

Installer les dépendances verrouillées et lancer le serveur de développement.

```sh
npm ci
npm run dev
```

## Pour aller plus loin

- [Guide d’origine](README-GUIDE.md)
- [Tutoriel Nodevember de yapitw, modèle éditorial](https://github.com/yapitw/nodevember/blob/main/2026/day02-furniture-v3-corner/tutorial/README.md)
- [Autre tutoriel Nodevember sur le sujet · Fumée volumique et grilles](https://github.com/yapitw/nodevember/blob/main/2026/day20-smoke-v10-cream-plume/tutorial/README.md)
