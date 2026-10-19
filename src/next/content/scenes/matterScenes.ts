import type { SceneDoc4 } from '../../scene-v2/types';
import honey from './miel.json';
import vinaigrette from './vinaigrette.json';
import tower from './tour-densite.json';
import eureka from './eureka.json';

// Physical properties and full sources: liquids.json, consulted 2026-10-19.
// Geometry, 0.1 L/s tap rate and 1 cm nozzle fall are authored initial conditions.
export const honeyScene = honey as unknown as SceneDoc4;
export const vinaigretteScene = vinaigrette as unknown as SceneDoc4;
export const densityTowerScene = tower as unknown as SceneDoc4;
export const eurekaScene = eureka as unknown as SceneDoc4;
