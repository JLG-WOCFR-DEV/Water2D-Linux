import {describe,expect,it,vi} from 'vitest';
import {Sim3D} from '../src/sim3d';

describe('Sim3D candidate binding preparation',()=>{
  it('prepares real VCC descriptors with kVCCCalc and kVCCApply before adoption',()=>{
    const sim=Object.create(Sim3D.prototype) as Sim3D;
    const names=['paramsBuf','pvBuf','velBuf','aliveBuf','_gstart','sidxBuf','velOldBuf','curlVBuf','accBuf'] as const;
    const buffers=Object.fromEntries(names.map(name=>[name,{label:name}])) as unknown as Record<typeof names[number],GPUBuffer>;
    const calc={pipe:{} as GPUComputePipeline,layout:{label:'calc'} as unknown as GPUBindGroupLayout};
    const apply={pipe:{} as GPUComputePipeline,layout:{label:'apply'} as unknown as GPUBindGroupLayout};
    const createBindGroup=vi.fn((descriptor:GPUBindGroupDescriptor)=>({descriptor}));
    Object.assign(sim,buffers,{_bgCache:new Map(),_gridScanLevels:[],_aliveScanLevels:[],aniso:false,flex:false,ipbf:false,kVCCCalc:calc,kVCCApply:apply,device:{createBindGroup}});
    sim._buildEntries();
    // Select descriptors produced by the real builder, without replacing either preparation method.
    const descriptors={vccCalc:sim._entries.vccCalc,vccApply:sim._entries.vccApply};
    sim._entries=descriptors;
    (sim as unknown as {prepareAllGroups():void}).prepareAllGroups();
    expect(createBindGroup).toHaveBeenCalledTimes(2);
    expect(createBindGroup.mock.calls[0][0]).toEqual({layout:calc.layout,entries:[buffers.paramsBuf,buffers.pvBuf,buffers.velBuf,buffers.aliveBuf,buffers._gstart,buffers.sidxBuf,buffers.velOldBuf,buffers.curlVBuf,buffers.accBuf].map((buffer,binding)=>({binding,resource:{buffer}}))});
    expect(createBindGroup.mock.calls[1][0]).toEqual({layout:apply.layout,entries:[buffers.paramsBuf,buffers.velBuf,buffers.aliveBuf,buffers.accBuf].map((buffer,binding)=>({binding,resource:{buffer}}))});
    expect(sim._bgCache.get('vccCalc')).toBe(createBindGroup.mock.results[0].value);
    expect(sim._bgCache.get('vccApply')).toBe(createBindGroup.mock.results[1].value);
    expect(sim.kVCCCalc).toBe(calc);expect(sim.kVCCApply).toBe(apply);expect(sim.pvBuf).toBe(buffers.pvBuf);
  });
});
