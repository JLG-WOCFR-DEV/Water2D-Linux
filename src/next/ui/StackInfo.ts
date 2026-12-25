import { h } from 'preact';
import { say } from './state';

type Copy = { readonly fr: string; readonly en: string };

/** The stack in five steps, from the water to the screen. Numbers match the solver tiers and the renderer. */
export const STACK_STEPS: readonly { readonly id: string; readonly title: Copy; readonly body: Copy }[] = [
  {
    id: 'particles',
    title: { fr: 'Particules', en: 'Particles' },
    body: {
      fr: 'L’eau est faite de 65 536 particules (32 k en qualité légère, 262 k en haute). Chacune transporte sa vitesse, sa matière et sa couleur.',
      en: 'The water is 65,536 particles (32 k in light quality, 262 k in high). Each carries its velocity, material and colour.',
    },
  },
  {
    id: 'grid',
    title: { fr: 'Grille et pression', en: 'Grid and pressure' },
    body: {
      fr: 'Toutes les 1/60 s dans un bac simple, toutes les 1/120 s dans les autres, en deux sous-pas, les particules déposent leur vitesse sur une grille 3D (méthode APIC). La pression qui rend l’eau incompressible y est résolue par gradient conjugué préconditionné par multigrille (MGPCG), puis la grille corrige les particules.',
      en: 'Every 1/60 s in a plain tank, every 1/120 s in the others, in two substeps, the particles deposit their velocity on a 3D grid (APIC method). The pressure that keeps water incompressible is solved there by multigrid-preconditioned conjugate gradient (MGPCG), then the grid corrects the particles.',
    },
  },
  {
    id: 'matter',
    title: { fr: 'Objets et matières', en: 'Objects and materials' },
    body: {
      fr: 'Jusqu’à 8 objets rigides flottent ou coulent selon leur densité, avec la poussée d’Archimède calculée sur leur forme. Eau, eau salée, huile et miel ont des densités et viscosités tirées de sources publiées.',
      en: 'Up to 8 rigid objects float or sink by their density, with buoyancy computed over their shape. Water, salt water, oil and honey use densities and viscosities from published sources.',
    },
  },
  {
    id: 'image',
    title: { fr: 'Image', en: 'Image' },
    body: {
      fr: 'La surface est reconstruite depuis les particules, puis chaque pixel lance un rayon dans l’eau : réfraction, reflets de Fresnel, absorption de la couleur avec la profondeur, caustiques sur le fond, mousse et bulles, puis lissage temporel et rendu tonal AgX.',
      en: 'The surface is rebuilt from the particles, then each pixel casts a ray into the water: refraction, Fresnel reflections, colour absorption with depth, caustics on the floor, foam and bubbles, then temporal smoothing and AgX tone mapping.',
    },
  },
  {
    id: 'platform',
    title: { fr: 'Socle', en: 'Platform' },
    body: {
      fr: 'Tout tourne sur la carte graphique avec WebGPU (shaders WGSL), dans le navigateur. Interface en TypeScript et Preact, construite avec Vite. La simulation est déterministe : revenir en arrière rejoue les mêmes pas.',
      en: 'Everything runs on the graphics card with WebGPU (WGSL shaders), in the browser. Interface in TypeScript and Preact, built with Vite. The simulation is deterministic: rewinding replays the same steps.',
    },
  },
];

/**
 * One substep of the solver, in the order ApicSim3d dispatches it. Settings quoted from DEFAULT_TIER (apic/layout.ts):
 * MGPCG at most 4 iterations to 1e-3 of max |b|, 2 smoothing sweeps, density correction once per quantum; step and FLIP
 * from OPEN_STEP (apic/openStep.ts) in a plain tank: 2 substeps per 1/60 s, FLIP 0.49 inside and 0.25 at the surface.
 */
export const SIM_PASSES: readonly { readonly id: string; readonly title: Copy; readonly body: Copy }[] = [
  {
    id: 'p2g',
    title: { fr: '1. Particules → grille (P2G)', en: '1. Particles → grid (P2G)' },
    body: {
      fr: 'Chaque particule répartit sa vitesse sur les 3 × 3 × 3 faces de maille voisines, pondérées par une B-spline quadratique. Elle y ajoute sa matrice affine C (APIC) : la rotation locale du fluide n’est pas perdue au passage. La grille est décalée (MAC) : chaque composante de vitesse vit sur une face. Environ 8 particules par maille, maille de 7 à 11 mm.',
      en: 'Each particle spreads its velocity over the 3 × 3 × 3 neighbouring cell faces, weighted by a quadratic B-spline. It adds its affine matrix C (APIC), so the local rotation of the fluid is not lost on the way. The grid is staggered (MAC): each velocity component lives on a face. About 8 particles per cell, cells 7 to 11 mm wide.',
    },
  },
  {
    id: 'surface',
    title: { fr: '2. Surface', en: '2. Surface' },
    body: {
      fr: 'Une fonction de distance (level set) est reconstruite depuis les particules puis lissée : elle dit quelles mailles sont de l’eau, de l’air, ou en partie dans un objet. Les parois et les objets coupent les faces en fractions ouvertes.',
      en: 'A distance function (level set) is rebuilt from the particles then redistanced: it tells which cells are water, air, or partly inside an object. Walls and objects cut faces into open fractions.',
    },
  },
  {
    id: 'forces',
    title: { fr: '3. Forces', en: '3. Forces' },
    body: {
      fr: 'Sur les faces : gravité (ou champ de marée, de planète), viscosité du miel ou de l’huile, tension de surface (modèle CSF) quand la scène l’active. Les gestes de la souris sont des impulsions données aux particules juste avant.',
      en: 'On the faces: gravity (or a tide or planet field), viscosity of honey or oil, surface tension (CSF model) when the scene enables it. Mouse gestures are impulses given to the particles just before.',
    },
  },
  {
    id: 'pressure',
    title: { fr: '4. Pression (MGPCG)', en: '4. Pressure (MGPCG)' },
    body: {
      fr: 'L’eau ne se comprime pas : la divergence de la vitesse doit être nulle. On résout l’équation de Poisson ∇·(∇p) = ∇·u* / Δt par gradient conjugué, préconditionné par un cycle en V multigrille (2 lissages par niveau). Au plus 4 itérations, jusqu’à un résidu de 10⁻³. Puis u = u* − Δt ∇p. La même pression intégrée sur la surface d’un objet donne sa poussée d’Archimède et son couple.',
      en: 'Water does not compress: the velocity divergence must be zero. The Poisson equation ∇·(∇p) = ∇·u* / Δt is solved by conjugate gradient, preconditioned by a multigrid V-cycle (2 smoothing sweeps per level). At most 4 iterations, down to a residual of 10⁻³. Then u = u* − Δt ∇p. The same pressure integrated over an object’s surface gives its buoyancy and torque.',
    },
  },
  {
    id: 'density',
    title: { fr: '5. Correction de densité', en: '5. Density correction' },
    body: {
      fr: 'À chaque pas, une seconde projection pousse les particules des mailles trop pleines vers les mailles creuses. Sans elle, l’eau perd lentement du volume et s’entasse contre les parois.',
      en: 'At every step, a second projection pushes particles from crowded cells towards sparse ones. Without it, the water slowly loses volume and piles up against walls.',
    },
  },
  {
    id: 'g2p',
    title: { fr: '6. Grille → particules (G2P)', en: '6. Grid → particles (G2P)' },
    body: {
      fr: 'Chaque particule relit sa vitesse et une nouvelle matrice C sur la grille. Sa nouvelle vitesse mélange la vitesse de la grille (APIC) et, pour moitié environ, sa propre vitesse plus le changement calculé par la grille (FLIP ; un quart près de la surface) : les vagues s’amortissent moins. Puis elle avance : x ← x + v Δt, en rebondissant sur les objets.',
      en: 'Each particle reads back its velocity and a new matrix C from the grid. Its new velocity blends the grid velocity (APIC) with, for about half, its own velocity plus the change computed on the grid (FLIP; a quarter near the surface), so waves damp less. Then it moves: x ← x + v Δt, bouncing off objects.',
    },
  },
];

/** The substep loop as a diagram: particles on the left, the MAC grid passes on the right, P2G above, G2P below. */
function SimLoopDiagram() {
  const box = (x: number, label: string, sub: string) => [
    h('rect', { x, y: 8, width: 112, height: 216, rx: 12, class: 'sim-box' }),
    h('text', { x: x + 56, y: 30, class: 'sim-title' }, label),
    h('text', { x: x + 56, y: 46, class: 'sim-sub' }, sub),
  ];
  const pill = (x: number, y: number, label: string, key: string) => [
    h('rect', { key: key + 'r', x: x + 10, y, width: 92, height: 26, rx: 13, class: 'sim-pill' }),
    h('text', { key: key + 't', x: x + 56, y: y + 17, class: 'sim-pill-text' }, label),
  ];
  const gridPasses = [
    say('2 · Surface', '2 · Surface'),
    say('3 · Forces', '3 · Forces'),
    say('4 · Pression', '4 · Pressure'),
    say('5 · Densité', '5 · Density'),
  ];
  return h(
    'svg',
    {
      class: 'play-stack-diagram',
      viewBox: '0 0 332 232',
      role: 'img',
      'aria-label': say(
        'Boucle d’un sous-pas : les particules transfèrent leur vitesse à la grille (P2G), la grille calcule surface, forces, pression et densité, puis rend la vitesse aux particules (G2P) qui avancent.',
        'Substep loop: particles transfer their velocity to the grid (P2G), the grid computes surface, forces, pressure and density, then returns velocity to the particles (G2P), which move.',
      ),
    },
    h(
      'defs',
      null,
      h(
        'marker',
        {
          id: 'sim-arrow',
          viewBox: '0 0 10 10',
          refX: 9,
          refY: 5,
          markerWidth: 7,
          markerHeight: 7,
          orient: 'auto-start-reverse',
        },
        h('path', { d: 'M0 0 L10 5 L0 10 z', class: 'sim-arrow-head' }),
      ),
    ),
    ...box(4, say('Particules', 'Particles'), say('65 536 · x, v, C', '65,536 · x, v, C')),
    ...box(216, say('Grille MAC', 'MAC grid'), say('vitesses sur les faces', 'velocities on faces')),
    ...pill(4, 92, say('matière, couleur', 'material, colour'), 'm'),
    ...pill(4, 176, 'x ← x + v Δt', 'x'),
    ...gridPasses.flatMap((label, i) => pill(216, 60 + i * 40, label, 'g' + i)),
    ...[0, 1, 2].map((i) =>
      h('line', {
        key: 'd' + i,
        x1: 272,
        y1: 86 + i * 40,
        x2: 272,
        y2: 99 + i * 40,
        class: 'sim-step',
        'marker-end': 'url(#sim-arrow)',
      }),
    ),
    h('line', { x1: 118, y1: 72, x2: 214, y2: 72, class: 'sim-flow', 'marker-end': 'url(#sim-arrow)' }),
    h('text', { x: 166, y: 64, class: 'sim-flow-label' }, '1 · P2G'),
    h('text', { x: 166, y: 88, class: 'sim-sub' }, say('B-spline + C', 'B-spline + C')),
    h('line', { x1: 214, y1: 190, x2: 118, y2: 190, class: 'sim-flow', 'marker-end': 'url(#sim-arrow)' }),
    h('text', { x: 166, y: 182, class: 'sim-flow-label' }, '6 · G2P'),
    h('text', { x: 166, y: 206, class: 'sim-sub' }, say('APIC + 49 % FLIP', 'APIC + 49 % FLIP')),
    h('text', { x: 166, y: 126, class: 'sim-sub' }, say('× 2 sous-pas', '× 2 substeps')),
    h('text', { x: 166, y: 140, class: 'sim-sub' }, say('par 1/60 s', 'per 1/60 s')),
  );
}

/** Short tags shown before the panel is opened. */
export const STACK_TAGS = ['WebGPU', 'APIC 3D', 'MGPCG', 'WGSL', 'TypeScript', 'Preact'] as const;

/** « Comment ça marche » in the experiments drawer: the tags at a glance, the five steps on demand. */
export function StackInfo() {
  return h(
    'details',
    { class: 'play-stack' },
    h(
      'summary',
      null,
      h('strong', null, say('Comment ça marche', 'How it works')),
      h(
        'span',
        { class: 'play-stack-tags' },
        STACK_TAGS.map((tag) => h('span', { key: tag }, tag)),
      ),
    ),
    h(
      'ol',
      { class: 'play-stack-steps' },
      STACK_STEPS.map((step) =>
        h(
          'li',
          { key: step.id },
          h('strong', null, say(step.title.fr, step.title.en)),
          h('p', null, say(step.body.fr, step.body.en)),
        ),
      ),
    ),
    h(
      'section',
      { class: 'play-stack-tech' },
      h('h3', null, say('Un sous-pas en détail', 'One substep in detail')),
      h(
        'p',
        null,
        say(
          'Hybride particules-grille : les particules transportent l’eau sans la diffuser, la grille rend le calcul de pression rapide. À chaque sous-pas, le calcul fait l’aller-retour ci-dessous, sur la carte graphique.',
          'Particle-grid hybrid: particles carry the water without smearing it, the grid makes the pressure solve fast. Each substep makes the round trip below, on the graphics card.',
        ),
      ),
      h(SimLoopDiagram, null),
      h(
        'dl',
        { class: 'play-stack-passes' },
        SIM_PASSES.flatMap((pass) => [
          h('dt', { key: pass.id + 't' }, say(pass.title.fr, pass.title.en)),
          h('dd', { key: pass.id + 'd' }, say(pass.body.fr, pass.body.en)),
        ]),
      ),
    ),
  );
}
