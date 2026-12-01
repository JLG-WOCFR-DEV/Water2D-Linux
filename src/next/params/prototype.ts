import type { ParamDef } from './types';

/** RF-41 UI prototype only; these values do not calibrate or drive a production solver. */
export const prototypeParamDefs: readonly ParamDef[] = [
  {
    id: 'prototype.brushRadius',
    kind: 'number',
    default: 0.45,
    min: 0.15,
    max: 1.25,
    step: 0.05,
    unit: 'm',
    label: { fr: 'Portée du geste', en: 'Gesture radius' },
    help: { fr: 'Rayon du pinceau de démonstration.', en: 'Radius of the demonstration brush.' },
    tier: 'simple',
    group: 'prototype',
    owner: 'ui-prototype',
    urlFlag: 'p.prototype.brushRadius',
  },
  {
    id: 'prototype.impulse',
    kind: 'number',
    default: 1,
    min: 0.1,
    max: 3,
    step: 0.1,
    unit: 'm/s',
    label: { fr: 'Intensité du geste', en: 'Gesture strength' },
    help: { fr: 'Impulsion dans la démonstration CPU.', en: 'Impulse in the CPU demonstration.' },
    tier: 'simple',
    group: 'prototype',
    owner: 'ui-prototype',
    urlFlag: 'p.prototype.impulse',
  },
];
