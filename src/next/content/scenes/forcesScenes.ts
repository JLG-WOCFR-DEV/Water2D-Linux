import type { SceneDoc4 } from '../../scene-v2/types';
import resonance from './resonance-bac.json';
import fountains from './fontaines-croisees.json';
import satellite from './satellite.json';
import solitary from './vague-solitaire.json';

// All dimensions, amplitudes, flow rates and field strengths below are authored initial conditions.
// Water at 20°C: NBS, Absolute viscosity of water, 1952 (998.2 kg/m³, 0.001002 Pa s),
// https://nvlpubs.nist.gov/nistpubs/jres/048/jresv48n1p1_A1b.pdf ; MIT Lienhard Research Group,
// Thermophysical properties of seawater, 2023 (surface tension 0.07274 N/m),
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (consulted 2026-10-20).
// First rectangular sloshing mode: omega²=g k tanh(kh), k=pi/L.
// Abramson (ed.), The Dynamic Behavior of Liquids in Moving Containers, NASA SP-106, 1966, §2.2,
// https://ntrs.nasa.gov/citations/19670006555 (consulted 2026-10-20).
export function firstSloshFrequencyHz(lengthMetres: number, depthMetres: number, gravity = 9.81): number {
  if (![lengthMetres, depthMetres, gravity].every((v) => Number.isFinite(v) && v > 0))
    throw new Error('Positive finite length, depth and gravity required');
  const k = Math.PI / lengthMetres;
  return Math.sqrt(gravity * k * Math.tanh(k * depthMetres)) / (2 * Math.PI);
}

export const resonanceScene = resonance as unknown as SceneDoc4;
// Four Q=0.05 L/s nozzles at r=11 cm, vx/z=1.2 m/s, vy=g*r/(2*1.2)=0.449625 m/s:
// free-flight centres meet at [0,0.08,0] after 0.0916667 s; Q=pi*r_nozzle²*|v| sets each nozzle radius.
// Continuity and projectile motion: OpenStax / Rice University, University Physics Vol.1, 2016, §§4.3,14.5,
// https://openstax.org/books/university-physics-volume-1/pages/14-5-fluid-dynamics (consulted 2026-10-20).
// B6 (11 November 2026): four drains on the floor (3 x 1.5 x 3 cm), half-way between the centre and the corners, feed
// the nozzles (`pump.wgsl`); the level stays at 2 cm and the jets no longer stop when a reservoir runs out (they did
// after 2.9 s). The tank lies on the 65 k grid (46 cells less 0.02 each way): see journal/fontaine.md.
export const crossedFountainsScene = fountains as unknown as SceneDoc4;
// v=sqrt(a*r), a=A*(1-r/R)^2 outside the 3 cm soft core: r=12 cm, R=30 cm, A=1 m/s²,
// a=0.36 m/s², v=0.20784609690826528 m/s, period=3.6275987284684357 s.
// Centripetal acceleration (a=v²/r): NASA/GSFC, Motion in a Circle, 2004,
// https://spdf.gsfc.nasa.gov/pub/documents/archived_websites/pwg.gsfc.nasa.gov/stargaze/Scircul.htm
// (consulted 2026-10-20). This prescribed softened field is not Newtonian gravity.
// Radial stability requires d(r³*a)/dr>0, hence r<3R/5 outside the core; our r/R=0.4.
export const satelliteScene = satellite as unknown as SceneDoc4;
// Resting canal: launched explicitly with pulseWaveMaker, then the piston holds its endpoint.
// P11c: 0.9 m length, 0.06 m water depth gives 9.36 depth cells at the unchanged 65 k tier.
// Qualified strokes: 0.036 / 0.06 m in 0.5 s; crest speed within 15% in [0.65,1.05] s.
// Russell, Report on Waves (1844 meeting; John Murray, 1845), scan hosted by Heriot-Watt University:
// https://www.macs.hw.ac.uk/~chris/scott_russell.html ; Boussinesq, Théorie des ondes et des remous,
// Journal de mathématiques pures et appliquées / Gauthier-Villars, 1872,
// https://www.numdam.org/item/JMPA_1872_2_17__55_0/ (consulted 2026-10-20).
// Long shallow elevation-wave reference c=sqrt(g*(h+H)); this does not prove shape preservation.
export const solitaryWaveScene = solitary as unknown as SceneDoc4;
