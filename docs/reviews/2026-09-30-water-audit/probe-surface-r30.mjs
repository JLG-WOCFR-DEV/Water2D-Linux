import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.argv[2] || 'http://127.0.0.1:4186';
const output = process.argv[3] || 'docs/reviews/2026-09-30-water-audit/surface-r30-result.json';
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage();
  await page.route('**/@vite/client', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto(`${base}/docs/reviews/2026-09-30-water-audit/probe-3d.html`);
  const report = await page.evaluate(async (proximity) => {
    const { shade3Program } = await import('/src/shaders/3d/shade.ts');
    const { sphereProgram, ellipsoidProgram, blurDProgram, curvatureFlowProgram } = await import('/src/shaders/3d/ssfrPass.ts');
    const primaryOpticsCall=shade3Program.slice(shade3Program.indexOf('  if (isWater) {')).match(/let optical = ([^;]+);/)[1];
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('WebGPU adapter unavailable');
    const device = await adapter.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: 10 } });
    const errors = []; device.addEventListener('uncapturederror', e => errors.push(e.error.message));
    const begin = shade3Program.indexOf("  // Opaques d'abord"), end = shade3Program.indexOf('  // Une caméra immergée', begin);
    let code = shade3Program.slice(0, begin) + `
      tHit = R.vp[0].x; col = vec3f(0.6, 0.5, 0.4);
      var contactBodyDepth = 1e7; var contactBodyMask = 0.0;
      let tOpaque = tHit; let colOpaque = col;
    ` + shade3Program.slice(end);
    // Observe final material ownership after ALL production surface decisions.
    code = code.replace('  col = applyGlass(ro, rd, bmin, bmax, tGlass, tHit, col);', '  return FOut(vec4f(select(0.0, 1.0, surfaceComposed), 0.0, 0.0, 1.0));');
    code += `
      @group(2) @binding(0) var<storage, read_write> probeResult: array<vec4f>;
      @compute @workgroup_size(1) fn hfProbe() { probeResult[0] = hfRayHit(R.camPos.xyz, R.fwd.xyz); }
      @compute @workgroup_size(1) fn hfProximityProbe() {
        let hit = hfRayHit(R.camPos.xyz,R.fwd.xyz);probeResult[0]=hit;
        probeResult[1]=vec4f(0.0);
        if(hit.w>=0.0){
          let world=hit.xyz;let n=hfNormalAt(hit.xz);let rd=R.fwd.xyz;
          let bmin=ENV.bmin.xyz;let bmax=ENV.bmax.xyz;let surfaceDepth=hit.w;
          let optical=${primaryOpticsCall};
          probeResult[1]=vec4f(optical.eta,optical.k,select(0.0,1.0,optical.waterToAir),optical.cosI);
          probeResult[2]=vec4f(hit.y-ENV.hf.y-hfHeightAt(hit.xz),0.0,0.0,1.0);
        }
      }
      @compute @workgroup_size(1) fn crestProbe() { probeResult[0] = vec4f(termCrest(vec2f(0.5),50.0),0.0,0.0,1.0); }
    `;
    const module = device.createShaderModule({ code });
    const compilation = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
    if (compilation.length) throw new Error(compilation.map(m => m.message).join('\n'));
    const camera = new Float32Array(36); camera[0] = 1000; camera[19] = 0.5; camera[23] = 1; camera[27] = 129; camera[31] = 129;
    const env = new Float32Array(32); env.set([-100, 0, -100, 1], 4); env.set([100, 200, 100, 0], 8); env.set([0, 45, 1, 0], 12); env.set([1, .4, 0, 0], 16); env.set([2, 100, 0, 100], 24);
    const params = new Float32Array([0, 0, 20, 15, 1, 1, 1, 1, 1, 0, 1, .01, .0048, .0022, 1.33, 0]);
    const specs = [...code.matchAll(/@group\((\d+)\) @binding\((\d+)\) var(?:<([^>]+)>)?\s+\w+\s*:\s*([^;]+);/g)];
    const groups = [[], [], []], entries = [[], [], []], fields = new Map(), buffers = new Map(), owned = [];
    for (const s of specs) {
      const g = +s[1], b = +s[2], storage = s[3], type = s[4];
      const entry = { binding: b, visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE };
      let resource;
      if (storage) {
        entry.buffer = { type: storage === 'uniform' ? 'uniform' : storage.includes('read_write') ? 'storage' : 'read-only-storage' };
        const data = g === 0 ? ({ 0: camera, 4: env, 8: params, 17:new Float32Array(128*128*2) }[b] || new Float32Array(256)) : new Float32Array(256);
        const buffer = device.createBuffer({ size: Math.max(256, data.byteLength), usage: (storage === 'uniform' ? GPUBufferUsage.UNIFORM : GPUBufferUsage.STORAGE) | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
        device.queue.writeBuffer(buffer, 0, data); resource = { buffer }; owned.push(buffer); buffers.set(`${g}:${b}`, buffer);
      } else if (type === 'sampler') { entry.sampler = {}; resource = device.createSampler(); }
      else {
        const array = type.includes('array'); entry.texture = { viewDimension: array ? '2d-array' : '2d' };
        const texture = device.createTexture({ size: [1, 1, array ? 2 : 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        resource = texture.createView({ dimension: array ? '2d-array' : '2d' }); owned.push(texture); if (g === 0) fields.set(b, texture);
      }
      groups[g].push(entry); entries[g].push({ binding: b, resource });
    }
    const layouts = groups.map(entries => device.createBindGroupLayout({ entries }));
    const layout = device.createPipelineLayout({ bindGroupLayouts: layouts });
    const render = await device.createRenderPipelineAsync({ layout, vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba32float' }] }, primitive: { topology: 'triangle-strip' } });
    const radianceCode=code.replace('  return FOut(vec4f(select(0.0, 1.0, surfaceComposed), 0.0, 0.0, 1.0));','').replace('if (S.view == 0u) { col = filmicOut(col); }','');
    const radianceModule=device.createShaderModule({code:radianceCode});
    const radianceRender=await device.createRenderPipelineAsync({layout,vertex:{module:radianceModule,entryPoint:'vs'},fragment:{module:radianceModule,entryPoint:'fs',targets:[{format:'rgba32float'}]},primitive:{topology:'triangle-strip'}});
    const replaceBody=(source,name,body)=>{const begin=source.indexOf('{',source.indexOf(`fn ${name}(`));let depth=1,end=begin+1;while(depth){if(source[end]==='{')depth++;if(source[end]==='}')depth--;end++;}return source.slice(0,begin+1)+body+source.slice(end-1);};
    let oracleCode=radianceCode;
    for(const name of ['termSpecular','underwaterVolumeVariation','sunShafts','lampShafts','motes'])oracleCode=replaceBody(oracleCode,name,' return vec3f(0.0); ');
    oracleCode=replaceBody(oracleCode,'sky',' return vec3f(0.6, 0.5, 0.4); ');
    oracleCode=replaceBody(oracleCode,'floorCol',' return vec3f(0.2, 0.3, 0.4); ');
    oracleCode+=` @compute @workgroup_size(1) fn materialOracle() {
      let p=vec3f(0.0,100.0,0.0);let rd=vec3f(0.0,1.0,0.0);let n=vec3f(0.0,-1.0,0.0);
      let optical=resolveWaterInterface(p,n,rd,ENV.bmin.xyz,ENV.bmax.xyz);
      probeResult[0]=vec4f(termRefractResolved(p,optical,rd,ENV.bmin.xyz,ENV.bmax.xyz,vec2f(0.5)),1.0);
      probeResult[1]=vec4f(interiorHitCol(p+n*0.4,reflect(rd,n),ENV.bmin.xyz,ENV.bmax.xyz,vec2f(0.5)),1.0);
    } `;
    const oracleModule=device.createShaderModule({code:oracleCode});
    const oracleRender=await device.createRenderPipelineAsync({layout,vertex:{module:oracleModule,entryPoint:'vs'},fragment:{module:oracleModule,entryPoint:'fs',targets:[{format:'rgba32float'}]},primitive:{topology:'triangle-strip'}});
    const oracleCompute=await device.createComputePipelineAsync({layout,compute:{module:oracleModule,entryPoint:'materialOracle'}});
    const compute = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'hfProbe' } });
    const bindGroups = entries.map((entries, i) => device.createBindGroup({ layout: layouts[i], entries }));
    const target = device.createTexture({ size: [129, 129], format: 'rgba32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const readback = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const half = x => { const f = new Float32Array([x]), u = new Uint32Array(f.buffer)[0]; return (u >>> 16 & 0x8000) | (((u >>> 23 & 255) - 127 + 15) << 10) | (u >>> 13 & 1023); };
    const field = (binding, depth, isolation = 0, owner = 0) => device.queue.writeTexture({ texture: fields.get(binding) }, new Uint16Array([depth ? half(depth) : 0, isolation ? half(isolation) : 0, owner ? half(owner) : 0, 0x3c00]), { bytesPerRow: 8 }, [1, 1]);
    const sync = () => { device.queue.writeBuffer(buffers.get('0:0'), 0, camera); device.queue.writeBuffer(buffers.get('0:4'), 0, env); device.queue.writeBuffer(buffers.get('0:8'), 0, params); };
    const read = async encoder => { device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ); const value = [...new Float32Array(readback.getMappedRange().slice(0, 16))]; readback.unmap(); return value; };
    const pixel = async (view,pipeline=render) => { new Uint32Array(params.buffer)[0] = view; sync(); const encoder = device.createCommandEncoder(); const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }] }); pass.setPipeline(pipeline); bindGroups.forEach((g, i) => pass.setBindGroup(i, g)); pass.draw(4); pass.end(); encoder.copyTextureToBuffer({ texture: target, origin:[64,64] }, { buffer: readback, bytesPerRow: 256 }, [1, 1]); return read(encoder); };
    const setRay = (eye, direction) => {
      const len = Math.hypot(...direction), rd = direction.map(v => v / len);
      camera.set(eye, 16); camera.set(rd, 28);
      let right = [rd[2], 0, -rd[0]], rlen = Math.hypot(...right); if (rlen < 1e-6) { right = [1, 0, 0]; rlen = 1; }
      right = right.map(v => v / rlen); camera.set(right, 20);
      camera.set([right[1]*rd[2]-right[2]*rd[1], right[2]*rd[0]-right[0]*rd[2], right[0]*rd[1]-right[1]*rd[0]], 24);
      return rd;
    };
    const fixtures = [];
    const check = async (name, expected, input) => {
      const final = await pixel(0), mask = await pixel(11), normals = await pixel(4);
      const coveredNormal = Math.max(...normals.slice(0,3).map((v,i) => Math.abs(v - [.03,.03,.04][i]))) > 1e-5;
      fixtures.push({ name, input, final, mask, normals, expected, passed: final[0] === +expected && (mask[0] > .5) === expected && coveredNormal === expected });
    };
    const boundaryFixtures=[];
    for(const fixture of [
      {name:'wet-wall-before-free-cap',eye:[-150,120,0],ray:[1,-.5,0],depth:55*Math.sqrt(1.25),visible:false},
      {name:'dry-wall-before-top-skin',eye:[-150,150,0],ray:[1,-.5,0],depth:110*Math.sqrt(1.25),visible:true},
      {name:'wet-wall-before-free-exit',eye:[-150,50,0],ray:[1,.5,0],depth:55*Math.sqrt(1.25),visible:true,sheet:true},
      {name:'air-above-first-top-skin',eye:[0,150,0],ray:[0,-1,0],depth:55,visible:true},
      {name:'free-jet-above-wet-volume',eye:[-150,160,0],ray:[1,0,0],depth:60,visible:true},
    ]){
      setRay(fixture.eye,fixture.ray);env[26]=0;field(2,fixture.depth);field(3,fixture.depth);field(7,30);field(18,fixture.depth+30);
      if(!fixture.visible){
        const candidate=await pixel(0,radianceRender);field(2,0);field(3,0);const empty=await pixel(0,radianceRender);
        const difference=Math.max(...candidate.slice(0,3).map((v,i)=>Math.abs(v-empty[i])));
        boundaryFixtures.push({name:fixture.name,candidate,empty,difference,passed:difference<1e-5});
        field(2,fixture.depth);field(3,fixture.depth);
      }
      if(fixture.sheet){const selected=await pixel(23);boundaryFixtures.push({name:fixture.name,selected,expectedSheet:1,passed:Math.abs(selected[0]-1)<1e-5});}
      await check(fixture.name,fixture.visible,{...fixture,owner:0});
    }
    // Autonomous SSFR has no reliable local guide to certify an internal cap.
    env[24]=0;setRay([-150,50,0],[1,.5,0]);field(2,55*Math.sqrt(1.25));field(3,55*Math.sqrt(1.25));
    await check('ssfr-autonomous-without-guide',true,{owner:0,guide:false});env[24]=2;
    // True slab-clipped contacts: all four vertical corners, no top interface on this ray.
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      setRay([sx*150, 95, sz*99.5], [-sx, 0, 0]); const t = 50;
      field(2,t,0,1); field(3,t,0,1); field(7,30); field(18,t+20); env[26] = 0;
      await check(`solid-corner-${sx}-${sz}`,false,{eye:[sx*150,95,sz*99.5],raw:t,owner:1});
    }
    // A guide-only sheet is a real resolved surface, including four near corners.
    for (const sx of [-1,1]) for (const sz of [-1,1]) for (const grazing of [false,true]) {
      const p=[sx*99,100,sz*99], eye=[p[0]-sx*(grazing?199:50),grazing?102:150,p[2]];
      setRay(eye,p.map((v,i)=>v-eye[i])); field(2,0);field(3,0);field(7,0);field(18,0);env[26]=1;
      await check(`sheet-corner-${sx}-${sz}-${grazing?'grazing':'oblique'}`,true,{eye,point:p});
    }
    // A free airborne drop/jet must survive the same selector.
    for (const y of [150,220]) {
      const eye=[0,y,150];setRay(eye,[0,0,-1]);field(2,150,1);field(3,150,1);field(7,10);field(18,160);env[26]=1;
      env.set([0,244,38,1],0);await check(`airborne-${y}`,true,{eye,point:[0,y,0],isolation:1});
    }
    for (const y of [95,150]) {
      setRay([-150,y,0],[1,0,0]);field(2,50,0,1);field(3,50,0,1);field(7,10);field(18,70);env[26]=0;
      await check(`solid-side-${y}`,false,{point:[-100,y,0],owner:1});
    }
    // Opaque must suppress every diagnostic, and a clipped foreground wall
    // must not suppress the free interface farther along an SSFR-only ray.
    setRay([-150,50,0],[1,.5,0]);field(2,Math.hypot(50,25),0,1);field(3,Math.hypot(50,25),0,1);env[26]=0;
    await check('ssfr-wall-before-free-surface',true,{eye:[-150,50,0],freePoint:[-50,100,0],owner:1});
    setRay([0,50,0],[0,1,0]);field(2,0);field(3,0);env[26]=0;
    await check('underwater-guide-only',true,{eye:[0,50,0],freePoint:[0,100,0]});
    setRay([0,95,0],[1,0,0]);field(2,0);field(3,0);env[26]=0;
    await check('underwater-horizontal-no-top',false,{eye:[0,95,0]});
    setRay([0,150,0],[0,-1,0]);field(2,60);field(3,60);camera[0]=40;env[26]=1;
    await check('opaque-before-all-candidates',false,{opaqueDepth:40,candidateDepth:60,sheetDepth:50});camera[0]=1000;
    for(const level of [0,-10]){
      setRay([0,100,0],[0,-1,0]);field(2,0);field(3,0);env[25]=level;env[26]=1;
      await check(`dry-guide-${level}`,false,{guideLevel:level,floor:0});
    }
    env[25]=100;
    const materialFixtures=[];
    for(const submerged of [true,false]){
      setRay([0,submerged?50:150,0],[0,submerged?1:-1,0]);env[26]=submerged?0:1;field(2,0);field(3,0);
      field(7,0);field(18,0);const withoutThickness=await pixel(0,radianceRender);
      field(7,200);field(18,400);const withThickness=await pixel(0,radianceRender);
      const difference=Math.max(...withoutThickness.slice(0,3).map((v,i)=>Math.abs(v-withThickness[i])));
      materialFixtures.push({submerged,withoutThickness,withThickness,difference,passed:difference<1e-5});
    }
    setRay([0,50,0],[0,1,0]);env[26]=0;sync();field(7,200);field(18,400);
    const oraclePixel=await pixel(0,oracleRender);
    const oe=device.createCommandEncoder(),op=oe.beginComputePass();op.setPipeline(oracleCompute);bindGroups.forEach((g,i)=>op.setBindGroup(i,g));op.dispatchWorkgroups(1);op.end();oe.copyBufferToBuffer(buffers.get('2:0'),0,readback,0,32);device.queue.submit([oe.finish()]);await readback.mapAsync(GPUMapMode.READ);const components=[...new Float32Array(readback.getMappedRange().slice(0,32))];readback.unmap();
    // Independent composition oracle: vertical Snell has F0, followed by one
    // 50-unit incident Beer integral. Production outgoing scene paths remain
    // real; only decorative shafts/specular/motes were neutralized.
    const fresnel=((1-1.33)/(1+1.33))**2;
    const oracleExpected=[0,1,2].map(i=>{const material=components[i]*(1-fresnel)+components[4+i]*fresnel;const tr=Math.exp(-[.010,.0048,.0022][i]*50);return material*tr+[.018,.085,.145][i]*(1-tr);});
    const oracleError=Math.max(...oracleExpected.map((v,i)=>Math.abs(v-oraclePixel[i])));
    const materialOracle={actual:oraclePixel,components,expected:oracleExpected,fresnel,incidentPath:50,backThickness:200,error:oracleError,passed:oracleError<1e-5};
    setRay([-150,130,0],[1,-.1,0]); env[26]=1;
    const state = new Float32Array([-20,0,20,0,-20,0,20,0]); device.queue.writeBuffer(buffers.get('0:17'),0,state);sync();
    const encoder=device.createCommandEncoder(), pass=encoder.beginComputePass();pass.setPipeline(compute);bindGroups.forEach((g,i)=>pass.setBindGroup(i,g));pass.dispatchWorkgroups(1);pass.end();encoder.copyBufferToBuffer(buffers.get('2:0'),0,readback,0,16);
    const hit=await read(encoder), expected=[50,110,0,Math.hypot(200,20)];
    const hf={hit,expected,residual:hit[1]-(100+.2*hit[0]),passed:Math.max(...hit.map((v,i)=>Math.abs(v-expected[i])))<.02};
    setRay([-150,110,0],[1,0,0]);sync();
    const horizontalEncoder=device.createCommandEncoder(), horizontalPass=horizontalEncoder.beginComputePass();horizontalPass.setPipeline(compute);bindGroups.forEach((g,i)=>horizontalPass.setBindGroup(i,g));horizontalPass.dispatchWorkgroups(1);horizontalPass.end();horizontalEncoder.copyBufferToBuffer(buffers.get('2:0'),0,readback,0,16);
    const horizontalHit=await read(horizontalEncoder),horizontalExpected=[50,110,0,200];
    const horizontalHf={hit:horizontalHit,expected:horizontalExpected,residual:horizontalHit[1]-(100+.2*horizontalHit[0]),passed:Math.max(...horizontalHit.map((v,i)=>Math.abs(v-horizontalExpected[i])))<.02};
    const proximityFixtures=[];
    if(proximity){
      const nearCompute=await device.createComputePipelineAsync({layout,compute:{module,entryPoint:'hfProximityProbe'}});
      const distances=[.001,.01,.05,.079,.081,.1,1];
      const nearRead=async()=>{
        sync();const e=device.createCommandEncoder(),p=e.beginComputePass();p.setPipeline(nearCompute);bindGroups.forEach((g,i)=>p.setBindGroup(i,g));p.dispatchWorkgroups(1);p.end();e.copyBufferToBuffer(buffers.get('2:0'),0,readback,0,48);device.queue.submit([e.finish()]);await readback.mapAsync(GPUMapMode.READ);const data=[...new Float32Array(readback.getMappedRange().slice(0,48))];readback.unmap();return data;
      };
      for(const slope of [0,.2]){
        const wave=new Float32Array(50);for(let z=0;z<5;z++)for(let x=0;x<5;x++)wave[(z*5+x)*2]=(x-2)*50*slope;
        device.queue.writeBuffer(buffers.get('0:17'),0,wave);env[24]=5;env[26]=1;
        for(const distance of distances)for(const side of [-1,1])for(const angle of [0,40,50,80])for(const towards of [true,false]){
          const radians=angle*Math.PI/180;
          setRay([0,100+side*distance,0],[Math.sin(radians),-side*Math.cos(radians)*(towards?1:-1),0]);
          field(2,0);field(3,0);field(7,0);field(18,0);camera[0]=1000;
          // Independent affine root uses inputs after their actual f32 conversion.
          const rd=[...camera.slice(28,31)],ro=[...camera.slice(16,19)];
          const expectedT=(100+slope*ro[0]-ro[1])/(rd[1]-slope*rd[0]);
          const point=rd.map((v,i)=>ro[i]+v*expectedT);
          const expected=expectedT>0&&point[0]>=-100&&point[0]<=100&&point[1]>0&&point[1]<200;
          const data=await nearRead(),hit=data.slice(0,4),optical=data.slice(4,8);
          const tolerance=Math.max(5e-5,1e-4*Math.abs(expectedT));
          const final=await pixel(0),mask=await pixel(11),normal=await pixel(4);
          const expectedExit=expected&&rd[1]-slope*rd[0]>0;
          const expectedEta=expectedExit?1.33:1/1.33;
          const n=[-slope,1,0],normalLength=Math.hypot(...n),cosI=Math.abs(n.reduce((s,v,i)=>s+v*rd[i],0)/normalLength);
          const expectedK=1-expectedEta**2*(1-cosI**2);
          const rootOk=expected?hit[3]>0&&Math.abs(hit[3]-expectedT)<=tolerance:hit[3]<0;
          const coverageOk=final[0]===+expected&&(mask[0]>.5)===expected;
          const normalExpected=n.map(v=>.5+.5*v/normalLength*(expectedExit?-1:1));
          const normalOk=!expected||normal.slice(0,3).every((v,i)=>Number.isFinite(v)&&Math.abs(v-normalExpected[i])<.005);
          const opticsOk=!expected||(Math.abs(optical[0]-expectedEta)<1e-6&&Math.abs(optical[1]-expectedK)<1e-5&&optical[2]===+expectedExit);
          proximityFixtures.push({slope,distance,side,angle,towards,ro,rd,expected,expectedT,tolerance,hit,optical,final,mask,normal,normalExpected,passed:rootOk&&coverageOk&&opticsOk&&normalOk});
        }
        for(const side of [-1,0,1]){
          setRay([0,100+side*.001,0],[0,0,1]);const data=await nearRead();proximityFixtures.push({name:'horizontal-parallel',slope,side,hit:data.slice(0,4),passed:data[3]<0});
        }
      }
      device.queue.writeBuffer(buffers.get('0:17'),0,new Float32Array(50));env[26]=1;
      // Exact boundary is air: only a ray entering water owns the t=0 interface.
      for(const direction of [[0,1,0],[0,-1,0],[1,0,0]]){
        setRay([0,100,0],direction);const data=await nearRead();const expected=direction[1]<0;
        const final=await pixel(0),mask=await pixel(11);
        proximityFixtures.push({name:'exact-origin',direction,hit:data.slice(0,4),optical:data.slice(4,8),final,mask,passed:(expected?data[3]===0&&Math.abs(data[4]-1/1.33)<1e-6&&data[6]===0:data[3]<0)&&final[0]===+expected&&(mask[0]>.5)===expected});
      }
      setRay([0,99.99,0],[0,1,0]);field(2,0);field(3,0);
      const actualDistance=100-camera[17];
      for(const occluded of [true,false]){
        camera[0]=actualDistance*(occluded?.5:2);const final=await pixel(0),mask=await pixel(11);
        proximityFixtures.push({name:'near-opaque',occluded,opaque:camera[0],final,mask,passed:final[0]===+!occluded&&(mask[0]>.5)===!occluded});
      }
      camera[0]=1000;
      for(const distance of distances){
        setRay([0,100-distance,0],[0,1,0]);const incident=100-camera[17];
        const actual=await pixel(0,oracleRender);
        const expected=[0,1,2].map(i=>{
          const material=components[i]*(1-fresnel)+components[4+i]*fresnel;
          const tr=Math.exp(-[.010,.0048,.0022][i]*incident);
          return material*tr+[.018,.085,.145][i]*(1-tr);
        });
        const error=Math.max(...expected.map((v,i)=>Math.abs(v-actual[i])));
        proximityFixtures.push({name:'near-incident-Beer',distance,incident,actual,expected,error,passed:error<1e-5});
      }
      // A genuine bilinear cross coefficient: omitting t² moves the root.
      const bilinear=new Float32Array(50);
      for(let z=0;z<5;z++)for(let x=0;x<5;x++)bilinear[(z*5+x)*2]=.02*((x-2)*50)*((z-2)*50);
      device.queue.writeBuffer(buffers.get('0:17'),0,bilinear);
      for(const side of [-1,1]){
        setRay([0,100+side*5,0],[.6,-side,.4]);
        const rd=[...camera.slice(28,31)],d=Math.abs(camera[17]-100),a=.02*rd[0]*rd[2],v=Math.abs(rd[1]);
        const expectedT=2*d/(v+Math.sqrt(v*v+4*side*a*d));
        const data=await nearRead(),final=await pixel(0),mask=await pixel(11),error=Math.abs(data[3]-expectedT);
        proximityFixtures.push({name:'bilinear-cross',side,rd,expectedT,hit:data.slice(0,4),originalResidual:data[8],error,final,mask,passed:data[3]>0&&error<=Math.max(5e-5,1e-4*expectedT)&&Math.abs(data[8])<1e-4&&final[0]===1&&mask[0]>.5});
      }
      // Directional cell selection at an exact origin on a piecewise ridge.
      const ridge=new Float32Array(50);for(let z=0;z<5;z++)for(let x=0;x<5;x++)ridge[(z*5+x)*2]=x>=3?10:0;
      device.queue.writeBuffer(buffers.get('0:17'),0,ridge);setRay([0,100,0],[-1,-.05,0]);
      const ridgeData=await nearRead(),ridgeFinal=await pixel(0),ridgeMask=await pixel(11);
      proximityFixtures.push({name:'exact-ridge-entry',hit:ridgeData.slice(0,4),optical:ridgeData.slice(4,8),final:ridgeFinal,mask:ridgeMask,passed:ridgeData[3]===0&&Math.abs(ridgeData[4]-1/1.33)<1e-6&&ridgeData[6]===0&&ridgeFinal[0]===1&&ridgeMask[0]>.5});
      // Real grid dimensions and span, with nodal f32 values and an independent
      // bilinear oracle in double precision; this is not bit-equivalence.
      env[24]=128;env[4]=-220;env[6]=-220;env[8]=220;env[10]=220;
      for(const cross of [0,.002]){
        const wave=new Float32Array(128*128*2);
        for(let z=0;z<128;z++)for(let x=0;x<128;x++){
          const xx=-220+x*440/127,zz=-220+z*440/127;wave[(z*128+x)*2]=.2*xx+cross*xx*zz;
        }
        device.queue.writeBuffer(buffers.get('0:17'),0,wave);
        for(const cellSide of [-1,1])for(const eyeSide of [-1,1])for(const angle of [0,40]){
          const x=Math.fround(-220+37*440/127+cellSide*.001),z=Math.fround(-220+61*440/127+cellSide*.001);
          const gx=(x+220)/440*127,gz=(z+220)/440*127,ix=Math.floor(gx),iz=Math.floor(gz),tx=gx-ix,tz=gz-iz;
          const h00=wave[(iz*128+ix)*2],h10=wave[(iz*128+ix+1)*2],h01=wave[((iz+1)*128+ix)*2],h11=wave[((iz+1)*128+ix+1)*2];
          const height=h00+(h10-h00)*tx+(h01-h00)*tz+(h11-h10-h01+h00)*tx*tz;
          const radians=angle*Math.PI/180;setRay([x,100+height+eyeSide*.001,z],[cellSide*Math.sin(radians),-eyeSide*Math.cos(radians),0]);
          const rd=[...camera.slice(28,31)],ro=[...camera.slice(16,19)];
          const gradient=((h10-h00)+(h11-h10-h01+h00)*tz)*127/440;
          const expectedT=(100+height-ro[1])/(rd[1]-gradient*rd[0]);
          const data=await nearRead(),final=await pixel(0),mask=await pixel(11),error=Math.abs(data[3]-expectedT);
          proximityFixtures.push({name:'real-grid-cell',cross,cellSide,eyeSide,angle,ro,rd,expectedT,hit:data.slice(0,4),originalResidual:data[8],error,final,mask,passed:data[3]>0&&error<=Math.max(5e-5,1e-4*expectedT)&&Math.abs(data[8])<1e-4&&final[0]===1&&mask[0]>.5});
        }
      }
      env[4]=-100;env[6]=-100;env[8]=100;env[10]=100;
      device.queue.writeBuffer(buffers.get('0:17'),0,new Float32Array(50));
      camera[0]=1000;env[24]=2;
    }
    // Real depth producers, original vertices and fragment/depth pipeline.
    // An orthographic diagnostic camera pins the centre ray. It changes no
    // clipping, kernel intersection or owner publication in production.
    const producerFixtures=[];
    // Odd raster extent fixes the exact central ray while avoiding 1px
    // subpixel vertex quantization at nearly tangent kernel caps.
    const producerSize=129;
    const producerTarget=device.createTexture({size:[producerSize,producerSize],format:'rgba32float',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});owned.push(producerTarget);
    const depthTarget=device.createTexture({size:[producerSize,producerSize],format:'depth32float',usage:GPUTextureUsage.RENDER_ATTACHMENT});owned.push(depthTarget);
    const producerParams=new Float32Array([15,0,90,1,-100,0,-100,0,100,200,100,0,0,0,0,0]);
    const producerCamera=new Float32Array(36), particle=new Float32Array(64), kernel=new Float32Array(64);
    const makeBuffer=(data,usage)=>{const b=device.createBuffer({size:Math.max(256,data.byteLength),usage:usage|GPUBufferUsage.COPY_DST});device.queue.writeBuffer(b,0,data);owned.push(b);return b;};
    const pc=makeBuffer(producerCamera,GPUBufferUsage.UNIFORM), pp=makeBuffer(producerParams,GPUBufferUsage.UNIFORM), pb=makeBuffer(particle,GPUBufferUsage.STORAGE), pg=makeBuffer(kernel,GPUBufferUsage.STORAGE), pi=makeBuffer(new Uint32Array(64),GPUBufferUsage.STORAGE);
    const producerLayout=device.createBindGroupLayout({entries:[0,1,2,3,4,5,6].map(binding=>({binding,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:binding<2||binding===5?'uniform':'read-only-storage'}}))});
    const producerGroup=device.createBindGroup({layout:producerLayout,entries:[pc,pp,pb,pg,pi,buffers.get('0:4'),buffers.get('0:17')].map((buffer,binding)=>({binding,resource:{buffer}}))});
    const geometries=[
      {name:'wall',eye:[-150,95,0],center:[-95,95,0],ray:[1,0,0],owner:1,depth:50},
      {name:'corner',eye:[-150,95,-95],center:[-95,95,-95],ray:[1,0,0],owner:1,depth:50},
      {name:'floor',eye:[0,-50,0],center:[0,5,0],ray:[0,1,0],owner:1,depth:50},
      {name:'open-top',eye:[50,250,50],center:[50,195,50],ray:[0,-1,0],owner:0,depth:50},
      {name:'free',eye:[0,150,100],center:[0,150,0],ray:[0,0,-1],owner:0,depth:85},
      {name:'free-near-wall',eye:[-150,95,0],center:[-84,95,0],ray:[1,0,0],owner:0,depth:51},
      {name:'uniform-dense-wall-cap',eye:[-150,102,0],center:[-92,88,0],ray:[1,0,0],owner:2,depth:58-Math.sqrt(29),neighbours:100},
      {name:'uniform-free-wall-cap',eye:[-150,102,0],center:[-92,88,0],ray:[1,0,0],owner:0,depth:58-Math.sqrt(29),neighbours:16},
      {name:'selected-volume-wall-cap',eye:[-150,102,0],center:[-95,85,0],ray:[1,0,0],owner:2,depth:55-Math.sqrt(17.25**2-17**2),code:0xc0000000},
      {name:'selected-free-same-cap',eye:[-150,102,0],center:[-95,85,0],ray:[1,0,0],owner:0,depth:55-Math.sqrt(17.25**2-17**2),code:0x80000000,radius:17.25},
      {name:'dense-jet-away-from-wall',eye:[-150,102,0],center:[-70,88,0],ray:[1,0,0],owner:0,depth:80-Math.sqrt(29),neighbours:100},
      {name:'ordinary-lod4-free-cap',eye:[-150,102,0],center:[-70,85,0],ray:[1,0,0],owner:0,depth:80-Math.sqrt(17.25**2-17**2),stride:4},
      {name:'dense-jet-above-wave-cap',eye:[-150,164.5,0],center:[-95,150,0],ray:[1,0,0],owner:0,depth:55-Math.sqrt(14.75),neighbours:32},
      {name:'wall-support-local-wave-cap',eye:[-150,119.5,0],center:[-95,105,0],ray:[1,0,0],owner:2,depth:55-Math.sqrt(14.75),neighbours:32,waveHeight:10},
      {name:'free-above-local-wave-cap',eye:[-150,109.5,0],center:[-95,95,0],ray:[1,0,0],owner:0,depth:55-Math.sqrt(14.75),neighbours:32,waveHeight:-10},
      {name:'wall-neighbour20-free-cap',eye:[-150,94.5,0],center:[-95,80,0],ray:[1,0,0],owner:0,depth:55-Math.sqrt(14.75),neighbours:20,visible:false},
      {name:'wall-neighbour21-support-cap',eye:[-150,94.5,0],center:[-95,80,0],ray:[1,0,0],owner:2,depth:55-Math.sqrt(14.75),neighbours:21},
    ];
    for(const [kind,source] of [['sphere',sphereProgram],['ellipsoid',ellipsoidProgram]]) {
      const pm=device.createShaderModule({code:source});
      const pipeline=await device.createRenderPipelineAsync({layout:device.createPipelineLayout({bindGroupLayouts:[producerLayout]}),vertex:{module:pm,entryPoint:'vs'},fragment:{module:pm,entryPoint:'fs',targets:[{format:'rgba32float'}]},primitive:{topology:'triangle-list'},depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'less'}});
      const flex=Number(ellipsoidProgram.match(/const FLEX_H : f32 = ([\d.]+)/)[1]);
      for(const fixture of geometries){
        const rd=setRay(fixture.eye,fixture.ray), right=[...camera.slice(20,23)], up=[...camera.slice(24,27)];
        producerCamera.fill(0);producerCamera[15]=1;producerCamera[14]=.5;
        for(let axis=0;axis<3;axis++){producerCamera[axis*4]=right[axis]/30;producerCamera[axis*4+1]=up[axis]/30;}
        producerCamera[12]=-right.reduce((s,v,i)=>s+v*fixture.eye[i],0)/30;producerCamera[13]=-up.reduce((s,v,i)=>s+v*fixture.eye[i],0)/30;
        producerCamera.set(fixture.eye,16);producerCamera.set(right,20);producerCamera.set(up,24);producerCamera.set(rd,28);
        producerParams[0]=fixture.radius||15;producerParams[3]=fixture.code?-1:(fixture.stride||1);
        env[25]=100;env[26]=0;device.queue.writeBuffer(buffers.get('0:4'),0,env);
        const wave=new Float32Array(8);for(const offset of [0,2,4,6])wave[offset]=fixture.waveHeight||0;
        device.queue.writeBuffer(buffers.get('0:17'),0,wave);
        particle.set([...fixture.center,1]);kernel.fill(0);kernel[0]=kernel[3]=kernel[5]=1/flex;kernel[7]=fixture.neighbours||100;
        device.queue.writeBuffer(pi,0,new Uint32Array([fixture.code||0]));device.queue.writeBuffer(pp,0,producerParams);
        device.queue.writeBuffer(pc,0,producerCamera);device.queue.writeBuffer(pb,0,particle);device.queue.writeBuffer(pg,0,kernel);
        const e=device.createCommandEncoder(),p=e.beginRenderPass({colorAttachments:[{view:producerTarget.createView(),loadOp:'clear',storeOp:'store'}],depthStencilAttachment:{view:depthTarget.createView(),depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'}});
        p.setPipeline(pipeline);p.setBindGroup(0,producerGroup);p.draw(6,1);p.end();e.copyTextureToBuffer({texture:producerTarget,origin:[64,64]},{buffer:readback,bytesPerRow:256},[1,1]);const value=await read(e);
        producerFixtures.push({kind,...fixture,actual:value,passed:Math.abs(value[0]-fixture.depth)<.01&&value[2]===fixture.owner});
        if(fixture.name.includes('cap')||fixture.name==='dense-jet-away-from-wall'){
          field(2,value[0],value[1],value[2]);field(3,value[0],value[1],value[2]);field(7,30);field(18,value[0]+20);
          await check(`${kind}-${fixture.name}-actual-producer`,fixture.visible??fixture.owner===0,{eye:fixture.eye,actual:value,expectedOwner:fixture.owner});
        }
      }
    }
    // Both production reconstruction passes must retain a discrete owner and
    // leave the free centre unchanged when every neighbour is a solid clip.
    const filterFixtures=[], crestFixtures=[], filterSize=9;
    const filterInput=device.createTexture({size:[filterSize,filterSize],format:'rgba16float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});owned.push(filterInput);
    const filterOutput=device.createTexture({size:[filterSize,filterSize],format:'rgba32float',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});owned.push(filterOutput);
    const filterData=new Float32Array([1/filterSize,1/filterSize,20,15,100,1,8,0]);
    const fd=makeBuffer(filterData,GPUBufferUsage.UNIFORM);
    const crestCompute=await device.createComputePipelineAsync({layout,compute:{module,entryPoint:'crestProbe'}});
    const crestGroup=device.createBindGroup({layout:layouts[0],entries:entries[0].map(entry=>entry.binding===2?{binding:2,resource:filterInput.createView()}:entry)});
    for(const owner of [0,2]){
      const data=new Uint16Array(filterSize*filterSize*4);for(let i=0;i<filterSize*filterSize;i++)data.set([half(58),0,owner?half(owner):0,half(1)],i*4);data.set([half(50),0,0,half(1)],(4*filterSize+4)*4);
      device.queue.writeTexture({texture:filterInput},data,{bytesPerRow:filterSize*8},[filterSize,filterSize]);
      const e=device.createCommandEncoder(),p=e.beginComputePass();p.setPipeline(crestCompute);p.setBindGroup(0,crestGroup);p.setBindGroup(1,bindGroups[1]);p.setBindGroup(2,bindGroups[2]);p.dispatchWorkgroups(1);p.end();e.copyBufferToBuffer(buffers.get('2:0'),0,readback,0,16);const actual=await read(e);
      crestFixtures.push({centerOwner:0,neighbourOwner:owner,actual,expected:owner?0:1,passed:Math.abs(actual[0]-(owner?0:1))<1e-5});
    }
    setRay([0,150,100],[0,0,-1]);env[26]=0;device.queue.writeBuffer(buffers.get('0:17'),0,new Float32Array(8));
    field(3,50,0,0);field(2,90,0,2);field(7,20);field(18,110);
    const foamMismatch=await pixel(13), foamOwnerFixture={rawOwner:0,filteredOwner:2,actual:foamMismatch,expected:0,passed:Math.abs(foamMismatch[0])<1e-5};
    for(const [kind,source] of [['narrow-range',blurDProgram(4)],['curvature',curvatureFlowProgram]]){
      const m=device.createShaderModule({code:source});const pipeline=await device.createRenderPipelineAsync({layout:'auto',vertex:{module:m,entryPoint:'vs'},fragment:{module:m,entryPoint:'fs',targets:[{format:'rgba32float'}]},primitive:{topology:'triangle-strip'}});
      const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:1,resource:filterInput.createView()},{binding:2,resource:{buffer:fd}}]});
      for(const owner of [0,1]){
        const data=new Uint16Array(filterSize*filterSize*4);for(let i=0;i<filterSize*filterSize;i++)data.set([half(58),0,owner?0:half(1),half(1)],i*4);data.set([half(50),0,owner?half(1):0,half(1)],(4*filterSize+4)*4);
        device.queue.writeTexture({texture:filterInput},data,{bytesPerRow:filterSize*8},[filterSize,filterSize]);
        const e=device.createCommandEncoder(),p=e.beginRenderPass({colorAttachments:[{view:filterOutput.createView(),loadOp:'clear',storeOp:'store'}]});p.setPipeline(pipeline);p.setBindGroup(0,group);p.draw(4);p.end();e.copyTextureToBuffer({texture:filterOutput,origin:[4,4]},{buffer:readback,bytesPerRow:256},[1,1]);const value=await read(e);
        filterFixtures.push({kind,owner,neighbourOwner:1-owner,actual:value,passed:Math.abs(value[0]-50)<1e-5&&value[2]===owner});
      }
    }
    await device.queue.onSubmittedWorkDone();owned.forEach(o=>o.destroy());target.destroy();readback.destroy();device.destroy();
    return {source:shade3Program,producerSource:sphereProgram+ellipsoidProgram+blurDProgram(4)+curvatureFlowProgram,adapter:{vendor:adapter.info.vendor,description:adapter.info.description,isFallbackAdapter:adapter.info.isFallbackAdapter},errors,fixtures,boundaryFixtures,hf,horizontalHf,proximityFixtures,producerFixtures,filterFixtures,crestFixtures,foamOwnerFixture,materialFixtures,materialOracle,passed:fixtures.every(f=>f.passed)&&boundaryFixtures.every(f=>f.passed)&&hf.passed&&horizontalHf.passed&&proximityFixtures.every(f=>f.passed)&&producerFixtures.every(f=>f.passed)&&filterFixtures.every(f=>f.passed)&&crestFixtures.every(f=>f.passed)&&foamOwnerFixture.passed&&materialFixtures.every(f=>f.passed)&&materialOracle.passed&&errors.length===0};
  },process.argv[4]==='proximity');
  report.shaderSha256=createHash('sha256').update(report.source).digest('hex');delete report.source;
  report.producerSha256=createHash('sha256').update(report.producerSource).digest('hex');delete report.producerSource;
  await writeFile(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));process.exitCode=report.passed?0:1;
} finally {await browser.close();}
