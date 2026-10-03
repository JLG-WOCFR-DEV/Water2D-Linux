import {describe,expect,it} from 'vitest';
import {materialSnapshot3D} from '../src/fluidMaterialSnapshot';
import {PassiveInkState} from '../src/fluidMaterial';
import {profile3D} from './passiveInk3dHelpers';
function fixture(){const positions=new Float32Array(12),velocities=new Float32Array(12),material=new Uint32Array(12),f=new Float32Array(material.buffer);
  positions.set([1,2,3,4,5,6,7,8]);velocities.set([9,10,11,12,13,14,15,16]);material[0]=42;material[4]=11;f[2]=.25;f[6]=.5;
  return {positions,velocities,material,read:()=>materialSnapshot3D(1,2,profile3D,3,2,16,.125,positions,velocities,material,new PassiveInkState(1,profile3D).ledger())};}
describe('M4 distinct owned snapshot layout',()=>{
  it('preserves both authoritative vec4 channels and ordered IDs',()=>{const f=fixture(),s=f.read();expect(s.dimension).toBe(3);expect(Array.from(s.particleIds)).toEqual([42,11]);expect(s.QLive).toBe(.75);expect(s.positions).toBe(f.positions);expect(s.velocities).toBe(f.velocities);expect(s.capacity).toBe(3);expect(s.simulatedSeconds).toBe(.125);});
  it('allows an empty live set while preserving arbitrary inactive physical channels',()=>{
    const positions=new Float32Array([NaN,1,2,3]),velocities=new Float32Array([Infinity,5,6,7]);
    const s=materialSnapshot3D(1,0,profile3D,1,0,16,0,positions,velocities,new Uint32Array(4),new PassiveInkState(1,profile3D).ledger());
    expect(s.liveCount).toBe(0);expect(s.QLive).toBe(0);expect(s.particleIds).toHaveLength(0);
  });
  it('rejects duplicate IDs and a nonzero inactive material tail',()=>{const f=fixture();f.material[4]=42;expect(f.read).toThrow('Invalid');f.material[4]=11;f.material[8]=99;expect(f.read).toThrow('tail');});
  it('rejects nonfinite live PV and velocity w as well as xyz',()=>{const f=fixture();f.positions[3]=NaN;expect(f.read).toThrow('Invalid');f.positions[3]=4;f.velocities[7]=Infinity;expect(f.read).toThrow('Invalid');});
  it('rejects partial-channel layouts',()=>{const f=fixture();expect(()=>materialSnapshot3D(1,2,profile3D,3,2,16,0,f.positions,new Float32Array(8),f.material,new PassiveInkState(1,profile3D).ledger())).toThrow('layout');});
});
