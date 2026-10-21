import catalog from '../content/challenges.json';
import { validateChallenges, type ChallengeDef } from '../content/schema';
import { sceneById } from '../content/scenes';
import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { advance, take } from './timeCheck';

/** Authored gestures for reproducible attainability, not an automated player or a runtime requirement.
 * All durations are simulation ticks. Observe at 20 Hz; no wall-clock input to the physics.
 */
export const CHALLENGE_PROTOCOLS: Readonly<Record<string, { ticks: number; action: string }>> = {
  calme: { ticks: 360, action: 'impulse [0,.15,0], r=.1m, delta-v=[0,1,0] m/s' },
  vagues: { ticks: 720, action: 'impulse [-.15,.12,0], r=.18m, delta-v=[1,0,0] m/s' },
  'lacher-balle': { ticks: 480, action: 'release authored ball; no command' },
  'bois-pierre': { ticks: 480, action: 'release both authored balls; no command' },
  'grand-splash': { ticks: 480, action: 'release authored granite ball; no command' },
  'gravite-lunaire': { ticks: 480, action: 'setGravity [0,-1.62,0] m/s²; impulse [0,.15,0], r=.1m, delta-v=[0,.8,0] m/s' },
  'gravite-inversee': { ticks: 360, action: 'setGravity [0,9.81,0] m/s²' },
  'planete-eau': { ticks: 240, action: 'grab body-0 toward [0,.2,0] m' },
  'seau-newton': { ticks: 600, action: 'authored spin 4 rad/s; no command' },
  'ondes-faraday': { ticks: 2880, action: 'vertical shaker .004m/4.2Hz; seed [-.108,.045,.03]m, r=.05m, delta-v=[0,.03,0]m/s' },
  'tour-densite': { ticks: 600, action: 'pour oil .2 L/s at [0,.3,0] m for 4 s; wait 1 s' },
  eureka: { ticks: 4200, action: 'settle 5 s; grab r=.03m granite ball; lower to half tank height in 10 s; wait 20 s' },
  'vague-solitaire': { ticks: 420, action: 'settle 2 s; pulse .06m/.5s; hold, observe 1.5 s' },
  'resonance-bac': { ticks: 1200, action: 'authored resonant paddle; no command' },
  'fontaines-croisees': { ticks: 240, action: 'authored four jets; no command' },
  satellite: { ticks: 480, action: 'authored orbit; no command' },
};
export async function challengesCheck(device: GPUDevice, tier: ApicTier) {
  const challenges = take(validateChallenges(catalog)), selected = new URLSearchParams(location.search).get('scene');
  const scenes = [...new Set(challenges.map(c => c.scene))].filter(id => !selected || selected === id), results = [];
  if (!scenes.length) throw new Error('Unknown challenge scene');
  for (const id of scenes) {
    const scene = sceneById(id); if (!scene) throw new Error(`Missing scene ${id}`);
    const sim = take(await ApicSim3d.create(device, scene, tier)), protocol = CHALLENGE_PROTOCOLS[id];
    const goals = challenges.filter(c => c.scene === id), samples = new Map(goals.map(c => [c.id, [] as { tick: number; value: number | null }[]]));
    let emitter: string | null = null, slot = -1;
    try {
      const observe = async () => {
        for (const goal of goals) { const r = take(await sim.readObjective(goal.objective)); samples.get(goal.id)!.push({ tick: r.tick, value: r.value }); }
      };
      await observe();
      if (id === 'gravite-inversee') take(sim.setGravity([0, 9.81, 0]));
      if (id === 'gravite-lunaire') take(sim.setGravity([0, -1.62, 0]));
      if (id === 'calme' || id === 'gravite-lunaire') take(sim.impulse([0, 0.15, 0], 0.1, [0, id === 'calme' ? 1 : 0.8, 0]));
      if (id === 'vagues') take(sim.impulse([-0.15, 0.12, 0], 0.18, [1, 0, 0]));
      if (id === 'ondes-faraday') {
        take(sim.setShake({ axis: 'y', amplitudeMetres: 0.004, frequencyHz: 4.2 }));
        take(sim.impulse([-0.108, 0.045, 0.03], 0.05, [0, 0.03, 0]));
      }
      if (id === 'planete-eau') take(await sim.updateBody(0, { grabMetres: [0, 0.2, 0] }));
      if (id === 'tour-densite') emitter = take(sim.pour({ materialId: 'huile-tournesol', positionMetres: [0, 0.3, 0], rateLitresPerSecond: 0.2 }));
      for (let tick = 1; tick <= protocol.ticks; tick++) {
        if (id === 'eureka' && tick === 601) {
          const y = sim.layout.tank.max[1] + 0.035;
          slot = take(sim.addBody({ centerMetres: [0, y, 0], radiusMetres: 0.03, densityKgPerM3: 2700, colourLinear: [0.4, 0.4, 0.4] }));
          take(await sim.updateBody(slot, { grabMetres: [0, y, 0] }));
        }
        if (id === 'eureka' && tick > 600 && tick <= 1800) {
          const y = sim.layout.tank.max[1] + 0.035;
          take(sim.moveGrab(slot, [0, y + (sim.layout.tank.max[1] / 2 - y) * (tick - 600) / 1200, 0]));
        }
        if (id === 'vague-solitaire' && tick === 241) take(sim.pulseWaveMaker({ strokeMetres: 0.06, durationSeconds: 0.5 }));
        if (emitter && tick === 481) { take(sim.stopPour(emitter)); emitter = null; }
        // Batch 6 ticks except during the prescribed one-tick Eurêka grab path.
        const step = id === 'eureka' && tick > 600 && tick <= 1800 ? 1 : Math.min(6, protocol.ticks - tick + 1);
        await advance(device, sim, step); tick += step - 1;
        if (tick % 6 === 0) await observe();
      }
      for (const goal of goals) {
        const observations = samples.get(goal.id)!;
        const valid = observations.filter((s): s is { tick: number; value: number } => s.value !== null);
        const best = valid.reduce((best, sample) => goal.comparison === 'at-least' ? sample.value > best.value ? sample : best : sample.value < best.value ? sample : best);
        const reached = goal.stars.map(threshold => observations.find(s => s.value !== null && meets(goal, s.value, threshold))?.tick ?? null);
        results.push({ id: goal.id, scene: id, objective: goal.objective, kind: goal.objective.kind, unit: goal.objective.kind === 'max-height' ? 'metres' : goal.objective.kind === 'body-in-region' ? 'boolean' : 'litres',
          protocol, sampleIntervalSeconds: 6 * QUANTUM_SECONDS, initial: observations[0], best, thresholds: goal.stars, reachedAtTick: reached, stars: reached.filter(t => t !== null).length,
          passed: reached[0] !== null, samples: observations });
      }
    } finally { sim.dispose(); }
  }
  return { passed: results.every(r => r.passed && r.stars === 3), experiences: scenes.length, challenges: results.length, results };
}
function meets(goal: ChallengeDef, value: number, threshold: number) { return goal.comparison === 'at-least' ? value >= threshold : value <= threshold; }
