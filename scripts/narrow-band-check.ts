import { writeFileSync } from 'node:fs';
import { conservativeBandProbe } from '../src/next/dev/conservativeBand';
const result = {
  protocol:
    'Periodic extrusion, MUSCL/minmod SSPRK2, fixed volume/momentum/material face fluxes; no product activation',
  probes: [35, 55].map(conservativeBandProbe),
};
writeFileSync('output/p11a/conservative-band.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
