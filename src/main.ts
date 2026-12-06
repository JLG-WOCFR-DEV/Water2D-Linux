import { installStirControls } from './stirControls';
import { WaterPiston, installPistonControls } from './waterPiston';
import { setPlaybackAction } from './actionIcons';
import { installFluidControls } from './fluidControls';
import { GpuSplash, splashVelocity } from './splash';
import { Sim, TUNE, S } from './sim';
import { ResourceScope } from './resourceScope';
import { SimGPU } from './simGpu';
import { MaterialBusyError } from './fluidMaterialGpu';
import type { InkDiffusionPreflight } from './inkDiffusion2d';
import { Renderer, screenToSim2D, simToScreen2D } from './renderer';
import {
  createSmoothAnchor, gizmoEl, gizmoSize2D, hideGizmo, parseSceneItemKey,
  placeFloatingInspector, placeSmoothGizmo, resetFloatingInspector,
  sceneItemKey, shiftSelection, syncSceneSelect, type Selection
} from './gizmo';
import {
  AIM_LEN, LIGHT_SLOT, LIGHT_STRIDE, aimHandlePos, coneWings, hexToRgb,
  lightAimOf, lightDirDeg, lightKindOf, resolveLightLevels, rgbToHex,
  setLightDirDeg, writeLight
} from './light2d';
import { attachPersist, attachView2Persist } from './persist';
import {
  applyBodyInspectorField,
  beginInspectorField,
  clearInspectorField,
  commitInspectorField,
  configureRatioControl,
  syncRatioControl,
  type InspectorModifyGesture,
} from './inspectorRatio';
import { captureErrorMessage, withGpuFrameLock } from './gpuFrameGrab';
import {
  attachSceneDocumentPersist,
  bindSceneFileControls,
  buildSceneDocument,
  documentToLiveCapture,
  nextObjectId,
  sceneStatusMessage,
  syncPackedIds,
  writeLocalSceneDocument,
  type LiveSceneCapture,
} from './scenePersist';
import { reconcileSelection, type SceneDocument, type SceneObject } from './sceneDocument';
import { EditHistory } from './editHistory';
import {
  duplicateObjectInScene, type EditCommand, type SceneVec,
} from './sceneCommands';
import {
  bindEditControls, copyPose, historySnapshot, modifySnapshot, objectById,
  posesEqual, selectionAfterRedo, selectionAfterUndo, syncEditChrome,
} from './sceneEdit';
import { setInspectorSelection, syncToolChrome } from './panel';
import { HUD_HAND, HUD_STIR, announceAction, interactHudForScene, publishSceneDescription, publishSceneFileStatus, sceneDescription, selectionHud, toolHudMessage } from './hudCopy';
import { sceneStatusKind } from './actionStatus';
import { CAP2D_MAX, MAX_BLUR_PASSES, MAX_LIGHTS, MAX_ROCKS } from './renderSafety';
import { FX_SLOT, GI_QUALITY } from './wgsl';
import { measurePhysicalDrift, summarizeTimings, type PhysicalState } from './benchmark';
import { MAX_CONSTRAINT_ITERATIONS } from './gpuParams';
import { FrameMetrics } from './frameMetrics';
import { VISUAL_QUALITY_2D, publishQuality } from './visualQuality';
import {
  QUALITY_PRESETS_2D,
  qualityPresetId,
  readPresetControls,
  type QualityPresetId,
} from './presets';
import { FixedStepClock, MAX_CATCH_UP_TICKS, PHYSICS_TICK_SECONDS } from './fixedStepClock';
import { applyFloatReadout, displacementCeiling, estimateWaterSurfaceYDown, floatReadout } from './floatReadout';
import { installPlaybackRate } from './playbackRate';
import { StirCommand2D, applyStirCommand2D } from './stirCommand2d';
import { applyCameraNavIntent2D, applyNumericPlaceIntent2D, pulseAimedStirIntent2D } from './aimedCommands2d';
import { isButtonLikeKeyboardTarget, isEditableKeyboardTarget, isSceneShortcutSuppressed } from './keyboardTarget';
import { resolveKeyboardAction } from './keyboardMap';
import { parseGuidedExperienceId } from './guidedExperience';
import { installGuidedCoach } from './guidedCoach';
import { inferScene2dId, parseScene2dId, replaceScene2dUrl, scene2d, type Look2D } from './scenes2d';
import { adoptScene2dId, installScene2dBar } from './scenes2dBar';
import { installWorkshopAudioBar, syncWorkshopAudio } from './workshopAudioBar';
import { installSceneLibraryBar } from './sceneLibraryBar';

const FRAME_DT = PHYSICS_TICK_SECONDS;
const DPR_CAP = 1.0;
let isoV = 1.05;
let substeps = 2;

export async function boot2D(dbg: (t: string) => void, signal?: AbortSignal, onRuntimeError?: (error: string) => void){
  document.getElementById('lab_fps')!.hidden = true;
  const resources = new ResourceScope();
  const healthStartedAt = performance.now();
  let submittedFrameCount = 0, completedFrameCount = 0;
  let resScale = 1, autoScale = 1;
  let renderDirty = false;
  const frameMetrics = new FrameMetrics();
  window.__frameMetrics = after => frameMetrics.read(after);
  let firstFrameAt: number | null = null, lastFrameAt: number | null = null;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  let _sim: Sim | SimGPU | null = null;
  let _ren: Renderer | null = null;
  let raf = 0;
  let dead = false;
  const so: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  const teardown = () => {
    if (dead) return;
    dead = true;
    window.__benchmark2D = undefined;
    window.__gpuHealth = undefined;
    window.__quality = undefined;
    window.__frameMetrics = undefined;
    window.__simRef = undefined;
    window.__inkAppearance2D = undefined;
    window.__inkDiffusion2D = undefined;
    window.__sceneDocument = undefined;
    window.__editHistory = undefined;
    window.__objectScreen = undefined;
    if (raf) cancelAnimationFrame(raf);
    if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
    _ren?.destroyPassiveInkRender();
    _sim?.destroyPassiveInk();
    resources.dispose();
    hideGizmo(gizmoEl());
    const inspEl = document.getElementById('insp');
    const lampEl = document.getElementById('lampgizmo');
    if (inspEl) inspEl.hidden = true;
    if (lampEl) lampEl.hidden = true;
  };
  signal?.addEventListener('abort', teardown);
  if (signal?.aborted){ teardown(); return; }
  let W = innerWidth, H = innerHeight;
  let dpr = Math.min(devicePixelRatio || 1, DPR_CAP);
  const canvas = (document.getElementById('c') as HTMLCanvasElement);
  const qs = new URLSearchParams(location.search);
  const selftest = qs.get('selftest');
  const requestedParticleCount = parseInt(qs.get('pcount') ?? '', 10);
  const requestedIterations = parseInt(qs.get('iterations') ?? '', 10);
  if (selftest !== null) dbg('BOOT');
  if (qs.has('novort')) TUNE.vortEps = 0;
  if (qs.has('nocoh')) TUNE.cohK = 0;
  if (qs.has('vort')) TUNE.vortEps = parseFloat(qs.get('vort') ?? '') || 0;

  let dprCap = DPR_CAP;
  const fx = new Float32Array([
    1.0, 0.6, 16.0, 140.0, 0.85,
    0.0, 0.0, 1.0, 0.0, 0,
    0, 0, 0, 0, 240,
    46, 1.0, 0, 0, 0,
    0, 6, 6, 0,
    32, 1, 0, 1,
    1, 1, 1, 0,
    0.014, 0, 0, 0
  ]);
  let waterFrac = 1.0;
  let viewMode = 0;

  let lostReason: string | null = null;
  let gpuFramePending = false;
  let materialFlushPending = false;
  let resizeDeferred = false;
  const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  try {
    if (!navigator.gpu) throw new Error('navigator.gpu absent — navigateur sans WebGPU');
    if (signal?.aborted){ teardown(); return; }
    _ren = await Renderer.create(canvas, {
      headless: selftest !== null,
      allowSoftware: qs.has('force'),
      profileGpu: qs.has('benchmark') || qs.has('prof'),
      signal,
    });
    resources.own(_ren.device);
    if (signal?.aborted){ teardown(); return; }
    _ren.device.lost?.then(info => dbg('DEV_LOST@' + performance.now().toFixed(0) + 'ms ' + info.reason));
    if (_ren.softwareAdapter){
      dbg('SOFT_ADAPTER — exécution explicitement forcée');
      (document.getElementById('hud') as HTMLElement).textContent = 'GPU logiciel/non identifié — exécution forcée par ?force.';
    }
    _ren.onLost = r => {
      lostReason = String(r);
      if (!dead && !signal?.aborted) onRuntimeError?.('device lost: ' + lostReason);
    };
    const fq = (k: string) => parseFloat(qs.get(k) ?? '') || 0;
    if (qs.has('zoom')) _ren.viewZoom = fq('zoom');
    if (qs.has('zx')) _ren.viewCx = fq('zx');
    if (qs.has('zy')) _ren.viewCy = fq('zy');
    if (selftest !== null) dbg('RENDERER_OK');
  } catch (e){
    if (dead || signal?.aborted) return;
    const error = errMsg(e);
    dbg('INIT_FAIL: ' + error);
    (document.getElementById('hud') as HTMLElement).textContent = 'WebGPU indisponible : ' + error;
    if (selftest !== null){ window.__result = { ok: false, error }; window.__done = true; }
    teardown();
    throw e;
  }

  try {
    if (qs.has('cpu')){
      const c = new Sim(W, H);
      if (Number.isSafeInteger(requestedIterations)
          && requestedIterations >= 1 && requestedIterations <= MAX_CONSTRAINT_ITERATIONS){
        c.iters = requestedIterations;
      }
      _sim = c;
    } else {
      const g = await SimGPU.create(W, H, _ren!.device, signal);
      signal?.throwIfAborted();
      g.optimizeInactivePasses = !qs.has('legacy2dpasses');
      g.optimizeJacobiPingPong = qs.has('pingpongjacobi') && !qs.has('legacyjacobiapply');
      g.adaptiveIterations = qs.has('adaptiveiters');
      if (Number.isSafeInteger(requestedIterations)
          && requestedIterations >= 1 && requestedIterations <= MAX_CONSTRAINT_ITERATIONS){
        g.iters = requestedIterations;
        g.adaptiveIterations = false;
      }
      _sim = g;
      _ren.attachSimBuffers({ particles: g.outBuf, bodies: g.bodyBuf, indirect: g.indirectBuf, ww: g.wwBuf, solids: g.solid2Buf });
    }
  } catch (e){
    if (dead || signal?.aborted) return;
    const error = errMsg(e);
    dbg('SIM_FAIL: ' + error);
    (document.getElementById('hud') as HTMLElement).textContent = 'Erreur sim : ' + error + ' (?cpu pour forcer le CPU)';
    if (selftest !== null){ window.__result = { ok: false, error }; window.__done = true; }
    teardown();
    throw e;
  }
  // après initialisation : références non-null pour tout le runtime
  const sim = _sim!;
  const spawnWater = (fraction: number) => {
    if (sim.gpu && sim.materialEnabled) {
      void (sim as SimGPU).resetPassiveInkWater(fraction).then(() => { renderDirty = true; }).catch(error => {
        if (!dead && !signal?.aborted) lostReason = errMsg(error);
      });
    } else sim.spawn(fraction);
  };
  const piston = new WaterPiston();
  let syncPistonControls = () => {};
  const ren = _ren;
  let scheduleView = () => {};

  window.__simRef = () => sim;
  const developmentInkProfile = { schema:1 as const, speciesId:1 as const,
    reference:'artistic-dilute' as const,
    absorptionPerUnitAtReference:[0.04,0.02,0.01] as const, diffusionPerSecond:0 };
  // Explicit development opt-ins; appearance never rewrites scene lighting.
  const enableDevelopmentInk = async () => { if (qs.has('passiveInk') || qs.has('passiveInkRender')) {
    const enabled = await sim.enablePassiveInk(developmentInkProfile, signal);
    if (!enabled.ok) throw new Error('Passive ink activation: ' + enabled.reason);
    if (qs.has('passiveInkRender')) await ren.enablePassiveInkRender(sim, {}, signal);
  } };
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
  await ren.resize(W, H, dpr);
  signal?.throwIfAborted();
  if (new URLSearchParams(location.search).has('rock')){
    sim.obst[0] = W * 0.32; sim.obst[1] = H * 0.30;
    sim.obst[2] = Math.min(W, H) * 0.10; sim.obst[3] = 0;
    sim.obstN = 1;
    if (sim.obstN < MAX_ROCKS){
      sim.obst[4] = W * 0.68; sim.obst[5] = H * 0.86;
      sim.obst[6] = Math.min(W, H) * 0.13; sim.obst[7] = 0;
      sim.obstN = 2;
    }
    sim._rockDirty = true;
  }

  const autoEl = document.getElementById('o_auto') as HTMLInputElement | null;
  let autoQ = autoEl?.checked ?? true;
  autoEl?.addEventListener('change', e => {
    autoQ = (e.target as HTMLInputElement).checked;
    if (!autoQ) { autoScale = 1; applyRes(); }
  }, so);

  let viewportDirty = false;
  const scheduleResize = (viewport = false) => {
    viewportDirty ||= viewport;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(async () => {
      resizeTimer = null;
      if (dead || signal?.aborted) return;
      if (gpuFramePending || sim.materialBusy || materialFlushPending){
        resizeDeferred = true;
        return;
      }
      resizeDeferred = false;
      gpuFramePending = true;
      let completed = false;
      try {
        if (viewportDirty){
          viewportDirty = false;
          const ow = W, oh = H;
          W = Math.max(innerWidth, 1); H = Math.max(innerHeight, 1);
          await sim.resize(W / Math.max(ow, 1), H / Math.max(oh, 1));
          signal?.throwIfAborted();
        }
        dpr = Math.min(devicePixelRatio || 1, dprCap);
        await ren.resize(W, H, dpr * resScale * autoScale);
        renderDirty = true;
        completed = true;
      } catch (e){
        if (e instanceof MaterialBusyError) {
          resizeDeferred = true;
          renderDirty = true;
        } else lostReason = 'resize: ' + errMsg(e);
      } finally {
        gpuFramePending = false;
        if (completed) flushDeferredResize();
      }
    }, 100);
  };
  const flushDeferredResize = () => {
    if (!resizeDeferred || gpuFramePending || sim.materialBusy || materialFlushPending) return;
    resizeDeferred = false;
    scheduleResize(false);
  };
  const applyRes = () => scheduleResize(false);
  addEventListener('resize', () => scheduleResize(true), so);

  const bindOpt = (id: string, vid: string, fn: (v: number) => void, fmt?: (v: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    const lab = document.getElementById(vid);
    const upd = () => {
      const v = parseFloat(el.value); fn(v);
      if (lab) lab.textContent = fmt ? fmt(v) : String(v);
      if (ren.inkAppearance.requested) renderDirty = true;
    };
    el.addEventListener('input', upd, so);
    upd();
  };
  bindOpt('o_vort', 'v_vort', v => { TUNE.vortEps = v; }, v => v.toFixed(1));
  bindOpt('o_coh', 'v_coh', v => { TUNE.cohK = v; });
  bindOpt('o_caustics', 'v_caustics', v => { fx[FX_SLOT.caustics] = v; }, v => v.toFixed(1));
  bindOpt('o_bloom', 'v_bloom', v => { fx[FX_SLOT.bloom] = v; }, v => v.toFixed(1));
  bindOpt('o_refr', 'v_refr', v => { fx[FX_SLOT.refr] = v; });
  bindOpt('o_foamT', 'v_foamT', v => { fx[FX_SLOT.foamT] = v; });
  bindOpt('o_foamG', 'v_foamG', v => { fx[FX_SLOT.foamGain] = v; }, v => v.toFixed(2));
  bindOpt('o_water', 'v_water', v => {
    waterFrac = v / 100;
    spawnWater(waterFrac);
  }, v => v + '%');
  const VIEWS: Record<string, number[]> = { liq: [0, 0], spd: [1, 0], press: [2, 1], vort: [3, 1], nbr: [4, 0], part: [0, 0] };
  let syncFluidControls = () => {};
  const viewEl2d = document.getElementById('o_view') as HTMLSelectElement;
  const requestedBlurPasses = () => {
    const value = parseInt((document.getElementById('o_blur') as HTMLInputElement | null)?.value || '0', 10);
    return Math.min(Math.max(value || 0, 0), MAX_BLUR_PASSES);
  };
  viewEl2d.addEventListener('change', e => {
    const cfg = VIEWS[(e.target as HTMLInputElement).value] || VIEWS.liq;
    viewMode = cfg[0];
    const view = (e.target as HTMLInputElement).value;
    fx[FX_SLOT.dbgOn] = ({ fieldNormals: 2, fieldDensity: 3, surfaceDepth2: 4, part: 5 } as Record<string, number>)[view] ?? (cfg[0] > 0 ? 1 : 0);
    fx[FX_SLOT.dbgSigned] = cfg[1];
    ren.blurIterations = (e.target as HTMLInputElement).value === 'part' ? 0 : requestedBlurPasses();
    ren.stretch = ['liq', 'fieldNormals', 'fieldDensity', 'surfaceDepth2'].includes(view);
    ren.particleView = view === 'part';
    renderDirty = true;
    syncFluidControls();
  }, so);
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
  const tapCk = document.getElementById('o_tapOn') as HTMLInputElement;
  tapCk.checked = sim.tap.on;
  tapCk.addEventListener('change', e => {
    sim.tap.on = (e.target as HTMLInputElement).checked;
    if ((e.target as HTMLInputElement).checked) secTap.open = true;
    hearWorld(0);
  }, so);
  bindOpt('o_tapR', 'v_tapR', v => { sim.tap.rate = v; }, v => v + ' p/s');
  bindOpt('o_tapX', 'v_tapX', v => { sim.tap.x = v / 100; });
  bindOpt('o_shapeK', 'v_shapeK', v => {
    sim.shapeK = Math.min(1, Math.max(0.15, v));
  }, v => v.toFixed(2));
  const solidPtsEl = document.getElementById('o_solidPts') as HTMLInputElement | null;
  if (solidPtsEl){
    fx[FX_SLOT.solidPts] = solidPtsEl.checked ? 1 : 0;
    solidPtsEl.addEventListener('change', () => { fx[FX_SLOT.solidPts] = solidPtsEl.checked ? 1 : 0; }, so);
  }
  bindOpt('o_iso', 'v_iso', v => { isoV = v; }, v => v.toFixed(2));
  bindOpt('o_ptR', 'v_ptR', v => { ren.ptR = v; });
  bindOpt('o_smth', 'v_smooth', v => { ren.blurRange = v; }, v => v.toFixed(1));
  bindOpt('o_grav', 'v_grav', v => { TUNE.grav = v; });
  bindOpt('o_mR', 'v_mR', v => { sim.mR = v; });
  bindOpt('o_scatt', 'v_scatt', v => { fx[FX_SLOT.scatter] = v; }, v => v.toFixed(2));
  bindOpt('o_depthAbs', 'v_depthAbs', v => { fx[FX_SLOT.depthAbs] = v; }, v => v.toFixed(3));
  bindOpt('o_foamD', 'v_foamD', v => { fx[FX_SLOT.foamDepth] = v; }, v => v.toFixed(2));
  bindOpt('o_ww', 'v_ww', v => {
    fx[FX_SLOT.wwAmt] = v;
    if (sim.gpu) (sim as SimGPU).wwScale = v;
  }, v => v.toFixed(2));
  bindOpt('o_spec', 'v_spec', v => { fx[FX_SLOT.spec] = v; }, v => v.toFixed(2));
  bindOpt('o_sun', 'v_sun', v => { fx[FX_SLOT.sun] = v; }, v => v.toFixed(2));
  bindOpt('o_glitter', 'v_glitter', v => { fx[FX_SLOT.glitter] = v; }, v => v.toFixed(2));
  let globalLightOn = true;
  let localLightIntensity = 1;
  const lightOnBtn = document.getElementById('lightOn') as HTMLButtonElement | null;
  const lightOffBtn = document.getElementById('lightOff') as HTMLButtonElement | null;
  const applyGlobalLight = () => {
    const el = document.getElementById('o_lightI') as HTMLInputElement | null;
    const skyEl = document.getElementById('o_skyI') as HTMLInputElement | null;
    const intensity = parseFloat(el?.value || '1');
    const skyIntensity = parseFloat(skyEl?.value || '1');
    const [globalLevel, localLevel] = resolveLightLevels(globalLightOn, intensity, localLightIntensity);
    fx[FX_SLOT.lightInt] = globalLevel;
    fx[FX_SLOT.spotInt] = localLevel;
    fx[FX_SLOT.skyIntensity] = globalLightOn && Number.isFinite(skyIntensity)
      ? Math.max(0, skyIntensity)
      : 0;
    lightOnBtn?.setAttribute('aria-pressed', globalLightOn ? 'true' : 'false');
    lightOffBtn?.setAttribute('aria-pressed', globalLightOn ? 'false' : 'true');
  };
  bindOpt('o_lightI', 'v_lightI', () => { applyGlobalLight(); }, v => v.toFixed(2));
  bindOpt('o_skyI', 'v_skyI', () => { applyGlobalLight(); }, v => v.toFixed(2));
  bindOpt('o_skyDay', 'v_skyDay', v => { fx[FX_SLOT.skyDay] = v; }, v => v.toFixed(2));
  bindOpt('o_skyWarm', 'v_skyWarm', v => { fx[FX_SLOT.skyWarmth] = v; }, v => v.toFixed(2));
  bindOpt('o_spotI', 'v_spotI', v => { localLightIntensity = v; applyGlobalLight(); }, v => v.toFixed(2));
  const setGlobalLight = (on: boolean) => {
    globalLightOn = on;
    applyGlobalLight();
  };
  lightOnBtn?.addEventListener('click', () => setGlobalLight(true), so);
  lightOffBtn?.addEventListener('click', () => setGlobalLight(false), so);
  setGlobalLight(true);
  bindOpt('o_lightAz', 'v_lightAz', v => { fx[FX_SLOT.lightAz] = v; }, v => v + '°');
  bindOpt('o_lightEl', 'v_lightEl', v => { fx[FX_SLOT.lightEl] = v; }, v => v + '°');
  const lightKind = document.getElementById('o_lightKind') as HTMLSelectElement | null;
  const lightSoloEl = document.getElementById('o_lightSolo') as HTMLInputElement | null;
  const labAz = document.getElementById('lab_lightAz');
  const labEl = document.getElementById('lab_lightEl');
  const labCone = document.getElementById('lab_spotCone');
  const labElSpan = labEl?.querySelector('span');
  // Le select « Type » ne pilote plus FX.spotMode : la lampe unique héritée
  // (spotX/spotY) créait une lampe fantôme au centre-haut dès qu'on choisissait
  // l'outil lumière, et survivait à la suppression de toutes les lampes.
  // Les sources locales sont uniquement la liste `lights` (voir syncLights).
  const syncLightUi = () => {
    const kind = lightKind?.value || 'dir';
    const local = kind !== 'dir';
    if (labAz) labAz.style.display = kind === 'dir' ? '' : 'none';
    if (labCone) labCone.style.display = kind === 'spot' ? '' : 'none';
    if (labElSpan){
      const b = labElSpan.querySelector('b');
      if (labElSpan.firstChild) labElSpan.firstChild.textContent = local ? 'Hauteur ' : 'Élévation ';
      if (b) labElSpan.appendChild(b);
    }
  };
  lightKind?.addEventListener('change', syncLightUi, so);
  bindOpt('o_spotCone', 'v_spotCone', v => { fx[FX_SLOT.spotCone] = v; }, v => v + '°');
  syncLightUi();
  const lightModel = document.getElementById('o_lightModel') as HTMLSelectElement | null;
  const giQualEl = document.getElementById('o_giQual') as HTMLSelectElement | null;
  const giQualLab = document.getElementById('lab_giQual') as HTMLElement | null;
  const applyGi = () => {
    const gi = lightModel?.value === 'gi';
    const q = Math.min(Math.max(parseInt(giQualEl?.value || '1', 10) || 1, 0), 2);
    const spec = GI_QUALITY[q];
    fx[FX_SLOT.giMode] = gi ? 1 : 0;
    fx[FX_SLOT.giDirs] = spec.dirs;
    fx[FX_SLOT.giSteps] = spec.steps;
    if (giQualLab) giQualLab.style.opacity = gi ? '1' : '0.4';
    if (giQualEl) giQualEl.disabled = !gi;
    ren.setGi(gi, q);
  };
  lightModel?.addEventListener('change', applyGi, so);
  giQualEl?.addEventListener('change', applyGi, so);
  applyGi();
  (document.getElementById('o_qual') as HTMLSelectElement).addEventListener('change', e => {
    dprCap = parseFloat((e.target as HTMLInputElement).value) || 1;
    dpr = Math.min(devicePixelRatio || 1, dprCap);
    applyRes();
  }, so);
  const pc = document.getElementById('o_pcount') as HTMLInputElement | null;
  if (pc){
    pc.max = String(CAP2D_MAX);
    pc.step = '200';
  }
  bindOpt('o_pcount', 'v_pcount', v => {
    sim.maxN = Math.min(Math.max(Math.trunc(v) || 1, 1), CAP2D_MAX);
    spawnWater(waterFrac);
  });
  bindOpt('o_sub', 'v_sub', v => { substeps = Math.min(Math.max(v | 0, 1), 4); });
  bindOpt('o_blur', 'v_blur', v => {
    ren.blurIterations = viewEl2d.value === 'part'
      ? 0
      : Math.min(Math.max(v | 0, 0), MAX_BLUR_PASSES);
  });
  const liquidSurfaceEl = document.getElementById('o_liquidSurface') as HTMLInputElement | null;
  const applyLiquidSurface = () => { ren.liquidFusion = liquidSurfaceEl?.checked === false ? 0 : 1; };
  liquidSurfaceEl?.addEventListener('change', applyLiquidSurface, so);
  applyLiquidSurface();
  bindOpt('o_res', 'v_res', v => { resScale = v / 100; applyRes(); }, v => v + '%');
  const setOpt = (id: string, v: string | number) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.value = String(v);
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  };
  const presetEl = document.getElementById('o_preset') as HTMLSelectElement;
  const applyPreset = (id: QualityPresetId) => {
    const p = QUALITY_PRESETS_2D[id];
    presetEl.value = id;
    for (const k in p) setOpt(k, p[k]);
  };
  presetEl.addEventListener('change', e => {
    const id = qualityPresetId((e.target as HTMLInputElement).value);
    const p = id ? VISUAL_QUALITY_2D[id] : null;
    if (!p) return;
    autoScale = 1;
    for (const k in p) setOpt(k, p[k]);
  }, so);
  const requestedPreset = qualityPresetId(qs.get('preset'));
  if (requestedPreset) applyPreset(requestedPreset);
  else if (!Number.isSafeInteger(requestedParticleCount) || requestedParticleCount <= 0) applyPreset('med');
  if (Number.isSafeInteger(requestedParticleCount) && requestedParticleCount > 0) {
    setOpt('o_pcount', Math.min(requestedParticleCount, CAP2D_MAX));
  }
  // En self-test, le debounce ne doit pas recréer la cible offscreen après la
  // dernière frame : sinon un changement de résolution (preset low) est capturé noir.
  if (selftest !== null && resizeTimer) {
    clearTimeout(resizeTimer);
    resizeTimer = null;
    dpr = Math.min(devicePixelRatio || 1, dprCap);
    await ren.resize(W, H, dpr * resScale * autoScale);
  }
  let noteUserAddBody = () => {};
  let noteUserAddRock = () => {};
  let noteUserAddLight = () => {};
  (document.getElementById('o_duck') as HTMLButtonElement).addEventListener('click', () => {
    sim.dropBody(1);
    selectObj({ kind: 'body', index: sim.bodies.length - 1 });
    noteUserAddBody();
    scheduleScene();
  }, so);
  (document.getElementById('o_ball') as HTMLButtonElement).addEventListener('click', () => {
    sim.dropBody(0);
    selectObj({ kind: 'body', index: sim.bodies.length - 1 });
    noteUserAddBody();
    scheduleScene();
  }, so);
  let paused = false;
  let splashPending = false;
  const splashGpu = sim.gpu ? resources.own(new GpuSplash(ren.device, 2)) : null;
  const clock = new FixedStepClock();
  const stirCommand = new StirCommand2D();
  let physicsTickCount = 0;
  type InkBatchRefusal = Extract<InkDiffusionPreflight, { ok: false }>;
  let diffusionRefusal: InkBatchRefusal | null = null;
  let diffusionRefusalEpoch: number | null = null;
  const publishDiffusionRefusal = () => {
    if (!diffusionRefusal) return;
    const causes: Record<InkBatchRefusal['reason'], string> = {
      invalid: 'paramètre invalide', unsupported: 'géométrie non prise en charge',
      budget: 'budget de diffusion dépassé', busy: 'opération matière en cours',
      faulted: 'faute de diffusion ; réinitialisation requise',
    };
    const hud = document.getElementById('hud');
    if (hud) hud.textContent = 'Diffusion suspendue : ' + causes[diffusionRefusal.reason]
      + (diffusionRefusal.kCap !== undefined ? ` (K demandé ${diffusionRefusal.kCap}, maximum 64)` : '') + '.';
  };
  const rememberDiffusionRefusal = (admission: InkBatchRefusal) => {
    if (admission.reason !== 'busy' && admission.detail !== 'journal') {
      diffusionRefusal = { ...admission };
      diffusionRefusalEpoch = sim.inkDiffusionState.epoch;
      publishDiffusionRefusal();
    }
  };
  class InkBatchError extends Error {
    constructor(readonly admission: InkBatchRefusal) {
      super(`Diffusion batch: ${admission.reason}/${admission.detail}`);
      this.name = 'InkBatchError';
    }
  }
  const requireMaterialBatch = (steps: number, dtPerStep: number) => {
    const admission = sim.preflightMaterialBatch(steps, dtPerStep);
    if (!admission.ok) {
      rememberDiffusionRefusal(admission);
      throw new InkBatchError(admission);
    }
    return admission;
  };
  let stirPointerId: number | null = null;
  const abortStir = () => {
    stirPointerId = null;
    stirCommand.abort();
    sim.mouse.active = false;
    sim.mouse.vx = 0;
    sim.mouse.vy = 0;
  };
  window.__gpuHealth = () => ({
    ready: !dead && completedFrameCount > 0 && !lostReason && !ren.lastErr && !sim.lastErr,
    mode: '2d', rendererKind: '2d', elapsedMs: performance.now() - healthStartedAt,
    frameCount: submittedFrameCount, completedFrameCount,
    firstFrameMs: firstFrameAt === null ? null : firstFrameAt - healthStartedAt,
    lastFrameAt, particleCount: sim.N, capacity: sim.N, paused, hidden: document.hidden,
    queuePending: gpuFramePending, fatalGpuError: lostReason,
    rendererError: ren.lastErr, simulationError: sim.lastErr ?? null,
    simulationElapsedTime: time,
    physicsTicks: physicsTickCount,
    clock: clock.snapshot(),
    stirImpulse: [stirCommand.integratedImpulse[0], stirCommand.integratedImpulse[1]] as [number, number],
    stirPath: stirCommand.integratedPath,
  });
  const pauseBtn = (document.getElementById('o_pause') as HTMLButtonElement);
  let describeScene = () => {};
  let hearWorld = (_splashImpulse = 0) => {};
  const audio = installWorkshopAudioBar(signal);
  hearWorld = (splashImpulse = 0) => {
    syncWorkshopAudio(audio, {
      tapOn: sim.tap.on,
      holeW: sim.hole.w,
      splashImpulse,
      paused,
      hidden: document.hidden,
    });
  };
  const playback = installPlaybackRate(signal);
  let paintFloat = () => {};
  const setPaused = (value: boolean) => {
    if (!value) {
      const admission = sim.preflightMaterialBatch(MAX_CATCH_UP_TICKS * substeps, FRAME_DT / substeps);
      if (!admission.ok) {
        rememberDiffusionRefusal(admission);
        clock.hold(performance.now());
        return;
      }
      // An explicit resume retries a condition changed by the user.
      diffusionRefusal = null;
      diffusionRefusalEpoch = null;
    }
    paused = value;
    clock.update(performance.now(), !paused && !document.hidden, playback.scale());
    if (paused) { abortStir(); splashPending = false; }
    setPlaybackAction(pauseBtn, paused ? 'Reprendre' : 'Pause');
    playback.sync(paused);
    syncFluidControls();
    syncPistonControls();
    describeScene();
    hearWorld(0);
  };
  pauseBtn.addEventListener('click', () => { setPaused(!paused); }, so);
  const stirControls = installStirControls(signal);
  syncPistonControls = installPistonControls({ piston, bounds: () => ({ left: sim.tank.L, right: sim.tank.R }), paused: () => paused, signal }).sync;
  syncFluidControls = installFluidControls({
    mode: '2d', signal,
    state: () => ({ view: viewEl2d.value, particles: viewEl2d.value === 'part', paused, busy: splashPending }),
    change: (view, particles) => {
      viewEl2d.value = particles ? 'part' : view;
      viewEl2d.dispatchEvent(new Event('change'));
    },
    splash: () => { splashPending = true; },
  }).sync;
  document.getElementById('o_resetWater')?.addEventListener('click', () => {
    spawnWater(waterFrac);
    if (hudEl) hudEl.textContent = 'Eau réinitialisée';
    announceAction('Eau réinitialisée');
  }, so);
  const recenterView2d = () => {
    ren.viewZoom = 1;
    ren.viewCx = 0;
    ren.viewCy = 0;
    ren.viewPanX = 0;
    ren.viewPanY = 0;
    scheduleView();
    announceAction('Vue recentrée.');
  };
  document.getElementById('camRecenter')?.addEventListener('click', () => {
    recenterView2d();
  }, so);
  const fpsEl = (document.getElementById('pfps') as HTMLElement);

  let lastMX: number | null = null, lastMY: number | null = null;
  let placeMode = false;
  let handMode = false;
  let spaceHeld = false;
  let panning = false;
  let lastPanX = 0, lastPanY = 0;
  type Tool = 'select' | 'interact' | 'light' | 'rock' | 'duck' | 'ball' | 'erase';
  // Outil par défaut : agiter l'eau (c'est ce que promet le HUD). L'ancien
  // défaut « select » ignorait la souris dans l'eau : le geste principal ne
  // faisait rien tant qu'on n'avait pas trouvé l'icône « vagues ».
  let tool: Tool = 'interact';
  const lights = new Float32Array(MAX_LIGHTS * LIGHT_STRIDE);
  let lightN = 0;
  const rockIds: string[] = [];
  const lightIds: string[] = [];
  let sceneDocId = 'atelier-2d';
  let sceneSeed = 0;
  let sceneTitle: string | undefined;
  let grabLight = -1;
  let grabLightMode: 'move' | 'aim' = 'move';
  let fillInsp: (i: number | null) => void = () => {};
  let fillObjInsp: () => void = () => {};
  let hideInsp: () => void = () => {};
  let refreshSceneList: () => void = () => {};
  let sel: Selection | null = null;
  let scheduleScene = () => {};
  let restoreSceneDocument = (_doc: SceneDocument, _opts: { applyCamera: boolean; selectId?: string | null }) => {};
  let grabRock = -1;
  const usedObjectIds = () => {
    const used = new Set<string>();
    for (const body of sim.bodies) if (body.id) used.add(body.id);
    for (const id of rockIds) used.add(id);
    for (const id of lightIds) used.add(id);
    return used;
  };
  const ensureBodyId = (body: { id?: string }) => {
    if (!body.id) body.id = nextObjectId('body', usedObjectIds());
    return body.id;
  };
  const addRock2D = (sx: number, sy: number, r: number) => {
    if (sim.obstN >= MAX_ROCKS) return -1;
    const o = sim.obstN * 4;
    sim.obst[o] = sx;
    sim.obst[o + 1] = sy;
    sim.obst[o + 2] = r;
    sim.obst[o + 3] = 0;
    sim.obstVel[sim.obstN * 2] = 0;
    sim.obstVel[sim.obstN * 2 + 1] = 0;
    sim.obstN++;
    sim._rockDirty = true;
    rockIds.push(nextObjectId('rock', usedObjectIds()));
    noteUserAddRock();
    return sim.obstN - 1;
  };
  const setControlQuiet = (id: string, value: string | number, labelId?: string, fmt?: (n: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = String(value);
    if (!labelId) return;
    const lab = document.getElementById(labelId);
    if (lab) lab.textContent = fmt ? fmt(Number(value)) : String(value);
  };
  const applyLook2d = (look: Look2D) => {
    setControlQuiet('o_skyDay', look.skyDay, 'v_skyDay', v => v.toFixed(2));
    fx[FX_SLOT.skyDay] = look.skyDay;
    setControlQuiet('o_skyWarm', look.skyWarmth, 'v_skyWarm', v => v.toFixed(2));
    fx[FX_SLOT.skyWarmth] = look.skyWarmth;
    setControlQuiet('o_sun', look.sun, 'v_sun', v => v.toFixed(2));
    fx[FX_SLOT.sun] = look.sun;
    setControlQuiet('o_spec', look.spec, 'v_spec', v => v.toFixed(2));
    fx[FX_SLOT.spec] = look.spec;
    setControlQuiet('o_scatt', look.scatter, 'v_scatt', v => v.toFixed(2));
    fx[FX_SLOT.scatter] = look.scatter;
    setControlQuiet('o_depthAbs', look.depthAbs, 'v_depthAbs', v => v.toFixed(3));
    fx[FX_SLOT.depthAbs] = look.depthAbs;
    setControlQuiet('o_glitter', look.glitter, 'v_glitter', v => v.toFixed(2));
    fx[FX_SLOT.glitter] = look.glitter;
    setControlQuiet('o_lightAz', look.lightAz, 'v_lightAz', v => `${v}°`);
    fx[FX_SLOT.lightAz] = look.lightAz;
    setControlQuiet('o_lightEl', look.lightEl, 'v_lightEl', v => `${v}°`);
    fx[FX_SLOT.lightEl] = look.lightEl;
  };
  const captureSceneDocument = (): SceneDocument => {
    const used = usedObjectIds();
    syncPackedIds(rockIds, sim.obstN, 'rock', used);
    syncPackedIds(lightIds, lightN, 'light', used);
    const rocks: LiveSceneCapture['rocks'] = [];
    for (let i = 0; i < sim.obstN; i++) {
      rocks.push({
        id: rockIds[i],
        x: sim.obst[i * 4],
        y: sim.obst[i * 4 + 1],
        r: sim.obst[i * 4 + 2],
      });
    }
    const lightsLive: LiveSceneCapture['lights'] = [];
    for (let i = 0; i < lightN; i++) {
      const o = i * LIGHT_STRIDE;
      lightsLive.push({
        id: lightIds[i],
        x: lights[o],
        y: lights[o + 1],
        kind: lightKindOf(lights, i),
        intensity: lights[o + LIGHT_SLOT.intensity],
        ax: lights[o + LIGHT_SLOT.ax],
        ay: lights[o + LIGHT_SLOT.ay],
        cone: lights[o + LIGHT_SLOT.cone],
        r: lights[o + LIGHT_SLOT.r],
        g: lights[o + LIGHT_SLOT.g],
        b: lights[o + LIGHT_SLOT.b],
      });
    }
    const pc = document.getElementById('o_pcount') as HTMLInputElement | null;
    const particleCount = Math.trunc(parseFloat(pc?.value ?? '')) || sim.maxN;
    return buildSceneDocument({
      mode: '2d',
      id: sceneDocId,
      title: sceneTitle,
      seed: sceneSeed,
      tank: { kind: '2d', width: sim.tankCfg.w, height: sim.tankCfg.h, centerX: sim.tankCfg.cx },
      bodies: sim.bodies.map(body => ({
        id: ensureBodyId(body),
        type: body.type,
        r: body.r,
        x: body.x,
        y: body.y,
        ratio: body.ratio,
        angle: body.ang,
      })),
      rocks,
      lights: lightsLive,
      camera: {
        kind: '2d',
        zoom: ren.viewZoom,
        cx: ren.viewCx,
        cy: ren.viewCy,
        panX: ren.viewPanX,
        panY: ren.viewPanY,
      },
      simulation: {
        particleCount,
        gravity: TUNE.grav,
        waterFill: waterFrac,
      },
    });
  };
  window.__sceneDocument = () => captureSceneDocument();
  const editHistory = new EditHistory();
  let objectDrag: { id: string; from: SceneVec } | null = null;
  let inspModify: InspectorModifyGesture<Partial<SceneObject>> | null = null;
  let syncChrome = () => syncEditChrome(editHistory, false);
  ren.lightData = lights;
  const hudEl = document.getElementById('hud');
  if (hudEl) hudEl.textContent = HUD_STIR;
  const lightXY = (i: number): [number, number] => [lights[i * LIGHT_STRIDE], lights[i * LIGHT_STRIDE + 1]];
  const setLightAim = (i: number, x: number, y: number) => {
    const [lx, ly] = lightXY(i);
    const dx = x - lx, dy = y - ly;
    const l = Math.hypot(dx, dy);
    if (l < 8) return;
    lights[i * LIGHT_STRIDE + LIGHT_SLOT.ax] = dx / l;
    lights[i * LIGHT_STRIDE + LIGHT_SLOT.ay] = dy / l;
    lights[i * LIGHT_STRIDE + LIGHT_SLOT.kind] = 1;
    syncLights();
    fillInsp(i);
    scheduleScene();
  };
  const rotateLight = (i: number, da: number) => {
    setLightDirDeg(lights, i, lightDirDeg(lights, i) + da * (180 / Math.PI));
    syncLights();
    fillInsp(i);
  };
  const syncLights = () => {
    fx[FX_SLOT.lightN] = lightN;
    if (lightN > 0){
      fx[FX_SLOT.spotX] = lights[0];
      fx[FX_SLOT.spotY] = lights[1];
      fx[FX_SLOT.spotMode] = lights[2];
    } else {
      // Plus aucune lampe : pas de source locale résiduelle.
      fx[FX_SLOT.spotMode] = 0;
    }
    // « Seule source » sans lampe donnerait une scène noire (et le réglage est
    // persisté) : il n'a de sens qu'avec au moins une lampe.
    fx[FX_SLOT.lightSolo] = (lightSoloEl?.checked && lightN > 0) ? 1 : 0;
  };
  lightSoloEl?.addEventListener('change', syncLights, so);
  const addLight = (x: number, y: number) => {
    if (lightN >= MAX_LIGHTS){
      lights.copyWithin(0, LIGHT_STRIDE);
      lightIds.shift();
      lightN = MAX_LIGHTS - 1;
    }
    const src = (sel?.kind === 'light' && sel.index >= 0 && sel.index < lightN) ? sel.index : -1;
    const kind = src >= 0 ? lightKindOf(lights, src) : (lightKind?.value === 'point' ? 'point' : 'spot');
    const oSrc = src >= 0 ? src * LIGHT_STRIDE : -1;
    writeLight(lights, lightN, {
      x, y, kind,
      intensity: oSrc >= 0 ? lights[oSrc + LIGHT_SLOT.intensity] : 1,
      ax: oSrc >= 0 ? lights[oSrc + LIGHT_SLOT.ax] : 0,
      ay: oSrc >= 0 ? lights[oSrc + LIGHT_SLOT.ay] : 1,
      cone: oSrc >= 0 ? lights[oSrc + LIGHT_SLOT.cone] : 32,
      r: oSrc >= 0 ? lights[oSrc + LIGHT_SLOT.r] : 1,
      g: oSrc >= 0 ? lights[oSrc + LIGHT_SLOT.g] : 0.96,
      b: oSrc >= 0 ? lights[oSrc + LIGHT_SLOT.b] : 0.82
    });
    lightIds.push(nextObjectId('light', usedObjectIds()));
    lightN++;
    syncLights();
    scheduleScene();
    noteUserAddLight();
    return lightN - 1;
  };
  const nearestLight = (x: number, y: number, maxD = 36) => {
    let best = -1, bestD = maxD * maxD;
    for (let i = 0; i < lightN; i++){
      const dx = lights[i * LIGHT_STRIDE] - x, dy = lights[i * LIGHT_STRIDE + 1] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD){ best = i; bestD = d2; }
    }
    return best;
  };
  const nearestHandle = (x: number, y: number, maxD = 26) => {
    let best = -1, bestD = maxD * maxD;
    for (let i = 0; i < lightN; i++){
      if (lightKindOf(lights, i) === 'point') continue;
      const [hx, hy] = aimHandlePos(lights, i);
      const d2 = (hx - x) * (hx - x) + (hy - y) * (hy - y);
      if (d2 < bestD){ best = i; bestD = d2; }
    }
    return best;
  };
  const removeLight = (i: number) => {
    if (i < 0 || i >= lightN) return;
    lights.copyWithin(i * LIGHT_STRIDE, (i + 1) * LIGHT_STRIDE);
    lightIds.splice(i, 1);
    lightN--;
    lights.fill(0, lightN * LIGHT_STRIDE);
    sel = shiftSelection(sel, 'light', i);
    if (grabLight === i) grabLight = -1;
    else if (grabLight > i) grabLight--;
    syncLights();
    scheduleScene();
  };
  const pick2D = (sx: number, sy: number): Selection | null => {
    for (let i = sim.bodies.length - 1; i >= 0; i--){
      const b = sim.bodies[i];
      const dx = sx - b.x, dy = sy - b.y;
      if (dx * dx + dy * dy < (b.r * 1.8) * (b.r * 1.8)) return { kind: 'body', index: i };
    }
    const li = nearestLight(sx, sy, 36);
    if (li >= 0) return { kind: 'light', index: li };
    let rock = -1, rockD = Infinity;
    for (let i = 0; i < sim.obstN; i++){
      const dx = sim.obst[i * 4] - sx, dy = sim.obst[i * 4 + 1] - sy;
      const rr = Math.max(sim.obst[i * 4 + 2], 16);
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 < rockD){ rock = i; rockD = d2; }
    }
    if (rock >= 0) return { kind: 'rock', index: rock };
    return null;
  };
  const publishScene = () => {
    const selected = !sel ? null
      : sel.kind === 'light' ? 'Lampe'
        : sel.kind === 'rock' ? 'Rocher'
          : (sim.bodies[sel.index]?.type === 1 ? 'Canard' : 'Balle');
    publishSceneDescription(sceneDescription({
      mode: '2d',
      objectCount: sim.bodies.length + sim.obstN + lightN,
      selected,
      tool,
      paused,
    }));
  };
  const selectObj = (next: Selection | null) => {
    sel = next;
    if (!next){
      hideGizmo(gizmoEl());
      hideInsp();
      const hud = document.getElementById('hud');
      if (hud && !handMode) hud.textContent = toolHudMessage(tool);
      publishScene();
      syncChrome();
      return;
    }
    const hud = document.getElementById('hud');
    if (next.kind === 'light'){
      fillInsp(next.index);
      if (hud) hud.textContent = selectionHud('Lampe');
      publishScene();
      syncChrome();
      return;
    }
    fillObjInsp();
    if (!hud) { publishScene(); syncChrome(); return; }
    const name = next.kind === 'rock' ? 'Rocher'
      : (sim.bodies[next.index]?.type === 1 ? 'Canard' : 'Balle');
    hud.textContent = selectionHud(name);
    publishScene();
    syncChrome();
  };
  describeScene = publishScene;
  publishScene();
  const selectedObjectId = (): string | null => {
    if (!sel) return null;
    if (sel.kind === 'body') return sim.bodies[sel.index]?.id ?? null;
    if (sel.kind === 'rock') return rockIds[sel.index] ?? null;
    if (sel.kind === 'light') return lightIds[sel.index] ?? null;
    return null;
  };
  const selectionFromId = (id: string | null): Selection | null => {
    if (!id) return null;
    const bi = sim.bodies.findIndex(b => b.id === id);
    if (bi >= 0) return { kind: 'body', index: bi };
    const ri = rockIds.indexOf(id);
    if (ri >= 0) return { kind: 'rock', index: ri };
    const li = lightIds.indexOf(id);
    if (li >= 0) return { kind: 'light', index: li };
    return null;
  };
  syncChrome = () => syncEditChrome(editHistory, !!selectedObjectId());
  const sceneObject = (id: string) => objectById(captureSceneDocument(), id);
  const pushAndSync = (cmd: EditCommand) => {
    editHistory.push(cmd);
    syncChrome();
  };
  const recordAddId = (id: string | undefined | null) => {
    if (!id) return;
    const object = sceneObject(id);
    if (object) pushAndSync({ type: 'add', object });
  };
  noteUserAddBody = () => {
    const body = sim.bodies.at(-1);
    if (!body) return;
    recordAddId(ensureBodyId(body));
  };
  noteUserAddRock = () => { recordAddId(rockIds.at(-1)); };
  noteUserAddLight = () => { recordAddId(lightIds.at(-1)); };
  const applyLivePose = (id: string, pos: SceneVec) => {
    const bi = sim.bodies.findIndex(b => b.id === id);
    if (bi >= 0) {
      const b = sim.bodies[bi];
      b.x = pos[0]; b.y = pos[1];
      b.tx = null; b.ty = null;
      sim._solid2Dirty = true;
      const gpu = sim as { _bodyDirty?: boolean };
      if ('_bodyDirty' in gpu) gpu._bodyDirty = true;
      return;
    }
    const ri = rockIds.indexOf(id);
    if (ri >= 0) {
      sim.obst[ri * 4] = pos[0];
      sim.obst[ri * 4 + 1] = pos[1];
      sim._rockDirty = true;
      return;
    }
    const li = lightIds.indexOf(id);
    if (li >= 0) {
      lights[li * LIGHT_STRIDE] = pos[0];
      lights[li * LIGHT_STRIDE + 1] = pos[1];
      syncLights();
    }
  };
  const beginObjectDrag = (id: string | null) => {
    if (!id) return;
    const obj = sceneObject(id);
    if (!obj) return;
    objectDrag = { id, from: copyPose(obj.position) };
  };
  const finishObjectDrag = (reason: 'commit' | 'abort') => {
    const drag = objectDrag;
    objectDrag = null;
    if (!drag) return;
    if (reason === 'abort') {
      applyLivePose(drag.id, drag.from);
      scheduleScene();
      return;
    }
    const obj = sceneObject(drag.id);
    if (!obj || posesEqual(drag.from, obj.position)) return;
    pushAndSync({ type: 'move', id: drag.id, from: drag.from, to: copyPose(obj.position) });
  };
  let syncNamedScene2d = (_doc: SceneDocument) => {};
  const applyHistoryDoc = (next: SceneDocument, cmd: EditCommand, selectId: string | null) => {
    restoreSceneDocument(next, { applyCamera: cmd.type === 'import' && cmd.restoreCamera === true, selectId });
    if (cmd.type === 'import') syncNamedScene2d(next);
    scheduleScene();
    syncChrome();
  };
  const undoEdit = () => {
    const cmd = editHistory.peekUndo();
    if (!cmd) return;
    inspModify = null;
    const next = editHistory.undo(captureSceneDocument());
    if (!next) return;
    applyHistoryDoc(next, cmd, selectionAfterUndo(cmd, selectedObjectId()));
    announceAction('Action annulée.');
  };
  const redoEdit = () => {
    const cmd = editHistory.peekRedo();
    if (!cmd) return;
    inspModify = null;
    const next = editHistory.redo(captureSceneDocument());
    if (!next) return;
    applyHistoryDoc(next, cmd, selectionAfterRedo(cmd, selectedObjectId()));
    announceAction('Action rétablie.');
  };
  const duplicateSelected = () => {
    const sourceId = selectedObjectId();
    if (!sourceId) return;
    try {
      const { document: next, command } = duplicateObjectInScene(captureSceneDocument(), sourceId);
      editHistory.push(command);
      restoreSceneDocument(next, { applyCamera: false, selectId: command.object.id });
      scheduleScene();
      syncChrome();
      announceAction('Objet dupliqué.');
    } catch {
      announceAction('Impossible de dupliquer.');
    }
  };
  bindEditControls({ undo: undoEdit, redo: redoEdit, duplicate: duplicateSelected }, signal);
  window.__editHistory = () => historySnapshot(editHistory, selectedObjectId());
  window.__objectScreen = (id: string) => {
    const obj = sceneObject(id);
    if (!obj) return null;
    const [x, y] = simToScreen2D(obj.position[0], obj.position[1], ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY);
    return { x, y };
  };
  const deleteSel = () => {
    if (!sel) return;
    const id = selectedObjectId();
    const object = id ? sceneObject(id) : undefined;
    announceAction('Objet supprimé');
    if (sel.kind === 'light'){
      removeLight(sel.index);
      selectObj(sel);
      if (object) pushAndSync({ type: 'remove', object });
      return;
    }
    if (sel.kind === 'rock'){
      const i = sel.index;
      sim.removeRock(i);
      rockIds.splice(i, 1);
      if (grabRock === i) grabRock = -1;
      else if (grabRock > i) grabRock--;
      selectObj(shiftSelection(sel, 'rock', i));
      scheduleScene();
      if (object) pushAndSync({ type: 'remove', object });
      return;
    }
    const i = sel.index;
    const b = sim.bodies[i];
    if (grabBody && b && grabBody === b){
      grabBody.tx = null; grabBody.ty = null; grabBody = null;
    }
    sim.removeBody(i);
    selectObj(shiftSelection(sel, 'body', i));
    scheduleScene();
    if (object) pushAndSync({ type: 'remove', object });
  };
  {
    const insp = document.getElementById('insp');
    const lampG = document.getElementById('lampgizmo');
    const lampHandle = document.getElementById('lamp-handle') as HTMLButtonElement | null;
    const lampBox = document.getElementById('insp_lamp');
    const objBox = document.getElementById('insp_obj');
    const title = document.getElementById('insp_title');
    const hint = document.getElementById('insp_hint');
    const empty = document.getElementById('insp_empty');
    const pick = document.getElementById('insp_pick') as HTMLSelectElement | null;
    const delBtn = document.getElementById('insp_del') as HTMLButtonElement | null;
    const dupBtn = document.getElementById('insp_dup') as HTMLButtonElement | null;
    const iKind = document.getElementById('insp_kind') as HTMLSelectElement | null;
    const iInt = document.getElementById('insp_int') as HTMLInputElement | null;
    const iCol = document.getElementById('insp_col') as HTMLInputElement | null;
    const iDir = document.getElementById('insp_dir') as HTMLInputElement | null;
    const iCone = document.getElementById('insp_cone') as HTMLInputElement | null;
    const labDir = document.getElementById('insp_dirLab');
    const labCone = document.getElementById('insp_coneLab');
    const heightLab = document.getElementById('insp_heightLab');
    const vInt = document.getElementById('v_inspInt');
    const vDir = document.getElementById('v_inspDir');
    const vCone = document.getElementById('v_inspCone');
    const ratioLab = document.getElementById('insp_ratioLab');
    const ratioHint = document.getElementById('insp_ratioHint');
    const sizeLab = document.getElementById('insp_sizeLab');
    const tapLab = document.getElementById('insp_tapLab');
    const iRatio = document.getElementById('insp_ratio') as HTMLInputElement | null;
    const iSize = document.getElementById('insp_size') as HTMLInputElement | null;
    const vRatio = document.getElementById('v_inspRatio');
    const vSize = document.getElementById('v_inspSize');
    const floatRoot = document.getElementById('insp_float');
    const floatMark = document.getElementById('insp_floatMark');
    const floatText = document.getElementById('insp_floatText');
    let inspLock = false;
    paintFloat = () => {
      const body = sel?.kind === 'body' ? sim.bodies[sel.index] : undefined;
      if (!body) {
        applyFloatReadout(floatRoot, floatMark, floatText, null);
        return;
      }
      const waterY = estimateWaterSurfaceYDown(sim.N, S, sim.tank.L, sim.tank.R, sim.tank.floor);
      applyFloatReadout(floatRoot, floatMark, floatText, floatReadout({
        ratio: body.ratio,
        centerY: body.y,
        radius: body.r,
        waterY,
        yDown: true,
        maxDisplacement: displacementCeiling('2d', body.type === 1),
      }));
    };
    if (iRatio) configureRatioControl(iRatio, '2d');
    const selectedLight = () => (sel?.kind === 'light' && sel.index >= 0 && sel.index < lightN) ? sel.index : -1;
    const sceneItems = () => {
      const items: { sel: Selection; label: string }[] = [];
      for (let i = 0; i < sim.bodies.length; i++){
        items.push({ sel: { kind: 'body', index: i }, label: (sim.bodies[i].type === 1 ? 'Canard ' : 'Balle ') + (i + 1) });
      }
      for (let i = 0; i < sim.obstN; i++) items.push({ sel: { kind: 'rock', index: i }, label: 'Rocher ' + (i + 1) });
      for (let i = 0; i < lightN; i++) items.push({ sel: { kind: 'light', index: i }, label: 'Lampe ' + (i + 1) });
      return items;
    };
    const paintPick = () => {
      if (insp) insp.hidden = false;
      syncSceneSelect(pick, sceneItems(), sel);
    };
    refreshSceneList = paintPick;
    hideInsp = () => {
      if (lampG) lampG.hidden = true;
      if (heightLab) heightLab.style.display = 'none';
      if (lampBox) lampBox.hidden = true;
      if (objBox) objBox.hidden = true;
      if (empty) empty.hidden = false;
      if (hint) hint.hidden = true;
      if (delBtn) delBtn.hidden = true;
      if (dupBtn) dupBtn.hidden = true;
      if (title) title.textContent = 'Objets';
      paintPick();
      setInspectorSelection(false);
      paintFloat();
    };
    fillInsp = (i: number | null) => {
      if (i === null || i < 0 || i >= lightN){ hideInsp(); return; }
      setInspectorSelection(true);
      if (insp) insp.hidden = false;
      if (empty) empty.hidden = true;
      if (hint) hint.hidden = false;
      if (delBtn) delBtn.hidden = false;
      if (dupBtn) dupBtn.hidden = false;
      if (lampBox) lampBox.hidden = false;
      if (objBox) objBox.hidden = true;
      if (heightLab) heightLab.style.display = 'none';
      if (title) title.textContent = 'Objets';
      if (hint) hint.textContent = 'Glissez la pastille cyan pour viser. Molette : tourner.';
      inspLock = true;
      const o = i * LIGHT_STRIDE;
      const kind = lightKindOf(lights, i);
      if (iKind) iKind.value = kind;
      if (iInt) iInt.value = String(lights[o + LIGHT_SLOT.intensity]);
      if (vInt) vInt.textContent = Number(iInt?.value || 0).toFixed(2);
      if (iCol) iCol.value = rgbToHex(lights[o + LIGHT_SLOT.r], lights[o + LIGHT_SLOT.g], lights[o + LIGHT_SLOT.b]);
      if (iDir) iDir.value = String(Math.round(lightDirDeg(lights, i)));
      if (vDir) vDir.textContent = Math.round(lightDirDeg(lights, i)) + '°';
      if (iCone) iCone.value = String(lights[o + LIGHT_SLOT.cone] || 32);
      if (vCone) vCone.textContent = Math.round(Number(iCone?.value || 32)) + '°';
      if (labDir) labDir.style.display = kind === 'spot' ? '' : 'none';
      if (labCone) labCone.style.display = kind === 'spot' ? '' : 'none';
      if (lampG) lampG.hidden = kind !== 'spot';
      paintPick();
      inspLock = false;
      paintFloat();
    };
    const applyInsp = () => {
      const i = selectedLight();
      if (inspLock || i < 0) return;
      const id = selectedObjectId();
      const before = id ? sceneObject(id) : undefined;
      let restartModify = false;
      if (id && before) {
        const next = beginInspectorField(inspModify, id, 'light', modifySnapshot(before), editHistory);
        inspModify = next.gesture;
        restartModify = next.restart;
      }
      const o = i * LIGHT_STRIDE;
      const kind = (iKind?.value === 'point' ? 'point' : 'spot') as 'spot' | 'point';
      writeLight(lights, i, {
        x: lights[o], y: lights[o + 1], kind,
        intensity: parseFloat(iInt?.value || '1'),
        ax: lights[o + LIGHT_SLOT.ax], ay: lights[o + LIGHT_SLOT.ay],
        cone: parseFloat(iCone?.value || '32'),
        r: hexToRgb(iCol?.value || '#fff4d0')[0],
        g: hexToRgb(iCol?.value || '#fff4d0')[1],
        b: hexToRgb(iCol?.value || '#fff4d0')[2]
      });
      if (iDir && kind === 'spot') setLightDirDeg(lights, i, parseFloat(iDir.value));
      if (vInt) vInt.textContent = Number(iInt?.value || 0).toFixed(2);
      if (vDir) vDir.textContent = Math.round(parseFloat(iDir?.value || '90')) + '°';
      if (vCone) vCone.textContent = Math.round(parseFloat(iCone?.value || '32')) + '°';
      if (labDir) labDir.style.display = kind === 'spot' ? '' : 'none';
      if (labCone) labCone.style.display = kind === 'spot' ? '' : 'none';
      if (lampG) lampG.hidden = kind !== 'spot';
      syncLights();
      scheduleScene();
      if (inspModify) {
        const after = sceneObject(inspModify.id);
        commitInspectorField(
          inspModify,
          after ? modifySnapshot(after) : undefined,
          restartModify,
          {
            endCoalesce: () => editHistory.endCoalesce(),
            beginCoalesce: key => editHistory.beginCoalesce(key),
            pushModify: (itemId, from, to) => pushAndSync({ type: 'modify', id: itemId, from, to }),
          },
        );
      }
    };
    iKind?.addEventListener('change', applyInsp, so);
    iInt?.addEventListener('input', applyInsp, so);
    iCol?.addEventListener('input', applyInsp, so);
    iDir?.addEventListener('input', applyInsp, so);
    iCone?.addEventListener('input', applyInsp, so);
    fillObjInsp = () => {
      if (!sel || sel.kind === 'light'){ hideInsp(); return; }
      setInspectorSelection(true);
      if (insp) insp.hidden = false;
      if (empty) empty.hidden = true;
      if (hint) hint.hidden = false;
      if (delBtn) delBtn.hidden = false;
      if (dupBtn) dupBtn.hidden = false;
      if (lampBox) lampBox.hidden = true;
      if (objBox) objBox.hidden = false;
      if (lampG) lampG.hidden = true;
      const isBody = sel.kind === 'body';
      const isRock = sel.kind === 'rock';
      if (title) title.textContent = 'Objets';
      if (hint) hint.textContent = isRock
        ? 'Glisser pour déplacer. Taille : rayon.'
        : 'Glisser pour déplacer.';
      if (ratioLab) ratioLab.style.display = isBody ? '' : 'none';
      if (ratioHint) ratioHint.style.display = isBody ? '' : 'none';
      if (sizeLab) sizeLab.style.display = (isBody || isRock) ? '' : 'none';
      if (tapLab) tapLab.style.display = 'none';
      inspLock = true;
      if (isBody){
        const b = sim.bodies[sel.index];
        if (b){
          syncRatioControl(iRatio, vRatio, b.ratio, '2d', ratioHint);
          if (iSize) iSize.value = String(Math.round(b.r));
          if (vSize) vSize.textContent = String(Math.round(b.r));
        }
      } else {
        iRatio?.classList.remove('ratio-preserved');
        if (isRock){
          const r = sim.obst[sel.index * 4 + 2];
          if (iSize) iSize.value = String(Math.round(r));
          if (vSize) vSize.textContent = String(Math.round(r));
        }
      }
      paintPick();
      inspLock = false;
      paintFloat();
    };
    const applyObjInsp = (fields: { ratio?: boolean; size?: boolean } | Event = {}) => {
      const which = fields instanceof Event ? {} : fields;
      if (inspLock || !sel || sel.kind === 'light') return;
      const id = selectedObjectId();
      const before = id ? sceneObject(id) : undefined;
      const field = which.ratio ? 'ratio' : which.size ? 'size' : sel.kind;
      let restartModify = false;
      if (id && before) {
        const next = beginInspectorField(inspModify, id, field, modifySnapshot(before), editHistory);
        inspModify = next.gesture;
        restartModify = next.restart;
      }
      if (sel.kind === 'body'){
        const b = sim.bodies[sel.index];
        if (!b) return;
        let wrote = false;
        if (which.ratio && iRatio){
          if (applyBodyInspectorField(b, 'ratio', iRatio.value, '2d').wrote) wrote = true;
          syncRatioControl(iRatio, vRatio, b.ratio, '2d', ratioHint);
        }
        if (which.size && iSize){
          if (applyBodyInspectorField(b, 'size', iSize.value, '2d').wrote) wrote = true;
          if (vSize) vSize.textContent = String(Math.round(b.r));
        }
        if (wrote) {
          const gpu = sim as { _bodyDirty?: boolean };
          if ('_bodyDirty' in gpu) gpu._bodyDirty = true;
          scheduleScene();
          paintFloat();
        }
      } else if (sel.kind === 'rock' && iSize){
        const i = sel.index;
        if (i < 0 || i >= sim.obstN) return;
        const r = Math.min(56, Math.max(10, parseFloat(iSize.value) || sim.obst[i * 4 + 2]));
        sim.obst[i * 4 + 2] = r;
        sim._rockDirty = true;
        if (vSize) vSize.textContent = String(Math.round(r));
        scheduleScene();
      }
      if (inspModify) {
        const after = sceneObject(inspModify.id);
        commitInspectorField(
          inspModify,
          after ? modifySnapshot(after) : undefined,
          restartModify,
          {
            endCoalesce: () => editHistory.endCoalesce(),
            beginCoalesce: key => editHistory.beginCoalesce(key),
            pushModify: (itemId, from, to) => pushAndSync({ type: 'modify', id: itemId, from, to }),
          },
        );
      }
    };
    iRatio?.addEventListener('input', () => applyObjInsp({ ratio: true }), so);
    iSize?.addEventListener('input', () => applyObjInsp({ size: true }), so);
    const endInspModify = () => { inspModify = clearInspectorField(editHistory); };
    for (const el of [iRatio, iSize, iInt, iDir, iCone, iCol, iKind]) {
      el?.addEventListener('pointerup', endInspModify, so);
      el?.addEventListener('change', endInspModify, so);
    }
    pick?.addEventListener('change', () => {
      if (inspLock) return;
      selectObj(parseSceneItemKey(pick.value));
    }, so);
    document.getElementById('insp_del')?.addEventListener('click', () => { if (sel) deleteSel(); }, so);
    hideInsp();
    lampHandle?.addEventListener('pointerdown', ev => {
      const i = selectedLight();
      if (i < 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      grabLight = i;
      grabLightMode = 'aim';
      lampHandle.setPointerCapture(ev.pointerId);
    }, so);
    lampG?.addEventListener('wheel', ev => {
      if (selectedLight() < 0) return;
      ev.preventDefault();
      rotateLight(selectedLight(), ev.deltaY * 0.0035);
    }, { passive: false, signal });
  }
  const updateLampOverlay = () => {
    const lampG = document.getElementById('lampgizmo');
    const lampSvg = document.getElementById('lampgizmoSvg') as unknown as SVGElement | null;
    const lampHandle = document.getElementById('lamp-handle') as HTMLButtonElement | null;
    if (!lampG || !lampSvg || !lampHandle) return;
    if (sel?.kind !== 'light' || sel.index < 0 || sel.index >= lightN || lightKindOf(lights, sel.index) !== 'spot'){
      lampG.hidden = true;
      return;
    }
    const i = sel.index;
    const [lx, ly] = lightXY(i);
    const [hx, hy] = aimHandlePos(lights, i);
    const [sx, sy] = simToScreen2D(lx, ly, ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY);
    const [shx, shy] = simToScreen2D(hx, hy, ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY);
    const [ax, ay] = lightAimOf(lights, i);
    const cone = lights[i * LIGHT_STRIDE + LIGHT_SLOT.cone] || 32;
    const wings = coneWings(ax, ay, cone, AIM_LEN);
    const w1 = simToScreen2D(lx + wings[0][0], ly + wings[0][1], ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY);
    const w2 = simToScreen2D(lx + wings[1][0], ly + wings[1][1], ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY);
    lampG.hidden = false;
    lampHandle.style.left = shx + 'px';
    lampHandle.style.top = shy + 'px';
    lampSvg.setAttribute('width', '1');
    lampSvg.setAttribute('height', '1');
    lampSvg.innerHTML =
      `<line x1="${sx}" y1="${sy}" x2="${shx}" y2="${shy}" stroke="#8fe3ff" stroke-width="2.2" stroke-linecap="round"/>` +
      `<line x1="${sx}" y1="${sy}" x2="${w1[0]}" y2="${w1[1]}" stroke="#8fe3ff" stroke-width="1.2" stroke-dasharray="5 4" opacity=".7"/>` +
      `<line x1="${sx}" y1="${sy}" x2="${w2[0]}" y2="${w2[1]}" stroke="#8fe3ff" stroke-width="1.2" stroke-dasharray="5 4" opacity=".7"/>`;
  };
  const gizmoAnchor2D = createSmoothAnchor(15);
  const inspAnchor2D = createSmoothAnchor(7.2);
  let lastGizmoMs2D = performance.now();
  const updateGizmo = () => {
    refreshSceneList();
    const now = performance.now();
    const dtSec = Math.min(0.05, Math.max(0.001, (now - lastGizmoMs2D) * 0.001));
    lastGizmoMs2D = now;
    const el = gizmoEl();
    const inspEl = document.getElementById('insp');
    if (!sel){
      gizmoAnchor2D.reset();
      hideGizmo(el);
      resetFloatingInspector(inspEl, inspAnchor2D);
      updateLampOverlay();
      return;
    }
    let wx = 0, wy = 0, r = 18;
    if (sel.kind === 'light'){
      if (sel.index < 0 || sel.index >= lightN){ selectObj(null); return; }
      wx = lights[sel.index * LIGHT_STRIDE];
      wy = lights[sel.index * LIGHT_STRIDE + 1];
      r = 18;
    } else if (sel.kind === 'rock'){
      if (sel.index < 0 || sel.index >= sim.obstN){ selectObj(null); return; }
      wx = sim.obst[sel.index * 4];
      wy = sim.obst[sel.index * 4 + 1];
      r = sim.obst[sel.index * 4 + 2];
    } else {
      const b = sim.bodies[sel.index];
      if (!b){ selectObj(null); return; }
      wx = b.x; wy = b.y; r = b.r;
    }
    const [sx, sy] = simToScreen2D(wx, wy, ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY);
    const sz = gizmoSize2D(r, ren.viewZoom);
    const key = sceneItemKey(sel);
    placeSmoothGizmo(el, gizmoAnchor2D, sx, sy, sz, key, dtSec, { axes: 2 });
    const panelEl = document.getElementById('panel');
    const rightRes = panelEl && !panelEl.classList.contains('closed') ? (panelEl.offsetWidth + 24) : 16;
    placeFloatingInspector(inspEl, inspAnchor2D, sx, sy, sz * 0.5, key, dtSec, { rightReserved: rightRes });
    updateLampOverlay();
  };
  const setTool = (next: Tool) => {
    if (next !== 'interact') abortStir();
    tool = next;
    placeMode = next === 'rock';
    if (next !== 'light') grabLight = -1;
    if (next === 'light' && lightKind && lightKind.value === 'dir'){
      lightKind.value = 'spot';
      syncLightUi();
    }
    document.querySelectorAll('#tools [data-tool]').forEach(b => {
      const active = (b as HTMLElement).dataset.tool === next;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const hud = document.getElementById('hud');
    if (hud) {
      hud.textContent = next === 'interact'
        ? interactHudForScene(window.__scene2d?.()?.id)
        : toolHudMessage(next);
    }
    syncToolChrome(next);
    syncCursor();
    publishScene();
  };
  document.getElementById('tools')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest('button[data-tool]') as HTMLButtonElement | null;
    if (!btn?.dataset.tool) return;
    if (btn.dataset.dim === '3d') return;
    setTool(btn.dataset.tool as Tool);
  }, so);
  lightKind?.addEventListener('change', () => {
    if (lightKind.value === 'dir'){
      if (tool === 'light') setTool('interact');
      return;
    }
    setTool('light');
  }, so);
  const isHand = () => handMode || spaceHeld;
  const isFieldTarget = (t: EventTarget | null) => isEditableKeyboardTarget(t);
  const syncCursor = () => {
    canvas.style.cursor = panning ? 'grabbing' : (isHand() ? 'grab' : tool === 'select' ? 'default' : 'crosshair');
  };
  const toSimX = (sx: number) => screenToSim2D(sx, 0, ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY)[0];
  const toSimY = (sy: number) => screenToSim2D(0, sy, ren.viewCx, ren.viewCy, ren.viewZoom, ren.viewPanX, ren.viewPanY)[1];
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); }, so);
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (sel?.kind === 'light' && sel.index >= 0 && sel.index < lightN){
      rotateLight(sel.index, e.deltaY * 0.0035);
      return;
    }
    if (tool === 'light'){
      const wx = toSimX(e.clientX), wy = toSimY(e.clientY);
      const i = nearestLight(wx, wy, 80);
      if (i >= 0){
        rotateLight(i, e.deltaY * 0.0035);
        return;
      }
    }
    const z0 = ren.viewZoom;
    const z1 = Math.min(4, Math.max(0.5, z0 * Math.exp(-e.deltaY * 0.0015)));
    if (z1 === z0) return;
    const wx = toSimX(e.clientX), wy = toSimY(e.clientY);
    ren.viewZoom = z1;
    if (Math.abs(z1 - 1) < 1e-3){ ren.viewCx = 0; ren.viewCy = 0; scheduleView(); return; }
    ren.viewCx = (wx * z1 - e.clientX) / (z1 - 1);
    ren.viewCy = (wy * z1 - e.clientY) / (z1 - 1);
    scheduleView();
  }, { passive: false, signal });
  addEventListener('pointermove', ev => {
    if (grabLight >= 0 && grabLightMode === 'aim' && (ev.buttons & 1)){
      setLightAim(grabLight, toSimX(ev.clientX), toSimY(ev.clientY));
    }
  }, so);
  canvas.addEventListener('pointermove', ev => {
    if (stirPointerId !== null && stirPointerId !== ev.pointerId) return;
    if (panning){
      ren.viewPanX += ev.clientX - lastPanX;
      ren.viewPanY += ev.clientY - lastPanY;
      lastPanX = ev.clientX;
      lastPanY = ev.clientY;
      scheduleView();
      abortStir();
      return;
    }
    const nx = toSimX(ev.clientX), ny = toSimY(ev.clientY);
    if (grabBody){
      grabBody.tx = nx - grabDX;
      grabBody.ty = ny - grabDY;
      grabBody.x = grabBody.tx;
      grabBody.y = grabBody.ty;
      sim._solid2Dirty = true;
      const gpu = sim as { _bodyDirty?: boolean };
      if ('_bodyDirty' in gpu) gpu._bodyDirty = true;
    }
    if (grabRock >= 0 && grabRock < sim.obstN && (ev.buttons & 1)){
      sim.obst[grabRock * 4] = nx;
      sim.obst[grabRock * 4 + 1] = ny;
      sim.rockHeld = grabRock;
      sim._rockDirty = true;
    }
    sim.mouse.x = nx; sim.mouse.y = ny;
    stirCommand.setPose({ x: nx, y: ny, radius: sim.mR, force: stirCommand.isLive ? 1 : 0 });
    const draggingObject = !!(grabBody || grabLight >= 0 || grabRock >= 0);
    if ((draggingObject || isHand()) && (stirCommand.isLive || stirPointerId !== null)) abortStir();
    else if (stirPointerId === ev.pointerId && !paused) {
      if (lastMX !== null && lastMY !== null) {
        stirCommand.addWorldDelta([nx - lastMX, ny - lastMY]);
      }
    }
    if (grabLight >= 0 && (ev.buttons & 1)){
      if (grabLightMode === 'aim') setLightAim(grabLight, nx, ny);
      else {
        lights[grabLight * LIGHT_STRIDE] = nx;
        lights[grabLight * LIGHT_STRIDE + 1] = ny;
        syncLights();
      }
    }
    lastMX = nx; lastMY = ny;
    if (placeMode && lastDown){
      const k = Math.max(0, sim.obstN - 1);
      if (sim.obstN > 0 && ev.buttons & 1){
        sim.obst[k*4] = nx; sim.obst[k*4+1] = ny;
        sim.rockHeld = k;
        sim._rockDirty = true;
      }
    }
  }, so);
  let lastDown = false;
  let grabBody: import('./sim').Body2D | null = null, grabDX = 0, grabDY = 0;
  canvas.addEventListener('pointerdown', ev => {
    if (stirPointerId !== null && stirPointerId !== ev.pointerId) return;
    lastDown = true;
    if (isHand() || ev.button === 1){
      panning = true;
      lastPanX = ev.clientX;
      lastPanY = ev.clientY;
      abortStir();
      canvas.setPointerCapture(ev.pointerId);
      syncCursor();
      ev.preventDefault();
      return;
    }
    const sx = toSimX(ev.clientX), sy = toSimY(ev.clientY);
    if (sel?.kind === 'light' && tool !== 'erase'){
      const h = nearestHandle(sx, sy, 32);
      if (h === sel.index){
        grabLight = h;
        grabLightMode = 'aim';
        setLightAim(h, sx, sy);
        return;
      }
    }
    if (tool === 'light'){
      if (ev.button === 2){
        const i = nearestLight(sx, sy, 48);
        if (i >= 0) {
          const id = lightIds[i];
          const object = id ? sceneObject(id) : undefined;
          removeLight(i);
          if (object) pushAndSync({ type: 'remove', object });
          selectObj(sel);
        }
        return;
      }
      const handle = nearestHandle(sx, sy, 20);
      if (handle >= 0){
        grabLight = handle;
        grabLightMode = 'aim';
        setLightAim(handle, sx, sy);
        selectObj({ kind: 'light', index: handle });
        return;
      }
      const near = nearestLight(sx, sy, 28);
      if (near >= 0){
        grabLight = near;
        grabLightMode = 'move';
        selectObj({ kind: 'light', index: near });
        beginObjectDrag(lightIds[near] ?? null);
        return;
      }
      grabLight = addLight(sx, sy);
      grabLightMode = 'aim';
      selectObj({ kind: 'light', index: grabLight });
      return;
    }
    if (tool === 'duck'){
      sim.dropBody(1, sx, sy);
      selectObj({ kind: 'body', index: sim.bodies.length - 1 });
      noteUserAddBody();
      scheduleScene();
      return;
    }
    if (tool === 'ball'){
      sim.dropBody(0, sx, sy);
      selectObj({ kind: 'body', index: sim.bodies.length - 1 });
      noteUserAddBody();
      scheduleScene();
      return;
    }
    if (tool === 'erase'){
      const hit = pick2D(sx, sy);
      if (hit){
        selectObj(hit);
        deleteSel();
      }
      return;
    }
    if (tool === 'select' || tool === 'interact'){
      // En mode « agiter », cliquer un objet le sélectionne et le saisit aussi
      // (« clic objet : gizmo » dans le HUD) ; le vide agite l'eau.
      const hit = pick2D(sx, sy);
      if (hit){
        selectObj(hit);
        if (hit.kind === 'body'){
          const b = sim.bodies[hit.index];
          grabBody = b; grabDX = sx - b.x; grabDY = sy - b.y;
          b.tx = sx - grabDX; b.ty = sy - grabDY;
          beginObjectDrag(ensureBodyId(b));
        } else if (hit.kind === 'light'){
          grabLight = hit.index;
          grabLightMode = 'move';
          beginObjectDrag(lightIds[hit.index] ?? null);
        } else {
          grabRock = hit.index;
          sim.rockHeld = hit.index;
          beginObjectDrag(rockIds[hit.index] ?? null);
        }
        abortStir();
        return;
      }
      selectObj(null);
      if (tool === 'interact' && ev.button === 0 && !paused && !isHand()) {
        stirPointerId = ev.pointerId;
        try { canvas.setPointerCapture(ev.pointerId); } catch { /* déjà capturé */ }
        lastMX = sx; lastMY = sy;
        stirCommand.setPose({ x: sx, y: sy, radius: sim.mR, force: 1 });
        stirCommand.begin();
      }
      return;
    }
    if (placeMode && sim.obstN < MAX_ROCKS){
      const existing = pick2D(sx, sy);
      if (existing?.kind === 'rock'){
        selectObj(existing);
        grabRock = existing.index;
        sim.rockHeld = existing.index;
        beginObjectDrag(rockIds[existing.index] ?? null);
        return;
      }
      const r = ev.clientY < H * 0.5 ? 34 : 48;
      addRock2D(sx, sy, r + (Math.random()*14|0));
      selectObj({ kind: 'rock', index: sim.obstN - 1 });
      scheduleScene();
    }
  }, so);
  const endStirPointer = (reason: 'release' | 'abort', pointerId?: number) => {
    if (pointerId != null && stirPointerId != null && pointerId !== stirPointerId) return;
    lastMX = lastMY = null;
    if (reason === 'abort') abortStir();
    else {
      stirPointerId = null;
      stirCommand.release();
    }
  };
  const releaseObjectGrabs = () => {
    grabLight = -1;
    grabRock = -1;
    sim.rockHeld = -1;
    if (grabBody){ grabBody.tx = null; grabBody.ty = null; grabBody = null; }
  };
  addEventListener('pointerup', ev => {
    finishObjectDrag('commit');
    lastDown = false;
    panning = false;
    releaseObjectGrabs();
    endStirPointer('release', ev.pointerId);
    syncCursor();
    scheduleScene();
  }, so);
  addEventListener('pointercancel', ev => {
    finishObjectDrag('abort');
    lastDown = false;
    panning = false;
    releaseObjectGrabs();
    endStirPointer('abort', ev.pointerId);
    syncCursor();
    scheduleScene();
  }, so);
  canvas.addEventListener('lostpointercapture', ev => {
    if (stirPointerId !== null) endStirPointer('abort', ev.pointerId);
  }, so);
  addEventListener('blur', () => {
    finishObjectDrag('abort');
    releaseObjectGrabs();
    endStirPointer('abort');
  }, so);
  document.addEventListener('visibilitychange', () => {
    clock.update(performance.now(), !paused && !document.hidden, playback.scale());
    if (document.hidden) {
      finishObjectDrag('abort');
      releaseObjectGrabs();
      endStirPointer('abort');
    }
    hearWorld(0);
  }, so);
  canvas.addEventListener('pointerleave', () => {
    if (stirPointerId === null) lastMX = null;
  }, so);
  const markSolids2 = () => {
    sim._solid2Dirty = true;
    const gpu = sim as { _bodyDirty?: boolean };
    if ('_bodyDirty' in gpu) gpu._bodyDirty = true;
  };
  const aim2D = () => {
    const fallbackX = (sim.tank.L + sim.tank.R) * 0.5;
    const fallbackY = (sim.tank.top + sim.tank.floor) * 0.5;
    return {
      x: sim.mouse.x > -1e3 ? sim.mouse.x : fallbackX,
      y: sim.mouse.y > -1e3 ? sim.mouse.y : fallbackY,
    };
  };
  const selectedWorld2 = (): { x: number; y: number } | null => {
    if (!sel) return null;
    if (sel.kind === 'light') return { x: lights[sel.index * LIGHT_STRIDE], y: lights[sel.index * LIGHT_STRIDE + 1] };
    if (sel.kind === 'rock') return { x: sim.obst[sel.index * 4], y: sim.obst[sel.index * 4 + 1] };
    const b = sim.bodies[sel.index];
    return b ? { x: b.x, y: b.y } : null;
  };
  const dropRockAt = (sx: number, sy: number) => {
    const i = addRock2D(sx, sy, 40);
    if (i < 0) return;
    selectObj({ kind: 'rock', index: i });
    scheduleScene();
  };
  addEventListener('keydown', e => {
    if (isSceneShortcutSuppressed(e.target)) return;
    if (isFieldTarget(e.target)) return;
    if (e.code === 'Space'){
      if (isButtonLikeKeyboardTarget(e.target)) return;
      e.preventDefault();
      if (!e.repeat){ spaceHeld = true; abortStir(); syncCursor(); }
      return;
    }
    const action = resolveKeyboardAction(
      { code: e.code, repeat: e.repeat, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey },
      { mode: '2d', swim: false, hasSelection: !!sel, paused },
    );
    if (action.type === 'undo') { e.preventDefault(); undoEdit(); return; }
    if (action.type === 'redo') { e.preventDefault(); redoEdit(); return; }
    if (action.type === 'duplicate') { e.preventDefault(); duplicateSelected(); return; }
    if (action.type === 'ignore') return;
    if (action.type === 'hand') {
      handMode = !handMode;
      if (handMode) abortStir();
      (document.getElementById('hud') as HTMLElement).textContent = handMode
        ? HUD_HAND
        : toolHudMessage(tool);
      syncCursor();
      return;
    }
    if (action.type === 'escape') {
      e.preventDefault();
      finishObjectDrag('abort');
      releaseObjectGrabs();
      abortStir();
      selectObj(null);
      return;
    }
    if (action.type === 'stir') {
      e.preventDefault();
      if (paused) return;
      const aim = aim2D();
      pulseAimedStirIntent2D(stirCommand, {
        kind: 'stir', x: aim.x, y: aim.y, dx: action.dx, dy: action.dy, radius: sim.mR,
      });
      return;
    }
    if (action.type === 'place') {
      if (e.repeat || action.object === 'pour') return;
      e.preventDefault();
      const aim = aim2D();
      const dropY = action.object === 'duck' || action.object === 'ball'
        ? Math.max(40, sim.tank.top - 30)
        : aim.y;
      applyNumericPlaceIntent2D({ kind: 'place', object: action.object, x: aim.x, y: dropY }, (object, x, y) => {
        if (object === 'duck' || object === 'ball') {
          sim.dropBody(object === 'duck' ? 1 : 0, x, y);
          selectObj({ kind: 'body', index: sim.bodies.length - 1 });
          noteUserAddBody();
          scheduleScene();
          return;
        }
        if (object === 'rock') {
          dropRockAt(x, y);
          return;
        }
        const i = addLight(x, y);
        selectObj({ kind: 'light', index: i });
      });
      return;
    }
    if (action.type === 'pan-view') {
      e.preventDefault();
      const cam = applyCameraNavIntent2D(
        { panX: ren.viewPanX, panY: ren.viewPanY, zoom: ren.viewZoom },
        { kind: 'camera', panX: action.dx, panY: action.dy },
      );
      ren.viewPanX = cam.panX;
      ren.viewPanY = cam.panY;
      scheduleView();
      return;
    }
    if (action.type === 'recenter') {
      e.preventDefault();
      const cam = applyCameraNavIntent2D(
        { panX: ren.viewPanX, panY: ren.viewPanY, zoom: ren.viewZoom },
        { kind: 'camera', recenter: true },
      );
      ren.viewZoom = 1;
      ren.viewCx = 0;
      ren.viewCy = 0;
      ren.viewPanX = 0;
      ren.viewPanY = 0;
      if (!cam.recenter) {
        ren.viewPanX = cam.panX;
        ren.viewPanY = cam.panY;
      }
      scheduleView();
      return;
    }
    if (action.type === 'focus') {
      e.preventDefault();
      const p = selectedWorld2();
      if (!p) return;
      const z = Math.max(ren.viewZoom, 0.001);
      ren.viewPanX = W * 0.5 - ((p.x - ren.viewCx) * z + ren.viewCx);
      ren.viewPanY = H * 0.5 - ((p.y - ren.viewCy) * z + ren.viewCy);
      scheduleView();
      return;
    }
    if (action.type === 'nudge') {
      e.preventDefault();
      if (!sel) return;
      const id = selectedObjectId();
      const before = id ? sceneObject(id) : undefined;
      const from = before ? copyPose(before.position) : null;
      if (sel.kind === 'body') {
        const b = sim.bodies[sel.index];
        if (!b) return;
        b.x += action.dx;
        b.y += action.dy;
        markSolids2();
      } else if (sel.kind === 'rock') {
        sim.obst[sel.index * 4] += action.dx;
        sim.obst[sel.index * 4 + 1] += action.dy;
        sim._rockDirty = true;
      } else {
        lights[sel.index * LIGHT_STRIDE] += action.dx;
        lights[sel.index * LIGHT_STRIDE + 1] += action.dy;
        syncLights();
      }
      fillObjInsp();
      if (sel.kind === 'light') fillInsp(sel.index);
      scheduleScene();
      if (id && from) {
        const after = sceneObject(id);
        if (after && !posesEqual(from, after.position)) {
          editHistory.beginCoalesce(`move:${id}`);
          pushAndSync({ type: 'move', id, from, to: copyPose(after.position) });
        }
      }
      return;
    }
    if (action.type === 'rotate') {
      e.preventDefault();
      if (!sel) return;
      const id = selectedObjectId();
      const before = id ? sceneObject(id) : undefined;
      if (sel.kind === 'body') {
        const b = sim.bodies[sel.index];
        if (!b) return;
        b.ang += action.delta;
        markSolids2();
      } else if (sel.kind === 'light') {
        rotateLight(sel.index, action.delta);
      }
      fillObjInsp();
      scheduleScene();
      if (id && before && (before.kind === 'ball' || before.kind === 'duck')) {
        const after = sceneObject(id);
        if (after && (after.kind === 'ball' || after.kind === 'duck') && after.angle !== before.angle) {
          editHistory.beginCoalesce(`rotate:${id}`);
          pushAndSync({ type: 'rotate', id, from: before.angle ?? 0, to: after.angle ?? 0 });
        }
      } else if (id && before?.kind === 'light') {
        const after = sceneObject(id);
        if (after?.kind === 'light') {
          editHistory.beginCoalesce(`modify:${id}`);
          pushAndSync({ type: 'modify', id, from: { aim: before.aim }, to: { aim: after.aim } });
        }
      }
      return;
    }
    if (action.type === 'clear-rocks') {
      const from = captureSceneDocument();
      sim.obstN = 0;
      sim.obst.fill(0);
      sim.obstVel.fill(0);
      rockIds.length = 0;
      sim._rockDirty = true;
      if (sel?.kind === 'rock') selectObj(null);
      scheduleScene();
      const to = captureSceneDocument();
      if (from.objects.some(object => object.kind === 'rock')) {
        pushAndSync({ type: 'import', from, to, restoreCamera: false });
      }
      return;
    }
    if (action.type === 'delete' && sel) {
      e.preventDefault();
      deleteSel();
    }
  }, so);
  addEventListener('keyup', e => {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      editHistory.endCoalesce();
    }
    if (e.code !== 'Space') return;
    const targets = [e.target, document.activeElement, ...e.composedPath()];
    if (e.defaultPrevented || e.isComposing || isSceneShortcutSuppressed(e.target)
      || targets.some(target => isEditableKeyboardTarget(target) || isButtonLikeKeyboardTarget(target))) return;
    e.preventDefault();
    spaceHeld = false;
    if (panning && !handMode) panning = false;
    syncCursor();
  }, so);

  const pack: Float32Array<ArrayBuffer> = new Float32Array(CAP2D_MAX * 4);
  let time = 0;
  let lastCpuSolveMs = 0;
  let lastPhysicsEncodeMs = 0;
  let lastInkRefusal = '';
  function publishInkAdmission(){
    const state = ren.inkAppearance;
    const reason = state.requested && !state.effective ? state.pending ? 'pending' : state.reason ?? 'support' : '';
    if (reason === lastInkRefusal) return;
    const previous = lastInkRefusal;
    lastInkRefusal = reason;
    if (reason) {
      const copy: Record<string, string> = {
        'unsupported-lighting': 'cet éclairage reste à qualifier',
        'unsupported-geometry': 'ces objets restent à qualifier',
        support: 'le champ ne couvre pas ce trajet',
        unresolved: 'le trajet dépasse le budget optique',
        budget: 'le champ dépasse le budget mémoire',
        allocation: 'la préparation du champ a échoué',
        stale: 'la scène a changé pendant la préparation',
        aborted: 'la préparation a été interrompue',
      };
      const hud = document.getElementById('hud');
      if (hud) hud.textContent = reason === 'pending' ? 'Encre en préparation.' : 'Encre indisponible : ' + (copy[reason] ?? reason) + '.';
    } else if (previous) describeScene();
  }

  function renderCurrent(maxPass = 99){
    fx[FX_SLOT.tapOn] = sim.tap.on ? 1 : 0;
    fx[FX_SLOT.tapX] = sim.W * sim.tap.x;
    let data = null;
    if (sim.gpu) (sim as SimGPU).setViewMode(viewMode);
    else { (sim as Sim).packInto(pack, viewMode); data = pack as Float32Array<ArrayBuffer>; }
    const solids = sim.gpu ? null : (sim as Sim).solidPack();
    ren.frame(data, sim.N, time, isoV, sim.mouse, maxPass, sim.obst, sim.obstN, fx, sim.geoPack(), sim.bodyPack(), sim.bodies.length, solids);
    publishInkAdmission();
    publishDiffusionRefusal();
    submittedFrameCount++;
    lastFrameAt = performance.now();
    updateGizmo();
  }

  /** Avance `steps` ticks physiques (FRAME_DT chacun) puis rend une image.
   *  L’agitation est consommée une fois par tick, pas par événement ni par sous-pas. */
  function frameOnce(maxPass = 99, steps = 1){
    const ticks = Math.max(0, Math.min(steps | 0, MAX_CATCH_UP_TICKS));
    const sdt = FRAME_DT / substeps;
    requireMaterialBatch(ticks * substeps, sdt);
    const solveStarted = performance.now();
    let frameSplash = 0;
    for (let t = 0; t < ticks; t++){
      if (splashPending) {
        splashPending = false;
        const radius = Math.min(110, (sim.tank.R - sim.tank.L) * 0.2);
        const level = sim.tank.floor - sim.N * S * S / Math.max(sim.tank.R - sim.tank.L, 1);
        const impulse = { center: [(sim.tank.L + sim.tank.R) * 0.5, Math.min(sim.tank.floor - 8, level + radius * 0.35)], radius, strength: 650 };
        if (splashGpu) {
          const gpu = sim as SimGPU;
          splashGpu.apply(sim.N, gpu.pvBuf, gpu.aliveBuf, impulse);
        } else {
          const cpu = sim as Sim;
          for (let i = 0; i < cpu.N; i++) {
            const dv = splashVelocity([cpu.px[i], cpu.py[i]], impulse);
            cpu.vx[i] += dv[0]; cpu.vy[i] += dv[1];
          }
        }
        frameSplash += 65;
        syncFluidControls();
      }
      const sample = stirCommand.consume(FRAME_DT, physicsTickCount);
      frameSplash += Math.hypot(sample.impulse[0], sample.impulse[1]);
      applyStirCommand2D(sim.mouse, sample, stirControls.strength());
      physicsTickCount++;
      for (let ss = 0; ss < substeps; ss++){
        const right = piston.advance(sdt, { left: sim.tank.L, right: sim.tank.R });
        if (right !== sim.tank.R) {
          sim.tank.R = right;
          sim.tankCfg.w = (right - sim.tank.L) / sim.W;
          sim.tankCfg.cx = (right + sim.tank.L) / (2 * sim.W);
          setControlQuiet('o_tankW', sim.tankCfg.w * 100, 'v_tankW', v => `${Math.round(v)}%`);
          setControlQuiet('o_tankX', sim.tankCfg.cx * 100, 'v_tankX', v => `${Math.round(v)}%`);
        }
        const last = t === ticks - 1 && ss === substeps - 1;
        if (sim.gpu) (sim as SimGPU).step(sdt, last && !sim.materialEnabled);
        else sim.step(sdt);
        time += sdt;
      }
    }
    syncPistonControls();
    lastPhysicsEncodeMs = performance.now() - solveStarted;
    lastCpuSolveMs = sim.gpu ? 0 : lastPhysicsEncodeMs;
    hearWorld(frameSplash);
    renderCurrent(maxPass);
    // Encode M2 while the synchronous material source is available. The existing
    // telemetry read may reserve M1 only after this frame has borrowed it.
    if (sim.gpu && sim.materialEnabled && ticks > 0) (sim as SimGPU).pollFrameTelemetry();
  }

  const gpuFrameTimeoutMs = ren.softwareAdapter ? 30_000 : 5_000;
  const waitForGpu = (timeoutMs = gpuFrameTimeoutMs) => new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('GPU timeout')), timeoutMs);
    ren.device.queue.onSubmittedWorkDone().then(
      () => { window.clearTimeout(timer); resolve(); },
      error => { window.clearTimeout(timer); reject(error); },
    );
  });
  // Validate the candidate image before API/capture delivery. A rejected field
  // is latched by Renderer; its next frame is the complete historical image.
  const settleInkFrame = async (timeoutMs = gpuFrameTimeoutMs) => {
    const diffusion = await sim.refreshInkDiffusionDiagnostics(signal);
    if (diffusion.state === 'faulted') {
      const refusal: InkBatchRefusal = { ok: false, reason: 'faulted', detail: 'terminal' };
      rememberDiffusionRefusal(refusal);
      throw new InkBatchError(refusal);
    }
    await ren.refreshInkDiagnostics();
    // A poll may have coalesced an older staging copy; the frame lock now
    // prevents another encode, so one fresh read completes this exact image.
    if (ren.inkAppearance.pending) await ren.refreshInkDiagnostics();
    if (ren.inkFallbackRequired) {
      renderCurrent();
      await waitForGpu(timeoutMs);
    }
    publishInkAdmission();
  };
  const runFrameAndWait = async (run: () => void, timeoutMs = gpuFrameTimeoutMs,
    batch?: { steps: number; dt: number }) => {
    if (gpuFramePending) throw new Error('une frame GPU est déjà en cours');
    // Structural diffusion admission precedes flush, pause, or any frame effect.
    if (batch) {
      const admission = sim.preflightMaterialBatch(batch.steps, batch.dt);
      if (!admission.ok && admission.detail !== 'journal') {
        rememberDiffusionRefusal(admission);
        throw new InkBatchError(admission);
      }
    }
    gpuFramePending = true;
    let completed = false;
    const framesBefore = submittedFrameCount;
    try {
      if (sim.materialNeedsFlush) {
        const flushed = await sim.flushMaterialCommands(signal);
        if (!flushed.ok) throw new Error('Passive ink flush: ' + flushed.reason);
      }
      if (sim.materialBusy) throw new Error('Passive ink operation is in progress');
      if (batch) requireMaterialBatch(batch.steps, batch.dt);
      run();
      await waitForGpu(timeoutMs);
      await settleInkFrame(timeoutMs);
      if (lostReason || ren.lastErr || sim.lastErr) {
        throw new Error(lostReason || ren.lastErr || sim.lastErr || 'GPU error');
      }
      completed = true;
      if (!dead && submittedFrameCount > framesBefore) {
        completedFrameCount += submittedFrameCount - framesBefore;
        firstFrameAt ??= performance.now();
      }
    } finally {
      gpuFramePending = false;
      if (completed) flushDeferredResize();
    }
  };

  // Contrôle explicite réservé aux benchmarks Playwright : il permet de
  // séparer strictement les pas solveur du rendu et de la cadence rAF.
  window.__benchmark2D = {
    setPaused,
    async solveExact(dt: number, steps: number) {
      if (!sim.gpu) throw new Error('solveExact requiert le solveur WebGPU');
      if (!Number.isFinite(dt) || dt <= 0) throw new Error('dt benchmark invalide');
      if (!Number.isSafeInteger(steps) || steps < 0 || steps > 100_000) throw new Error('nombre de pas benchmark invalide');
      const firstAdmission = sim.preflightMaterialBatch(Math.min(steps, sim.materialEnabled ? 512 : Math.max(steps, 1)), dt);
      if (!firstAdmission.ok && firstAdmission.detail !== 'journal') {
        rememberDiffusionRefusal(firstAdmission);
        throw new InkBatchError(firstAdmission);
      }
      setPaused(true);
      const started = performance.now();
      if (steps === 0) await runFrameAndWait(() => {}, Math.max(gpuFrameTimeoutMs, 60_000));
      // Bounded batches allow an enabled material journal to drain between submissions.
      const batchSize = sim.materialEnabled ? 512 : Math.max(steps, 1);
      for (let base = 0; base < steps; base += batchSize) {
        const count = Math.min(batchSize, steps - base);
        await runFrameAndWait(() => {
          for (let i = 0; i < count; i++) {
            (sim as SimGPU).step(dt, false, base + i === steps - 1);
            time += dt;
          }
        }, Math.max(gpuFrameTimeoutMs, 60_000), { steps: count, dt });
      }
      const wallMs = performance.now() - started;
      const simulation = sim as SimGPU;
      const gpuPassTimings = steps > 0 ? await simulation.readGpuProfile() : null;
      return {
        dt,
        steps,
        simulatedSeconds: dt * steps,
        wallMs,
        gpuTimestampSupported: simulation.gpuTimestampSupported,
        gpuPassTimings: gpuPassTimings ?? [],
      };
    },
    async renderCurrent() {
      setPaused(true);
      await runFrameAndWait(() => renderCurrent(), Math.max(gpuFrameTimeoutMs, 30_000));
    },
  };

  // Development API operates through the real renderer and frame reservation.
  // It exposes owned pixels and state, never borrowed material/GPU buffers.
  const inkOperation = async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await withGpuFrameLock({ pending: () => gpuFramePending,
        setPending: value => { gpuFramePending = value; }, signal,
        capture: async () => {
          const value = await operation();
          if (dead || signal?.aborted) throw new DOMException('Scène fermée', 'AbortError');
          renderCurrent();
          await waitForGpu();
          await settleInkFrame();
          return value;
        },
      });
    } finally { flushDeferredResize(); }
  };
  window.__inkAppearance2D = {
    state: () => ({ ...ren.inkAppearance }),
    enable: async options => {
      await inkOperation(async () => {
        if (!sim.materialEnabled) {
          const enabled = await sim.enablePassiveInk(developmentInkProfile, signal);
          if (!enabled.ok) throw new Error('Passive ink activation: ' + enabled.reason);
        }
        await ren.enablePassiveInkRender(sim, options, signal);
      });
      return { ...ren.inkAppearance };
    },
    disable: async () => {
      // Cancel delivery immediately; resource retirement waits for capture leases.
      ren.disablePassiveInkRender();
      await inkOperation(async () => {});
    },
    inject: command => inkOperation(async () => {
      const accepted = sim.addInk(command);
      if (!accepted.ok) return accepted;
      return await sim.flushMaterialCommands(signal);
    }),
    setDiagnostic: mode => inkOperation(async () => {
      if (!Number.isInteger(mode) || mode < 0 || mode > 4) throw new Error('Vue encre invalide');
      ren.inkDiagnosticMode = mode;
    }),
    setView: view => inkOperation(async () => {
      if (![view.zoom, view.cx, view.cy, view.panX, view.panY].every(Number.isFinite) || view.zoom <= 0) {
        throw new Error('Vue monde invalide');
      }
      ren.viewZoom = view.zoom; ren.viewCx = view.cx; ren.viewCy = view.cy;
      ren.viewPanX = view.panX; ren.viewPanY = view.panY;
    }),
    capture: () => withGpuFrameLock({ pending: () => gpuFramePending,
      setPending: value => { gpuFramePending = value; }, signal,
      capture: async () => {
        renderCurrent();
        await waitForGpu();
        await settleInkFrame();
        return await ren.captureFrameRgba(signal);
      },
    }).finally(flushDeferredResize),
  };
  window.__inkDiffusion2D = {
    state: () => ({ ...sim.inkDiffusionState, refusal: diffusionRefusal ? { ...diffusionRefusal } : null }),
    preflight: (steps, dt) => sim.preflightMaterialBatch(steps, dt),
    retry: () => {
      const admission = sim.preflightMaterialBatch(MAX_CATCH_UP_TICKS * substeps, FRAME_DT / substeps);
      if (admission.ok) { diffusionRefusal = null; diffusionRefusalEpoch = null; describeScene(); }
      else rememberDiffusionRefusal(admission);
      return admission;
    },
    configure: async D => {
      if (!sim.materialEnabled) return { ok: false, reason: 'unsupported' };
      try {
        return await withGpuFrameLock({ pending: () => gpuFramePending,
          setPending: value => { gpuFramePending = value; }, signal,
          capture: async () => {
            const result = await ren.withInkMaterialConfiguration(sim,
              budget => sim.configureInkDiffusion(D, budget, signal), signal);
            if (result.ok) {
              diffusionRefusal = null;
              diffusionRefusalEpoch = null;
              renderCurrent();
              await waitForGpu();
              await settleInkFrame();
            }
            return result;
          },
        });
      } finally { flushDeferredResize(); }
    },
    diagnostics: () => sim.refreshInkDiffusionDiagnostics(signal),
    advance: async (dt, steps) => {
      if (!Number.isFinite(dt) || dt < 0 || !Number.isSafeInteger(steps) || steps < 0 || steps > 100_000) {
        throw new Error('Lot de diffusion invalide');
      }
      const admission = sim.preflightMaterialBatch(Math.min(steps, 512), dt);
      if (!admission.ok && admission.detail !== 'journal') {
        rememberDiffusionRefusal(admission);
        throw new InkBatchError(admission);
      }
      if (dt === 0 || steps === 0) return { ...sim.inkDiffusionState };
      setPaused(true);
      for (let base = 0; base < steps; base += 512) {
        const count = Math.min(512, steps - base);
        await runFrameAndWait(() => {
          for (let i = 0; i < count; i++) {
            if (sim.gpu) (sim as SimGPU).step(dt, false, base + i === steps - 1);
            else sim.step(dt);
            time += dt;
          }
          renderCurrent();
          if (sim.gpu) (sim as SimGPU).pollFrameTelemetry();
        }, Math.max(gpuFrameTimeoutMs, 60_000), { steps: count, dt });
      }
      return { ...sim.inkDiffusionState };
    },
    stepTicks: async ticks => {
      if (!Number.isInteger(ticks) || ticks < 1 || ticks > MAX_CATCH_UP_TICKS) throw new Error('Nombre de ticks invalide');
      await runFrameAndWait(() => frameOnce(99, ticks), gpuFrameTimeoutMs,
        { steps: ticks * substeps, dt: FRAME_DT / substeps });
      return { ...sim.inkDiffusionState };
    },
  };
  // A paused M2 image must also follow object and lighting edits.
  const dirtyInkImage = (event: Event) => {
    if (event instanceof PointerEvent && event.type === 'pointermove' && event.buttons === 0 && !panning) return;
    if (ren.inkAppearance.requested) renderDirty = true;
  };
  for (const event of ['input', 'change', 'pointermove', 'wheel', 'click', 'keydown']) {
    document.addEventListener(event, dirtyInkImage, so);
  }

  if (selftest !== null){
    await enableDevelopmentInk();
    const sp = new URLSearchParams(location.search);
    ren.debug = sp.has('scopes');
    ren.skipShadeDbg = sp.has('noshade');
    ren.onLost = r => { lostReason = String(r); dbg('DEVICE_LOST ' + r); };
    const nFrames = Math.min(Math.max(parseInt(selftest, 10) || 120, 1), 300);
    const stage = parseInt(sp.get('stage') || '99', 10);
    const warmupFrames = Math.min(Math.max(parseInt(sp.get('warmup') || '0', 10) || 0, 0), 300);
    const frameTimes: number[] = [];
    const cpuSolveTimes: number[] = [];
    const gpuPassSamples = new Map<string, number[]>();
    const recordGpuTimings = (prefix: string, timings: Awaited<ReturnType<Renderer['readGpuProfile']>>) => {
      for (const timing of timings ?? []){
        const name = `${prefix}.${timing.name}`;
        const samples = gpuPassSamples.get(name) ?? [];
        samples.push(timing.ms);
        gpuPassSamples.set(name, samples);
      }
    };
    const collectGpuProfile = async () => {
      if (sim.gpu) recordGpuTimings('sim', await (sim as SimGPU).readGpuProfile());
      recordGpuTimings('render', await ren.readGpuProfile());
    };
    const timedFrame = async (run: () => void) => {
      const started = performance.now();
      await runFrameAndWait(run);
      frameTimes.push(performance.now() - started);
      if (!sim.gpu) cpuSolveTimes.push(lastCpuSolveMs);
      await collectGpuProfile();
    };
    const readPhysical = async (): Promise<PhysicalState | null> => {
      try {
        return await Promise.race<PhysicalState | null>([
          Promise.resolve(sim.getPhysicalState()),
          new Promise(resolve => setTimeout(() => resolve(null), 5000)),
        ]);
      } catch {
        return null;
      }
    };
    for (let f = 0; f < warmupFrames; f++) await runFrameAndWait(() => frameOnce(stage));
    if (warmupFrames > 0) await collectGpuProfile();
    const initialPhysical = await readPhysical();
    if (sp.has('splash')){
      for (let f = 0; f < 90; f++){
        await timedFrame(() => frameOnce(stage));
      }
      const pts: number[][] = [];
      for (let k = 0; k <= 14; k++) pts.push([0.30 + 0.032 * k, 0.52 - 0.012 * k]);
      for (const p of pts){
        const x = p[0] * sim.W, y = p[1] * sim.H;
        stirCommand.abort();
        stirCommand.setPose({ x, y, radius: sim.mR, force: 1 });
        for (let r = 0; r < 5; r++){
          stirCommand.begin();
          stirCommand.addWorldDelta([900 * FRAME_DT, -260 * FRAME_DT]);
          await timedFrame(() => frameOnce(stage));
          stirCommand.release();
        }
      }
      stirCommand.abort();
      for (let f = 0; f < 18; f++){
        await timedFrame(() => frameOnce(stage));
      }
    } else {
      for (let f = 0; f < nFrames; f++){
        await timedFrame(() => frameOnce(stage));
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
    const finalPhysical = await readPhysical();
    const bodiesY = sim.gpu
      ? await Promise.race([
          (sim as SimGPU).readBodies(),
          new Promise(r => setTimeout(() => r('timeout'), ren.softwareAdapter ? 30_000 : 3_000)),
        ])
      : sim.bodies.map(b => [b.x|0, b.y|0, b.type]);
    const bodyReadError = bodiesY === 'timeout'
      ? 'body readback timeout'
      : !Array.isArray(bodiesY) && bodiesY && typeof bodiesY === 'object' && 'err' in bodiesY
        ? 'body readback: ' + String(bodiesY.err)
        : null;
    const finalError = ren.lastErr || sim.lastErr || lostReason || bodyReadError;
    const result = {
      ok: !finalError,
      error: finalError,
      simGpu: !!sim.gpu,
      constraintIterations: sim.iters,
      adaptiveIterations: sim.gpu ? (sim as SimGPU).adaptiveIterations : false,
      jacobiPingPong: sim.gpu ? (sim as SimGPU).optimizeJacobiPingPong : false,
      webgpu: !!navigator.gpu,
      bodiesY,
      N: sim.N,
      bw: ren.bw, bh: ren.bh,
      devErr: ren.lastErr,
      lost: lostReason,
      avgSpeed: +avgSpd.toFixed(1),
      frameTiming: summarizeTimings(frameTimes),
      frameTimes: frameTimes.map(value => +value.toFixed(3)),
      cpuSolveTiming: sim.gpu ? null : summarizeTimings(cpuSolveTimes),
      cpuSolveTimes: sim.gpu ? [] : cpuSolveTimes.map(value => +value.toFixed(3)),
      gpuTimestampSupported: ren.gpuTimestampSupported,
      gpuPassTiming: Object.fromEntries(
        [...gpuPassSamples].map(([name, samples]) => [name, summarizeTimings(samples)]),
      ),
      physical: {
        initial: initialPhysical,
        final: finalPhysical,
        drift: initialPhysical && finalPhysical
          ? measurePhysicalDrift(initialPhysical, finalPhysical)
          : null,
        densityError: 'densityErr' in sim ? sim.densityErr ?? null : null,
      },
      gpuStats,
      pixelStats,
      preset: {
        id: presetEl.value,
        controls: readPresetControls(QUALITY_PRESETS_2D[qualityPresetId(presetEl.value) ?? 'med']),
        effective: {
          particleCount: sim.N,
          maximumParticleCount: sim.maxN,
          substeps,
          blurIterations: ren.blurIterations,
          resolutionScale: resScale,
          dprCap,
        },
      },
    };
    dbg(JSON.stringify(result));
    window.__result = result;
    window.__done = true;
    return;
  }

  let lastT = performance.now();
  let fpsAcc = 0, fpsN = 0;
  const requestedFps = parseFloat(qs.get('fps') ?? '');
  // 60 fps sur GPU matériel : la trame 2D coûte ~3 ms GPU (voir ?prof), un
  // plafond à 30 rendait la scène au ralenti (un pas fixe par image affichée).
  const fpsCap = ren.softwareAdapter
    ? Math.min(Number.isFinite(requestedFps) && requestedFps > 0 ? requestedFps : 15, 15)
    : Math.min(Number.isFinite(requestedFps) && requestedFps > 0 ? requestedFps : 60, 60);
  window.__quality = () => ({ mode: '2d', preset: presetEl.value, automatic: autoQ, targetFps: fpsCap,
    automaticScale: autoScale, pending: !!resizeTimer || resizeDeferred, limited: ren.resolutionLimited,
    requested: { scale: resScale, dprCap, blur: requestedBlurPasses() },
    effective: { scale: Math.min(ren.bw / W, ren.bh / H) / Math.min(devicePixelRatio || 1, dprCap),
      dpr: Math.min(ren.bw / W, ren.bh / H),
      blur: ren.blurIterations, width: ren.bw, height: ren.bh } });
  let lastRun = 0;
  const urlOwnedControls = new Set<string>();
  if (requestedPreset) {
    urlOwnedControls.add('o_preset');
    for (const id of Object.keys(QUALITY_PRESETS_2D[requestedPreset])) urlOwnedControls.add(id);
  }
  if (Number.isSafeInteger(requestedParticleCount) && requestedParticleCount > 0) urlOwnedControls.add('o_pcount');
  attachPersist('pbody', '2d', undefined, signal, urlOwnedControls);
  restoreSceneDocument = (doc: SceneDocument, opts: { applyCamera: boolean; selectId?: string | null }) => {
    const live = documentToLiveCapture(doc);
    sceneDocId = doc.id;
    sceneSeed = doc.seed;
    sceneTitle = doc.title;
    sim.bodies.length = 0;
    for (const body of live.bodies) {
      const next = sim.dropBody(body.type, body.x, body.y, body.r);
      next.ratio = body.ratio;
      next.ang = body.angle ?? 0;
      next.id = body.id;
    }
    sim.obst.fill(0);
    sim.obstVel.fill(0);
    sim.obstN = 0;
    rockIds.length = 0;
    for (const rock of live.rocks) {
      if (sim.obstN >= MAX_ROCKS) break;
      const o = sim.obstN * 4;
      sim.obst[o] = rock.x;
      sim.obst[o + 1] = rock.y;
      sim.obst[o + 2] = rock.r;
      sim.obst[o + 3] = 0;
      sim.obstN++;
      if (rock.id) rockIds.push(rock.id);
    }
    syncPackedIds(rockIds, sim.obstN, 'rock', usedObjectIds());
    lights.fill(0);
    lightN = 0;
    lightIds.length = 0;
    for (const lamp of live.lights) {
      if (lightN >= MAX_LIGHTS) break;
      writeLight(lights, lightN, {
        x: lamp.x, y: lamp.y, kind: lamp.kind === 'spot' ? 'spot' : 'point',
        intensity: lamp.intensity, ax: lamp.ax, ay: lamp.ay, cone: lamp.cone,
        r: lamp.r, g: lamp.g, b: lamp.b,
      });
      if (lamp.id) lightIds.push(lamp.id);
      lightN++;
    }
    syncPackedIds(lightIds, lightN, 'light', usedObjectIds());
    syncLights();
    if (doc.tank.kind === '2d') {
      sim.tankCfg.w = doc.tank.width;
      sim.tankCfg.h = doc.tank.height;
      sim.tankCfg.cx = doc.tank.centerX;
      sim.applyTank();
      setControlQuiet('o_tankW', Math.round(doc.tank.width * 100), 'v_tankW', v => `${v}%`);
      setControlQuiet('o_tankH', Math.round(doc.tank.height * 100), 'v_tankH', v => `${v}%`);
      setControlQuiet('o_tankX', Math.round(doc.tank.centerX * 100), 'v_tankX', v => `${v}%`);
    }
    if (doc.simulation?.gravity != null) {
      TUNE.grav = doc.simulation.gravity;
      setControlQuiet('o_grav', doc.simulation.gravity, 'v_grav');
    }
    if (doc.simulation?.waterFill != null) {
      waterFrac = doc.simulation.waterFill;
      setControlQuiet('o_water', Math.round(doc.simulation.waterFill * 100), 'v_water', v => `${v}%`);
    }
    if (doc.simulation?.particleCount != null) {
      sim.maxN = doc.simulation.particleCount;
      setControlQuiet('o_pcount', doc.simulation.particleCount, 'v_pcount');
    }
    if (opts.applyCamera && doc.camera?.kind === '2d') {
      ren.viewZoom = doc.camera.zoom;
      ren.viewCx = doc.camera.cx;
      ren.viewCy = doc.camera.cy;
      ren.viewPanX = doc.camera.panX;
      ren.viewPanY = doc.camera.panY;
    }
    const gpu = sim as { _bodyDirty?: boolean };
    if ('_bodyDirty' in gpu) gpu._bodyDirty = true;
    sim._rockDirty = true;
    if (opts.selectId !== undefined) selectObj(selectionFromId(reconcileSelection(opts.selectId, doc)));
    else selectObj(null);
    refreshSceneList();
  };
  const qsView = qs.has('zoom') || qs.has('zx') || qs.has('zy');
  const guidedId = parseGuidedExperienceId(location.search);
  const urlScene = parseScene2dId(location.search);
  const persist = attachSceneDocumentPersist(
    '2d',
    captureSceneDocument,
    doc => restoreSceneDocument(doc, { applyCamera: !qsView }),
    guidedId ? undefined : signal,
    code => publishSceneFileStatus(sceneStatusMessage(code), sceneStatusKind(code)),
    { restore: !guidedId && !urlScene },
  );
  let persistWrites = !guidedId;
  scheduleScene = () => { if (persistWrites) persist.schedule(); };
  const setHole2d = (width: number, x: number) => {
    sim.hole.w = width;
    sim.hole.x = x;
    setControlQuiet('o_holeW', width, 'v_holeW', v => v ? `${v} px` : 'aucun');
    setControlQuiet('o_holeX', Math.round(x * 100), 'v_holeX');
  };
  const setTap2d = (on: boolean) => {
    sim.tap.on = on;
    tapCk.checked = on;
  };
  const setHudText = (text: string) => {
    const hud = document.getElementById('hud');
    if (hud) hud.textContent = text;
  };
  syncNamedScene2d = (doc: SceneDocument) => {
    const inferred = inferScene2dId(doc);
    adoptScene2dId(inferred);
    if (!inferred) return;
    const spec = scene2d(inferred);
    applyLook2d(spec.look);
    setHole2d(spec.runtime.holeW, spec.runtime.holeX);
    setTap2d(spec.runtime.tapOn);
    setHudText(interactHudForScene(inferred));
    replaceScene2dUrl(inferred);
  };
  if (guidedId) {
    signal?.addEventListener('abort', () => { if (persistWrites) persist.flush(); });
    installGuidedCoach({
      tank: () => sim.tank,
      restore: doc => restoreSceneDocument(doc, { applyCamera: false }),
      resetWater: () => { spawnWater(waterFrac); },
      setHole: setHole2d,
      setTap: setTap2d,
      setPaused,
      pulseStir: () => {
        const t = sim.tank;
        pulseAimedStirIntent2D(stirCommand, {
          kind: 'stir',
          x: (t.L + t.R) * 0.5,
          y: t.top + 18,
          dx: 90,
          dy: 0,
          radius: sim.mR,
        });
      },
      invertDensities: () => {
        const light = sim.bodies.find(b => b.id === 'body-light');
        const heavy = sim.bodies.find(b => b.id === 'body-heavy');
        if (!light || !heavy) return;
        const swap = light.ratio;
        light.ratio = heavy.ratio;
        heavy.ratio = swap;
        const gpu = sim as { _bodyDirty?: boolean };
        if ('_bodyDirty' in gpu) gpu._bodyDirty = true;
        fillObjInsp();
      },
      enablePersist: on => { persistWrites = on; },
      setInteractTool: () => { setTool('interact'); },
    }, location.search, signal);
  }
  installScene2dBar({
    tank: () => sim.tank,
    restore: doc => restoreSceneDocument(doc, { applyCamera: false }),
    resetWater: () => { spawnWater(waterFrac); },
    setHole: setHole2d,
    setTap: setTap2d,
    applyLook: applyLook2d,
    setInteractTool: () => { setTool('interact'); },
    setPaused,
    enablePersist: on => { persistWrites = on; },
    schedule: () => { if (persistWrites) persist.schedule(); },
    setHud: setHudText,
    capture: captureSceneDocument,
    recordReplace: (from, to) => {
      pushAndSync({ type: 'import', from, to, restoreCamera: false });
    },
  }, {
    guided: !!guidedId,
    urlScene: guidedId ? null : urlScene,
    restored: !!persist.restored,
    restoredId: persist.restored ? inferScene2dId(persist.restored) : null,
  }, signal);
  bindSceneFileControls({
    persistMode: '2d',
    capture: captureSceneDocument,
    applyImported: doc => {
      const from = captureSceneDocument();
      restoreSceneDocument(doc, { applyCamera: true });
      pushAndSync({ type: 'import', from, to: doc, restoreCamera: true });
    },
    write: doc => writeLocalSceneDocument('2d', doc),
    onStatus: kind => publishSceneFileStatus(sceneStatusMessage(kind), sceneStatusKind(kind)),
    signal,
  });
  installSceneLibraryBar({
    mode: '2d',
    captureDoc: captureSceneDocument,
    applyDoc: doc => {
      const from = captureSceneDocument();
      restoreSceneDocument(doc, { applyCamera: true });
      pushAndSync({ type: 'import', from, to: doc, restoreCamera: true });
    },
    grabPixels: () => withGpuFrameLock({
      pending: () => gpuFramePending,
      setPending: value => { gpuFramePending = value; },
      signal,
      onError: error => { window.__lastCaptureError = captureErrorMessage(error); },
      capture: async () => {
        renderCurrent();
        await waitForGpu();
        await settleInkFrame();
        return await ren.captureFrameRgba(signal);
      },
    }),
    hudText: () => (document.getElementById('hud') as HTMLElement | null)?.textContent ?? 'Bac 2D',
  }, signal);
  const skipViewRestore = !!(persist.restored?.camera);
  scheduleView = attachView2Persist(
    () => ({ zoom: ren.viewZoom, cx: ren.viewCx, cy: ren.viewCy, panX: ren.viewPanX, panY: ren.viewPanY }),
    v => {
      if (qsView || skipViewRestore) return;
      ren.viewZoom = v.zoom;
      ren.viewCx = v.cx;
      ren.viewCy = v.cy;
      ren.viewPanX = v.panX;
      ren.viewPanY = v.panY;
    },
    signal
  );
  if (selftest === null) await enableDevelopmentInk();
  let inkDiagnosticsPending = false;
  let lastInkDiagnosticsAt = 0;
  function loop(now: number){
    if (dead || signal?.aborted) return;
    // Reset publishes a new epoch only after its transaction succeeds. A refusal
    // from the previous water cannot keep the new material owner suspended.
    if (diffusionRefusal && diffusionRefusalEpoch !== sim.inkDiffusionState.epoch
      && sim.inkDiffusionState.state !== 'faulted') {
      diffusionRefusal = null;
      diffusionRefusalEpoch = null;
      describeScene();
    }
    // A snapshot can release its material reservation while the scene is paused.
    // Resume the deferred resize without relying on a future physics frame.
    flushDeferredResize();
    const dtms = now - lastT;
    frameMetrics.animationFrame(now, dtms);
    lastT = now;
    const devErr = sim.lastErr || ren.lastErr || (lostReason ? 'lost: ' + lostReason : null);
    if (devErr && onRuntimeError) { onRuntimeError(devErr); return; }
    if (devErr && !paused){
      paused = true;
      syncPistonControls();
      abortStir();
      clock.update(performance.now(), false, playback.scale());
      setPlaybackAction(pauseBtn, 'Reprendre');
      playback.sync(true);
      (document.getElementById('hud') as HTMLElement).textContent = '⚠ GPU arrêté : ' + devErr;
    }
    const batchAdmission = sim.preflightMaterialBatch(MAX_CATCH_UP_TICKS * substeps, FRAME_DT / substeps);
    if (!batchAdmission.ok) rememberDiffusionRefusal(batchAdmission);
    const materialBatchReady = batchAdmission.ok && !diffusionRefusal;
    // A full M1 journal can drain independently. A structural M3 refusal cannot
    // consume queued injection commands while trying to recover a physics batch.
    if (!batchAdmission.ok && batchAdmission.detail === 'journal'
      && !sim.materialBusy && !materialFlushPending && !gpuFramePending) {
      materialFlushPending = true;
      void sim.flushMaterialCommands(signal).then(result => {
        if (!result.ok) {
          if (result.reason === 'stale' || result.reason === 'aborted') return;
          throw new Error('Passive ink flush: ' + result.reason);
        }
        if (sim.gpu && !(sim as SimGPU).canMaterialBatch(MAX_CATCH_UP_TICKS * substeps, MAX_CATCH_UP_TICKS * FRAME_DT)) {
          throw new Error('Passive ink batch capacity exhausted');
        }
      }).catch(error => { if (!dead && !signal?.aborted) lostReason = errMsg(error); })
        .finally(() => { materialFlushPending = false; });
    }
    const gpuIdle = !gpuFramePending && !resizeDeferred && !resizeTimer && !sim.materialBusy && !materialFlushPending && materialBatchReady;
    const fpsReady = now - lastRun >= 1000 / fpsCap - 1.5;
    let ticks = 0;
    if (diffusionRefusal || (sim.inkDiffusionState.requestedD > 0 && !batchAdmission.ok)) {
      // Preserve every public clock counter and pending tick on an unadmitted batch.
      clock.hold(performance.now());
      publishDiffusionRefusal();
    } else {
      ticks = clock.take(
        performance.now(),
        !paused && !document.hidden && !sim.materialBusy && !materialFlushPending && materialBatchReady,
        gpuIdle && fpsReady,
        ren.softwareAdapter ? 1 : MAX_CATCH_UP_TICKS,
        playback.scale(),
      );
    }
    if (ticks === 0 && !diffusionRefusal && playback.pullStep(paused && !document.hidden && gpuIdle)) {
      clock.commitTick();
      ticks = 1;
    }
    paintFloat();
    if (ticks === 0 && paused && renderDirty && !document.hidden && gpuIdle) {
      renderDirty = false;
      void runFrameAndWait(() => renderCurrent()).catch(error => {
        if (dead || signal?.aborted) return;
        lostReason = errMsg(error);
        onRuntimeError?.(lostReason);
      });
    }
    if (ticks > 0){
      const t0 = performance.now();
      let submitted = false;
      gpuFramePending = true;
      try {
        frameOnce(99, ticks);
        renderDirty = false;
        submitted = true;
      } catch (e){
        gpuFramePending = false;
        if (e instanceof InkBatchError || sim.inkDiffusionState.state === 'faulted') {
          rememberDiffusionRefusal(e instanceof InkBatchError ? e.admission
            : { ok: false, reason: 'faulted', detail: 'terminal' });
          clock.hold(performance.now());
          raf = requestAnimationFrame(loop);
          return;
        }
        lostReason = e instanceof Error ? e.message : String(e);
        abortStir();
        clock.update(performance.now(), false, playback.scale());
        if (onRuntimeError) { onRuntimeError(lostReason); return; }
        paused = true;
        syncPistonControls();
        setPlaybackAction(pauseBtn, 'Reprendre');
        playback.sync(true);
        (document.getElementById('hud') as HTMLElement).textContent = '⚠ GPU arrêté : ' + lostReason;
      }
      lastRun = now;
      const busy = performance.now() - t0;
      if (busy > 4000 && !paused){
        paused = true;
        syncPistonControls();
        abortStir();
        clock.update(performance.now(), false, playback.scale());
        const pb = (document.getElementById('o_pause') as HTMLButtonElement);
        if (pb) setPlaybackAction(pb, 'Reprendre');
        playback.sync(true);
        (document.getElementById('hud') as HTMLElement).textContent = '⚠ Frame de ' + (busy / 1000).toFixed(1) + 's — pause auto (machine saturée). Réduisez la charge.';
      }
      void ren.device.queue.onSubmittedWorkDone().then(
        () => {
          if (submitted && !dead) {
            completedFrameCount++; fpsN++; firstFrameAt ??= performance.now();
            frameMetrics.completed({ startedAt: t0, completedAt: performance.now(),
              physicsWallMs: lastPhysicsEncodeMs, cpuEncodeMs: busy, telemetryWaitMs: 0, ticks });
          }
          gpuFramePending = false;
          flushDeferredResize();
          if ((ren.inkAppearance.requested || sim.inkDiffusionState.requestedD > 0)
            && !inkDiagnosticsPending && now - lastInkDiagnosticsAt >= 500) {
            lastInkDiagnosticsAt = now;
            inkDiagnosticsPending = true;
            void (async () => {
              const diffusion = await sim.refreshInkDiffusionDiagnostics(signal);
              if (diffusion.state === 'faulted') {
                rememberDiffusionRefusal({ ok: false, reason: 'faulted', detail: 'terminal' });
                return;
              }
              if (ren.inkAppearance.requested) await ren.refreshInkDiagnostics();
            })().then(() => {
              if (!dead) {
                publishInkAdmission();
                if (ren.inkFallbackRequired) renderDirty = true;
                publishDiffusionRefusal();
              }
            })
              .catch(error => {
                if (!dead && !signal?.aborted && !(error instanceof DOMException && error.name === 'AbortError')) {
                  if (sim.inkDiffusionState.state === 'faulted') {
                    rememberDiffusionRefusal({ ok: false, reason: 'faulted', detail: 'terminal' });
                  } else lostReason = errMsg(error);
                }
              }).finally(() => { inkDiagnosticsPending = false; });
          }
        },
        e => {
          lostReason = e instanceof Error ? e.message : String(e);
          gpuFramePending = false;
          if (!dead && !signal?.aborted) onRuntimeError?.(lostReason);
        }
      );
    }
    fpsAcc += dtms;
    if (fpsAcc >= 500){
      const fps = Math.round(1000 * fpsN / Math.max(fpsAcc, 1));
      fpsEl.textContent = fps + ' fps • ' + ren.bw + '×' + ren.bh
        + (ren.resolutionLimited ? ' • résolution bornée' : '');
      if (autoQ && !paused){
        // Seuils relatifs au plafond : avec ?fps=30, un seuil fixe à 48 fps
        // ferait spiraler la résolution vers le minimum.
        if (fps < fpsCap * 0.8 && autoScale > 0.4){
          autoScale = Math.max(0.4, autoScale * 0.88);
          applyRes();
        } else if (fps > fpsCap * 0.95 && autoScale < 1){
          autoScale = Math.min(1, autoScale * 1.06);
          applyRes();
        }
      }
      publishQuality(window.__quality!());
      fpsAcc = 0; fpsN = 0;
    }
    updateGizmo();
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(t => { lastT = t; loop(t); });
}
