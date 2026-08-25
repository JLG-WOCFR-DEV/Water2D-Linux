import { Sim, TUNE } from './sim';
import { SimGPU } from './simGpu';
import { Renderer } from './renderer';
import { boot3D } from './main3d';
import { attachPersist } from './persist';

let __log = '';
const dbg = (t: string) => {
  __log += t + '\n';
  const el = (document.getElementById('debug') as HTMLElement);
  if (el) el.textContent = __log.slice(-4000);
};
  window.__getLog = () => __log;
window.onerror = (m, s, l, c) => { dbg('ERR ' + m + ' @' + (l||'?') + ':' + (c||'?')); return false; };
window.onunhandledrejection = (e) => { dbg('REJ ' + (e.reason && e.reason.message || e.reason)); };

const FRAME_DT = 1 / 60;
const DPR_CAP = 1.5;
let isoV = 1.05;
let substeps = 2;
let resScale = 1.0;

async function boot(){
  if (new URLSearchParams(location.search).get('mode') === '3d'){
    return boot3D(dbg);
  }
  let _sim: Sim | SimGPU | null = null;
  let _ren: Renderer | null = null;
  let W = innerWidth, H = innerHeight;
  let dpr = Math.min(devicePixelRatio || 1, DPR_CAP);
  const canvas = (document.getElementById('c') as HTMLCanvasElement);
  const qs = new URLSearchParams(location.search);
  const selftest = qs.get('selftest');
  if (selftest !== null) dbg('BOOT');
  if (qs.has('novort')) TUNE.vortEps = 0;
  if (qs.has('nocoh')) TUNE.cohK = 0;
  if (qs.has('vort')) TUNE.vortEps = parseFloat(qs.get('vort') ?? '') || 0;

  let dprCap = DPR_CAP;
  const fx = new Float32Array([1.0, 1.1, 16.0, 140.0, 0.85, 0.0, 0.0, 1.0, 0.0, 0, 0, 0]);
  let waterFrac = 1.0;
  let viewMode = 0;

  let lostReason: string | null = null;
  let softAdapter = false;
  const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  try {
    if (!navigator.gpu) throw new Error('navigator.gpu absent — navigateur sans WebGPU');
    _ren = await Renderer.create(canvas, { headless: selftest !== null });
    _ren.device.lost?.then(info => dbg('DEV_LOST@' + performance.now().toFixed(0) + 'ms ' + info.reason));
    const pi = _ren.device.adapterInfo || {};
    const infoStr = [pi.vendor, pi.architecture, pi.device, pi.description].join(' ');
    // adaptateur non identifié = traité comme logiciel (sécurité machine)
    const soft = !infoStr.trim() || /swiftshader|llvmpipe|softwar|lavapipe|cpu/i.test(infoStr);
    if (soft){
      dbg('SOFT_ADAPTER — sim CPU forcée');
      (document.getElementById('hud') as HTMLElement).textContent = 'GPU non identifié ou logiciel — simulation sur CPU. ?force pour la sim GPU.';
      softAdapter = true;
    }
    _ren.onLost = r => { lostReason = String(r); };
    const fq = (k: string) => parseFloat(qs.get(k) ?? '') || 0;
    if (qs.has('zoom')) _ren.viewZoom = fq('zoom');
    if (qs.has('zx')) _ren.viewCx = fq('zx');
    if (qs.has('zy')) _ren.viewCy = fq('zy');
    if (selftest !== null) dbg('RENDERER_OK');
  } catch (e){
    dbg('INIT_FAIL: ' + errMsg(e));
    (document.getElementById('hud') as HTMLElement).textContent = 'WebGPU indisponible : ' + errMsg(e);
    return;
  }

  try {
    if (qs.has('cpu') || (!qs.has('force') && softAdapter)){
      _sim = new Sim(W, H);
    } else {
      const g = await SimGPU.create(W, H, _ren!.device);
      _sim = g;
      _ren.attachSimBuffers({ particles: g.outBuf, bodies: g.bodyBuf, indirect: g.indirectBuf });
    }
  } catch (e){
    dbg('SIM_FAIL: ' + errMsg(e));
    (document.getElementById('hud') as HTMLElement).textContent = 'Erreur sim : ' + errMsg(e) + ' (?cpu pour forcer le CPU)';
    return;
  }
  // après initialisation : références non-null pour tout le runtime
  const sim = _sim!;
  const ren = _ren;

  window.__simRef = () => sim;
  window.__simIsGpu = !!sim.gpu;
  if (qs.has('duck')) sim.dropBody(1, W * 0.5, 80);
  if (qs.has('ball')) sim.dropBody(0, W * 0.6, 80);
  if (qs.has('tap')){
    sim.tap.on = true;
    const cb = (document.getElementById('o_tapOn') as HTMLInputElement);
    if (cb) cb.checked = true;
    const sec = document.getElementById('sec_tap') as HTMLDetailsElement | null;
    if (sec) sec.open = true;
  }
  ren.resize(W, H, dpr);
  if (new URLSearchParams(location.search).has('rock')){
    sim.obst[0] = W * 0.32; sim.obst[1] = H * 0.30;
    sim.obst[2] = Math.min(W, H) * 0.10; sim.obst[3] = 0;
    sim.obstN = 1;
    if (sim.obstN < 16){
      sim.obst[4] = W * 0.68; sim.obst[5] = H * 0.86;
      sim.obst[6] = Math.min(W, H) * 0.13; sim.obst[7] = 0;
      sim.obstN = 2;
    }
  }

  let autoQ = false;
  (document.getElementById('o_auto') as HTMLInputElement)?.addEventListener('change', e => { autoQ = (e.target as HTMLInputElement).checked; });

  const applyRes = () => ren.resize(W, H, Math.min(devicePixelRatio || 1, dprCap) * resScale);
  addEventListener('resize', () => {
    const ow = W, oh = H;
    W = innerWidth; H = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, dprCap);
    sim.resize(W / ow, H / oh);
    applyRes();
  });

  const panel = (document.getElementById('panel') as HTMLElement);
  (document.getElementById('ptitle') as HTMLElement).addEventListener('click', () => panel.classList.toggle('closed'));
  const bindOpt = (id: string, vid: string, fn: (v: number) => void, fmt?: (v: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    const lab = document.getElementById(vid);
    const upd = () => { const v = parseFloat(el.value); fn(v); if (lab) lab.textContent = fmt ? fmt(v) : String(v); };
    el.addEventListener('input', upd);
    upd();
  };
  bindOpt('o_vort', 'v_vort', v => { TUNE.vortEps = v; }, v => v.toFixed(1));
  bindOpt('o_coh', 'v_coh', v => { TUNE.cohK = v; });
  bindOpt('o_caustics', 'v_caustics', v => { fx[0] = v; }, v => v.toFixed(1));
  bindOpt('o_bloom', 'v_bloom', v => { fx[1] = v; }, v => v.toFixed(1));
  bindOpt('o_refr', 'v_refr', v => { fx[2] = v; });
  bindOpt('o_foamT', 'v_foamT', v => { fx[3] = v; });
  bindOpt('o_foamG', 'v_foamG', v => { fx[4] = v; }, v => v.toFixed(2));
  bindOpt('o_water', 'v_water', v => {
    waterFrac = v / 100;
    sim.spawn(waterFrac);
  }, v => v + '%');
  const VIEWS: Record<string, number[]> = { liq: [0, 0], spd: [1, 0], press: [2, 1], vort: [3, 1], nbr: [4, 0], part: [1, 0] };
  (document.getElementById('o_view') as HTMLSelectElement).addEventListener('change', e => {
    const cfg = VIEWS[(e.target as HTMLInputElement).value] || VIEWS.liq;
    viewMode = cfg[0];
    fx[5] = cfg[0] > 0 ? 1 : 0;
    fx[6] = cfg[1];
    ren.blurIterations = (e.target as HTMLInputElement).value === 'part' ? 0 : 2;
    ren.stretch = (e.target as HTMLInputElement).value === 'liq';
  });
  bindOpt('o_tankW', 'v_tankW', v => { sim.tankCfg.w = v / 100; sim.applyTank(); }, v => v + '%');
  bindOpt('o_tankH', 'v_tankH', v => { sim.tankCfg.h = v / 100; sim.applyTank(); }, v => v + '%');
  bindOpt('o_tankX', 'v_tankX', v => { sim.tankCfg.cx = v / 100; sim.applyTank(); }, v => v + '%');
  const secTap = document.getElementById('sec_tap') as HTMLDetailsElement;
  const secHole = document.getElementById('sec_hole') as HTMLDetailsElement;
  bindOpt('o_holeW', 'v_holeW', v => {
    sim.hole.w = v;
    if (v > 0) secHole.open = true;
  }, v => v ? v + ' px' : 'aucun');
  bindOpt('o_holeX', 'v_holeX', v => { sim.hole.x = v / 100; });
  (document.getElementById('o_tapOn') as HTMLInputElement).addEventListener('change', e => {
    sim.tap.on = (e.target as HTMLInputElement).checked;
    if ((e.target as HTMLInputElement).checked) secTap.open = true;
  });
  bindOpt('o_tapR', 'v_tapR', v => { sim.tap.rate = v; }, v => v + ' p/s');
  bindOpt('o_tapX', 'v_tapX', v => { sim.tap.x = v / 100; });
  bindOpt('o_iso', 'v_iso', v => { isoV = v; }, v => v.toFixed(2));
  bindOpt('o_ptR', 'v_ptR', v => { ren.ptR = v; });
  bindOpt('o_smth', 'v_smooth', v => { ren.blurRange = v; }, v => v.toFixed(1));
  bindOpt('o_grav', 'v_grav', v => { TUNE.grav = v; });
  bindOpt('o_mR', 'v_mR', v => { sim.mR = v; });
  bindOpt('o_scatt', 'v_scatt', v => { fx[7] = v; }, v => v.toFixed(2));
  bindOpt('o_foamD', 'v_foamD', v => { fx[8] = v; }, v => v.toFixed(2));
  (document.getElementById('o_qual') as HTMLSelectElement).addEventListener('change', e => {
    dprCap = parseFloat((e.target as HTMLInputElement).value) || 1;
    dpr = Math.min(devicePixelRatio || 1, dprCap);
    applyRes();
  });
  bindOpt('o_pcount', 'v_pcount', v => { sim.maxN = v; sim.spawn(waterFrac); });
  bindOpt('o_sub', 'v_sub', v => { substeps = v | 0; });
  bindOpt('o_blur', 'v_blur', v => { ren.blurIterations = v | 0; });
  bindOpt('o_res', 'v_res', v => { resScale = v / 100; applyRes(); }, v => v + '%');
  const setOpt = (id: string, v: string | number) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.value = String(v);
    el.dispatchEvent(new Event('input'));
  };
  const PRESETS: Record<string, Record<string, string | number>> = {
    low:   { o_pcount: 1200, o_sub: 1, o_blur: 1, o_res: 60,  o_qual: '0.6', o_vort: 2,   o_caustics: 0.5, o_bloom: 0.6 },
    med:   { o_pcount: 3200, o_sub: 2, o_blur: 2, o_res: 100, o_qual: '1',   o_vort: 4,   o_caustics: 1,   o_bloom: 1.1 },
    high:  { o_pcount: 4000, o_sub: 2, o_blur: 3, o_res: 100, o_qual: '1.5', o_vort: 4,   o_caustics: 1.5, o_bloom: 1.3 },
    ultra: { o_pcount: 4000, o_sub: 4, o_blur: 4, o_res: 150, o_qual: '1.5', o_vort: 6,   o_caustics: 2,   o_bloom: 1.5 }
  };
  (document.getElementById('o_preset') as HTMLSelectElement).addEventListener('change', e => {
    const p = PRESETS[(e.target as HTMLInputElement).value];
    if (!p) return;
    for (const k in p) setOpt(k, p[k]);
  });
  (document.getElementById('o_duck') as HTMLButtonElement).addEventListener('click', () => sim.dropBody(1));
  (document.getElementById('o_ball') as HTMLButtonElement).addEventListener('click', () => sim.dropBody(0));
  let paused = false;
  const pauseBtn = (document.getElementById('o_pause') as HTMLButtonElement);
  pauseBtn.addEventListener('click', () => { paused = !paused; pauseBtn.textContent = paused ? 'Reprendre' : 'Pause'; });
  const fpsEl = (document.getElementById('pfps') as HTMLElement);

  let lastMX: number | null = null, lastMY: number | null = null;
  let placeMode = false;
  const toSimX = (sx: number) => ren!.viewCx + (sx - ren!.viewCx) / ren!.viewZoom;
  const toSimY = (sy: number) => ren!.viewCy + (sy - ren!.viewCy) / ren!.viewZoom;
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const z0 = ren.viewZoom;
    const z1 = Math.min(4, Math.max(0.5, z0 * Math.exp(-e.deltaY * 0.0015)));
    if (z1 === z0) return;
    const wx = toSimX(e.clientX), wy = toSimY(e.clientY);
    ren.viewZoom = z1;
    if (Math.abs(z1 - 1) < 1e-3){ ren.viewCx = 0; ren.viewCy = 0; return; }
    ren.viewCx = (wx * z1 - e.clientX) / (z1 - 1);
    ren.viewCy = (wy * z1 - e.clientY) / (z1 - 1);
  }, { passive: false });
  canvas.addEventListener('pointermove', ev => {
    const nx = toSimX(ev.clientX), ny = toSimY(ev.clientY);
    if (grabBody){ grabBody.tx = nx - grabDX; grabBody.ty = ny - grabDY; }
    if (lastMX !== null && lastMY !== null){ sim.mouse.vx = (nx - lastMX) / FRAME_DT; sim.mouse.vy = (ny - lastMY) / FRAME_DT; }
    sim.mouse.x = nx; sim.mouse.y = ny; sim.mouse.active = true;
    lastMX = nx; lastMY = ny;
    if (placeMode && lastDown){
      const k = Math.max(0, sim.obstN - 1);
      if (sim.obstN > 0 && ev.buttons & 1){
        sim.obst[k*4] = nx; sim.obst[k*4+1] = ny;
      }
    }
  });
  let lastDown = false;
  let grabBody: import('./sim').Body2D | null = null, grabDX = 0, grabDY = 0;
  canvas.addEventListener('pointerdown', ev => {
    lastDown = true;
    const sx = toSimX(ev.clientX), sy = toSimY(ev.clientY);
    if (!placeMode){
      for (const b of sim.bodies){
        const dx = sx - b.x, dy = sy - b.y;
        if (dx*dx + dy*dy < (b.r*1.8)*(b.r*1.8)){
          grabBody = b; grabDX = dx; grabDY = dy;
          b.tx = sx - grabDX; b.ty = sy - grabDY;
          return;
        }
      }
    }
    if (placeMode && sim.obstN < 16){
      const r = ev.clientY < H * 0.5 ? 34 : 48;
      sim.obst[sim.obstN*4] = sx;
      sim.obst[sim.obstN*4+1] = sy;
      sim.obst[sim.obstN*4+2] = r + (Math.random()*14|0);
      sim.obst[sim.obstN*4+3] = 0;
      sim.obstN++;
    }
  });
  addEventListener('pointerup', () => {
    lastDown = false;
    if (grabBody){ grabBody.tx = null; grabBody.ty = null; grabBody = null; }
  });
  canvas.addEventListener('pointerleave', () => { sim.mouse.active = false; lastMX = null; });
  addEventListener('keydown', e => {
    if (e.code === 'Space'){ e.preventDefault(); sim.spawn(waterFrac); }
    if (e.code === 'KeyO'){
      placeMode = !placeMode;
      (document.getElementById('hud') as HTMLElement).textContent = placeMode
        ? 'Mode rochers : cliquez pour poser • O pour quitter • C pour tout effacer'
        : "Glissez pour agiter l'eau \u00A0•\u00A0 O : rochers \u00A0•\u00A0 Espace : réinitialiser";
    }
    if (e.code === 'KeyC'){ sim.obstN = 0; }
    if (e.code === 'KeyZ'){ ren.viewZoom = 1; ren.viewCx = 0; ren.viewCy = 0; }
    if (e.code === 'KeyD'){ sim.dropBody(1, sim.mouse.x, Math.max(40, sim.tank.top - 30)); }
    if (e.code === 'KeyB'){ sim.dropBody(0, sim.mouse.x, Math.max(40, sim.tank.top - 30)); }
  });

  const pack: Float32Array<ArrayBuffer> = new Float32Array(4000 * 4);
  let time = 0;

  function frameOnce(maxPass = 99){
    const sdt = FRAME_DT / substeps;
    fx[9] = sim.tap.on ? 1 : 0;
    fx[10] = sim.W * sim.tap.x;
    if (sim.mouse.active && !placeMode){ sim.mouse.vx *= 0.82; sim.mouse.vy *= 0.82; }
    for (let ss = 0; ss < substeps; ss++){ sim.step(sdt); time += sdt; }
    let data = null;
    if (sim.gpu) (sim as SimGPU).setViewMode(viewMode);
    else { (sim as Sim).packInto(pack, viewMode); data = pack as Float32Array<ArrayBuffer>; }
    ren.frame(data, sim.N, time, isoV, sim.mouse, maxPass, sim.obst, sim.obstN, fx, sim.geoPack(), sim.bodyPack(), sim.bodies.length);
  }

  if (selftest !== null){
    const sp = new URLSearchParams(location.search);
    ren.debug = sp.has('scopes');
    ren.skipShadeDbg = sp.has('noshade');
    ren.onLost = r => { lostReason = String(r); dbg('DEVICE_LOST ' + r); };
    const nFrames = parseInt(selftest, 10) || 120;
    const stage = parseInt(sp.get('stage') || '99', 10);
    if (sp.has('splash')){
      for (let f = 0; f < 90; f++) frameOnce(stage);
      const pts: number[][] = [];
      for (let k = 0; k <= 14; k++) pts.push([0.30 + 0.032 * k, 0.52 - 0.012 * k]);
      for (const p of pts){
        sim.mouse.x = p[0] * sim.W; sim.mouse.y = p[1] * sim.H;
        sim.mouse.vx = 900; sim.mouse.vy = -260;
        sim.mouse.active = true;
        for (let r = 0; r < 5; r++) frameOnce(stage);
      }
      sim.mouse.active = false;
      for (let f = 0; f < 18; f++) frameOnce(stage);
    } else {
      for (let f = 0; f < nFrames; f++){
        frameOnce(stage);
        if (!sim.gpu && f % 300 === 299){
          let s = 0;
          for (let i = 0; i < sim.N; i++) s += Math.hypot((sim as Sim).vx[i], (sim as Sim).vy[i]);
          dbg('F' + (f + 1) + ' avg=' + (s / sim.N).toFixed(1));
        }
      }
    }
    await new Promise(r => setTimeout(r, 800));
    dbg('FRAMES ' + ((ren.lastErr || sim.lastErr) ? (ren.lastErr || '') + (sim.lastErr || '') : 'noErr'));
    const gpuStats = sp.has('scopes')
      ? await Promise.race([
          ren.debugReadback(m => dbg('MARK ' + m)),
          new Promise(r => setTimeout(() => r({ err: 'readback timeout' }), 9000))
        ])
      : { skipped: true };
    let pixelStats: Record<string, unknown> | null = null;
    try {
      const shot = await Promise.race([
        ren.snapshotDataUrl(0.6),
        new Promise((_, rej) => setTimeout(() => rej(new Error('snapshot timeout')), 8000))
      ]);
      window.__shot = String(shot);
      const im = new Image();
      im.src = String(shot);
      await new Promise(r => { im.onload = r; setTimeout(r, 3000); });
      const t = document.createElement('canvas');
      t.width = im.width; t.height = im.height;
      const c2 = t.getContext('2d', { willReadFrequently: true })!;
      c2.drawImage(im, 0, 0);
      const dd = c2.getImageData(0, 0, t.width, t.height).data;
      let n = 0, rs = 0, gs = 0, bs = 0, nb = 0, br = 0;
      for (let i = 0; i < dd.length; i += 16){
        const R = dd[i], G = dd[i+1], B = dd[i+2];
        rs += R; gs += G; bs += B; n++;
        if (R + G + B > 24) nb++;
        if (R + G + B > 620) br++;
      }
      pixelStats = {
        avg: [(rs/n)|0, (gs/n)|0, (bs/n)|0],
        nonBlackPct: Math.round(100 * nb / n),
        brightPct: +(100 * br / n).toFixed(2)
      };
    } catch (e){ window.__shot = 'ERR:' + errMsg(e); }
    let avgSpd = 0;
    if (sim.gpu){
      // getAvgSpeed() renvoie déjà la moyenne
      avgSpd = await Promise.race<number>([
        (sim as SimGPU).getAvgSpeed(),
        new Promise(r => setTimeout(() => r(-1), 4000))
      ]);
    } else {
      for (let i = 0; i < sim.N; i++) avgSpd += Math.hypot((sim as Sim).vx[i], (sim as Sim).vy[i]);
      if (sim.N > 0) avgSpd /= sim.N;
    }
    const result = {
      ok: true,
      simGpu: !!sim.gpu,
      webgpu: !!navigator.gpu,
      bodiesY: sim.gpu
        ? await Promise.race([(sim as SimGPU).readBodies(), new Promise(r => setTimeout(() => r('timeout'), 3000))])
        : sim.bodies.map(b => [b.x|0, b.y|0, b.type]),
      N: sim.N,
      bw: ren.bw, bh: ren.bh,
      devErr: ren.lastErr,
      lost: lostReason,
      avgSpeed: +avgSpd.toFixed(1),
      gpuStats,
      pixelStats
    };
    dbg(JSON.stringify(result));
    window.__result = result;
    window.__done = true;
    return;
  }

  let acc = 0, lastT = performance.now();
  let fpsAcc = 0, fpsN = 0;
  attachPersist('pbody', '2d');
  function loop(now: number){
    const dtms = now - lastT;
    lastT = now;
    if (!paused){
      const t0 = performance.now();
      acc += Math.min(dtms / 1000, 2 * FRAME_DT);
      let n = 0;
      while (acc >= FRAME_DT && n < 2){ frameOnce(); acc -= FRAME_DT; n++; }
      if (acc > FRAME_DT) acc = 0;
      const busy = performance.now() - t0;
      if (busy > 4000 && !paused){
        paused = true;
        const pb = (document.getElementById('o_pause') as HTMLButtonElement);
        if (pb) pb.textContent = 'Reprendre';
        (document.getElementById('hud') as HTMLElement).textContent = '⚠ Frame de ' + (busy / 1000).toFixed(1) + 's — pause auto (machine saturée). Réduisez la charge.';
      }
    }
    fpsAcc += dtms; fpsN++;
    if (fpsAcc >= 500){
      const fps = Math.round(1000 * fpsN / Math.max(fpsAcc, 1));
      fpsEl.textContent = fps + ' fps';
      const devErr = sim.lastErr || ren.lastErr || (lostReason ? 'lost: ' + lostReason : null);
      if (devErr) (document.getElementById('hud') as HTMLElement).textContent = '⚠ GPU : ' + devErr;
      if (autoQ && !paused){
        if (fps < 48 && resScale > 0.4){
          resScale = Math.max(0.4, resScale * 0.88);
          applyRes();
        } else if (fps > 74 && resScale < 1){
          resScale = Math.min(1, resScale * 1.06);
          applyRes();
        }
      }
      fpsAcc = 0; fpsN = 0;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(t => { lastT = t; loop(t); });
}

boot();
