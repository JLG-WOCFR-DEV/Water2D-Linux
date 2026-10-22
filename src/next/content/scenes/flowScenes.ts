import type { SceneDoc4 } from '../../scene-v2/types';
import dam from './rupture-barrage.json';

// T6 authored dimensions and initial conditions; no fitted force or time shift.
// Water: NBS, Absolute viscosity of water, 1952 (998.2 kg/m³, .001002 Pa s),
// https://nvlpubs.nist.gov/nistpubs/jres/048/jresv48n1p1_A1b.pdf ; surface tension:
// MIT Lienhard Research Group, Thermophysical properties of seawater, 2023,
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (accessed 2026-10-23).
// Martin & Moyce, Part IV. An experimental study of the collapse of liquid columns on a rigid horizontal plane,
// The Royal Society, Phil. Trans. A 244, 1952, pp.312–324, https://doi.org/10.1098/rsta.1952.0006 .
// Table 2 p.317, n²=2, mean for a=2¼ inch, checked against the original scan on 2026-10-23:
// https://www.math.ntu.edu.tw/~shyue/orch08/benchmarks/lowmach/broken-dam/91519.pdf .
// Our a=.12m, height=2a, channel .6×.1m. T=t sqrt(2g/a), Z=x/a, x measured from the left wall.
// The article normalises experimental time at Z=1.44 (T=1.19); our simulation uses tick zero without refitting.
// ±15% is an authored numerical acceptance tolerance, NOT an experimental confidence interval.
export const damBreakScene = dam as unknown as SceneDoc4;
