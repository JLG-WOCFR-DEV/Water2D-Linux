// New G1 capacity transaction and queries on true >32k draws. No historical recipe.
import * as H from '../2026-10-03-ink-appearance-3d/browser-proxy-probe.mjs';
import {InkProxyGpu3D,inkProxyResourcePlan3D} from '/src/inkProxyGpu3d.ts';
import {materialLayout3D} from '/src/fluidMaterialGpu3d.ts';
import {prepareFluidRendererParticleCapacity3D} from '/src/fluidRenderer3d.ts';
import {createGeometry,observeGeometry,geometryShaders,sameWords} from './browser-geometry-world.mjs';
export async function geometryGrowth(device){const ctx=await H.makeContext(device,12000,{kind:'ssfr',guide:false}),shaders=geometryShaders(device),report={name:'g1-real-growth-tail',requestedCapacity:36000,targetCapacity:36096,observations:[],qualification:{growthTail:false,liquid:false,visibility:false,optics:false,performance:false}};
  let oldGeometry,candidateGeometry,candidateProxy,oldProxy,retiredProxyBytes=0,candidateProxyReserved=0,futureMaterialReserved=0,committed=false;
  try{
    const before=await observeGeometry(ctx,'g1-grow-before12000',{double:false,retain:true});oldGeometry=before.retainedGeometry;report.observations.push(before.report);
    await H.leased(ctx,async lease=>{
      const inputs=H.borrowInputs(ctx,lease),proxyPlan=inkProxyResourcePlan3D(36096,device.limits.minUniformBufferOffsetAlignment),materialPlan=materialLayout3D(36096,device.limits.minUniformBufferOffsetAlignment);
      oldProxy=ctx.owner;const oldPublication=before.publication;H.check(oldPublication.isCurrent(),'G before growth already stale');
      H.reserveOracle(ctx,materialPlan.residentBytes,0);futureMaterialReserved=materialPlan.residentBytes;
      candidateGeometry=await createGeometry(ctx,lease,{capacity:36096});H.reserveOracle(ctx,proxyPlan.residentBytes,0);candidateProxyReserved=proxyPlan.residentBytes;
      const candidateBudget=()=>({materialResidentBytes:ctx.sim.materialState.residentBytes,materialSimultaneousBytes:ctx.sim.materialState.residentBytes,
        otherResidentBytes:ctx.oracleResident-candidateProxyReserved+(ctx.owner!==candidateProxy?ctx.owner.residentBytes:0),otherSimultaneousBytes:ctx.oracleResident-candidateProxyReserved+(ctx.owner!==candidateProxy?ctx.owner.residentBytes:0)+ctx.oracleStage});
      candidateProxy=await InkProxyGpu3D.create(device,ctx.gate,lease,36096,candidateBudget);
      report.growthAdmission={materialCurrent:ctx.sim.materialState.residentBytes,materialCandidate:materialPlan.residentBytes,oldProxy:oldProxy.residentBytes,newProxy:proxyPlan.residentBytes,oldGeometry:oldGeometry.plan.residentBytes,newGeometry:candidateGeometry.plan.residentBytes,stages:ctx.oracleStage,combinedConservative:ctx.sim.materialState.residentBytes+ctx.oracleResident+oldProxy.residentBytes,commonResidentCap:32*1024*1024,commonPeakCap:64*1024*1024,physicalSimResourcesSeparate:true};
      H.check(report.growthAdmission.materialCurrent+report.growthAdmission.materialCandidate<=16*1024*1024&&report.growthAdmission.combinedConservative<=32*1024*1024,'Growth simultaneous admission');
      await window.saveM5ProxyMetadata('g1-grow-intent-before-real-growth',report.growthAdmission);
      const grow=await ctx.sim.growCapacity(36000,undefined,next=>{
        H.check(next.capacity===36096&&next.materialStateGPU&&next.alive,'Actual candidate M4 state not exposed');
        const parts=next.smooth??next.out,gdata=next.anisotropy,indices=next.renderIndex;H.check(gdata,'Actual anisotropy candidate missing');
        const replacement=new Map([[2,parts],[3,gdata],[4,indices]]),ranges=inputs.boundRanges.map(r=>{const buffer=replacement.get(r.binding)??r.buffer;return{binding:r.binding,buffer,offset:0,size:buffer.size};});
        const commitRenderer=prepareFluidRendererParticleCapacity3D(ctx.renderer,{particles:parts,anisotropy:gdata,surfaceIndices:indices,surfaceIndirect:ctx.sim.renderIndirectBuf});
        const commitProxy=candidateProxy.stageCapacityBindings({capacity:next.capacity,kind:inputs.kind,r:inputs.r,sph:inputs.sph,env:inputs.env,parts,gdata,renderIndices:indices,waveState:inputs.waveState,draw:inputs.draw,boundRanges:ranges,alive:next.alive,materialStateGPU:next.materialStateGPU},lease);
        report.staging={actualCandidateCapacity:next.capacity,newStateBuffer:next.materialStateGPU!==inputs.source.materialStateGPU,newAliveBuffer:next.alive!==inputs.source.alive,groupStagingInsideSimScopes:true,futureSourceFabricated:false,commitAllocationFreeByStaticReview:true,commitAllocationCounterInstrumented:false};
        const commit=()=>{commitProxy();commitRenderer();ctx.oracleResident-=candidateProxyReserved;candidateProxyReserved=0;retiredProxyBytes=oldProxy.residentBytes;ctx.oracleResident+=retiredProxyBytes;ctx.owner=candidateProxy;committed=true;};
        commit.validate=()=>{ctx.gate.check(lease);commitProxy.validate();candidateGeometry.owner.validateCandidate(lease);};return commit;
      },lease);
      report.grow=grow;ctx.oracleResident-=futureMaterialReserved;futureMaterialReserved=0;
      let oldRead;try{await oldGeometry.owner.readQueries(lease);}catch(e){oldRead=H.errorOf(e);}report.oldRefusal={publicationCurrent:oldPublication.isCurrent(),read:oldRead,oldGeometryAliveAtCheck:oldGeometry.owner.residentBytes>0,oldProxyAliveAtCheck:oldProxy.residentBytes>0};
      await window.saveM5ProxyMetadata('g1-grow-result-before-assert',{grow,staging:report.staging,oldRefusal:report.oldRefusal});
      H.check(grow.changed&&grow.capacity===36096&&grow.preservedCount===12000&&committed,'Actual capacity transaction failed');H.check(!report.oldRefusal.publicationCurrent&&oldRead?.reason==='stale','Old G query did not refuse actual adoption');
      oldGeometry.destroy();oldGeometry=undefined;oldProxy.destroy();ctx.oracleResident-=retiredProxyBytes;retiredProxyBytes=0;oldProxy=undefined;
      await ctx.sim.syncTelemetry(lease);const actual=H.borrowInputs(ctx,lease);ctx.owner.preflight(actual);candidateGeometry.owner.preflight(actual);report.staging.firstCurrentPreflightWithoutReprepare=true;
    });
    const after=await observeGeometry(ctx,'g1-grow-after36096',{double:false,retain:true,preparedGeometry:candidateGeometry});report.observations.push(after.report);H.check(after.report.liveCount===12000&&after.report.identity.source.capacity===36096,'Post-transaction source census differs');
    H.check(before.report.identity.source.materialEpoch===after.report.identity.source.materialEpoch,'Capacity changed the material epoch');
    report.growthPrefixSame=['pv','alive','material','parts','g','index'].map(key=>({key,bytes:before.frozen.fields[key].byteLength,same:sameWords(before.frozen.fields[key],after.frozen.fields[key].subarray(0,before.frozen.fields[key].length))}));report.growthQ=[before.report.Q,after.report.Q];await window.saveM5ProxyMetadata('g1-grow-prefix-before-assert',{prefixes:report.growthPrefixSame,Q:report.growthQ,velocityArchived:false});H.check(report.growthPrefixSame.every(v=>v.same)&&report.growthQ[0]===report.growthQ[1],'Capacity adoption changed frozen source prefixes or Q');
    candidateGeometry.destroy();candidateGeometry=undefined;
    await H.leased(ctx,async lease=>{ctx.sim.maxN=32770;await ctx.sim.fitBoxForParticleCount(32770,undefined,lease);ctx.sim.spawn(1,lease);for(let i=0;i<3;i++)ctx.sim.step(1/120,false,true,lease);await ctx.sim.syncTelemetry(lease);const state=await ctx.sim.validateMaterialState(undefined,lease);H.check(state.ok,'Tail source validation failed');ctx.expectedCount=32770;H.attach(ctx);});
    const selection=await observeGeometry(ctx,'g1-tail32770-selected');report.observations.push(selection.report);ctx.renderer.particleLodStrideOverride=1;const normal=await observeGeometry(ctx,'g1-tail32770-normal');report.observations.push(normal.report);ctx.renderer.particleLodStrideOverride=4;const direct=await observeGeometry(ctx,'g1-tail32770-stride4');report.observations.push(direct.report);
    report.drawBranches=[selection,normal,direct].map(v=>({draw:v.report.input.draw,drawArgs:v.report.draw,sourceIdentity:v.report.identity.source,liveCount:v.report.liveCount}));
    const normalDescriptors=new Uint32Array(normal.frozen.fields.packetRaw.buffer),tail=[];for(let pi=0;pi<normal.report.draw[1];pi++){const o=64+20*pi;if(normalDescriptors[o+18]===32769)tail.push({pi,slot:normalDescriptors[o+18],flags:normalDescriptors[o+17],code:normalDescriptors[o+15]});}
    report.tailWitnesses=tail;report.drawCanonicalSame=['pv','alive','material','parts','g'].map(key=>({key,same:sameWords(selection.frozen.fields[key],normal.frozen.fields[key])&&sameWords(selection.frozen.fields[key],direct.frozen.fields[key])}));
    await window.saveM5ProxyMetadata('g1-tail-final-before-assert',{drawBranches:report.drawBranches,tailWitnesses:tail,drawCanonicalSame:report.drawCanonicalSame});
    H.check(selection.report.input.draw.kind===2&&normal.report.input.draw.kind===1&&direct.report.input.draw.kind===0&&direct.report.input.draw.stride===4,'Actual three draw branches absent');H.check(tail.length>0&&normal.frozen.fields.alive[32769]===1,'Actual slot32769 tail missing');H.check(report.drawCanonicalSame.every(v=>v.same),'Draw query changed source buffers');report.tailQueryUsefulness=[selection,normal,direct].map(v=>({name:v.report.name,nominal:v.report.observations[0].summary,double:v.report.observations[1].summary}));report.ok=true;Object.assign(report.qualification,{growthTail:true,growthPrefixBitExact:true,tailQueriesUseful:report.tailQueryUsefulness.every(v=>v.nominal.useful>0),growthTailScope:'real transaction/census/index/tail with all query statuses retained; useful intervals are a separate flag'});return report;
  }catch(e){e.m5Evidence=report;throw e;}finally{
    oldGeometry?.destroy();candidateGeometry?.destroy();if(candidateProxy&&!committed)candidateProxy.destroy();if(candidateProxyReserved){ctx.oracleResident-=candidateProxyReserved;candidateProxyReserved=0;}if(futureMaterialReserved){ctx.oracleResident-=futureMaterialReserved;futureMaterialReserved=0;}if(oldProxy&&oldProxy!==ctx.owner){oldProxy.destroy();ctx.oracleResident-=retiredProxyBytes;retiredProxyBytes=0;}
    try{await shaders.flush();report.shaderSources=shaders.records;}finally{shaders.restore();await H.dispose(ctx);}report.allocations={buffers:ctx.instrument.buffers,textures:ctx.instrument.textures,reservationsFinal:{resident:ctx.oracleResident,stage:ctx.oracleStage}};await window.saveM5ProxyMetadata('g1-growth-cleanup',report.allocations);H.check(!ctx.instrument.buffers.filter(b=>b.label.startsWith('ink3d.geometry')||b.label.startsWith('g1.')).some(b=>!b.destroyed)&&ctx.oracleResident===0&&ctx.oracleStage===0,'Growth G cleanup/reservation leak');
  }
}
