// Diagnostic copies only. All copies are encoded at real product boundaries in
// the SAME encoder as step; no permutation/alive/material/source data is written.
import {copyObservedU32} from './gpu-readcopy.mjs';
export class StepTrace3D {
  constructor(sim,materialBuffer){this.sim=sim;this.device=sim.device;this.materialBuffer=materialBuffer;this.groups=[];this.bytes=0;this.active=false;}
  capture(encoder,name,entries){if(this.groups.some(g=>g.name===name))throw Error('Duplicate raw boundary '+name);
    let bytes=0;const layout=entries.map(([key,buffer,size])=>{if(!buffer||size>buffer.size||size%4)throw Error('Invalid raw source '+key);const item={key,buffer,size,offset:bytes};bytes+=size;return item;});
    const staging=this.device.createBuffer({label:'m4-oracle-'+name,size:bytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    const bridges=[];let bridgeBytes=0;for(const e of layout)bridgeBytes+=copyObservedU32(this.device,encoder,e.buffer,staging,e.offset,e.size,bridges);
    this.groups.push({name,staging,layout,bytes,bridges,bridgeBytes});this.bytes+=bytes+bridgeBytes;
  }
  canonical(){const s=this.sim,C=s.CAP;return[['pv',s.pvBuf,C*16],['vel',s.velBuf,C*16],['material',this.materialBuffer(),C*16],['alive',s.aliveBuf,C*4]];}
  attach(){const s=this.sim,d=this.device,trace=this;this.originalPass=s._pass;this.originalCreate=d.createCommandEncoder;
    s._pass=function(enc,name,...args){if(trace.active){const C=s.CAP;
      if(name==='gridReorderB')trace.capture(enc,'beforeB',[...trace.canonical(),['sidx',s.sidxBuf,C*4],['gstart',s._gstart,s._gstart.size],['sortedPV',s.tmpBuf,C*16],['predictedPV',s.qqBuf,C*16],['predictedVelocity',s.qvBuf,C*16]]);
      if(name==='lambda'&&!trace.groups.some(g=>g.name==='sorted'))trace.capture(enc,'sorted',trace.canonical());
      if(name==='compactB')trace.capture(enc,'beforeCompactB',[...trace.canonical(),['destination',s.aliveDstBuf,C*4],['stats',s.statsBuf,64],['survivorPV',s.tmpBuf,C*16],['survivorVel',s.tmp2Buf,C*16]]);
    }return trace.originalPass.call(this,enc,name,...args);};
    d.createCommandEncoder=function(...args){const enc=trace.originalCreate.apply(d,args);if(trace.active){const finish=enc.finish.bind(enc);enc.finish=(...finishArgs)=>{
      trace.capture(enc,'final',[...trace.canonical(),['stats',s.statsBuf,64],['materialOwnerState',s.ink.resources.state,64]]);return finish(...finishArgs);
    };}return enc;};
  }
  begin(){if(this.active||this.groups.length)throw Error('Trace reused before release');this.active=true;this.capacity=this.sim.CAP;}
  end(){this.active=false;}
  async read(){const result={capacity:this.capacity,diagnosticGpuBytes:this.bytes,storageReadBridgeBytes:this.groups.reduce((sum,g)=>sum+g.bridgeBytes,0)};
    for(const g of this.groups){await g.staging.mapAsync(GPUMapMode.READ);try{const raw=g.staging.getMappedRange().slice(0);const fields={};
      for(const e of g.layout)fields[e.key]=new Uint32Array(raw.slice(e.offset,e.offset+e.size));result[g.name]={fields,raw};
    }finally{g.staging.unmap();}}
    for(const name of ['beforeB','sorted','beforeCompactB','final'])if(!result[name])throw Error('Required real boundary not observed: '+name);
    return result;
  }
  release(){for(const g of this.groups){g.staging.destroy();for(const b of g.bridges)b.destroy();}this.groups=[];this.bytes=0;this.active=false;}
  detach(){this.sim._pass=this.originalPass;this.device.createCommandEncoder=this.originalCreate;this.release();}
}
export function decodeRecords(fields){const C=fields.material.length/4,pv=new Float32Array(fields.pv.buffer,fields.pv.byteOffset,fields.pv.length),vel=new Float32Array(fields.vel.buffer,fields.vel.byteOffset,fields.vel.length),c=new Float32Array(fields.material.buffer,fields.material.byteOffset,fields.material.length);
  return Array.from({length:C},(_,i)=>({id:fields.material[i*4],c:c[i*4+2],materialId:fields.material[i*4+1],reserved:fields.material[i*4+3],alive:fields.alive[i]!==0,
    pv:Array.from(pv.subarray(i*4,i*4+4)),vel:Array.from(vel.subarray(i*4,i*4+4))}));}
