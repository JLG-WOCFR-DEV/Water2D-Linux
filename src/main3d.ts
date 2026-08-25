import { Sim3D, TUNE3 } from './sim3d';
import { Render3D } from './render3d';
import { attachPersist } from './persist';

const FRAME_DT = 1 / 60;

export async function boot3D(dbg: (t: string) => void){
  const canvas = (document.getElementById('c') as HTMLCanvasElement);
  const qs = new URLSearchParams(location.search);
  const selftest = qs.get('selftest');
  let substeps = qs.has('fast') ? 1 : 2;
  let _sim: Sim3D | null = null;
  let _ren: Render3D | null = null;

  const isSoft = (a: GPUAdapter | null) => {
    const i: GPUAdapterInfo = (a?.info ?? {}) as GPUAdapterInfo;
    const s = [i.vendor, i.architecture, i.device, i.description].join(' ');
    // adaptateur non identifié = traité comme logiciel (sécurité machine)
    return !s.trim() || /swiftshader|llvmpipe|softwar|lavapipe|cpu/i.test(s);
  };
  let soft = false;
  try {
    if (!navigator.gpu) throw new Error('navigator.gpu absent');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("pas d'adaptateur GPU");
    soft = isSoft(adapter);
    if (soft && !qs.has('force')){
      dbg('SOFT_ADAPTER');
      (document.getElementById('hud') as HTMLElement).textContent = 'GPU non identifié ou logiciel — mode 3D désactivé (risque de blocage machine). ?force pour passer outre.';
      return;
    }
    const device = await adapter.requestDevice();
    _ren = await Render3D.create(canvas, device);
    if (selftest !== null) _ren.setHeadless();
    dbg('R3D_OK' + (soft ? ' (soft)' : ''));
  } catch (e){
    dbg('INIT3D_FAIL: ' + (e instanceof Error ? e.message : String(e)));
    (document.getElementById('hud') as HTMLElement).textContent = 'WebGPU requis pour le mode 3D';
    return;
  }

  try {
    const rr = await Sim3D.create(_ren.device);
    _sim = rr;
    _ren.attachParticles(rr.outBuf);
    _ren.attachBodies(rr.bOutBuf);
    _ren.attachRocks(rr.obstBuf);
    _ren.indirectBuf = rr.indirectBuf;
    _ren.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 1.5));
    if (soft){
      _sim.maxN = Math.min(_sim.maxN, 800);
      const pcEl = document.getElementById('o_pcount') as HTMLInputElement | null;
      if (pcEl){ pcEl.max = '800'; pcEl.value = String(Math.min(+pcEl.value || 800, 800)); }
    }
    _sim.spawn();
  } catch (e){
    const msg = e instanceof Error ? e.message : String(e);
    dbg('SIM3D_FAIL: ' + msg);
    (document.getElementById('hud') as HTMLElement).textContent = 'Erreur sim 3D : ' + msg;
    return;
  }
  // références runtime non-null
  const sim = _sim!;
  const ren = _ren!;

  if (qs.has('duck')) sim.dropBody(1);
  if (qs.has('ball')) sim.dropBody(0);
  if (qs.has('tap')) sim.tap.on = true;
  if (qs.has('rock')) sim.randomRocks(6);

  // mode rochers : O active/désactive, clic au sol pour poser, C efface
  let rockMode = false;
  const hud = (document.getElementById('hud') as HTMLElement);
  const baseHud = 'Mode 3D — Glisser : orbite • Molette : zoom • D/B : canard/balle • Clic sur un objet : saisir';
  addEventListener('keydown', e => {
    if (e.code === 'KeyO'){
      rockMode = !rockMode;
      hud.textContent = rockMode
        ? 'Rochers : cliquez au sol pour poser • C : tout effacer • O pour quitter'
        : baseHud;
    }
    if (e.code === 'KeyC'){ sim.clearRocks(); }
    if (e.code === 'KeyV'){
      sim.floorOn = sim.floorOn > 0.5 ? 0.0 : 1.0;
      hud.textContent = sim.floorOn > 0.5 ? baseHud : 'Vidange ! Le sol est ouvert — V pour refermer';
    }
  });

  // panneau : masquer les contrôles sans effet en 3D
  for (const title of ['Trou', 'Champ / sprites']){
    for (const det of document.querySelectorAll('#pbody details')){
      const s = det.querySelector('summary');
      if (s && s.textContent.trim().startsWith(title)) (det as HTMLElement).style.display = 'none';
    }
  }
  // Bac : garder le niveau d'eau, masquer la géométrie (boîte fixe en 3D)
  {
    const bac = [...document.querySelectorAll('#pbody details')]
      .find(d => d.querySelector('summary')?.textContent.trim().startsWith('Bac'));
    if (bac){
      for (const id of ['o_tankW', 'o_tankH', 'o_tankX']){
        const lbl = document.getElementById(id)?.closest('label') as HTMLLabelElement | null;
        if (lbl) lbl.style.display = 'none';
      }
    }
  }
  // section robinet : case + débit + position X
  {
    const det = [...document.querySelectorAll('#pbody details')]
      .find(d => d.querySelector('summary')?.textContent.trim().startsWith('Robinet'));
    if (det){
      const posLabel = det.querySelectorAll('.grp label')[1];
      if (posLabel){ const sp = posLabel.querySelector('span'); if (sp) sp.textContent = 'Position X '; }
    }
  }
  (document.getElementById('hud') as HTMLElement).textContent =
    'Mode 3D — Glisser : orbite • Molette : zoom • D/B : canard/balle • Clic sur un objet : saisir';
  const pc = (document.getElementById('o_pcount') as HTMLInputElement);
  if (pc){ pc.max = String(sim.spawnMax); pc.step = '100'; }

  // bindings panneau communs
  const bindOpt = (id: string, vid: string, fn: (v: number) => void, fmt?: (v: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    const lab = document.getElementById(vid);
    const upd = () => { const v = parseFloat(el.value); fn(v); if (lab) lab.textContent = fmt ? fmt(v) : String(v); };
    el.addEventListener('input', upd);
    upd();
  };
  bindOpt('o_pcount', 'v_pcount', v => { sim.maxN = v; sim.spawn(); });
  {
    const pcq = parseInt(qs.get('pcount') ?? '');
    if (pcq > 0){
      sim.maxN = Math.min(pcq, 60000);
      const pcEl = document.getElementById('o_pcount') as HTMLInputElement | null;
      if (pcEl) pcEl.value = String(sim.maxN);
      sim.spawn();
    }
  }
  bindOpt('o_sub', 'v_sub', v => { substeps = v | 0; });
  bindOpt('o_grav', 'v_grav', v => { TUNE3.grav = v; });
  bindOpt('o_vort', 'v_vort', v => { TUNE3.vortEps = v; });
  bindOpt('o_coh', 'v_coh', v => { TUNE3.cohK = v; });
  bindOpt('o_ptR', 'v_ptR', v => { ren.ptR = v * 0.6; });
  bindOpt('o_water', 'v_water', v => { sim.spawn(v / 100); }, v => v + '%');
  const tapCk = (document.getElementById('o_tapOn') as HTMLInputElement);
  if (tapCk){
    tapCk.checked = sim.tap.on;
    tapCk.addEventListener('change', e => { sim.tap.on = (e.target as HTMLInputElement).checked; });
  }
  bindOpt('o_tapR', 'v_tapR', v => { sim.tap.rate = v; }, v => v + ' p/s');
  bindOpt('o_tapX', 'v_tapX', v => { sim.tap.x = v / 100; });

  let autoQ = false;
  const baseDpr = Math.min(devicePixelRatio || 1, 1.5);
  let autoScale = 1.0;
  (document.getElementById('o_auto') as HTMLInputElement)?.addEventListener('change', e => { autoQ = (e.target as HTMLInputElement).checked; });
  const applyRes3 = () => ren.resize(innerWidth, innerHeight, baseDpr * autoScale);

  let paused = false;
  const pauseBtn = (document.getElementById('o_pause') as HTMLButtonElement);
  pauseBtn?.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Reprendre' : 'Pause';
  });
  (document.getElementById('o_duck') as HTMLButtonElement)?.addEventListener('click', () => sim.dropBody(1));
  (document.getElementById('o_ball') as HTMLButtonElement)?.addEventListener('click', () => sim.dropBody(0));
  (document.getElementById('o_rocks') as HTMLButtonElement)?.addEventListener('click', () => {
    rockMode = !rockMode;
    hud.textContent = rockMode
      ? 'Rochers : cliquez au sol pour poser • C : tout effacer • O pour quitter'
      : baseHud;
  });
  (document.getElementById('o_clearRocks') as HTMLButtonElement)?.addEventListener('click', () => sim.clearRocks());
  (document.getElementById('o_drain') as HTMLButtonElement)?.addEventListener('click', () => {
    sim.floorOn = sim.floorOn > 0.5 ? 0.0 : 1.0;
    hud.textContent = sim.floorOn > 0.5 ? baseHud : 'Vidange ! Le sol est ouvert — V pour refermer';
  });
  addEventListener('keydown', e => {
    if (e.code === 'KeyD') sim.dropBody(1);
    if (e.code === 'KeyB') sim.dropBody(0);
  });

  // caméra orbitale + souris fluide + grab corps
  let dragging = false, lastX = 0, lastY = 0, lastMX: number | null = null, lastMY: number | null = null;
  let grabbed = -1, grabDist = 0;
  const rayFromEvent = (e: PointerEvent) => {
    const cam = ren._camBasis();
    const tanF = Math.tan(50 * Math.PI / 360);
    const aspect = ren.bw / ren.bh;
    const nx = (e.clientX / innerWidth) * 2 - 1;
    const ny = 1 - (e.clientY / innerHeight) * 2;
    const rd = norm3(add3(
      cam.fwd,
      add3(scale3(cam.right, nx * tanF * aspect), scale3(cam.up, ny * tanF))
    ));
    return { eye: cam.eye, rd };
  };
  canvas.addEventListener('pointerdown', e => {
    sim.mouse.mv = [0, 0, 0];
    const { eye, rd } = rayFromEvent(e);
    // pose de rocher : intersection rayon / sol y=0
    if (rockMode && rd[1] < -0.01){
      const t = -eye[1] / rd[1];
      if (t > 0 && t < 3000){
        const hx = eye[0] + rd[0] * t, hz = eye[2] + rd[2] * t;
        sim.addRock(hx, hz, 18 + Math.random() * 26);
        return;
      }
    }
    // saisie d'un corps : plus proche intersection rayon-sphère
    let best = -1, bestT = 1e9;
    for (let i = 0; i < sim.bodies.length; i++){
      const b = sim.bodies[i];
      const oc = sub3([b.x, b.y, b.z], eye);
      const t = dot3(oc, rd);
      if (t < 0) continue;
      const d2 = dot3(oc, oc) - t * t;
      if (d2 < b.r * b.r && t < bestT){ best = i; bestT = t; }
    }
    if (best >= 0){
      grabbed = best; grabDist = bestT;
      const b = sim.bodies[best];
      b.tx = eye[0] + rd[0] * bestT;
      b.ty = eye[1] + rd[1] * bestT;
      b.tz = eye[2] + rd[2] * bestT;
      dragging = true; lastX = e.clientX; lastY = e.clientY;
      return;
    }
    dragging = true; lastX = e.clientX; lastY = e.clientY;
  });
  addEventListener('pointerup', () => {
    dragging = false;
    if (grabbed >= 0){
      const b = sim.bodies[grabbed];
      b.tx = b.ty = b.tz = null;
      grabbed = -1;
    }
    lastMX = lastMY = null;
    sim.mouse.on = false;
  });
  function norm3(a: number[]){ const l = Math.hypot(a[0],a[1],a[2]) || 1; return [a[0]/l,a[1]/l,a[2]/l]; }
  function add3(a: number[], b: number[]): number[] { return [a[0]+b[0], a[1]+b[1], a[2]+b[2]]; }
  function sub3(a: number[], b: number[]): number[] { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
  function dot3(a: number[], b: number[]): number { return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
  function scale3(a: number[], s: number): number[] { return [a[0]*s, a[1]*s, a[2]*s]; }
  addEventListener('pointermove', e => {
    // force de stir le long du ray
    const { eye, rd } = rayFromEvent(e);
    sim.mouse.on = dragging && grabbed < 0;
    sim.mouse.ro = eye as [number, number, number];
    sim.mouse.rd = rd as [number, number, number];
    if (lastMX !== null){
      const k = 6.0;
      sim.mouse.mv = add3(scale3(ren._camBasis().right, (e.clientX - (lastMX ?? 0)) * k),
                          scale3(ren._camBasis().up, -(e.clientY - (lastMY ?? 0)) * k)) as [number, number, number];
    }
    lastMX = e.clientX; lastMY = e.clientY;
    if (dragging){
      ren.yaw -= (e.clientX - lastX) * 0.008;
      ren.pitch = Math.max(-1.4, Math.min(-0.05, ren.pitch - (e.clientY - lastY) * 0.006));
      lastX = e.clientX; lastY = e.clientY;
    }
    if (grabbed >= 0){
      const b = sim.bodies[grabbed];
      b.tx = eye[0] + rd[0] * grabDist;
      b.ty = eye[1] + rd[1] * grabDist;
      b.tz = eye[2] + rd[2] * grabDist;
    }
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    ren.dist = Math.min(2600, Math.max(260, ren.dist * Math.exp(e.deltaY * 0.0012)));
  }, { passive: false });
  addEventListener('keydown', e => {
    if (e.code === 'Space'){ e.preventDefault(); sim.spawn(); }
  });

  // tampon env réutilisé : [trouX, trouY, trouZ, robinet]
  const env = new Float32Array(4);

  function frameOnce(maxPass = 99, rmax = 99){
    const sdt = FRAME_DT / substeps;
    sim._maxPass = maxPass;
    for (let ss = 0; ss < substeps; ss++) sim.step(sdt);
    sim.holeCenter3(env);
    env[3] = (sim.tap.on && sim.tap.rate > 0) ? 1 : 0;
    ren.frame(sim.aliveN || sim.N, performance.now() / 1000, env, rmax);
  }

  // bissecteur : isole la passe compute/rendu qui invalide le command buffer
  if (qs.has('bisect')){
    (async () => {
      const dev = ren.device;
      let culprit = null;
      for (let k = 1; k <= (sim._passCount || 22) && !culprit; k++){
        sim.lastErr = null; ren.lastErr = null;
        try {
          frameOnce(k, 0);
          await Promise.race([
            dev.queue.onSubmittedWorkDone(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000)),
          ]);
          await new Promise(r => setTimeout(r, 120));
        } catch (e){ dbg('compute k=' + k + ' → abandon (' + (e instanceof Error ? e.message : String(e)) + ')'); break; }
        const err = sim.lastErr || ren.lastErr;
        dbg('compute k=' + k + (err ? ' → ERREUR' : ' ok'));
        if (err) culprit = { phase: 'compute #' + k, err };
      }
      for (let k = 1; k <= (ren._renderPassCount || 6) && !culprit; k++){
        sim.lastErr = null; ren.lastErr = null;
        try {
          frameOnce(0, k);
          await Promise.race([
            dev.queue.onSubmittedWorkDone(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000)),
          ]);
          await new Promise(r => setTimeout(r, 120));
        } catch (e){ dbg('rendu k=' + k + ' → abandon (' + (e instanceof Error ? e.message : String(e)) + ')'); break; }
        const err = ren.lastErr || sim.lastErr;
        dbg('rendu k=' + k + (err ? ' → ERREUR' : ' ok'));
        if (err) culprit = { phase: 'rendu #' + k, err };
      }
      if (culprit){
        hud.textContent = '⚠ Passe fautive — ' + culprit.phase + ' : ' + culprit.err;
        dbg('CULPRIT ' + culprit.phase + ' :: ' + culprit.err);
      } else {
        hud.textContent = 'Bissecteur : aucune erreur détectée (' + ((sim._passCount || 22)) + ' passes compute + ' + (ren._renderPassCount || 6) + ' rendu)';
        dbg('BISECT clean');
      }
      window.__bisectDone = true;
    })();
    return;
  }

  if (selftest !== null){
    const nFrames = parseInt(selftest, 10) || 60;
    dbg('N0=' + sim.N);
    for (let f = 0; f < nFrames; f++){
      frameOnce();
    }
    dbg('FRAMES ' + ((ren.lastErr || sim.lastErr) ? (ren.lastErr || '') + (sim.lastErr || '') : 'noErr'));
    window.__result = {
      ok: true,
      dim: 3,
      simGpu: true,
      N: sim.aliveN,
      bw: ren.bw, bh: ren.bh,
      devErr: ren.lastErr,
      simErr: sim.lastErr
    };
    dbg(JSON.stringify(window.__result));
    window.__done = true;
    return;
  }

  let acc = 0, lastT = performance.now();
  let fpsAcc = 0, fpsN = 0;
  const fpsCap = soft ? Math.min(parseFloat(qs.get('fps') ?? '') || 15, 15) : (parseFloat(qs.get('fps') ?? '') || 0);
  const prof: NonNullable<Window['__prof']> = window.__prof = { dt: [], tSim: 0, tRen: 0, n: 0 };
  const wantProf = qs.has('prof');
  let lastRun = 0;
  attachPersist('pbody', '3d');
  const fpsEl = (document.getElementById('pfps') as HTMLElement);
  function loop(now: number){
    const dtms = now - lastT;
    lastT = now;
    prof.dt.push(dtms);
    if (prof.dt.length > 120) prof.dt.shift();
    if (!paused && (!fpsCap || now - lastRun >= 1000 / fpsCap)){
      lastRun = now;
      acc += Math.min(dtms / 1000, 2 * FRAME_DT);
      let n = 0;
      const t0 = performance.now();
      while (acc >= FRAME_DT && n < 2){ frameOnce(); acc -= FRAME_DT; n++; }
      if (acc > FRAME_DT) acc = 0;
      prof.tSim += performance.now() - t0;
      prof.n += n;
      const busy = performance.now() - t0;
      if (busy > 4000 && !paused){
        paused = true;
        const pb = (document.getElementById('o_pause') as HTMLButtonElement);
        if (pb) pb.textContent = 'Reprendre';
        hud.textContent = '⚠ Frame de ' + (busy / 1000).toFixed(1) + 's — pause auto (GPU saturé). Réduisez la charge : ?pcount=, ?fps=';
      }
    }
    fpsAcc += dtms; fpsN++;
    if (fpsAcc >= 500){
      const fps = Math.round(1000 * fpsN / Math.max(fpsAcc, 1));
      if (fpsEl) fpsEl.textContent = fps + ' fps • ' + (sim.aliveN || sim.N) + ' part.' + (sim.iters < 3 ? ' • ' + sim.iters + 'it' : '');
      if (wantProf && prof.dt.length > 10){
        const ds = [...prof.dt].sort((a, b) => a - b);
        const p50 = ds[ds.length >> 1].toFixed(1), p95 = ds[Math.min(ds.length - 1, (ds.length * 0.95) | 0)].toFixed(1), mx = ds[ds.length - 1].toFixed(1);
        const perfMem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
        const mem = perfMem ? (perfMem.usedJSHeapSize / 1048576).toFixed(0) + 'Mo' : 'n/d';
        const perFrame = prof.n ? (prof.tSim / prof.n).toFixed(1) : '?';
        fpsEl.textContent += `\n⏱ p50 ${p50}ms • p95 ${p95}ms • max ${mx}ms • sim ${perFrame}ms/frame • heap ${mem}`;
        prof.tSim = 0; prof.n = 0;
      }
      const devErr = sim.lastErr || ren.lastErr;
      if (devErr) hud.textContent = '⚠ GPU : ' + devErr;
      if (autoQ && !paused){
        let changed = false;
        if (fps < 48 && autoScale > 0.4){ autoScale = Math.max(0.4, autoScale * 0.88); changed = true; }
        else if (fps > 74 && autoScale < 1){ autoScale = Math.min(1, autoScale * 1.06); changed = true; }
        if (changed) applyRes3();
      }
      fpsAcc = 0; fpsN = 0;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(t => { lastT = t; loop(t); });
}
