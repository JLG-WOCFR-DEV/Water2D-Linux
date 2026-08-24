import { Sim3D, TUNE3 } from './sim3d.js';
import { Render3D } from './render3d.js';

const FRAME_DT = 1 / 60;

export async function boot3D(dbg){
  const canvas = document.getElementById('c');
  const qs = new URLSearchParams(location.search);
  const selftest = qs.get('selftest');
  let substeps = qs.has('fast') ? 1 : 2;
  let sim = null, ren = null;

  try {
    if (!navigator.gpu) throw new Error('navigator.gpu absent');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("pas d'adaptateur GPU");
    const device = await adapter.requestDevice();
    ren = await Render3D.create(canvas, device);
    if (selftest !== null) ren.setHeadless();
    dbg('R3D_OK');
  } catch (e){
    dbg('INIT3D_FAIL: ' + e.message);
    document.getElementById('hud').textContent = 'WebGPU requis pour le mode 3D';
    return;
  }

  sim = new Sim3D(ren.device);
  ren.attachParticles(sim.outBuf);
  ren.indirectBuf = sim.indirectBuf;
  ren.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 1.5));
  sim.spawn();

  // panneau : masquer les sections sans effet en 3D
  for (const title of ['Bac', 'Trou', 'Robinet', 'Rendu eau', 'Champ / sprites', 'Vues & objets']){
    for (const det of document.querySelectorAll('#pbody details')){
      const s = det.querySelector('summary');
      if (s && s.textContent.trim().startsWith(title)) det.style.display = 'none';
    }
  }
  document.getElementById('hud').textContent =
    'Mode 3D — Glisser : orbite • Molette : zoom • Espace : reset eau';
  const pc = document.getElementById('o_pcount');
  if (pc){ pc.max = 60000; pc.step = 1000; }
  document.getElementById('v_water').closest('label').style.display = 'none';

  // bindings panneau communs
  const bindOpt = (id, vid, fn, fmt) => {
    const el = document.getElementById(id), lab = document.getElementById(vid);
    if (!el) return;
    const upd = () => { const v = parseFloat(el.value); fn(v); if (lab) lab.textContent = fmt ? fmt(v) : v; };
    el.addEventListener('input', upd);
    upd();
  };
  bindOpt('o_pcount', 'v_pcount', v => { sim.maxN = v; sim.spawn(); });
  bindOpt('o_sub', 'v_sub', v => { substeps = v | 0; });
  bindOpt('o_grav', 'v_grav', v => { TUNE3.grav = v; });
  bindOpt('o_vort', 'v_vort', v => { TUNE3.vortEps = v; });
  bindOpt('o_coh', 'v_coh', v => { TUNE3.cohK = v; });
  bindOpt('o_ptR', 'v_ptR', v => { ren.ptR = v * 0.6; });

  let paused = false;
  const pauseBtn = document.getElementById('o_pause');
  pauseBtn?.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Reprendre' : 'Pause';
  });

  // caméra orbitale
  let dragging = false, lastX = 0, lastY = 0;
  canvas.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
  addEventListener('pointerup', () => { dragging = false; });
  addEventListener('pointermove', e => {
    if (!dragging) return;
    ren.yaw -= (e.clientX - lastX) * 0.008;
    ren.pitch = Math.max(-1.4, Math.min(-0.05, ren.pitch - (e.clientY - lastY) * 0.006));
    lastX = e.clientX; lastY = e.clientY;
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    ren.dist = Math.min(2600, Math.max(260, ren.dist * Math.exp(e.deltaY * 0.0012)));
  }, { passive: false });
  addEventListener('keydown', e => {
    if (e.code === 'Space'){ e.preventDefault(); sim.spawn(); }
  });

  function frameOnce(){
    const sdt = FRAME_DT / substeps;
    for (let ss = 0; ss < substeps; ss++) sim.step(sdt);
    ren.frame(sim.aliveN || sim.N, performance.now() / 1000);
  }

  if (selftest !== null){
    const nFrames = parseInt(selftest, 10) || 60;
    for (let f = 0; f < nFrames; f++) frameOnce();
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
  const fpsEl = document.getElementById('pfps');
  function loop(now){
    const dtms = now - lastT;
    lastT = now;
    if (!paused){
      acc += Math.min(dtms / 1000, 3 * FRAME_DT);
      while (acc >= FRAME_DT){ frameOnce(); acc -= FRAME_DT; }
    }
    fpsAcc += dtms; fpsN++;
    if (fpsEl && fpsAcc >= 500){
      fpsEl.textContent = Math.round(1000 * fpsN / Math.max(fpsAcc, 1)) + ' fps • ' + (sim.aliveN || sim.N) + ' part.';
      fpsAcc = 0; fpsN = 0;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(t => { lastT = t; loop(t); });
}
