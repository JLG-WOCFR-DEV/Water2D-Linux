import type { SceneDoc4 } from '../../scene-v2/types';
import resonance from './resonance-bac.json';

// All dimensions, amplitudes, flow rates and field strengths below are authored initial conditions.
// Water at 20°C: NBS, Absolute viscosity of water, 1952 (998.2 kg/m³, 0.001002 Pa s),
// https://nvlpubs.nist.gov/nistpubs/jres/048/jresv48n1p1_A1b.pdf ; MIT Lienhard Research Group,
// Thermophysical properties of seawater, 2023 (surface tension 0.07274 N/m),
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (consulted 2026-10-20).
// First rectangular sloshing mode: omega²=g k tanh(kh), k=pi/L.
// Abramson (ed.), The Dynamic Behavior of Liquids in Moving Containers, NASA SP-106, 1966, §2.2,
// https://ntrs.nasa.gov/citations/19670006555 (consulted 2026-10-20).
export function firstSloshFrequencyHz(lengthMetres: number, depthMetres: number, gravity = 9.81): number {
  if (![lengthMetres, depthMetres, gravity].every(v => Number.isFinite(v) && v > 0)) throw new Error('Positive finite length, depth and gravity required');
  const k = Math.PI / lengthMetres;
  return Math.sqrt(gravity * k * Math.tanh(k * depthMetres)) / (2 * Math.PI);
}

export const resonanceScene = resonance as unknown as SceneDoc4;
