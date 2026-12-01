import type { SceneDoc4 } from '../../scene-v2/types';
import scene from './plage.json';

// P18 authored flume: 1.6 x .04 m, still depth .08 m, toe x=.85 m, slope tan(beta)=1/4.
// Dimensions and piston settings are engineering choices, not Synolakis's 1:19.85 laboratory geometry.
// Synolakis, The runup of solitary waves, Cambridge UP, JFM 185, 1987, pp.523–545,
// https://doi.org/10.1017/S002211208700329X (accessed 2026-10-23).
// Water at 20 C is unchanged from P11: NBS, Absolute viscosity of water, 1952,
// https://nvlpubs.nist.gov/nistpubs/jres/048/jresv48n1p1_A1b.pdf ; MIT Lienhard Research Group,
// Thermophysical properties of seawater, 2023,
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (accessed 2026-10-23).
// Slip boundary, friction=0: NETL / US DOE, MFiX V&V Manual, MMS05, undated,
// https://mfix.netl.doe.gov/doc/vvuq-manual/main/html/mms/mms-05.html (accessed 2026-10-23).
export const plageScene = scene as unknown as SceneDoc4;
export const PLAGE_PROFILE = Object.freeze({
  depthMetres: 0.08,
  slope: 0.25,
  toeXMetres: 0.85,
  lengthMetres: 1.6,
  widthMetres: 0.04,
  gaugeXMetres: 0.45,
});
/** Manual pulses only; no display-driven timer or automatic command is part of the scene. */
export const PLAGE_PULSES = Object.freeze({
  minimal: Object.freeze({ strokeMetres: 0.03, durationSeconds: 0.8 }),
  reference: Object.freeze({ strokeMetres: 0.045, durationSeconds: 0.8 }),
  medium: Object.freeze({ strokeMetres: 0.0525, durationSeconds: 0.5 }),
  strong: Object.freeze({ strokeMetres: 0.06, durationSeconds: 0.3 }),
});
