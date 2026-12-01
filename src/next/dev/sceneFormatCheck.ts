import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { productBaseScene } from '../liquid/productTank';
import { advance, fingerprints, take } from './timeCheck';

/** Initial scene piston must be exactly equivalent to the API command at tick zero. */
export async function sceneFormatCheck(device: GPUDevice, tier: ApicTier) {
  const base = productBaseScene(),
    waveMaker = { amplitudeMetres: 0.002, frequencyHz: 0.8 };
  const sims = [
    take(await ApicSim3d.create(device, { ...base, waveMaker }, tier)),
    take(await ApicSim3d.create(device, base, tier)),
  ];
  try {
    take(sims[1].setWaveMaker(waveMaker));
    const starts = sims.map((sim) => sim.waveMaker());
    for (const sim of sims) await advance(device, sim, 240);
    const hashes = await Promise.all(sims.map(async (sim) => fingerprints(await sim.snapshot())));
    const initialEqualsCommand = JSON.stringify(hashes[0]) === JSON.stringify(hashes[1]);
    const invalid = await ApicSim3d.create(
      device,
      { ...base, waveMaker: { amplitudeMetres: 0.04, frequencyHz: 1 } },
      tier,
    );
    if (invalid.ok) invalid.value.dispose();
    const noRoom = await ApicSim3d.create(
      device,
      {
        ...base,
        tank: { ...base.tank, bounds: { min: [0, 0, -0.02], max: [0.04, 0.12, 0.02] } },
        waveMaker: { amplitudeMetres: 0.03, frequencyHz: 1 },
      },
      tier,
    );
    if (noRoom.ok) noRoom.value.dispose();
    return {
      passed:
        initialEqualsCommand &&
        !invalid.ok &&
        !noRoom.ok &&
        starts.every((s) => s?.phaseRadians === 0 && s.positionMetres === 0),
      initialEqualsCommand,
      starts,
      hashes,
      invalidRefused: !invalid.ok,
      strokeRefused: !noRoom.ok,
    };
  } finally {
    sims.forEach((sim) => sim.dispose());
  }
}
