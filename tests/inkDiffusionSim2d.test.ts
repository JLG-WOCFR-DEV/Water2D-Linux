import { describe, expect, it } from 'vitest';
import { Sim } from '../src/sim';
import { diffusionCoefficient } from '../src/inkDiffusion2d';
import type { InkProfile } from '../src/fluidMaterial';
const profile:InkProfile={schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0};
function scene(){const sim=new Sim(600,400);sim.maxN=2;sim.spawn();sim.tap.on=false;sim.bodies=[];sim.obstN=0;return sim;}

describe('M3 true CPU Sim integration',()=>{
 it('publishes D alone while preserving concentrations, IDs, Q and epoch',async()=>{
  const sim=scene();const enabled=await sim.enablePassiveInk(profile);if(!enabled.ok)throw new Error(enabled.reason);
  sim.addInk({epoch:enabled.epoch,center:[sim.px[0],sim.py[0]],radius:1,dose01:.8});
  const before=await sim.readMaterialSnapshot();
  expect(await sim.configureInkDiffusion(20)).toMatchObject({ok:true,epoch:before.epoch});
  const after=await sim.readMaterialSnapshot();
  expect(after.particleIds).toEqual(before.particleIds);expect(after.concentrations).toEqual(before.concentrations);
  expect(after.QLive).toBe(before.QLive);expect(after.profile.absorptionPerUnitAtReference).toEqual(before.profile.absorptionPerUnitAtReference);
  expect(after.profile.diffusionPerSecond).toBe(20);expect(after.revision).toBe(before.revision+1);
  expect(after.diffusion).toMatchObject({configurationRevision:1,state:'ready',residentBytes:0});
  expect(await sim.enablePassiveInk({...after.profile,absorptionPerUnitAtReference:[.03,.02,.01]})).toEqual({ok:false,reason:'unsupported'});
 });
 it('keeps queued injection intact when configuration asks for an atomic change',async()=>{
  const sim=scene();const enabled=await sim.enablePassiveInk(profile);if(!enabled.ok)throw new Error(enabled.reason);
  sim.addInk({epoch:enabled.epoch,center:[sim.px[0],sim.py[0]],radius:1,dose01:.75});
  expect(await sim.configureInkDiffusion(20)).toEqual({ok:false,reason:'busy'});
  expect(sim.inkDiffusionState.state).toBe('off');
  expect((await sim.readMaterialSnapshot()).QLive).toBe(.75);
  expect(await sim.configureInkDiffusion(20)).toMatchObject({ok:true});
 });
 it('refuses the whole batch before injection, emission, physical arrays or time advance',async()=>{
  const sim=scene();const enabled=await sim.enablePassiveInk(profile);if(!enabled.ok)throw new Error(enabled.reason);
  await sim.configureInkDiffusion(20);
  sim.addInk({epoch:enabled.epoch,center:[sim.px[0],sim.py[0]],radius:1,dose01:.5});
  sim.tap.on=true;sim.tap.rate=200;sim.tap.acc=.4;
  const positions=sim.px.slice(),velocities=sim.vy.slice(),count=sim.N;
  expect(sim.preflightMaterialBatch(3,1)).toMatchObject({ok:false,reason:'budget',detail:'cycles'});
  expect(()=>sim.step(1)).toThrow();
  expect(sim.px).toEqual(positions);expect(sim.vy).toEqual(velocities);expect(sim.N).toBe(count);expect(sim.tap.acc).toBe(.4);
  const snapshot=await sim.readMaterialSnapshot();expect(snapshot.simulatedSeconds).toBe(0);
  expect(snapshot.QLive).toBe(.5);expect(snapshot.ledger.events.filter(e=>e.kind==='injection')).toHaveLength(1);
 });
 it('makes dt0 a no-op including queued commands and follows the injection→diffusion split',async()=>{
  const sim=scene();const enabled=await sim.enablePassiveInk(profile);if(!enabled.ok)throw new Error(enabled.reason);
  await sim.configureInkDiffusion(.1);
  const dx=sim.px[0]-sim.px[1],dy=sim.py[0]-sim.py[1];
  sim.addInk({epoch:enabled.epoch,center:[sim.px[0],sim.py[0]],radius:1,dose01:1});
  const before=sim.px.slice();sim.step(0);expect(sim.px).toEqual(before);
  expect(await sim.configureInkDiffusion(.2)).toEqual({ok:false,reason:'busy'});
  sim.step(.01);
  const after=await sim.readMaterialSnapshot();
  const transfer=Math.fround(.01)*diffusionCoefficient(.1)*(1-(dx*dx+dy*dy)/676)**3;
  expect(after.concentrations[1]).toBe(Math.fround(transfer));
  expect(after.concentrations[0]).toBe(Math.fround(1-transfer));
  expect(after.diffusion).toMatchObject({state:'validated',validatedRevision:after.revision,kActual:1});
 });
 it('keeps an emitted carrier at its emitter concentration until the next diffusion substep',async()=>{
  const sim=scene();const enabled=await sim.enablePassiveInk(profile);if(!enabled.ok)throw new Error(enabled.reason);
  await sim.configureInkDiffusion(.1);sim.setEmitterConcentration(.75);
  const before=await sim.readMaterialSnapshot(),ids=new Set(before.particleIds);
  sim.tap.on=true;sim.tap.rate=100;sim.tap.acc=0;sim.step(.01);
  const after=await sim.readMaterialSnapshot(),newborns=[...after.particleIds].flatMap((id,i)=>ids.has(id)?[]:[after.concentrations[i]]);
  expect(newborns).toEqual([.75]);expect(after.ledger.emittedQ).toBe(.75);
 });
 it('refuses unsupported bodies before consuming a command',async()=>{
  const sim=scene();const enabled=await sim.enablePassiveInk(profile);if(!enabled.ok)throw new Error(enabled.reason);
  await sim.configureInkDiffusion(.1);sim.dropBody(0,300,60);
  sim.addInk({epoch:enabled.epoch,center:[sim.px[0],sim.py[0]],radius:1,dose01:.25});
  expect(sim.preflightMaterialBatch(1,.01)).toMatchObject({ok:false,reason:'unsupported',detail:'geometry'});
  expect(()=>sim.step(.01)).toThrow();sim.bodies=[];
  expect((await sim.readMaterialSnapshot()).QLive).toBe(.25);
 });
 it('latches corruption from a mutable diagnostic entry and refuses flush, snapshots, reconfiguration and render borrowing',async()=>{
  const sim=scene();await sim.enablePassiveInk(profile);await sim.configureInkDiffusion(.1);
  const x=sim.px[0];sim.px[0]=NaN;
  expect(sim.preflightMaterialBatch(1,.01)).toMatchObject({ok:false,reason:'faulted'});
  expect(sim.inkDiffusionState.state).toBe('ready');
  expect((await sim.refreshInkDiffusionDiagnostics()).state).toBe('faulted');sim.px[0]=x;
  expect(await sim.flushMaterialCommands()).toEqual({ok:false,reason:'faulted'});
  await expect(sim.readMaterialSnapshot()).rejects.toMatchObject({reason:'faulted'});
  expect(await sim.configureInkDiffusion(0)).toEqual({ok:false,reason:'faulted'});
  expect(()=>sim.withInkRenderSource(()=>undefined)).toThrow();
  sim.spawn();expect(sim.inkDiffusionState.state).toBe('ready');
 });
 it('returns to D0 without losing carriers and exposes no active diffusion arrays',async()=>{
  const sim=scene();await sim.enablePassiveInk(profile);await sim.configureInkDiffusion(20);
  const before=await sim.readMaterialSnapshot();await sim.configureInkDiffusion(0);const after=await sim.readMaterialSnapshot();
  expect(after.particleIds).toEqual(before.particleIds);expect(after.concentrations).toEqual(before.concentrations);
  expect(sim.inkDiffusionState).toMatchObject({state:'off',residentBytes:0,hostBytes:0,configurationRevision:2});
  expect(sim.preflightMaterialBatch(1,1)).toMatchObject({ok:true,kCap:0});
 });
});
