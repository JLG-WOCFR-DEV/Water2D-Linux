// Exécute les vrais solveurs GPU (2D et 3D) sur l'adaptateur WebGPU de Deno
// et remonte chaque erreur de validation / compilation WGSL.
import { SimGPU } from '../src/simGpu.ts';
import { Sim3D } from '../src/sim3d.ts';

const adapter = await navigator.gpu.requestAdapter();
if (!adapter){ console.error('pas d adaptateur'); Deno.exit(2); }
const device = await adapter.requestDevice();
let lost = false;
void device.lost.then(info => {
  lost = true;
  console.log('LOST:', info.reason, info.message);
});
let ucErr = 0;
device.addEventListener('uncapturederror', (e: GPUUncapturedErrorEvent) => {
  ucErr++;
  console.log('UNCAPTURED:', e.error.message.slice(0, 300));
});

async function scope(label: string, fn: () => void | Promise<void>){
  device.pushErrorScope('validation');
  await fn();
  const err = await device.popErrorScope();
  if (err) console.log(`[${label}] VALIDATION: ${err.message.slice(0, 400)}`);
  else console.log(`[${label}] ok`);
}

console.log('--- 2D ---');
{
  const sim = await SimGPU.create(1280, 800, device);
  await scope('spawn', () => sim.spawn());
  sim.tap.on = true;
  sim.dropBody(1, 640, 200);
  sim.dropBody(0, 700, 150);
  sim.obst[0] = 500; sim.obst[1] = 500; sim.obst[2] = 60; sim.obst[3] = 0; sim.obstN = 1;
  for (let f = 0; f < 30; f++){
    await scope('step ' + f, () => {
      for (let ss = 0; ss < 2; ss++) sim.step(1 / 120);
      sim.setViewMode(f % 5);
    });
    if (ucErr > 4) break;
  }
  await scope('readBodies', async () => { await sim.readBodies(); });
  await scope('getAvgSpeed', async () => { console.log('avgSpeed =', (await sim.getAvgSpeed()).toFixed(1)); });
  console.log('N =', sim.N, 'lastErr =', sim.lastErr);
}

if (!lost){
  console.log('--- 3D ---');
  const sim = await Sim3D.create(device);
  await scope('spawn3', () => sim.spawn());
  sim.tap.on = true;
  sim.dropBody(1);
  sim.dropBody(0);
  sim.randomRocks(6);
  for (let f = 0; f < 30; f++){
    await scope('step3 ' + f, () => { sim.step(1 / 120); });
    if (ucErr > 4) break;
  }
  await scope('poll3', async () => {
    // force une lecture stats/bodies comme _poll
    sim['_poll']();
    await new Promise(r => setTimeout(r, 300));
  });
  console.log('aliveN =', sim.aliveN, 'lastErr =', sim.lastErr);
} else {
  console.log('DEVICE PERDU avant 3D');
}
await new Promise(r => setTimeout(r, 200));
console.log(ucErr === 0 ? '=== AUCUNE ERREUR ===' : `=== ${ucErr} erreurs uncaptured ===`);
