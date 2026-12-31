import { params } from '../../params';
import { validateSceneDoc4 } from '../../scene-v2/codec';
import type { SceneDoc4 } from '../../scene-v2/types';
import boisPierreJson from './bois-pierre.json';
import calmeJson from './calme.json';
import canardJson from './canard.json';
import grandSplashJson from './grand-splash.json';
import lacherBalleJson from './lacher-balle.json';
import vaguesJson from './vagues.json';
import graviteLunaireJson from './gravite-lunaire.json';
import graviteInverseeJson from './gravite-inversee.json';
import planeteEauJson from './planete-eau.json';
import faradayJson from './ondes-faraday.json';
import bucketJson from './seau-newton.json';
import soleilJson from './soleil-caustiques.json';
import piscineJson from './piscine.json';
import snellJson from './fenetre-snell.json';
import inkJson from './encre.json';
import rayleighJson from './doigts-rayleigh.json';
import foamJson from './ecume-bulles.json';
import { honeyScene, vinaigretteScene, densityTowerScene, eurekaScene } from './matterScenes';
import { dropScene, fountainScene } from './timeScenes';
import { resonanceScene, crossedFountainsScene, satelliteScene, solitaryWaveScene } from './forcesScenes';
import type { Tranche } from '../schema';
import { damBreakScene, densityCurrentScene, teaLeavesScene, tidesScene } from './flowScenes';
import { plageScene } from './plageScene';
import { ileScene } from './ileScene';
import { fontaineScene } from './fontaineScene';
import { bocalScene } from './bocalScene';
import { piscineNuitScene } from './piscineNuitScene';
import { vasesScene } from './vasesScene';
import { torricelliScene } from './torricelliScene';
import { debordementScene } from './debordementScene';
import { AQUARIUM_TABLE_TRIALS, aquariumTableScene } from './aquariumTableScene';
import { GLASS_ID, glassScene } from './glassScene';
import { CUVE_ID, cuveScene, GLOWING_SEA_ID, glowingSeaScene } from './cuveScene';
import { CIRCUIT_ID, circuitScene } from './circuitScene';
import { MILL_ID, millScene } from './millScene';
import { LOCK_ID, lockScene } from './lockScene';
import { SIPHON_ID, siphonScene } from './siphonScene';
import { BLOWHOLE_ID, blowholeScene } from './blowholeScene';
import { FLUME_ID, flumeScene } from './flumeScene';
import { COVE_ID, coveScene } from './coveScene';
import canardJetJson from './canard-jet.json';
// P6 liquid properties: NBS, Absolute viscosity of water at 20°C, 1952 (density 998.2 kg/m³),
// https://nvlpubs.nist.gov/nistpubs/jres/048/jresv48n1p1_A1b.pdf ; MIT Lienhard Research Group,
// Thermophysical properties of seawater, tables 2/8/21, 2023 (35 g/kg at 20°C: 1024.9 kg/m³),
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (accessed 2026-10-19).
// Pigment diffusivity proxy: Atis et al., APS, Microbial Range Expansions on Liquid Substrates, 2019,
// https://doi.org/10.1103/PhysRevX.9.021058 (accessed 2026-10-19); see apic/matter.ts.
// The 15 cm + 3 cm layers and dye patches are authored initial conditions, not measurements of a laboratory setup.
// P4 authored dimensions/forcing: finite-depth dispersion (mode n=4, h=0.06 m, f=4.2 Hz) and Faraday resonance,
// Benjamin & Ursell, The stability of the plane free surface of a liquid in vertical periodic motion,
// The Royal Society, 1954, https://doi.org/10.1098/rspa.1954.0218 (accessed 2026-10-18).
// Bucket volume intercept and omega²r²/(2g): Price, A Coriolis Tutorial, WHOI, 2003, MIT OCW,
// https://ocw.mit.edu/courses/12-800-fluid-dynamics-of-the-atmosphere-and-ocean-fall-2004/df1b6591f0a93bba0c56ba7735efb057_price_coriolis.pdf
// (accessed 2026-10-18). Forcing amplitude 4 mm: qualified on M4, journal/P4.md; not an experimental water threshold.

export const GATE_SCENE_IDS = [
  'calme',
  'lacher-balle',
  'bois-pierre',
  'vagues',
  'grand-splash',
  'canard',
] as const;

export type GateSceneId = (typeof GATE_SCENE_IDS)[number];

function validatedScene(id: string, value: unknown, tranche: Tranche = 'T1'): SceneDoc4 {
  const result = validateSceneDoc4(value, params);
  if (!result.ok) throw new Error(`Invalid ${tranche} scene "${id}": ${result.detail}`);
  if (result.value.id !== id)
    throw new Error(`Invalid ${tranche} scene "${id}": document id is "${result.value.id}"`);
  return result.value;
}

// The duck's 350 kg/m³ density is an approximate gameplay parameter; no reliable hollow-duck source is available.
export const T1_SCENES: Readonly<Record<GateSceneId, SceneDoc4>> = Object.freeze({
  calme: validatedScene('calme', calmeJson),
  'lacher-balle': validatedScene('lacher-balle', lacherBalleJson),
  'bois-pierre': validatedScene('bois-pierre', boisPierreJson),
  vagues: validatedScene('vagues', vaguesJson),
  'grand-splash': validatedScene('grand-splash', grandSplashJson),
  canard: validatedScene('canard', canardJson),
});

export const T2_SCENE_IDS = [
  'gravite-lunaire',
  'gravite-inversee',
  'planete-eau',
  'ondes-faraday',
  'soleil-caustiques',
  'fenetre-snell',
  'piscine',
] as const;
export type T2SceneId = (typeof T2_SCENE_IDS)[number];
export const T2_SCENES: Readonly<Record<T2SceneId, SceneDoc4>> = Object.freeze({
  'gravite-lunaire': validatedScene('gravite-lunaire', graviteLunaireJson, 'T2'),
  'gravite-inversee': validatedScene('gravite-inversee', graviteInverseeJson, 'T2'),
  'planete-eau': validatedScene('planete-eau', planeteEauJson, 'T2'),
  'ondes-faraday': validatedScene('ondes-faraday', faradayJson, 'T2'),
  // P6: the calm tank, lit by a movable sun, or seen from under the water (the light and the dive are interface state).
  'soleil-caustiques': validatedScene('soleil-caustiques', soleilJson, 'T2'),
  'fenetre-snell': validatedScene('fenetre-snell', snellJson, 'T2'),
  // R3: the calm tank on the pool floor with a floating polyethylene ball, after WebGL Water (Evan Wallace, 2011).
  piscine: validatedScene('piscine', piscineJson, 'T2'),
});
export const T4_SCENES = Object.freeze({
  'seau-newton': validatedScene('seau-newton', bucketJson, 'T4'),
  eureka: validatedScene('eureka', eurekaScene, 'T4'),
  'goutte-apesanteur': validatedScene('goutte-apesanteur', dropScene, 'T4'),
  'fontaine-colladon': validatedScene('fontaine-colladon', fountainScene, 'T4'),
});
export const T5_SCENES = Object.freeze({
  'resonance-bac': validatedScene('resonance-bac', resonanceScene, 'T5'),
  'fontaines-croisees': validatedScene('fontaines-croisees', crossedFountainsScene, 'T5'),
  satellite: validatedScene('satellite', satelliteScene, 'T5'),
  'vague-solitaire': validatedScene('vague-solitaire', solitaryWaveScene, 'T5'),
});
export const T6_SCENES = Object.freeze({
  'rupture-barrage': validatedScene('rupture-barrage', damBreakScene, 'T6'),
  'courant-densite': validatedScene('courant-densite', densityCurrentScene, 'T6'),
  'feuilles-the': validatedScene('feuilles-the', teaLeavesScene, 'T6'),
  marees: validatedScene('marees', tidesScene, 'T6'),
  plage: validatedScene('plage', plageScene, 'T6'),
  ile: validatedScene('ile', ileScene, 'T6'),
  'fontaine-vasques': validatedScene('fontaine-vasques', fontaineScene, 'T6'),
  'bocal-rond': validatedScene('bocal-rond', bocalScene, 'T6'),
  'piscine-nuit': validatedScene('piscine-nuit', piscineNuitScene, 'T6'),
  'aquarium-table': validatedScene('aquarium-table', aquariumTableScene('large'), 'T6'),
  debordement: validatedScene('debordement', debordementScene, 'T6'),
  'vases-communicants': validatedScene('vases-communicants', vasesScene, 'T6'),
  'jets-torricelli': validatedScene('jets-torricelli', torricelliScene, 'T6'),
  // The duck's tank with a wall nozzle aimed at the duck and a floor drain that feeds it back (recirculating).
  'canard-jet': validatedScene('canard-jet', canardJetJson, 'T6'),
  // K7: the round vessel in the dark, its water lit where it moves.
  [GLOWING_SEA_ID]: validatedScene(GLOWING_SEA_ID, glowingSeaScene, 'T6'),
  // K8: two basins, an elbow and a sluice gate; the pump's flow is fixed, the gate sets the level.
  [CIRCUIT_ID]: validatedScene(CIRCUIT_ID, circuitScene, 'T6'),
  // Two-tier overshot watermill: a sluice gate feeds two cascaded oak paddlewheels in a recirculating chute.
  [MILL_ID]: validatedScene(MILL_ID, millScene, 'T6'),
  // A lock: two reaches, a chamber between two lifting gates, a weir and a pump that keep the upper level.
  [LOCK_ID]: validatedScene(LOCK_ID, lockScene, 'T6'),
  // A siphon cut open by the pane: a pumped vessel, a passage over a crest and a gate at the foot of the falling leg.
  [SIPHON_ID]: validatedScene(SIPHON_ID, siphonScene, 'T6'),
  // Waves in a basalt inlet: a rock of any shape, one field of distances for the solver and the picture.
  [COVE_ID]: validatedScene(COVE_ID, coveScene, 'T6'),
  [BLOWHOLE_ID]: validatedScene(BLOWHOLE_ID, blowholeScene, 'T6'),
  [FLUME_ID]: validatedScene(FLUME_ID, flumeScene, 'T6'),
  // A drinking glass on a thick foot, filled from a tap four times slower than life.
  [GLASS_ID]: validatedScene(GLASS_ID, glassScene, 'T6'),
});
export const T3_SCENES = Object.freeze({
  encre: validatedScene('encre', inkJson, 'T3'),
  'doigts-rayleigh': validatedScene('doigts-rayleigh', rayleighJson, 'T3'),
  'ecume-bulles': validatedScene('ecume-bulles', foamJson, 'T3'), // P7: the waves tank; foam and bubbles come from stirring
  miel: validatedScene('miel', honeyScene, 'T3'),
  vinaigrette: validatedScene('vinaigrette', vinaigretteScene, 'T3'),
  'tour-densite': validatedScene('tour-densite', densityTowerScene, 'T3'),
});

/** E1b: the pebble's aquarium on two narrower trays (aquariumTableScene.ts); K4: the round vessel by day. Out of the catalogue. */
// Development builds only: the published bundle carries neither their scenes nor their routes.
export const BENCH_SCENES: Readonly<Record<string, SceneDoc4>> = Object.freeze(
  import.meta.env.DEV
    ? {
        ...Object.fromEntries(
          AQUARIUM_TABLE_TRIALS.map(([band, id]) => [
            id,
            validatedScene(id, aquariumTableScene(band), 'T6'),
          ]),
        ),
        [CUVE_ID]: validatedScene(CUVE_ID, cuveScene, 'T6'),
      }
    : {},
);

/** Authored scene lookup only; the caller owns the fallback for unknown experience scenes. */
export function sceneById(id: string): SceneDoc4 | undefined {
  if (Object.hasOwn(T1_SCENES, id)) return T1_SCENES[id as GateSceneId];
  if (Object.hasOwn(T2_SCENES, id)) return T2_SCENES[id as T2SceneId];
  if (Object.hasOwn(T3_SCENES, id)) return T3_SCENES[id as keyof typeof T3_SCENES];
  if (Object.hasOwn(T4_SCENES, id)) return T4_SCENES[id as keyof typeof T4_SCENES];
  if (Object.hasOwn(T5_SCENES, id)) return T5_SCENES[id as keyof typeof T5_SCENES];
  if (Object.hasOwn(T6_SCENES, id)) return T6_SCENES[id as keyof typeof T6_SCENES];
  return Object.hasOwn(BENCH_SCENES, id) ? BENCH_SCENES[id] : undefined;
}
