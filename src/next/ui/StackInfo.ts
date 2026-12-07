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
      fr: 'Toutes les 1/120 s, en deux sous-pas, les particules déposent leur vitesse sur une grille 3D (méthode APIC). La pression qui rend l’eau incompressible y est résolue par gradient conjugué préconditionné par multigrille (MGPCG), puis la grille corrige les particules.',
      en: 'Every 1/120 s, in two substeps, the particles deposit their velocity on a 3D grid (APIC method). The pressure that keeps water incompressible is solved there by multigrid-preconditioned conjugate gradient (MGPCG), then the grid corrects the particles.',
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
  );
}
