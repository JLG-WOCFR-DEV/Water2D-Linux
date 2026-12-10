import catalog from '../content/challenges.json';
import { validateChallenges } from '../content/schema';
import { sceneById } from '../content/scenes';
import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { starsFor } from '../play/challenges';
import { FULL_QUALITY_EXPERIENCES } from '../play/quality';
import { balancedMoonGravity } from '../content/scenes/flowScenes';
import { PLAGE_PULSES } from '../content/scenes/plageScene';
import type { SceneDoc4 } from '../scene-v2/types';
import { advance, take } from './timeCheck';
import { OPENINGS } from '../play/openings';
import { loadBakedBodies } from '../render/core/bodies/visuals';

/** Authored gestures for reproducible attainability, not an automated player or a runtime requirement.
 * All durations are simulation ticks. Observe at 20 Hz; no wall-clock input to the physics.
 * Body densities match the sourced pine/granite in content/solids.json; gesture dimensions are authored choices.
 */
export const CHALLENGE_PROTOCOLS: Readonly<Record<string, { ticks: number; action: string }>> = {
  plage: {
    ticks: 2400,
    action:
      'pulse .045m/.8s at tick 241, return 361; .0525m/.5s at 841, return 961; .06m/.3s at 1441, return 1561; observe to 20s',
  },
  marees: {
    ticks: 2400,
    action:
      'move moon at ticks 241,481,721,961,1201 to [0,.46,0], [0,.40,0], [.12,.40,0], [-.12,.40,0], [0,.40,0]; balance its uniform acceleration each time',
  },
  'feuilles-the': {
    ticks: 2400,
    action:
      'spin 6rad/s; stop at tick 1201; 3 inward/upward kicks at ticks 1321,1441,1561, r=.14m, horizontal 1 and vertical 1.2m/s',
  },
  'courant-densite': { ticks: 2400, action: 'tilt gravity [3,-9.81,0] at tick 241, [6,-9.81,0] at tick 481' },
  'rupture-barrage': {
    ticks: 2400,
    action: 'at ticks 25,49,73 push water from [.12,.08,0], r=.30m, delta-v=[1.5,3,0]',
  },
  calme: { ticks: 960, action: 'P13 kick, then 3 upward kicks r=.13m, delta-v=1.4m/s at ticks 121,181,241' },
  vagues: { ticks: 960, action: 'P13 kick, then 3 kicks r=.18m, delta-v=[1.5,.5,0] at ticks 121,241,361' },
  'lacher-balle': { ticks: 1080, action: 'settle 2s; grab ball, 3 plunges .32→.06→.32m over 4s; release' },
  'bois-pierre': {
    ticks: 1080,
    action: 'settle 2s; grab both balls, 3 plunges .32→.06→.32m over 4s; release',
  },
  'grand-splash': {
    ticks: 1080,
    action: 'settle 2s; grab granite ball, 3 plunges .32→.06→.32m over 4s; release',
  },
  'gravite-lunaire': {
    ticks: 960,
    action: 'P13 lunar kick, then 3 upward kicks r=.13m, delta-v=1.4m/s at ticks 121,181,241',
  },
  'gravite-inversee': {
    ticks: 2400,
    action: 'invert gravity; at tick 241 tilt it 45° toward the upper right [6.9367,6.9367,0]',
  },
  'planete-eau': { ticks: 2400, action: 'P13 grab; move attractor x=.10 at tick 241, x=.22 at tick 481' },
  'seau-newton': { ticks: 2400, action: 'spin 5 rad/s; at tick 241 increase to 6 rad/s' },
  'ondes-faraday': {
    ticks: 2880,
    action:
      'P13 vertical .004m/4.2Hz and seed .03m/s; raise amplitude to .006m at tick 961, .008m at tick 1441',
  },
  'tour-densite': { ticks: 600, action: 'pour oil .2 L/s at [0,.3,0] m for 4 s; wait 1 s' },
  eureka: {
    ticks: 4200,
    action: 'settle 5 s; grab r=.03m granite ball; lower to half tank height in 10 s; wait 20 s',
  },
  'vague-solitaire': {
    ticks: 2400,
    action: 'settle 2 s; pulse .06m/.5s; hold, observe until 20 s from opening (same horizon as minimal)',
  },
  'resonance-bac': {
    ticks: 2400,
    action: 'authored rhythm; at tick 241 set piston amplitude .006m, at tick 481 .012m',
  },
  'fontaines-croisees': {
    ticks: 2400,
    action: 'raise and aim all 4 nozzles at y=.13m; .05L/s each, velocity inward 1.2m/s, upward .449625m/s',
  },
  satellite: { ticks: 2400, action: 'move attractor y=.20 at tick 241, y=.27 at tick 481' },
  'canard-jet': {
    ticks: 2400,
    action:
      'nozzle moved to the left wall at [-.15,.19,-.05], strong .1L/s; every .5 s re-aimed at the duck (1.5 m/s, low arc)',
  },
};
export const MINIMAL_ACTIONS: Readonly<Record<string, string>> = {
  plage: 'one pulse .03m/.8s at tick 241; hold and observe to 20s',
  marees: 'at tick 241 move moon once to [0,.52,0], with its matching uniform acceleration balance',
  'feuilles-the': 'stop the authored 4rad/s rotation at tick 1201',
  'courant-densite': 'tilt gravity once to [.5,-9.81,0] at tick 241',
  'rupture-barrage': 'at tick 241 one kick at [.16,.06,0], r=.10m, delta-v=[.5,.5,0]',
  calme: 'one upward P13 kick [0,.15,0], r=.1m, delta-v=1m/s',
  vagues: 'one horizontal P13 kick [-.15,.12,0], r=.18m, delta-v=1m/s',
  'lacher-balle': 'lift ball once and release',
  'bois-pierre': 'lift wood ball once and release',
  'grand-splash': 'lift granite ball once and release',
  'gravite-lunaire': 'one upward P13 kick [0,.15,0], r=.1m, delta-v=.8m/s',
  'gravite-inversee': 'invert uniform gravity [0,9.81,0]',
  'planete-eau': 'move attractor once to [.06,.2,0]',
  'seau-newton': 'set rotation once to 5rad/s',
  'ondes-faraday': 'set vertical shaker once to .004m/4.2Hz, without seed',
  'tour-densite': 'pour oil .2L/s for .5s',
  eureka: 'drop one pine ball r=.025m from y=.10m',
  'vague-solitaire': 'one small paddle pulse .036m/.5s after 2s',
  'resonance-bac': 'one short kick [.03,.06,0], r=.04m, delta-v=[.5,0,0]',
  'fontaines-croisees': 'raise and aim only the west nozzle at y=.13m; unchanged .05L/s',
  satellite: 'move attractor once to [0,.18,0]',
  'canard-jet': 'set the nozzle to the strong flow once, unchanged aim',
};
export async function challengesCheck(device: GPUDevice, tier: ApicTier) {
  const params = new URLSearchParams(location.search),
    mode = params.get('challengeMode') ?? 'full';
  if (!['rest', 'natural', 'minimal', 'full', 'opening'].includes(mode))
    throw new Error('Unknown challenge mode');
  const challenges = take(validateChallenges(catalog)),
    selected = params.get('scene');
  const scenes = [...new Set(challenges.map((c) => c.scene))].filter(
      (id) =>
        (!selected || selected === id) && (!params.has('lightEligible') || !FULL_QUALITY_EXPERIENCES.has(id)),
    ),
    results = [];
  if (!scenes.length) throw new Error('Unknown challenge scene');
  for (const id of scenes) {
    const scene = sceneById(id);
    if (!scene) throw new Error(`Missing scene ${id}`);
    // B7: the baked shapes, as the workshop gives them (`LiquidRuntime.start`): granite is a pebble, the duck a duck.
    // Without them every body was a sphere here, and Bois et pierre or Grand splash were measured on another object.
    const sim = take(
      await ApicSim3d.create(
        device,
        mode === 'rest' ? restingScene(scene) : scene,
        tier,
        await loadBakedBodies(),
      ),
    );
    // O3: the workshop calms water left alone (apic/calm.ts); the campaign measures the product, `calm=0` aside.
    sim.setCalm(params.get('calm') !== '0');
    // A1 `opening`: the unmodified scene and the experience's opening alone (the free workshop shows the challenges of
    // « Le bac au repos », so its opening is checked on them); it must give no star.
    const opening = mode === 'opening' ? (OPENINGS[id === 'calme' ? 'atelier' : id] ?? []) : [];
    const protocol =
      mode === 'full'
        ? CHALLENGE_PROTOCOLS[id]
        : {
            ticks: 2400,
            action:
              mode === 'minimal'
                ? MINIMAL_ACTIONS[id]
                : mode === 'opening'
                  ? `A1 opening: ${opening.length} impulse(s) up to tick ${Math.max(0, ...opening.map((a) => a.tick))}`
                  : 'no command',
          };
    const goals = challenges.filter((c) => c.scene === id),
      samples = new Map(goals.map((c) => [c.id, [] as { tick: number; value: number | null }[]]));
    let emitter: string | null = null,
      slot = -1;
    try {
      const observe = async () => {
        for (const goal of goals) {
          const r = take(await sim.readObjective(goal.objective));
          samples.get(goal.id)!.push({ tick: r.tick, value: r.value });
        }
      };
      await observe();
      if (mode === 'minimal') {
        if (id === 'calme' || id === 'gravite-lunaire')
          take(sim.impulse([0, 0.15, 0], 0.1, [0, id === 'calme' ? 1 : 0.8, 0]));
        if (id === 'vagues') take(sim.impulse([-0.15, 0.12, 0], 0.18, [1, 0, 0]));
        if (['lacher-balle', 'bois-pierre', 'grand-splash'].includes(id)) {
          take(await sim.updateBody(0, { lift: true }));
        }
        if (id === 'gravite-inversee') take(sim.setGravity([0, 9.81, 0]));
        if (id === 'planete-eau') take(sim.moveField('attracteur-central', [0.06, 0.2, 0]));
        if (id === 'satellite') take(sim.moveField('centre', [0, 0.18, 0]));
        if (id === 'seau-newton') take(sim.setRotation(5));
        if (id === 'ondes-faraday')
          take(sim.setShake({ axis: 'y', amplitudeMetres: 0.004, frequencyHz: 4.2 }));
        if (id === 'tour-densite')
          emitter = take(
            sim.pour({
              materialId: 'huile-tournesol',
              positionMetres: [0, 0.3, 0],
              rateLitresPerSecond: 0.2,
            }),
          );
        if (id === 'eureka')
          take(
            sim.addBody({
              centerMetres: [0, 0.1, 0],
              radiusMetres: 0.025,
              densityKgPerM3: 510,
              colourLinear: [0.6, 0.4, 0.2],
            }),
          );
        if (id === 'resonance-bac') take(sim.impulse([0.03, 0.06, 0], 0.04, [0.5, 0, 0]));
        if (id === 'fontaines-croisees') redirectJets(sim, 1);
        if (id === 'canard-jet') {
          const [jet] = sim.jets();
          take(sim.stopPour(jet.id));
          take(
            sim.pour({
              materialId: 'eau',
              positionMetres: jet.positionMetres,
              rateLitresPerSecond: 0.1,
              velocityMPerSecond: jet.velocityMPerSecond,
            }),
          );
        }
      }
      if (mode === 'full') {
        if (id === 'feuilles-the') take(sim.setRotation(6));
        if (id === 'gravite-inversee') take(sim.setGravity([0, 9.81, 0]));
        if (id === 'gravite-lunaire') take(sim.setGravity([0, -1.62, 0]));
        if (id === 'calme' || id === 'gravite-lunaire')
          take(sim.impulse([0, 0.15, 0], 0.1, [0, id === 'calme' ? 1 : 0.8, 0]));
        if (id === 'vagues') take(sim.impulse([-0.15, 0.12, 0], 0.18, [1, 0, 0]));
        if (id === 'ondes-faraday') {
          take(sim.setShake({ axis: 'y', amplitudeMetres: 0.004, frequencyHz: 4.2 }));
          take(sim.impulse([-0.108, 0.045, 0.03], 0.05, [0, 0.03, 0]));
        }
        if (id === 'planete-eau') take(await sim.updateBody(0, { grabMetres: [0, 0.2, 0] }));
        if (id === 'seau-newton') take(sim.setRotation(5));
        if (id === 'fontaines-croisees') redirectJets(sim, 4);
        if (id === 'tour-densite')
          emitter = take(
            sim.pour({
              materialId: 'huile-tournesol',
              positionMetres: [0, 0.3, 0],
              rateLitresPerSecond: 0.2,
            }),
          );
      }
      for (let tick = 1; tick <= protocol.ticks; tick++) {
        for (const action of opening)
          if (action.tick === sim.completedTicks)
            take(sim.impulse(action.centerMetres, action.radiusMetres, action.deltaVelocityMPerSecond));
        if (id === 'plage' && mode === 'minimal' && tick === 241)
          take(sim.pulseWaveMaker(PLAGE_PULSES.minimal));
        if (id === 'plage' && mode === 'full') {
          if (tick === 241) take(sim.pulseWaveMaker(PLAGE_PULSES.reference));
          if (tick === 841) take(sim.pulseWaveMaker(PLAGE_PULSES.medium));
          if (tick === 1441) take(sim.pulseWaveMaker(PLAGE_PULSES.strong));
          if ([361, 961, 1561].includes(tick)) take(sim.setWaveMaker(null));
        }
        if (id === 'marees' && mode === 'minimal' && tick === 241) {
          take(sim.moveField('lune', [0, 0.52, 0]));
          take(sim.setGravity(balancedMoonGravity([0, 0.52, 0])));
        }
        if (id === 'marees' && mode === 'full') {
          const positions = {
            241: [0, 0.46, 0],
            481: [0, 0.4, 0],
            721: [0.12, 0.4, 0],
            961: [-0.12, 0.4, 0],
            1201: [0, 0.4, 0],
          } as const;
          const position = positions[tick as keyof typeof positions];
          if (position) {
            take(sim.moveField('lune', position));
            take(sim.setGravity(balancedMoonGravity(position)));
          }
        }
        if (id === 'feuilles-the' && ['minimal', 'full'].includes(mode) && tick === 1201)
          take(sim.setRotation(0));
        if (id === 'feuilles-the' && mode === 'full') {
          if (tick === 1321) take(sim.impulse([0.08, 0.05, 0], 0.14, [-1, 1.2, 0]));
          if (tick === 1441) take(sim.impulse([-0.08, 0.05, 0], 0.14, [1, 1.2, 0]));
          if (tick === 1561) take(sim.impulse([0, 0.05, 0.08], 0.14, [0, 1.2, -1]));
        }
        if (id === 'courant-densite' && mode === 'minimal' && tick === 241)
          take(sim.setGravity([0.5, -9.81, 0]));
        if (id === 'courant-densite' && mode === 'full' && [241, 481].includes(tick))
          take(sim.setGravity([tick === 241 ? 3 : 6, -9.81, 0]));
        if (id === 'rupture-barrage' && mode === 'minimal' && tick === 241)
          take(sim.impulse([0.16, 0.06, 0], 0.1, [0.5, 0.5, 0]));
        if (id === 'rupture-barrage' && mode === 'full' && [25, 49, 73].includes(tick)) {
          take(sim.impulse([0.12, 0.08, 0], 0.3, [1.5, 3, 0]));
        }
        if (mode === 'full') {
          if (['calme', 'gravite-lunaire'].includes(id) && [121, 181, 241].includes(tick))
            take(sim.impulse([0, 0.15, 0], 0.13, [0, 1.4, 0]));
          if (id === 'vagues' && [121, 241, 361].includes(tick))
            take(sim.impulse([-0.15, 0.12, 0], 0.18, [1.5, 0.5, 0]));
          if (id === 'gravite-inversee' && tick === 241)
            take(sim.setGravity([9.81 / Math.sqrt(2), 9.81 / Math.sqrt(2), 0]));
          if (id === 'planete-eau' && [241, 481].includes(tick))
            take(sim.moveField('attracteur-central', [tick === 241 ? 0.1 : 0.22, 0.2, 0]));
          if (id === 'satellite' && [241, 481].includes(tick))
            take(sim.moveField('centre', [0, tick === 241 ? 0.2 : 0.27, 0]));
          if (id === 'seau-newton' && tick === 241) take(sim.setRotation(6));
          if (id === 'resonance-bac' && [241, 481].includes(tick))
            take(
              sim.setWaveMaker({
                amplitudeMetres: tick === 241 ? 0.006 : 0.012,
                frequencyHz: scene.waveMaker!.frequencyHz,
              }),
            );
          if (id === 'ondes-faraday' && [961, 1441].includes(tick))
            take(
              sim.setShake({ axis: 'y', amplitudeMetres: tick === 961 ? 0.006 : 0.008, frequencyHz: 4.2 }),
            );
          if (['lacher-balle', 'bois-pierre', 'grand-splash'].includes(id)) {
            if (tick === 241)
              for (let body = 0; body < scene.bodies.length; body++)
                take(
                  await sim.updateBody(body, {
                    grabMetres: [scene.bodies[body].transform.position[0], 0.32, 0],
                  }),
                );
            if (tick >= 241 && tick <= 720) {
              const phase = ((tick - 241) % 160) / 160,
                y = 0.32 - 0.26 * Math.sin(Math.PI * phase) ** 2;
              for (let body = 0; body < scene.bodies.length; body++)
                take(sim.moveGrab(body, [scene.bodies[body].transform.position[0], y, 0]));
            }
            if (tick === 721)
              for (let body = 0; body < scene.bodies.length; body++)
                take(await sim.updateBody(body, { grabMetres: null }));
          }
        }
        if (mode === 'full' && id === 'canard-jet' && (tick - 1) % 60 === 0) await aimAtDuck(sim);
        if (mode === 'full' && id === 'eureka' && tick === 601) {
          const y = sim.layout.tank.max[1] + 0.035;
          slot = take(
            sim.addBody({
              centerMetres: [0, y, 0],
              radiusMetres: 0.03,
              densityKgPerM3: 2700,
              colourLinear: [0.4, 0.4, 0.4],
            }),
          );
          take(await sim.updateBody(slot, { grabMetres: [0, y, 0] }));
        }
        if (mode === 'full' && id === 'eureka' && tick > 600 && tick <= 1800) {
          const y = sim.layout.tank.max[1] + 0.035;
          take(sim.moveGrab(slot, [0, y + ((sim.layout.tank.max[1] / 2 - y) * (tick - 600)) / 1200, 0]));
        }
        if (['minimal', 'full'].includes(mode) && id === 'vague-solitaire' && tick === 241)
          take(sim.pulseWaveMaker({ strokeMetres: mode === 'minimal' ? 0.036 : 0.06, durationSeconds: 0.5 }));
        if (emitter && tick === (mode === 'minimal' ? 61 : 481)) {
          take(sim.stopPour(emitter));
          emitter = null;
        }
        // Batch 6 ticks except during the prescribed one-tick Eurêka grab path.
        const movingGrab =
          mode === 'full' &&
          ((id === 'eureka' && tick > 600 && tick <= 1800) ||
            (['lacher-balle', 'bois-pierre', 'grand-splash'].includes(id) && tick >= 241 && tick <= 720));
        const nextOpening = opening
          .map((a) => a.tick)
          .filter((t) => t > sim.completedTicks)
          .reduce((a, b) => Math.min(a, b), Infinity);
        const step = movingGrab
          ? 1
          : Math.min(6, protocol.ticks - tick + 1, nextOpening - sim.completedTicks);
        await advance(device, sim, step);
        tick += step - 1;
        if (tick % 6 === 0) await observe();
      }
      for (const goal of goals) {
        const observations = samples.get(goal.id)!;
        const valid = observations.filter((s): s is { tick: number; value: number } => s.value !== null);
        const best = valid.length
          ? valid.reduce((best, sample) =>
              goal.comparison === 'at-least'
                ? sample.value > best.value
                  ? sample
                  : best
                : sample.value < best.value
                  ? sample
                  : best,
            )
          : { tick: 0, value: null };
        const reached = goal.stars.map(
          (_, index) => observations.find((s) => starsFor(goal, s.value) > index)?.tick ?? null,
        );
        const stars = starsFor(goal, best.value);
        results.push({
          id: goal.id,
          scene: id,
          objective: goal.objective,
          kind: goal.objective.kind,
          unit:
            goal.objective.kind === 'max-height'
              ? 'metres'
              : goal.objective.kind === 'body-in-region'
                ? 'boolean'
                : 'litres',
          mode,
          protocol,
          sampleIntervalSeconds: 6 * QUANTUM_SECONDS,
          initial: observations[0],
          best,
          thresholds: goal.stars,
          reachedAtTick: reached,
          stars,
          passed: mode === 'full' ? stars === 3 : mode === 'minimal' ? stars <= 1 : stars === 0,
          samples: observations,
        });
      }
    } finally {
      sim.dispose();
    }
  }
  return {
    passed: results.every((r) => r.passed),
    mode,
    experiences: scenes.length,
    challenges: results.length,
    results,
  };
}
/** Le canard sous le jet: a player's nozzle on the left wall, behind the duck as seen from the marked corner, re-aimed
 * at the duck as it moves (the low arc of the 1.5 m/s jet, or 40° when the duck is out of reach). */
const DUCK_NOZZLE = [-0.15, 0.19, -0.05] as const;
async function aimAtDuck(sim: ApicSim3d) {
  const duck = (await sim.readBodies())[0].centerMetres;
  for (const jet of sim.jets()) take(sim.stopPour(jet.id));
  const speed = 1.5,
    p = DUCK_NOZZLE,
    hx = duck[0] - p[0],
    hz = duck[2] - p[2],
    d = Math.hypot(hx, hz),
    c = (9.81 * d * d) / (2 * speed * speed),
    disc = d * d - 4 * c * (c + duck[1] + 0.01 - p[1]),
    theta = disc >= 0 ? Math.atan((d - Math.sqrt(disc)) / (2 * c)) : (40 * Math.PI) / 180;
  take(
    sim.pour({
      materialId: 'eau',
      positionMetres: [...p],
      rateLitresPerSecond: 0.1,
      velocityMPerSecond: [
        (speed * Math.cos(theta) * hx) / d,
        speed * Math.sin(theta),
        (speed * Math.cos(theta) * hz) / d,
      ],
    }),
  );
}
function redirectJets(sim: ApicSim3d, count: number) {
  const jets = sim.jets().slice(0, count);
  for (const jet of jets) take(sim.stopPour(jet.id));
  for (const jet of jets)
    take(
      sim.pour({
        materialId: 'eau',
        positionMetres: [jet.positionMetres[0], 0.13, jet.positionMetres[2]],
        rateLitresPerSecond: 0.05,
        velocityMPerSecond: jet.velocityMPerSecond,
      }),
    );
}
/** Counterfactual rest: same geometry, bodies and physical uniform gravity; no initial velocity or automatic drive.
 * The moon's accelerating-frame compensation is removed with the moon, rather than retained as a fictitious fall.
 * `natural` always uses the unmodified scene, including its orbit, falling bodies, fields, jets and machines.
 */
export function restingScene(scene: SceneDoc4): SceneDoc4 {
  return {
    ...scene,
    gravityFields: [],
    tankMotion: { shake: null, rotationRadiansPerSecond: 0 },
    // In Tides the uniform term is the moon's accelerating-frame compensation, not terrestrial gravity.
    // Removing the moon must remove that automatic term too; otherwise the counterfactual sphere falls and bounces.
    gravityMPerSecond2: scene.id === 'marees' ? [0, 0, 0] : scene.gravityMPerSecond2,
    // An immobile piston is a boundary condition, not an automatic drive; preserve its slip path at rest.
    waveMaker: scene.waveMaker?.amplitudeMetres === 0 ? scene.waveMaker : undefined,
    emitters: [],
    bodies: scene.bodies.map((body) => ({
      ...body,
      velocityMPerSecond: [0, 0, 0],
      angularVelocityRadPerSecond: [0, 0, 0],
    })),
    initialFluidRegions: scene.initialFluidRegions?.map((region) => ({
      ...region,
      velocityMPerSecond: [0, 0, 0],
    })),
  };
}
