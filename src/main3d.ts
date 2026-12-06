import { boardReplayAngle, boardReplayRandom } from './boardReplay3d';
import { SURFBOARD_TYPE, surfboardExtent } from './floatingBodies3d';
import { installStirControls } from './stirControls';
import { WaterPiston, installPistonControls } from './waterPiston';
import { lampCapabilityMessage, paintLampCapability } from './lampCapability';
import { RenderInvalidation, shouldRenderWhilePaused, watchRenderControls } from './renderInvalidation';
import { setPlaybackAction } from './actionIcons';
import { installFluidControls } from './fluidControls';
import { GpuSplash } from './splash';
import { pickTapMesh, pickDuckMesh, pickSurfboardMesh } from './tapAsset3d';
import { pickScene3D, PICK_LIGHT_RADIUS, pointerMayDisturbHeightfield3D } from './pick3d';
import { ResourceScope } from './resourceScope';
import { createClockAudit3D } from './clockAudit3d';
import { createStirAudit3D } from './stirAudit3d';
import {
  applyStirCommand3D, heightfieldStirFromTick3D, StirCommand3D, finishStirGesture3D,
} from './stirCommand3d';
import { FixedStepClock, MAX_CATCH_UP_TICKS, PhysicsTicks, PHYSICS_TICK_SECONDS } from './fixedStepClock';
import { applyFloatReadout, displacementCeiling, floatReadout } from './floatReadout';
import { installPlaybackRate } from './playbackRate';
import { GPU_CANONICAL_SCENES_3D, Sim3D, TUNE3, type GpuCanonicalScene3D } from './sim3d';
import { cameraPointerMode3D, clampFlyEye, type CameraPointerMode3D } from './render3d';
import {
  CAMERA_MOVE_CODES_3D, moveCameraInTank3D, recenterCamera3D, setCameraMode3D,
  aimUnderwaterSnell3D, isEyeUnderSheet3D, SwimMotion3D,
  adaptOverviewFraming3D, cssAspect3D, cssAspectChanged3D, shouldAdaptOverviewFraming3D,
  type CameraFramingFollow3D, type CameraMode3D, type CameraPose3D, type CameraTank3D,
} from './navigation3d';
import {
  BodyThrow3D, capturePointer3D, isTrackedPointer3D, releasePointer3D,
  spaceResetsFluid3D, VIEW3_DIST_MAX, VIEW3_DIST_MIN,
  type PointerGesture3D, type PointerGestureReason3D,
} from './cameraInput3d';
import { applyCameraCommand3D } from './cameraCommands3d';
import { isButtonLikeKeyboardTarget, isEditableKeyboardTarget, isSceneShortcutSuppressed } from './keyboardTarget';
import { resolveKeyboardAction } from './keyboardMap';
import { hasExplicitScene3D, parseFlags3D } from './flags3d';
import { ENV3_EXTRA_SLOT, ENV3_SLOT, estimateWaterLevel3, writeEnv3 } from './envUniform3d';
import { gravityModeToCode3D, type GravityMode3D } from './gpuParams';
import { S3 } from './shaders/3d/head';
import { cycleSsfrViewValue, formatDebugHud3D, formatGpuErrorOverlay } from './debugHud3d';
import { runBisect3D } from './bisect3d';
import {
  bindFluidRenderer3D,
  createFluidRenderer3D,
  FLUID_RENDERER_KINDS_3D,
  prepareFluidRendererParticleCapacity3D,
  fluidRendererKind3D,
  replaceFluidRenderer3D,
  type FluidRenderer3D,
  type FluidRendererKind3D,
} from './fluidRenderer3d';
import { attachPersist, attachView3Persist, loadSettings } from './persist';
import {
  applyBodyInspectorField,
  beginInspectorField,
  clearInspectorField,
  commitInspectorField,
  configureRatioControl,
  syncRatioControl,
  type InspectorModifyGesture,
} from './inspectorRatio';
import { captureErrorMessage, GPU_GRAB_BUSY_MESSAGE, GPU_GRAB_BUSY_MS } from './gpuFrameGrab';
import { GpuExclusive3D, type GpuLease3D } from './gpuExclusive3d';
import { RenderAllocationError3D } from './renderTargetAllocation3d';
import {
  attachSceneDocumentPersist,
  bindSceneFileControls,
  buildSceneDocument,
  documentToLiveCapture,
  localSceneKeyPresent,
  nextObjectId,
  persistModeToSceneMode,
  sceneStatusMessage,
  syncPackedIds,
  writeLocalSceneDocument,
  type LiveSceneCapture,
} from './scenePersist';
import { isSceneBody, reconcileSelection, type SceneDocument, type SceneObject } from './sceneDocument';
import { EditHistory } from './editHistory';
import {
  duplicateObjectInScene, type EditCommand, type SceneVec,
} from './sceneCommands';
import {
  bindEditControls, copyPose, historySnapshot, modifySnapshot, objectById,
  posesEqual, selectionAfterRedo, selectionAfterUndo, syncEditChrome,
} from './sceneEdit';
import { defaultDuckPose3D, shouldSeedDefaultDuck3D } from './sceneVisible3d';
import { setAddMenuOpen, setInspectorSelection, setRendererSummaryTitle, syncToolChrome } from './panel';
import { HUD_HAND, HUD_STIR, HUD_SWIM, announceAction, contextHud3D, publishSceneDescription, publishSceneFileStatus, sceneDescription, selectionHud, tapHud } from './hudCopy';
import { sceneStatusKind } from './actionStatus';
import { fitParticleCapacity3D, gpuDeviceDescriptor, isSoftwareAdapterInfo, MAX_LIGHTS } from './renderSafety';
import { ssfrViewId } from './ssfr';
import { DUCK_PROXY_VOLUME_RATIO, duckProxyExtent } from './duckProxy3d';
import {
  createSmoothAnchor, gizmoEl, gizmoSizePx, hideGizmo, lightPreviewEl, parseSceneItemKey, placeFloatingInspector,
  placeGizmo, placeSmoothGizmo, projectWorldToCss, resetFloatingInspector, sceneItemKey,
  shiftSelection, syncSceneSelect, type Selection
} from './gizmo';
import {
  LIGHT3_SLOT, LIGHT3_STRIDE, light3DirDeg, light3KindOf, setLight3DirDeg, writeLight3, type Light3Kind
} from './light3d';
import {
  LIGHT_PLACE_MISS_HUD, clampLightHeight, clampLightToVolume, dragLightFromRay,
  lightPlaceVolume, placeLightFromRay, type LightPlaceBox,
} from './lightPlacement3d';
import { hexToRgb, rgbToHex } from './light2d';
import { measurePhysicalDrift, summarizeTimings, type PhysicalState } from './benchmark';
import { MAX_CONSTRAINT_ITERATIONS } from './gpuParams';
import { FrameMetrics } from './frameMetrics';
import { VISUAL_QUALITY_3D, publishQuality } from './visualQuality';
import { MAX_SOLID, SOLID_PER_BODY, integrateQuaternionWorld, qRotate } from './shapeMatch';
import { bodyHeightfieldImpulse3D, HeightfieldSurface3D } from './heightfieldSurface3d';
import {
  QUALITY_PRESETS_3D,
  qualityPresetId,
  readPresetControls,
  type QualityPresetId,
} from './presets';
import {
  AutoQualityWindow3D,
  frameBudgetProfile3D,
  automaticSsfrBudget3D,
} from './autoQuality3d';
import { DeferredResize3D } from './deferredResize3d';
import { lightingAmbiance3D, type LightingAmbiance3D } from './lightingAmbiance3d';
import { installAmbiance3Bar, paintAmbiance3Switch } from './ambiance3Bar';
import { installWorkshopAudioBar, syncWorkshopAudio } from './workshopAudioBar';
import { installSceneLibraryBar } from './sceneLibraryBar';
import { readGpuTextureRgba } from './frameCapture';
import {
  TRACTION_AXIAL_STRAIN_3D,
  TRACTION_DT_3D,
  TRACTION_PARTICLE_COUNT_3D,
  TRACTION_REST_SPACING_3D,
  TRACTION_SAMPLE_EVERY_3D,
  TRACTION_STEPS_3D,
  summarizeTractionCurve3D,
  type TractionSample3D,
} from './traction';

const FRAME_DT = PHYSICS_TICK_SECONDS;

export async function boot3D(dbg: (t: string) => void, signal?: AbortSignal, solver: 'pbf' | 'flex' = 'pbf', onRuntimeError?: (error: string) => void){
  const resources = new ResourceScope();
  const canvas = (document.getElementById('c') as HTMLCanvasElement);
  const route = new URLSearchParams(location.search);
  const boardAngle = solver === 'pbf' ? boardReplayAngle(route) : null;
  const boardPaused = boardAngle !== null && route.get('boardPaused') === '1';
  const qs = boardAngle === null ? route
    : new URLSearchParams('pcount=6000&renderer=hybrid&cameraangle=close&gravity=earth&container=glass');
  const waterBall = qs.get('scene') === 'waterball';
  const poolNight = qs.get('scene') === 'pool';
  const flags = parseFlags3D(qs);
  const selftest = flags.selftest;
  const requestedVisualSequenceFrames = flags.visualSequence;
  const requestedParticleCount = flags.pcount;
  const requestedResizeCapacity = flags.resize;
  const gpuLongrunParam = flags.gpuLongrun;
  const gpuLongrunScene = GPU_CANONICAL_SCENES_3D.includes(gpuLongrunParam as GpuCanonicalScene3D)
    ? gpuLongrunParam as GpuCanonicalScene3D
    : null;
  const gpuTractionRequested = flags.gpuTraction;
  const requestedRenderStride = flags.renderStride;
  const requestedDensityTargetScale = flags.rhoScale;
  const requestedIterations = flags.iterations;
  const requestedRendererKind = flags.renderer;
  const requestedRendererSwitch = flags.rendererSwitch;
  const useIpbf = solver === 'pbf' && flags.ipbf;
  const useIpbfInteriorTension = useIpbf && flags.ipbfInterior;
  const useIpbfDamping = useIpbf && !flags.ipbfNoDamping;
  let substeps = flags.fast ? 1 : 2;
  let _sim: Sim3D | null = null;
  let _ren: FluidRenderer3D | null = null;
  let _heightfield: HeightfieldSurface3D | null = null;
  let fatalGpuError: string | null = null;
  let resizeError: string | null = null;
  let resizeInFlight = false;
  let gpuFramePending = false;
  const clock = new FixedStepClock();
  const physicsTicks = new PhysicsTicks();
  const stirCommand = new StirCommand3D();
  let rendererSwitchPending = false;
  let resizeController: DeferredResize3D | null = null;
  const autoQualityWindow = new AutoQualityWindow3D();
  let capturePending = false;
  let raf = 0;
  let dead = false;
  const healthStartedAt = performance.now();
  let submittedFrameCount = 0;
  let simulationElapsedTime = 0;
  let lastSubmittedFrameAt: number | null = null;
  let firstFrameAt: number | null = null;
  let completedFrameCount = 0;
  const frameMetrics = new FrameMetrics();
  let batchPhysicsWallMs = 0, batchCpuEncodeMs = 0, batchTelemetryWaitMs = 0;
  window.__frameMetrics = after => frameMetrics.read(after);
  let rendererFrameCount = 0;
  let rendererSwitchError: string | null = null;
  let flushDeferredResize = () => {};
  const session = new AbortController();
  const gpuGate = new GpuExclusive3D(() => flushDeferredResize());
  let activeFrameLease: GpuLease3D | undefined;
  let materialRefusal: import('./fluidMaterial').MaterialReason | null = null;
  let materialFlushPending = false;
  const assertSessionAlive = () => {
    if (dead || signal?.aborted || session.signal.aborted || fatalGpuError || _ren?.lastErr || _sim?.lastErr) {
      throw new DOMException('scène annulée', 'AbortError');
    }
  };
  const terminateGpu = (error: string) => {
    if (fatalGpuError) return;
    fatalGpuError = error;
    _sim?.disposePassiveInk();
    session.abort();
    gpuGate.close();
    autoQualityWindow.invalidate();
  };
  const so: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  document.addEventListener('visibilitychange', () => autoQualityWindow.invalidate(), so);
  const teardown = () => {
    if (dead) return;
    dead = true;
    session.abort();
    gpuGate.close();
    autoQualityWindow.invalidate();
    if (raf) cancelAnimationFrame(raf);
    resizeController?.dispose();
    window.__gpuHealth = undefined;
    window.__quality = undefined;
    window.__frameMetrics = undefined;
    window.__prepareQualityAudit = undefined;
    window.__simRef = undefined;
    window.__sceneDocument = undefined;
    window.__editHistory = undefined;
    window.__objectScreen = undefined;
    window.__pickAudit = undefined;
    window.__placePickPair = undefined;
    window.__renderSsfrDiagnostic = undefined;
    window.__readWaterContactProbe = undefined;
    window.__renderPlaneContactAudit = undefined;
    window.__advanceWaterAudit = undefined;
    window.__ink3D = undefined;
    window.__clockAudit = undefined;
    window.__stirAudit = undefined;
    window.__visualFrame = undefined;
    window.__visualFrameAck = undefined;
    window.__visualSequenceFrames = undefined;
    _sim?.disposePassiveInk();
    resources.dispose();
    hideGizmo(gizmoEl());
    hideGizmo(lightPreviewEl());
    const inspEl = document.getElementById('insp');
    if (inspEl) inspEl.hidden = true;
  };
  signal?.addEventListener('abort', teardown);
  if (signal?.aborted){ teardown(); return; }

  const isSoft = (a: GPUAdapter | null) => {
    const i: GPUAdapterInfo = (a?.info ?? {}) as GPUAdapterInfo;
    return isSoftwareAdapterInfo(i);
  };
  let soft = false;
  try {
    if (!navigator.gpu) throw new Error('navigator.gpu absent');
    if (signal?.aborted){ teardown(); return; }
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("pas d'adaptateur GPU");
    if (signal?.aborted){ teardown(); return; }
    window.__gpuAdapter = adapter;
    soft = isSoft(adapter);
    if (soft && !flags.force){
      dbg('SOFT_ADAPTER');
      const error = 'GPU non identifié ou logiciel — mode 3D désactivé';
      (document.getElementById('hud') as HTMLElement).textContent = error + ' (risque de blocage machine). ?force pour passer outre.';
      if (selftest !== null){ window.__result = { ok: false, error }; window.__done = true; }
      throw new Error(error);
    }
    const device = resources.own(await adapter.requestDevice(gpuDeviceDescriptor(adapter, {
      timestampQuery: (flags.benchmark || flags.prof)
        && gpuLongrunScene === null && !gpuTractionRequested,
      subgroups: flags.subgroups,
    })));
    if (signal?.aborted){ try { device.destroy(); } catch { /* ignore */ } teardown(); return; }
    void device.lost.then(info => {
      if (!dead) {
        const error = 'device lost: ' + (info.reason || 'unknown');
        terminateGpu(error);
        onRuntimeError?.(error);
      }
    });
    _ren = resources.own(await createFluidRenderer3D(requestedRendererKind, canvas, device, signal));
    if (flags.ssfrFull) _ren.ssfrFullResolutionPixelBudget = Number.POSITIVE_INFINITY;
    if ([1, 2, 4, 8].includes(requestedRenderStride)) _ren.particleLodStrideOverride = requestedRenderStride;
    if (signal?.aborted){ teardown(); return; }
    dbg('R3D_OK' + (soft ? ' (soft)' : ''));
  } catch (e){
    if (dead || signal?.aborted) return;
    const error = e instanceof Error ? e.message : String(e);
    dbg('INIT3D_FAIL: ' + error);
    if (selftest !== null){ window.__result = { ok: false, error }; window.__done = true; }
    teardown();
    throw e;
  }

  try {
    const rr = await Sim3D.create(_ren.device, {
      aniso: true,
      flex: solver === 'flex',
      ipbf: useIpbf,
      ipbfInteriorTension: useIpbfInteriorTension,
      ipbfDamping: useIpbfDamping,
      capacity: requestedParticleCount > 0 ? requestedParticleCount : undefined,
      subgroupScan: flags.subgroups,
      materialGate: gpuGate,
      signal,
    });
    signal?.throwIfAborted();
    _sim = rr;
    rr.waterBallSeed = waterBall;
    rr.optimizeJacobiPingPong = flags.pingpongJacobi && !flags.legacyJacobiApply;
    rr.adaptiveIterations = flags.adaptiveIters;
    if (Number.isFinite(requestedDensityTargetScale)) {
      rr.densityTargetScale = Math.min(2, Math.max(0.5, requestedDensityTargetScale));
    }
    if (Number.isSafeInteger(requestedIterations)
        && requestedIterations >= 1 && requestedIterations <= MAX_CONSTRAINT_ITERATIONS){
      rr.iters = requestedIterations;
      rr.adaptiveIterations = false;
    }
    rr.surfaceRenderSelection = ![1, 2, 4, 8].includes(requestedRenderStride);
    if (!soft && requestedParticleCount > rr.spawnMax){
      await rr.fitBoxForParticleCount(requestedParticleCount);
    }
    if (requestedParticleCount > 0){
      rr.maxN = Math.min(requestedParticleCount, rr.CAP, soft ? 800 : rr.CAP);
    }
    // Le champ basse fréquence sert aussi de guide optique au SSFR (waterline
    // et sortie de l'eau lorsque la caméra est immergée). Il ne remplace les
    // particules que dans les renderers heightfield/hybride.
    _heightfield = resources.own(await HeightfieldSurface3D.create(rr.device, {
      resolution: 256,
      minX: rr.boxMin[0], maxX: rr.boxMax[0],
      minZ: rr.boxMin[2], maxZ: rr.boxMax[2],
      waterLevel: estimateWaterLevel3(rr.maxN, S3, rr.boxMin, rr.boxMax),
    }, signal));
    signal?.throwIfAborted();
    if (flags.heightfieldImpact){
      _heightfield.disturbWorld({ x: -80, z: -35, radius: 26, strength: 28, source: 'scripted' });
      _heightfield.disturbWorld({ x: 75, z: 50, radius: 18, strength: -20, source: 'scripted' });
    }
    bindFluidRenderer3D(_ren, {
      particles: _ren.kind === 'billboard' ? rr.outBuf : rr.smoothBuf ?? rr.outBuf,
      anisotropy: rr.gBuf,
      surfaceIndices: rr.renderIndexBuf,
      surfaceIndirect: rr.renderIndirectBuf,
      bodies: rr.bOutBuf,
      solids: rr.solidBuf,
      rocks: rr.obstBuf,
      whitewater: rr.wwBuf,
      indirect: rr.indirectBuf,
      heightfield: _heightfield?.renderSource(),
    });
    await _ren.resize(innerWidth, innerHeight, devicePixelRatio || 1, session.signal);
    assertSessionAlive();
    if (selftest !== null && !flags.visible) await _ren.setHeadless(session.signal);
    if (soft){
      _sim.maxN = Math.min(_sim.maxN, 800);
    }
    _sim.spawn();
  } catch (e){
    if (dead || signal?.aborted) return;
    const msg = e instanceof Error ? e.message : String(e);
    dbg('SIM3D_FAIL: ' + msg);
    (document.getElementById('hud') as HTMLElement).textContent = 'Erreur sim 3D : ' + msg;
    if (selftest !== null){ window.__result = { ok: false, error: msg }; window.__done = true; }
    teardown();
    throw e;
  }
  // références runtime non-null
  const sim = _sim!;
  const studioLink = document.getElementById('waterBallStudio');
  if (studioLink) {
    studioLink.hidden = !waterBall;
    signal?.addEventListener('abort', () => { studioLink.hidden = true; }, { once: true });
  }
  const withMaterialLease = async <T>(kind: string, run: (lease: GpuLease3D) => T | Promise<T>): Promise<T> => {
    const lease = await gpuGate.acquire(kind, { signal: session.signal });
    try {
      assertSessionAlive();
      const result = await run(lease);
      gpuGate.check(lease);
      assertSessionAlive();
      return result;
    } finally { gpuGate.release(lease); }
  };
  const resetWater = (frac = 1, lease?: GpuLease3D): Promise<void> => {
    if (!sim.materialEnabled) { sim.spawn(frac); return Promise.resolve(); }
    sim.invalidateMaterialReads();
    if (lease) { sim.spawn(frac, lease); materialRefusal = null; return Promise.resolve(); }
    return withMaterialLease('material-reset', owner => { sim.spawn(frac, owner); materialRefusal = null; });
  };
  const checkMaterialCaptureBudget = (width: number, height: number) => {
    if (!sim.materialEnabled) return;
    const stagingBytes = Math.ceil(width * 4 / 256) * 256 * height;
    if (!Number.isSafeInteger(stagingBytes) || stagingBytes < 0
        || sim.materialState.residentBytes + stagingBytes > 16 * 1024 * 1024) {
      throw new Error('Encre 3D : budget de capture dépassé');
    }
  };
  const piston = new WaterPiston();
  let syncPistonControls = () => {};
  let ren = _ren!;
  const requestedFieldBudget = ren.ssfrFullResolutionPixelBudget;
  if (ren.kind === 'heightfield' && flags.heightfieldClose){
    ren.dist = 610;
    ren.pitch = -0.52;
    ren.target = [0, 135, 0];
  }
  if (waterBall && flags.cameraAngle === 'default') {
    ren.target = [0, (sim.boxMin[1] + sim.boxMax[1]) * 0.5, 0];
    ren.dist = 470;
    ren.pitch = -0.16;
    ren.yaw = 0.85;
  }
  if (flags.cameraAngle === 'front'){
    ren.yaw = 0;
    ren.pitch = -0.32;
    ren.dist = 840;
    ren.target = [0, 110, 0];
  } else if (flags.cameraAngle === 'oblique'){
    ren.yaw = 0.72;
    ren.pitch = -0.44;
    ren.dist = 900;
    ren.target = [0, 110, 0];
  } else if (flags.cameraAngle === 'close'){
    ren.yaw = 0.56;
    ren.pitch = -0.23;
    ren.dist = 360;
    ren.target = [0, 105, -18];
  } else if (flags.cameraAngle === 'far'){
    ren.yaw = 0.58;
    ren.pitch = -0.31;
    ren.dist = 1120;
    ren.target = [0, 105, 0];
  } else if (flags.cameraAngle === 'medium'){
    ren.yaw = 0.56;
    ren.pitch = -0.23;
    ren.dist = 640;
    ren.target = [0, 105, -18];
  } else if (flags.cameraAngle === 'grazing'){
    ren.yaw = 0.56;
    ren.pitch = -0.055;
    ren.dist = 600;
    ren.target = [0, 105, -18];
  } else if (flags.cameraAngle === 'outside'){
    // Décaler le coin avant hors de l'axe du sujet, tout en gardant deux
    // faces du vitrage et la surface visibles depuis l'extérieur.
    ren.yaw = 0.40;
    ren.pitch = -0.33;
    ren.dist = 780;
    ren.target = [0, 108, -22];
  } else if (flags.cameraAngle === 'underwater'){
    // Sous la nappe, regard vers la sous-face (fenêtre de Snell) et le fond.
    ren.yaw = 0.08;
    ren.pitch = 0.36;
    ren.flyEye = [0, 42, 70];
  }
  let heightfield = _heightfield;
  window.__simRef = () => sim;
  const ensureHeightfield = async () => {
    assertSessionAlive();
    if (heightfield) return heightfield;
    const candidate = await HeightfieldSurface3D.create(sim.device, {
      resolution: 256,
      minX: sim.boxMin[0], maxX: sim.boxMax[0],
      minZ: sim.boxMin[2], maxZ: sim.boxMax[2],
      waterLevel: 150,
    }, session.signal);
    try { assertSessionAlive(); } catch (error) { candidate.destroy(); throw error; }
    heightfield = resources.own(candidate);
    _heightfield = heightfield;
    if (flags.heightfieldImpact){
      heightfield.disturbWorld({ x: -80, z: -35, radius: 26, strength: 28, source: 'scripted' });
      heightfield.disturbWorld({ x: 75, z: 50, radius: 18, strength: -20, source: 'scripted' });
    }
    return heightfield;
  };
  const rendererBindings = (kind: FluidRendererKind3D) => ({
    particles: kind === 'billboard' ? sim.outBuf : sim.smoothBuf ?? sim.outBuf,
    anisotropy: sim.gBuf,
    surfaceIndices: sim.renderIndexBuf,
    surfaceIndirect: sim.renderIndirectBuf,
    bodies: sim.bOutBuf,
    solids: sim.solidBuf,
    rocks: sim.obstBuf,
    whitewater: sim.wwBuf,
    indirect: sim.indirectBuf,
    heightfield: heightfield?.renderSource(),
  });
  const applyCapacityGrowth = async (requested: number, onCommitted?: (lease: GpuLease3D) => void | Promise<void>) => {
    const lease = await gpuGate.acquire('capacity', { signal: session.signal });
    try {
      assertSessionAlive();
      const result = await sim.growCapacity(requested, session.signal, next =>
        prepareFluidRendererParticleCapacity3D(ren, {
          particles: ren.kind === 'billboard' ? next.out : next.smooth ?? next.out,
          anisotropy: next.anisotropy,
          surfaceIndices: next.renderIndex,
          surfaceIndirect: sim.renderIndirectBuf,
        }), lease);
      gpuGate.check(lease);
      assertSessionAlive();
      await onCommitted?.(lease);
      return result;
    } finally { gpuGate.release(lease); }
  };
  let capacityTransition: Record<string, unknown> | null = null;
  let rendererTransition: Record<string, unknown> | null = null;

  const switchRenderer = async (kind: FluidRendererKind3D) => {
    if (rendererSwitchPending || ren.kind === kind) return ren;
    autoQualityWindow.invalidate();
    rendererSwitchPending = true;
    rendererSwitchError = null;
    let lease: Awaited<ReturnType<typeof gpuGate.acquire>> | null = null;
    try {
      lease = await gpuGate.acquire('switch', { signal: session.signal });
      assertSessionAlive();
      const previous = ren;
      const particleCountBefore = sim.aliveN || sim.N;
      const simulationIdentity = sim;
      const particleBufferIdentity = sim.outBuf;
      if (kind === 'heightfield' || kind === 'hybrid') await ensureHeightfield();
      gpuGate.check(lease);
      assertSessionAlive();
      const cssWidth = previous.cssW || innerWidth;
      const cssHeight = previous.cssH || innerHeight;
      const effectiveDpr = previous.cssW > 0 ? previous.bw / previous.cssW : (devicePixelRatio || 1);
      const next = await replaceFluidRenderer3D(previous, kind, rendererBindings(kind), {
        cssWidth,
        cssHeight,
        dpr: effectiveDpr,
        headless: previous.headlessSet,
      }, session.signal);
      try { gpuGate.check(lease); assertSessionAlive(); }
      catch (error) { if (next !== previous) next.destroy(); throw error; }
      resources.own(next);
      resources.release(previous);
      ren = next;
      _ren = next;
      rendererFrameCount = 0;
      rendererTransition = {
        from: previous.kind,
        to: next.kind,
        sameSimulation: sim === simulationIdentity,
        sameParticleBuffer: sim.outBuf === particleBufferIdentity,
        particleCountBefore,
        particleCountAfter: sim.aliveN || sim.N,
        countConserved: particleCountBefore === (sim.aliveN || sim.N),
      };
      return next;
    } finally {
      rendererSwitchPending = false;
      if (lease) gpuGate.release(lease);
    }
  };

  if (flags.duck) sim.dropBody(1);
  if (flags.ball) sim.dropBody(0);
  if (flags.tap) sim.tap.on = true;
  if (flags.drain) sim.floorOn = 0;
  if (flags.rock) sim.randomRocks(6);

  const bodyExtentDown = (type: number, down: number[], radius: number) => {
    if (type === SURFBOARD_TYPE) return surfboardExtent(down, radius);
    return type === 1 ? duckProxyExtent(down, radius) : radius;
  };
  const snapshotBodyStates = () => sim.bodies.map(body => {
    const quaternion = [body.qx, body.qy, body.qz, body.qw];
    const localDown = qRotate([-body.qx, -body.qy, -body.qz, body.qw], [0, -1, 0]);
    const floorExtent = bodyExtentDown(body.type, localDown, body.r);
    return {
      type: body.type,
      radius: body.r,
      position: [body.x, body.y, body.z],
      velocity: [body.vx, body.vy, body.vz],
      angularVelocity: [body.wx, body.wy, body.wz],
      quaternion,
      quaternionNorm: Math.hypot(...quaternion),
      floorClearance: body.y - floorExtent - sim.boxMin[1],
    };
  });

  // mode rochers : O active/désactive, clic au sol pour poser, C efface
  let rockMode = false;
  const hud = (document.getElementById('hud') as HTMLElement);
  const sceneHud = () => (ren.flyEye ? HUD_SWIM : HUD_STIR);
  hud.textContent = sceneHud();
  const tank = (): CameraTank3D => ({ min: sim.boxMin, max: sim.boxMax });
  const tankCenter = (): [number, number, number] => {
    const t = tank();
    return [
      (t.min[0] + t.max[0]) / 2,
      (t.min[1] + t.max[1]) / 2,
      (t.min[2] + t.max[2]) / 2,
    ];
  };
  const lightWaterY = (): number => (
    heightfield?.waterLevel
    ?? sim.measuredWaterLevel
    ?? estimateWaterLevel3(sim.aliveN || sim.N, S3, sim.boxMin, sim.boxMax)
  );
  const cameraPoseOf = (): CameraPose3D => ({
    yaw: ren.yaw,
    pitch: ren.pitch,
    dist: ren.dist,
    target: [ren.target[0], ren.target[1], ren.target[2]],
    flyEye: ren.flyEye ? [ren.flyEye[0], ren.flyEye[1], ren.flyEye[2]] : null,
  });
  const applyCameraPose = (pose: CameraPose3D) => {
    ren.yaw = pose.yaw;
    ren.pitch = pose.pitch;
    ren.dist = pose.dist;
    ren.target = pose.target;
    ren.flyEye = pose.flyEye;
  };
  let cameraFramingFollow: CameraFramingFollow3D = (flags.cameraAngle !== 'default' || flags.heightfieldClose)
    ? 'free'
    : 'overview';
  let lastCssSize: { width: number; height: number } | null = null;
  const noteVoluntaryCamera = () => { cameraFramingFollow = 'free'; };
  const swimMotion = new SwimMotion3D();
  const flyKeys = new Set<string>();
  const gesture: PointerGesture3D = { pointerId: null };
  const padPointers = new Map<number, string>();
  const renderEdits = new RenderInvalidation();
  const markRenderDirty = renderEdits.invalidate;
  watchRenderControls(
    ['pbody', 'insp_body'].map(id => document.getElementById(id)).filter((el): el is HTMLElement => !!el),
    markRenderDirty, signal,
  );
  const pc = (document.getElementById('o_pcount') as HTMLInputElement);
  const boxEl = document.getElementById('o_box3') as HTMLInputElement | null;
  if (boxEl) boxEl.value = String(Math.ceil(sim.boxScale * 100));
  const hardwareParticleMax = fitParticleCapacity3D(100_000, ren.device.limits);
  let safeParticleMax = 1;
  let capacityGrowBusy = false;
  const refreshParticleLimit = () => {
    safeParticleMax = soft ? Math.min(800, hardwareParticleMax) : hardwareParticleMax;
    if (pc){
      pc.max = String(safeParticleMax);
      pc.value = String(Math.min(sim.maxN || +pc.value || safeParticleMax, safeParticleMax));
      // min=400: a 1000-step would make 100000 unreachable (last value 99400).
      pc.step = '100';
    }
  };
  refreshParticleLimit();

  // bindings panneau communs
  const bindOpt = (id: string, vid: string, fn: (v: number) => void, fmt?: (v: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    const lab = document.getElementById(vid);
    const upd = () => { const v = parseFloat(el.value); fn(v); if (lab) lab.textContent = fmt ? fmt(v) : String(v); };
    el.addEventListener('input', upd, so);
    upd();
  };
  const particleCountLabel = document.getElementById('v_pcount');
  const requestedParticleValue = () => Math.min(
    Math.max(Math.trunc(parseFloat(pc?.value ?? '')) || 1, 1),
    safeParticleMax,
  );
  let particleSpawnChain: Promise<void> = Promise.resolve();
  const spawnRequestedParticles = (value: number, lease?: GpuLease3D) => {
    const spawn = async (owner?: GpuLease3D) => {
      if (value > sim.spawnMax){
        await sim.fitBoxForParticleCount(value, session.signal, owner);
        if (boxEl) boxEl.value = String(Math.ceil(sim.boxScale * 100));
      }
      sim.maxN = Math.min(value, sim.CAP);
      await resetWater(1, owner);
    };
    // A capacity owner cannot wait behind a queued reset which needs its lease.
    if (lease) return spawn(lease);
    const run = particleSpawnChain.then(async () => {
      if (sim.materialEnabled) {
        sim.invalidateMaterialReads();
        await withMaterialLease('material-reset-population', spawn);
      } else await spawn();
    });
    particleSpawnChain = run.then(() => undefined, () => undefined);
    return run;
  };
  pc?.addEventListener('input', () => {
    const value = requestedParticleValue();
    if (+pc.value !== value) pc.value = String(value);
    if (particleCountLabel) particleCountLabel.textContent = String(value);
    if (value <= sim.CAP) void spawnRequestedParticles(value).catch(() => undefined);
    else hud.textContent = `Relâchez pour agrandir la capacité GPU à ${value.toLocaleString('fr-FR')}`;
  }, so);
  pc?.addEventListener('change', () => {
    const value = requestedParticleValue();
    if (value <= sim.CAP) return;
    capacityGrowBusy = true;
    hud.textContent = `Redimensionnement GPU ${sim.CAP.toLocaleString('fr-FR')} → ${value.toLocaleString('fr-FR')}…`;
    void applyCapacityGrowth(value, async lease => {
      await spawnRequestedParticles(requestedParticleValue(), lease);
      refreshParticleLimit();
    }).then(result => {
      if (dead || session.signal.aborted) return;
      hud.textContent = `Capacité GPU ${result.capacity.toLocaleString('fr-FR')} — état rebindi, eau réinitialisée à ${sim.N.toLocaleString('fr-FR')}`;
    }).catch(error => {
      if (dead || session.signal.aborted) return;
      hud.textContent = 'Échec du redimensionnement GPU : ' + (error instanceof Error ? error.message : String(error));
      pc.value = String(Math.min(sim.maxN, sim.CAP));
      if (particleCountLabel) particleCountLabel.textContent = pc.value;
    }).finally(() => {
      if (!dead && !session.signal.aborted) capacityGrowBusy = false;
    });
  }, so);
  if (particleCountLabel) particleCountLabel.textContent = String(sim.maxN);
  bindOpt('o_sub', 'v_sub', v => { substeps = Math.min(Math.max(v | 0, 1), 4); });
  bindOpt('o_grav', 'v_grav', v => { TUNE3.grav = v; });
  bindOpt('o_vort', 'v_vort', v => { TUNE3.vortEps = v; });
  bindOpt('o_coh', 'v_coh', v => { TUNE3.cohK = v; });
  {
    const saved = boardAngle === null ? loadSettings(solver) : null;
    const vortEl = document.getElementById('o_vort') as HTMLInputElement | null;
    const cohEl = document.getElementById('o_coh') as HTMLInputElement | null;
    const savedV = saved && saved.o_vort !== undefined ? parseFloat(String(saved.o_vort)) : NaN;
    const savedC = saved && saved.o_coh !== undefined ? parseFloat(String(saved.o_coh)) : NaN;
    if (vortEl && (!Number.isFinite(savedV) || savedV >= 3.5)) {
      vortEl.value = '1';
      vortEl.dispatchEvent(new Event('input'));
    }
    if (cohEl && (!Number.isFinite(savedC) || savedC >= 18)) {
      cohEl.value = '6';
      cohEl.dispatchEvent(new Event('input'));
    }
  }
  bindOpt('o_ssfrRadius', 'v_ssfrRadius', v => { autoQualityWindow.invalidate(); ren.ptR = v; }, v => v.toFixed(1));
  bindOpt('o_water', 'v_water', v => { void resetWater(v / 100).catch(() => undefined); }, v => v + '%');
  let boxScaleChain: Promise<void> = Promise.resolve();
  const applyBoxScale = async (scale: number) => {
    const apply = async (lease?: GpuLease3D) => {
      await sim.setBoxScale(scale, session.signal, lease);
      refreshParticleLimit();
      sim.maxN = Math.min(sim.maxN, safeParticleMax);
      const waterEl = document.getElementById('o_water') as HTMLInputElement | null;
      const frac = waterEl ? (parseFloat(waterEl.value) || 100) / 100 : 1;
      await resetWater(frac, lease);
    };
    if (sim.materialEnabled) {
      sim.invalidateMaterialReads();
      await withMaterialLease('material-reset-domain', apply);
    } else await apply();
  };
  bindOpt('o_box3', 'v_box3', v => {
    const run = boxScaleChain.then(() => applyBoxScale(v / 100), () => applyBoxScale(v / 100));
    boxScaleChain = run.then(() => undefined, () => undefined);
  }, v => Math.round(v) + '%');
  const qualityIntent = { cf: 3, blur: 2 };
  bindOpt('o_blur', 'v_blur', v => {
    autoQualityWindow.invalidate();
    ren.blurIterations = Math.min(Math.max(v | 0, 0), 4);
    qualityIntent.blur = ren.blurIterations;
  });
  bindOpt('o_cf', 'v_cf', v => {
    autoQualityWindow.invalidate();
    ren.cfIterations = Math.min(Math.max(v | 0, 0), 4);
    qualityIntent.cf = ren.cfIterations;
  });
  bindOpt('o_mR', 'v_mR', v => { sim.mouse.rad = v; });
  bindOpt('o_ww', 'v_ww', v => { sim.wwScale = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrF', 'v_ssfrF', v => { ren.ssfr.wFresnel = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrBeer', 'v_ssfrBeer', v => { ren.ssfr.wBeer = v; }, v => v.toFixed(2));
  bindOpt('o_spec', 'v_spec', v => { ren.ssfr.wSpec = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrSpec', 'v_ssfrSpec', v => { ren.ssfr.wSpec = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrRefr', 'v_ssfrRefr', v => { ren.ssfr.wRefr = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrAbs', 'v_ssfrAbs', v => { ren.ssfr.wAbsorb = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrFoam', 'v_ssfrFoam', v => { ren.ssfr.wFoam = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrTh', 'v_ssfrTh', v => { ren.ssfr.wThick = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrSigR', 'v_ssfrSigR', v => { ren.ssfr.sigmaR = v; }, v => v.toFixed(3));
  bindOpt('o_ssfrSigG', 'v_ssfrSigG', v => { ren.ssfr.sigmaG = v; }, v => v.toFixed(3));
  bindOpt('o_ssfrSigB', 'v_ssfrSigB', v => { ren.ssfr.sigmaB = v; }, v => v.toFixed(3));
  bindOpt('o_ssfrIor', 'v_ssfrIor', v => { ren.ssfr.ior = v; }, v => v.toFixed(2));
  bindOpt('o_ssfrRange', 'v_ssfrRange', v => { ren.ssfr.range = v; });
  bindOpt('o_depthRadiusScale', 'v_depthRadiusScale', v => { autoQualityWindow.invalidate(); ren.depthRadiusScale = v; }, v => v.toFixed(2).replace('.', ',') + ' ×');
  bindOpt('o_depthMaxRadiusPx', 'v_depthMaxRadiusPx', v => { autoQualityWindow.invalidate(); ren.depthMaxRadiusPx = v; }, v => v + ' px');
  bindOpt('o_thicknessBlur', 'v_thicknessBlur', v => { autoQualityWindow.invalidate(); ren.thicknessBlurIterations = v; }, v => v === 0 ? 'arrêt' : v + (v === 1 ? ' passage' : ' passages'));
  bindOpt('o_taa3', 'v_taa3', v => { autoQualityWindow.invalidate(); ren.temporalWeight = Math.min(0.82, Math.max(0, v)); }, v => v.toFixed(2));
  bindOpt('o_ssfrWall', 'v_ssfrWall', v => { ren.wallAdhesion = v; }, v => v.toFixed(2));
  let sunAz = 129;
  let sunEl = 59;
  let keyI3 = 1;
  let fillI3 = 0.42;
  let cutawayOff = 1;
  let solidPts = solver === 'flex' ? 1 : 0;
  bindOpt('o_shapeK', 'v_shapeK', v => {
    sim.shapeK = Math.min(1, Math.max(0.15, v));
  }, v => v.toFixed(2));
  const solidPtsEl = document.getElementById('o_solidPts') as HTMLInputElement | null;
  if (solidPtsEl){
    solidPtsEl.checked = false;
    solidPts = 0;
    solidPtsEl.addEventListener('change', () => { solidPts = solidPtsEl.checked ? 1 : 0; }, so);
  }
  bindOpt('o_sunAz3', 'v_sunAz3', v => { sunAz = v; }, v => Math.round(v) + '°');
  bindOpt('o_sunEl3', 'v_sunEl3', v => { sunEl = v; }, v => Math.round(v) + '°');
  bindOpt('o_keyI3', 'v_keyI3', v => { keyI3 = v; }, v => v.toFixed(2));
  bindOpt('o_fillI3', 'v_fillI3', v => { fillI3 = v; }, v => v.toFixed(2));
  let bloom3 = 0.6;
  bindOpt('o_caustics', 'v_caustics', v => { ren.ssfr.wCaustics = v; }, v => v.toFixed(1));
  bindOpt('o_bloom', 'v_bloom', v => { bloom3 = v; ren.bloomAmt = v; }, v => v.toFixed(1));
  const cutEl = document.getElementById('o_cutaway') as HTMLInputElement | null;
  const containerEl = document.getElementById('o_container3') as HTMLSelectElement | null;
  const wallInvisibleBtn = document.getElementById('wallInvisibleBtn') as HTMLButtonElement | null;
  const gravModeEl = document.getElementById('o_gravMode3') as HTMLSelectElement | null;
  let containerMode = 0;
  let gravityMode: GravityMode3D = 'earth';
  const applyContainerMode = () => {
    containerMode = containerEl?.value === 'invisible' ? 1 : 0;
    wallInvisibleBtn?.setAttribute('aria-pressed', containerMode ? 'true' : 'false');
    markRenderDirty();
  };
  wallInvisibleBtn?.addEventListener('click', () => {
    if (!containerEl) return;
    containerEl.value = containerEl.value === 'invisible' ? 'glass' : 'invisible';
    containerEl.dispatchEvent(new Event('change', { bubbles: true }));
  }, so);
  const applyGravityMode = () => {
    const raw = gravModeEl?.value;
    gravityMode = (raw === 'sphere' || raw === 'zero' || raw === 'invert' || raw === 'tilt') ? raw : 'earth';
    sim.gravityMode = gravityMode;
    markRenderDirty();
  };
  containerEl?.addEventListener('change', applyContainerMode, so);
  gravModeEl?.addEventListener('change', applyGravityMode, so);
  if (containerEl) {
    const reqContainer = qs.get('container');
    if (reqContainer === 'invisible' || reqContainer === 'glass') containerEl.value = reqContainer;
    applyContainerMode();
  }
  if (gravModeEl) {
    const reqGrav = qs.get('gravity');
    if (reqGrav === 'sphere' || reqGrav === 'zero' || reqGrav === 'invert' || reqGrav === 'tilt' || reqGrav === 'earth') {
      gravModeEl.value = reqGrav;
    }
    applyGravityMode();
  }
  if (cutEl){
    const openCutaway = flags.cutaway === 'open';
    cutEl.checked = !openCutaway;
    cutawayOff = cutEl.checked ? 1 : 0;
    cutEl.addEventListener('change', () => { cutawayOff = cutEl.checked ? 1 : 0; }, so);
  }
  const viewEl = document.getElementById('o_view') as HTMLSelectElement | null;
  let syncFluidControls = () => {};
  if (viewEl && flags.ssfrView) viewEl.value = flags.ssfrView;
  const applyView = () => {
    if (!viewEl) return;
    ren.ssfr.view = ssfrViewId(viewEl.value);
    markRenderDirty();
    syncFluidControls();
  };
  viewEl?.addEventListener('change', applyView, so);
  applyView();
  const rendererEl = document.getElementById('o_renderer3d') as HTMLSelectElement | null;
  const rendererSummary = document.getElementById('renderer3d_summary');
  let syncLampTool = () => {};
  const syncRendererUi = () => {
    if (rendererEl) rendererEl.value = ren.kind;
    const title = ren.kind === 'ssfr'
      ? 'Rendu 3D — SSFR'
      : ren.kind === 'hybrid'
        ? 'Rendu 3D — hybride nappe+volume'
        : ren.kind === 'billboard'
          ? 'Rendu 3D — billboards'
          : 'Rendu 3D — heightfield 256²';
    if (rendererSummary) setRendererSummaryTitle(rendererSummary, title);
    document.body.classList.toggle('renderer-billboard', ren.kind === 'billboard');
    document.body.classList.toggle('renderer-heightfield', ren.kind === 'heightfield');
    paintLampCapability(ren.kind);
    syncFluidControls();
    syncLampTool();
    for (const element of document.querySelectorAll('#sec_ssfr .grp > :not(#lab_renderer3d):not(#lab_lampCapability):not(#lab_ssfrSpec)')){
      (element as HTMLElement).hidden = ren.kind !== 'ssfr' && ren.kind !== 'hybrid';
    }
  };
  rendererEl?.addEventListener('change', () => {
    const requested = fluidRendererKind3D(rendererEl.value);
    const fallback = document.activeElement instanceof HTMLButtonElement
      && document.activeElement.hasAttribute('data-lamp-renderer') ? document.activeElement : null;
    const focusTarget = fallback?.closest('#insp_lamp') ? document.getElementById('insp_kind') : rendererEl;
    let switched = false;
    rendererEl.disabled = true;
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-lamp-renderer]')) button.disabled = true;
    void switchRenderer(requested).then(() => {
      if (dead || session.signal.aborted) return;
      const url = new URL(location.href);
      url.searchParams.set('renderer', ren.kind);
      history.replaceState(null, '', url);
      syncRendererUi();
      switched = true;
      hud.textContent = helpHud();
    }).catch(error => {
      if (dead || session.signal.aborted) return;
      rendererSwitchError = error instanceof Error ? error.message : String(error);
      hud.textContent = rendererSwitchError + ' — le rendu précédent est conservé. Vous pouvez réessayer.';
      syncRendererUi();
    }).finally(() => {
      if (!dead && !session.signal.aborted) {
        rendererEl.disabled = false;
        for (const button of document.querySelectorAll<HTMLButtonElement>('[data-lamp-renderer]')) button.disabled = false;
        // Disabling the initiating button blurs it; restore focus after its replacement is enabled.
        if (fallback && (document.activeElement === document.body || document.activeElement === fallback)) {
          (switched ? focusTarget : fallback)?.focus();
        }
        markCameraDirty();
      }
    });
  }, so);
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-lamp-renderer]')) {
    button.addEventListener('click', () => {
      if (!rendererEl || rendererEl.disabled || !lampCapabilityMessage(ren.kind)) return;
      if (button.closest('#addMenu')) {
        setAddMenuOpen(false);
        document.getElementById('addBtn')?.focus();
      }
      rendererEl.value = 'hybrid';
      rendererEl.dispatchEvent(new Event('change'));
    }, so);
  }
  syncRendererUi();
  const tapCk = (document.getElementById('o_tapOn') as HTMLInputElement);
  if (tapCk){
    tapCk.checked = sim.tap.on;
    tapCk.addEventListener('change', e => { sim.tap.on = (e.target as HTMLInputElement).checked; }, so);
  }
  bindOpt('o_tapR', 'v_tapR', v => { sim.tap.rate = v; }, v => v + ' p/s');
  bindOpt('o_tapX', 'v_tapX', v => { sim.tap.x = v / 100; });
  const tapDepthLabel = document.getElementById('lab_tapZ');
  if (tapDepthLabel) tapDepthLabel.style.display = 'none';

  const autoEl = document.getElementById('o_auto') as HTMLInputElement | null;
  let autoQ = autoEl?.checked ?? true;
  let resScale = 1.0;
  let dprCap = 1.5;
  let autoScale = 1.0;
  autoEl?.addEventListener('change', e => {
    autoQualityWindow.invalidate();
    autoQ = (e.target as HTMLInputElement).checked;
    if (!autoQ) {
      autoScale = 1;
      ren.cfIterations = qualityIntent.cf;
      ren.blurIterations = qualityIntent.blur;
      applyRes3();
    }
  }, so);
  const qualEl = document.getElementById('o_qual') as HTMLSelectElement | null;
  dprCap = parseFloat(qualEl?.value || '1') || 1;
  const applyRes3 = () => {
    autoQualityWindow.invalidate();
    resizeController?.schedule();
  };
  resizeController = new DeferredResize3D({
    alive: () => !dead && !session.signal.aborted && !fatalGpuError && !ren.lastErr && !sim.lastErr,
    canRun: () => gpuGate.idle,
    run: async () => {
      const lease = gpuGate.tryAcquire('resize');
      if (!lease) return;
      gpuFramePending = true;
      resizeInFlight = true;
      let completed = false;
      try {
        assertSessionAlive();
        const dpr = Math.min(devicePixelRatio || 1, dprCap) * resScale * autoScale;
        const requestedDpr = Math.min(devicePixelRatio || 1, dprCap) * resScale;
        const css = canvas.getBoundingClientRect();
        const nextCss = { width: css.width, height: css.height };
        const cssChanged = cssAspectChanged3D(lastCssSize, nextCss);
        ren.ssfrFullResolutionPixelBudget = automaticSsfrBudget3D(
          innerWidth * innerHeight * requestedDpr * requestedDpr, requestedFieldBudget, autoScale);
        await ren.resize(innerWidth, innerHeight, dpr, session.signal);
        assertSessionAlive();
        lastCssSize = nextCss;
        if (resizeError) hud.textContent = helpHud();
        resizeError = null;
        if (shouldAdaptOverviewFraming3D({
          follow: cameraFramingFollow,
          flyEye: ren.flyEye,
          cssChanged,
        }) && nextCss.width >= 2 && nextCss.height >= 2) {
          const pose = cameraPoseOf();
          if (adaptOverviewFraming3D(pose, tank(), cssAspect3D(nextCss.width, nextCss.height), cameraFramingFollow)) {
            applyCameraPose(pose);
          }
        }
        markCameraDirty();
        completed = true;
      } catch (e){
        if (!dead && !session.signal.aborted && e instanceof RenderAllocationError3D && ren.bw > 0) {
          resizeError = 'Cette résolution n’a pas pu être appliquée. Le rendu précédent est conservé. Réduisez la résolution pour réessayer.';
          autoQualityWindow.invalidate();
          hud.textContent = resizeError;
        } else if (!dead && !session.signal.aborted) {
          terminateGpu('resize: ' + (e instanceof Error ? e.message : String(e)));
        }
      } finally {
        gpuFramePending = false;
        resizeInFlight = false;
        gpuGate.release(lease);
        if (completed) flushDeferredResize();
      }
    },
  });
  flushDeferredResize = () => {
    resizeController?.flush();
  };
  addEventListener('resize', applyRes3, so);
  bindOpt('o_res', 'v_res', v => { resScale = v / 100; applyRes3(); }, v => v + '%');
  qualEl?.addEventListener('change', () => {
    dprCap = parseFloat(qualEl.value || '1') || 1;
    applyRes3();
  }, so);
  const setOpt = (id: string, v: string | number) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.value = String(v);
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  };
  const applyLightingAmbiance = (id: LightingAmbiance3D) => {
    const lights = lightingAmbiance3D(id);
    setOpt('o_sunAz3', lights.sunAz);
    setOpt('o_sunEl3', lights.sunEl);
    setOpt('o_keyI3', lights.keyI);
    setOpt('o_fillI3', lights.fillI);
    const sel = document.getElementById('o_ambiance3') as HTMLSelectElement | null;
    if (sel) sel.value = id;
    paintAmbiance3Switch(id);
  };
  const ambianceEl = document.getElementById('o_ambiance3') as HTMLSelectElement | null;
  ambianceEl?.addEventListener('change', () => {
    applyLightingAmbiance(ambianceEl.value === 'nuit' ? 'nuit' : 'midi');
  }, so);
  installAmbiance3Bar(applyLightingAmbiance, signal);
  paintAmbiance3Switch(ambianceEl?.value === 'nuit' ? 'nuit' : 'midi');
  // Ultra 3D : 8k / 2 sous-pas / CF 4 — au-delà, le GPU sature trop souvent.
  const presetEl = document.getElementById('o_preset') as HTMLSelectElement | null;
  const applyPreset = (id: QualityPresetId) => {
    const p = QUALITY_PRESETS_3D[id];
    if (presetEl) presetEl.value = id;
    for (const k in p) setOpt(k, p[k]);
  };
  presetEl?.addEventListener('change', e => {
    const id = qualityPresetId((e.target as HTMLInputElement).value);
    const p = id ? VISUAL_QUALITY_3D[id] : null;
    if (!p) return;
    autoScale = 1;
    autoQualityWindow.invalidate();
    for (const k in p) setOpt(k, p[k]);
  }, so);
  const requestedPreset = qualityPresetId(flags.preset);
  if (requestedPreset) applyPreset(requestedPreset);
  else if (!Number.isSafeInteger(requestedParticleCount) || requestedParticleCount <= 0) applyPreset('med');
  if (!requestedPreset && !(requestedParticleCount > 0) && selftest === null) {
    if (presetEl) presetEl.value = 'low';
    for (const [id, value] of Object.entries(VISUAL_QUALITY_3D.low)) setOpt(id, value);
  }
  if (Number.isSafeInteger(requestedParticleCount) && requestedParticleCount > 0) {
    setOpt('o_pcount', Math.min(requestedParticleCount, safeParticleMax));
  }
  if (selftest !== null && resizeController.scheduled) {
    resizeController.cancelScheduled();
    const lease = await gpuGate.acquire('resize', { signal: session.signal });
    try {
      await ren.resize(
        innerWidth,
        innerHeight,
        Math.min(devicePixelRatio || 1, dprCap) * resScale * autoScale,
        session.signal,
      );
      assertSessionAlive();
    } finally { gpuGate.release(lease); }
  }

  let paused = false;
  let splashPending = false;
  const splashGpu = resources.own(new GpuSplash(ren.device, 3));
  let waterRenderer: FluidRendererKind3D = ren.kind === 'billboard' ? 'hybrid' : ren.kind;
  let describeScene = () => {};
  window.__gpuHealth = () => ({
    ready: !dead && !rendererSwitchPending && rendererFrameCount > 0 && !fatalGpuError && !ren.lastErr && !sim.lastErr,
    mode: solver === 'flex' ? '3d-flex' : '3d-pbf',
    elapsedMs: performance.now() - healthStartedAt,
    frameCount: submittedFrameCount,
    completedFrameCount,
    rendererFrameCount,
    firstFrameMs: firstFrameAt === null ? null : firstFrameAt - healthStartedAt,
    rendererKind: ren.kind,
    rendererSwitchError,
    rendererTransition,
    lastFrameAt: lastSubmittedFrameAt,
    particleCount: sim.aliveN || sim.N,
    capacity: sim.CAP,
    paused,
    hidden: document.hidden,
    queuePending: gpuGate.busy,
    fatalGpuError,
    rendererError: ren.lastErr,
    simulationError: sim.lastErr,
    cameraYaw: ren.yaw,
    cameraPitch: ren.pitch,
    cameraMode: ren.flyEye ? 'swim' : 'orbit',
    cameraEye: ren._camBasis().eye as [number, number, number],
    cameraFwd: ren._camBasis().fwd as [number, number, number],
    simulationElapsedTime,
    guideElapsedTime: heightfield?.elapsedSeconds ?? null,
    physicsTicks: physicsTicks.completedTicks,
    clock: clock.snapshot(),
  });
  const pauseBtn = (document.getElementById('o_pause') as HTMLButtonElement);
  const playback = installPlaybackRate(signal);
  let paintFloat = () => {};
  const audio = installWorkshopAudioBar(signal);
  const hearWorld = (splashImpulse = 0) => {
    syncWorkshopAudio(audio, {
      tapOn: sim.tap.on,
      holeW: 0,
      splashImpulse,
      paused,
      hidden: document.hidden,
    });
  };
  pauseBtn?.addEventListener('click', () => {
    autoQualityWindow.invalidate();
    paused = !paused;
    clock.update(performance.now(), !paused && !document.hidden, playback.scale());
    if (paused) {
      stirDrag = false;
      splashPending = false;
      stirCommand.abort();
      sim.mouse.on = false;
      sim.mouse.force = 0;
      sim.mouse.mv = [0, 0, 0];
    }
    setPlaybackAction(pauseBtn, paused ? 'Reprendre' : 'Pause');
    playback.sync(paused);
    syncFluidControls();
    syncPistonControls();
    describeScene();
    hearWorld(0);
  }, so);
  const stirControls = installStirControls(signal);
  syncPistonControls = installPistonControls({ piston, bounds: () => ({ left: sim.boxMin[0], right: sim.boxMax[0] }), paused: () => paused, signal }).sync;
  syncFluidControls = installFluidControls({
    mode: '3d', signal,
    state: () => ({ view: viewEl?.value ?? 'final', particles: ren.kind === 'billboard', paused, busy: rendererSwitchPending || splashPending }),
    change: async (view, particles) => {
      if (particles && ren.kind !== 'billboard') waterRenderer = ren.kind;
      let kind = particles ? 'billboard' as const : ren.kind === 'billboard' ? waterRenderer : ren.kind;
      // The heightfield renderer does not expose the four SSFR diagnostic terms.
      if (!particles && view !== 'final' && kind === 'heightfield') kind = 'hybrid';
      await switchRenderer(kind);
      if (dead || signal?.aborted) return;
      if (viewEl) viewEl.value = view;
      applyView(); syncRendererUi();
      const url = new URL(location.href); url.searchParams.set('renderer', ren.kind); history.replaceState(null, '', url);
      markRenderDirty();
    },
    splash: () => { splashPending = true; },
  }).sync;
  document.getElementById('o_resetWater')?.addEventListener('click', () => {
    const value = Number((document.getElementById('o_water') as HTMLInputElement).value);
    void resetWater(Math.min(1, Math.max(0.1, value / 100))).then(() => {
      if (dead) return;
      markRenderDirty();
      hud.textContent = 'Eau réinitialisée';
      announceAction('Eau réinitialisée');
    }).catch(() => undefined);
  }, so);
  let noteUserAddBody = () => {};
  let noteUserAddRock = () => {};
  let noteUserAddLight = () => {};
  (document.getElementById('o_duck') as HTMLButtonElement)?.addEventListener('click', () => {
    sim.dropBody(1);
    selectObj({ kind: 'body', index: sim.bodies.length - 1 });
    noteUserAddBody();
    scheduleScene();
  }, so);
  (document.getElementById('o_ball') as HTMLButtonElement)?.addEventListener('click', () => {
    sim.dropBody(0);
    selectObj({ kind: 'body', index: sim.bodies.length - 1 });
    noteUserAddBody();
    scheduleScene();
  }, so);
  (document.getElementById('o_rocks') as HTMLButtonElement)?.addEventListener('click', () => {
    rockMode = !rockMode;
    hud.textContent = rockMode
      ? 'Rochers : cliquez au sol pour poser • C : tout effacer'
      : helpHud();
  }, so);
  (document.getElementById('o_clearRocks') as HTMLButtonElement)?.addEventListener('click', () => {
    sim.clearRocks();
    rockIds.length = 0;
    if (sel?.kind === 'rock') selectObj(null);
    scheduleScene();
  }, so);
  (document.getElementById('o_drain') as HTMLButtonElement)?.addEventListener('click', () => {
    sim.floorOn = sim.floorOn > 0.5 ? 0.0 : 1.0;
    hud.textContent = helpHud();
  }, so);

  // 💧 : clic gauche = agiter, clic droit = orbite. H / Espace = déplacer la vue.
  let dragging = false, lastX = 0, lastY = 0, lastMX: number | null = null, lastMY: number | null = null;
  let cameraDrag: CameraPointerMode3D = null;
  let grabbed = -1, grabDist = 0;
  let bodyThrow: BodyThrow3D | null = null;
  let grabOffset = [0, 0, 0];
  let dragRock = -1;
  let dragLight = -1;
  let dragTap = false;
  let pouring = false;
  let keyboardPouring = false;
  let lastAimEye: number[] | null = null;
  let lastAimRd: number[] | null = null;
  let lightPreviewArmed = false;
  let sel: Selection | null = null;
  let persistScene = () => {};
  const scheduleScene = () => { markRenderDirty(); persistScene(); };
  let restoreSceneDocument = (_doc: SceneDocument, _opts: { applyCamera: boolean; selectId?: string | null }) => {};
  let scheduleView = () => {};
  const rockIds: string[] = [];
  const lightIds: string[] = [];
  let sceneDocId = `atelier-${persistModeToSceneMode(solver)}`;
  let sceneSeed = 0;
  let sceneTitle: string | undefined;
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
  const placeRock3 = (x: number, z: number, r: number) => {
    const n = sim.rockN;
    sim.addRock(x, z, r);
    if (sim.rockN <= n) return -1;
    rockIds.push(nextObjectId('rock', usedObjectIds()));
    noteUserAddRock();
    return sim.rockN - 1;
  };
  const setControlQuiet = (id: string, value: string | number, labelId?: string, fmt?: (n: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = String(value);
    if (!labelId) return;
    const lab = document.getElementById(labelId);
    if (lab) lab.textContent = fmt ? fmt(Number(value)) : String(value);
  };
  const captureSceneDocument = (): SceneDocument => {
    const used = usedObjectIds();
    syncPackedIds(rockIds, sim.rockN, 'rock', used);
    syncPackedIds(lightIds, lightN3, 'light', used);
    const rocks: LiveSceneCapture['rocks'] = Array.from({ length: sim.rockN }, (_, i) => ({
      id: rockIds[i],
      x: sim.rocks[i * 4],
      y: sim.rocks[i * 4 + 1],
      z: sim.rocks[i * 4 + 2],
      r: sim.rocks[i * 4 + 3],
    }));
    const lightsLive: LiveSceneCapture['lights'] = Array.from({ length: lightN3 }, (_, i) => {
      const o = i * LIGHT3_STRIDE;
      return {
        id: lightIds[i],
        x: lights3[o],
        y: lights3[o + 1],
        z: lights3[o + 2],
        kind: light3KindOf(lights3, i),
        intensity: lights3[o + LIGHT3_SLOT.intensity],
        ax: lights3[o + LIGHT3_SLOT.ax],
        ay: lights3[o + LIGHT3_SLOT.ay],
        az: lights3[o + LIGHT3_SLOT.az],
        cone: lights3[o + LIGHT3_SLOT.cone],
        r: lights3[o + LIGHT3_SLOT.r],
        g: lights3[o + LIGHT3_SLOT.g],
        b: lights3[o + LIGHT3_SLOT.b],
      };
    });
    const pcEl = document.getElementById('o_pcount') as HTMLInputElement | null;
    const waterEl = document.getElementById('o_water') as HTMLInputElement | null;
    const ambiance = (document.getElementById('o_ambiance3') as HTMLSelectElement | null)?.value;
    const fly = ren.flyEye;
    return buildSceneDocument({
      mode: persistModeToSceneMode(solver),
      id: sceneDocId,
      title: sceneTitle,
      seed: sceneSeed,
      tank: {
        kind: '3d',
        min: [sim.boxMin[0], sim.boxMin[1], sim.boxMin[2]],
        max: [sim.boxMax[0], sim.boxMax[1], sim.boxMax[2]],
      },
      bodies: sim.bodies.map(body => ({
        id: ensureBodyId(body),
        type: body.type,
        r: body.r,
        x: body.x,
        y: body.y,
        z: body.z,
        ratio: body.ratio,
        quaternion: [body.qx, body.qy, body.qz, body.qw],
      })),
      rocks,
      lights: lightsLive,
      camera: {
        kind: '3d',
        yaw: ren.yaw,
        pitch: ren.pitch,
        dist: ren.dist,
        tx: ren.target[0],
        ty: ren.target[1],
        tz: ren.target[2],
        fly: !!fly,
        fx: fly ? fly[0] : 0,
        fy: fly ? fly[1] : 48,
        fz: fly ? fly[2] : 90,
      },
      simulation: {
        particleCount: Math.trunc(parseFloat(pcEl?.value ?? '')) || sim.maxN,
        gravity: TUNE3.grav,
        waterFill: waterEl ? (parseFloat(waterEl.value) || 100) / 100 : 1,
      },
      ...(ambiance === 'midi' || ambiance === 'nuit' ? { ambiance } : {}),
    });
  };
  window.__sceneDocument = () => captureSceneDocument();
  const editHistory = new EditHistory();
  let objectDrag: { id: string; from: SceneVec } | null = null;
  let inspModify: InspectorModifyGesture<Partial<SceneObject>> | null = null;
  let syncChrome = () => syncEditChrome(editHistory, false);
  const markCameraDirty = () => {
    markRenderDirty();
    scheduleView();
  };
  const syncCameraChrome = () => {
    const swim = !!ren.flyEye;
    document.body.classList.toggle('cam-swim', swim);
    const orbitBtn = document.getElementById('camOrbit');
    const swimBtn = document.getElementById('camSwim');
    const pad = document.getElementById('swimPad');
    orbitBtn?.setAttribute('aria-pressed', swim ? 'false' : 'true');
    swimBtn?.setAttribute('aria-pressed', swim ? 'true' : 'false');
    if (pad) pad.hidden = !swim;
    if (!swim) {
      flyKeys.clear();
      swimMotion.reset();
      padPointers.clear();
    }
  };
  const applyCameraMode = (mode: CameraMode3D) => {
    abortStirGesture();
    const pose = cameraPoseOf();
    setCameraMode3D(pose, mode);
    // Entering swim changes navigation mode, never the user's chosen view.
    applyCameraPose(pose);
    swimMotion.reset();
    flyKeys.clear();
    if (document.activeElement instanceof HTMLElement && document.activeElement !== canvas) {
      document.activeElement.blur();
    }
    hud.textContent = helpHud();
    syncCameraChrome();
    markCameraDirty();
  };
  const recenterCamera = () => {
    const rect = canvas.getBoundingClientRect();
    const pose = cameraPoseOf();
    const waterY = lightWaterY();
    if (pose.flyEye && isEyeUnderSheet3D(pose.flyEye[1], waterY)) {
      aimUnderwaterSnell3D(pose, waterY, tankCenter());
    } else {
      recenterCamera3D(pose, tank(), Math.max(rect.width, 1) / Math.max(rect.height, 1));
      cameraFramingFollow = 'overview';
    }
    applyCameraPose(pose);
    swimMotion.reset();
    flyKeys.clear();
    if (document.activeElement instanceof HTMLElement && document.activeElement !== canvas) {
      document.activeElement.blur();
    }
    hud.textContent = helpHud();
    syncCameraChrome();
    markCameraDirty();
  };
  const endPointerGesture = (reason: PointerGestureReason3D, pointerId?: number) => {
    if (pointerId != null && gesture.pointerId !== pointerId) return;
    const commit = reason === 'pointerup';
    finishObjectDrag(commit ? 'commit' : 'abort');
    releasePointer3D(canvas, gesture, pointerId);
    dragging = false;
    cameraDrag = null;
    stirDrag = false;
    finishStirGesture3D(stirCommand, reason);
    syncCursor();
    if (grabbed >= 0){
      const b = sim.bodies[grabbed];
      if (bodyThrow && commit && !paused) {
        [b.vx, b.vy, b.vz] = bodyThrow.release(performance.now());
        sim._bodyDirty = true;
      }
      bodyThrow = null;
      b.tx = b.ty = b.tz = null;
      grabbed = -1;
    }
    if (dragTap){
      document.getElementById('o_tapX')?.dispatchEvent(new Event('input'));
      document.getElementById('o_tapZ')?.dispatchEvent(new Event('input'));
    }
    dragRock = -1;
    sim.rockHeld = -1;
    dragLight = -1;
    dragTap = false;
    pouring = false;
    sim.pour = null;
    lastMX = lastMY = null;
    sim.mouse.on = false;
    if (reason === 'blur' || reason === 'hidden') {
      flyKeys.clear();
      swimMotion.reset();
      padPointers.clear();
      spaceHeld = false;
      spaceUsedAsHand = false;
      lightPreviewArmed = false;
      hideGizmo(lightPreviewEl());
    }
    scheduleScene();
  };
  document.getElementById('camOrbit')?.addEventListener('click', () => applyCameraMode('orbit'), so);
  document.getElementById('camSwim')?.addEventListener('click', () => applyCameraMode('swim'), so);
  document.getElementById('camRecenter')?.addEventListener('click', () => recenterCamera(), so);
  const swimPad = document.getElementById('swimPad');
  swimPad?.addEventListener('pointerdown', e => {
    const btn = (e.target as HTMLElement | null)?.closest('[data-code]') as HTMLElement | null;
    const code = btn?.dataset.code;
    if (!code || !ren.flyEye) return;
    e.preventDefault();
    e.stopPropagation();
    btn.setPointerCapture?.(e.pointerId);
    padPointers.set(e.pointerId, code);
    flyKeys.add(code);
    btn.classList.add('active');
  }, so);
  const releasePadPointer = (e: PointerEvent) => {
    const code = padPointers.get(e.pointerId);
    if (!code) return;
    e.preventDefault();
    e.stopPropagation();
    padPointers.delete(e.pointerId);
    if (![...padPointers.values()].includes(code)) flyKeys.delete(code);
    (e.target as HTMLElement | null)?.closest('[data-code]')?.classList.remove('active');
  };
  swimPad?.addEventListener('pointerup', releasePadPointer, so);
  swimPad?.addEventListener('pointercancel', releasePadPointer, so);
  swimPad?.addEventListener('lostpointercapture', releasePadPointer, so);
  syncCameraChrome();
  type Tool3 = 'surfboard' | 'select' | 'interact' | 'pour' | 'rock' | 'duck' | 'ball' | 'erase' | 'light' | 'neon' | 'led';
  const isLightPlaceTool = (t: Tool3) => t === 'light' || t === 'neon' || t === 'led';
  // Défaut « agiter » : le HUD promet « glisser : agiter » ; avec l'ancien
  // défaut « select » un glisser gauche dans l'eau ne faisait rien.
  let tool: Tool3 = 'interact';
  let handMode = false;
  let spaceHeld = false;
  let spaceUsedAsHand = false;
  let stirDrag = false;
  function abortStirGesture() {
    stirDrag = false;
    stirCommand.abort();
    sim.mouse.on = false; sim.mouse.force = 0; sim.mouse.mv = [0, 0, 0];
    lastMX = lastMY = null;
  }
  const isFieldTarget = (t: EventTarget | null) => isEditableKeyboardTarget(t);
  const isHand = () => handMode || spaceHeld;
  const helpHud = () => {
    if (sim.floorOn <= 0.5) return 'Vidange ! Le sol est ouvert — V pour refermer';
    if (handMode) return HUD_HAND;
    if (rockMode) return 'Rochers : cliquez au sol pour poser • C : tout effacer';
    return contextHud3D({ swim: !!ren.flyEye, tool });
  };
  const syncCursor = () => {
    if (dragging && cameraDrag) canvas.style.cursor = 'grabbing';
    else if (isHand()) canvas.style.cursor = 'grab';
    else if (tool === 'select') canvas.style.cursor = 'default';
    else if (tool === 'interact') canvas.style.cursor = (stirDrag || !dragging) ? 'cell' : 'grab';
    else canvas.style.cursor = 'grab';
  };
  const rayFromEvent = (e: PointerEvent) => {
    const cam = ren._camBasis();
    const tanF = Math.tan(50 * Math.PI / 360);
    const rect = canvas.getBoundingClientRect();
    const aspect = Math.max(rect.width, 1) / Math.max(rect.height, 1);
    const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2;
    const rd = norm3(add3(
      cam.fwd,
      add3(scale3(cam.right, nx * tanF * aspect), scale3(cam.up, ny * tanF))
    ));
    return { eye: cam.eye, rd };
  };
  const lights3 = new Float32Array(MAX_LIGHTS * LIGHT3_STRIDE);
  let lightN3 = 0;
  let fillInsp3: () => void = () => {};
  let hideInsp3: () => void = () => {};
  let refreshSceneList: () => void = () => {};
  const lightBox = (): LightPlaceBox => ({ min: sim.boxMin, max: sim.boxMax });
  const hideLightPreview = () => { hideGizmo(lightPreviewEl()); };
  const updateLightPreview = (eye?: number[] | null, rd?: number[] | null) => {
    if (!isLightPlaceTool(tool) || dragging || !lightPreviewArmed || lampCapabilityMessage(ren.kind)) {
      hideLightPreview();
      return;
    }
    const origin = eye ?? lastAimEye;
    const ray = rd ?? lastAimRd;
    if (!origin || !ray) { hideLightPreview(); return; }
    const placed = placeLightFromRay(origin, ray, lightBox(), { waterLevel: lightWaterY() });
    const el = lightPreviewEl();
    if (!placed.ok) { hideGizmo(el); return; }
    const rect = { left: 0, top: 0, width: ren.cssW || innerWidth, height: ren.cssH || innerHeight };
    const p = projectWorldToCss(placed.point, ren._camBasis(), rect);
    if (!p.visible) { hideGizmo(el); return; }
    placeGizmo(el, p.x, p.y, gizmoSizePx(8, p.depth, rect.height), { axes: 2 });
  };
  const placeLightFromAim = (eye: number[], rd: number[]) => (
    placeLightFromRay(eye, rd, lightBox(), { waterLevel: lightWaterY() })
  );
  const bodyName = (type: number | undefined) => type === SURFBOARD_TYPE ? 'Planche' : type === 1 ? 'Canard' : 'Ballon';
  const lightKindLabel = (index: number) => {
    const kind = light3KindOf(lights3, index);
    return kind === 'neon' ? 'Néon' : kind === 'led' ? 'LED' : 'Lampe';
  };
  const selName = (s: Selection) => s.kind === 'rock' ? 'Rocher'
    : s.kind === 'tap' ? 'Robinet'
    : s.kind === 'light' ? lightKindLabel(s.index)
    : bodyName(sim.bodies[s.index]?.type);
  const publishScene = () => {
    const selected = sel ? selName(sel) : null;
    publishSceneDescription(sceneDescription({
      mode: solver === 'flex' ? 'flex' : '3d',
      objectCount: sim.bodies.length + sim.rockN + lightN3,
      selected,
      tool,
      paused,
    }));
  };
  const selectObj = (next: Selection | null) => {
    sel = next;
    markRenderDirty();
    if (!next){
      hideGizmo(gizmoEl());
      hideInsp3();
      if (!handMode) hud.textContent = helpHud();
      publishScene();
      syncChrome();
      return;
    }
    fillInsp3();
    hud.textContent = next.kind === 'tap'
      ? tapHud()
      : next.kind === 'light'
        ? selectionHud('Lampe')
        : selectionHud(selName(next));
    publishScene();
    syncChrome();
  };
  describeScene = publishScene;
  const selectedObjectId = (): string | null => {
    if (!sel || sel.kind === 'tap') return null;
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
      b.x = pos[0]; b.y = pos[1] ?? b.y; b.z = pos[2] ?? b.z;
      b.tx = b.ty = b.tz = null;
      sim._bodyDirty = true;
      sim._solidDirty = true;
      return;
    }
    const ri = rockIds.indexOf(id);
    if (ri >= 0) {
      sim.rocks[ri * 4] = pos[0];
      sim.rocks[ri * 4 + 1] = pos[1] ?? sim.rocks[ri * 4 + 1];
      sim.rocks[ri * 4 + 2] = pos[2] ?? sim.rocks[ri * 4 + 2];
      sim._rockDirty = true;
      return;
    }
    const li = lightIds.indexOf(id);
    if (li >= 0) {
      const o = li * LIGHT3_STRIDE;
      lights3[o] = pos[0];
      lights3[o + 1] = pos[1] ?? lights3[o + 1];
      lights3[o + 2] = pos[2] ?? lights3[o + 2];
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
  const applyHistoryDoc = (next: SceneDocument, cmd: EditCommand, selectId: string | null) => {
    restoreSceneDocument(next, { applyCamera: cmd.type === 'import' && cmd.restoreCamera === true, selectId });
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
    const rect = canvas.getBoundingClientRect();
    const p = projectWorldToCss(
      obj.position.length >= 3 ? obj.position : [obj.position[0], obj.position[1], 0],
      ren._camBasis(),
      rect,
    );
    return p.visible ? { x: p.x, y: p.y } : null;
  };
  window.__pickAudit = () => ({
    paused,
    simulationElapsedTime,
    physicsTicks: physicsTicks.completedTicks,
    heightfieldElapsed: heightfield?.elapsedSeconds ?? null,
    selectedId: selectedObjectId(),
    selection: sel,
    insp: (document.getElementById('insp_pick') as HTMLSelectElement | null)?.value ?? '',
    bodies: sim.bodies.map((body, index) => ({
      id: ensureBodyId(body),
      index,
      type: body.type,
      x: body.x, y: body.y, z: body.z, r: body.r,
    })),
  });
  window.__placePickPair = () => {
    const cam = ren._camBasis();
    const cx = (sim.boxMin[0] + sim.boxMax[0]) * 0.5;
    const cy = sim.boxMin[1] + (sim.boxMax[1] - sim.boxMin[1]) * 0.32;
    const cz = (sim.boxMin[2] + sim.boxMax[2]) * 0.5;
    const along = (towardCamera: number) => sim.dropBody(
      0,
      cx - towardCamera * cam.fwd[0] * 90,
      cy - towardCamera * cam.fwd[1] * 90,
      cz - towardCamera * cam.fwd[2] * 90,
    );
    const front = along(1);
    const frontId = ensureBodyId(front);
    noteUserAddBody();
    const back = along(-1);
    const backId = ensureBodyId(back);
    noteUserAddBody();
    refreshSceneList();
    scheduleScene();
    selectObj(null);
    return {
      frontId,
      backId,
      frontIndex: sim.bodies.findIndex(body => body.id === frontId),
      backIndex: sim.bodies.findIndex(body => body.id === backId),
      frontScreen: window.__objectScreen?.(frontId) ?? null,
      backScreen: window.__objectScreen?.(backId) ?? null,
    };
  };
  const NEON_LED_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
    [0.0, 0.90, 1.0],
    [1.0, 0.17, 0.84],
    [0.0, 1.0, 0.66],
    [0.14, 0.48, 1.0],
    [0.66, 0.33, 0.97],
    [1.0, 0.48, 0.16],
  ];
  let colorfulLightSeq = 0;
  const addLight3 = (
    x: number,
    y: number,
    z: number,
    opts?: {
      kind?: Light3Kind;
      intensity?: number;
      ax?: number;
      ay?: number;
      az?: number;
      cone?: number;
      r?: number;
      g?: number;
      b?: number;
    },
  ): number | null => {
    const unavailable = lampCapabilityMessage(ren.kind);
    if (unavailable) {
      hud.textContent = unavailable;
      announceAction(unavailable);
      return null;
    }
    if (lightN3 >= MAX_LIGHTS){
      lights3.copyWithin(0, LIGHT3_STRIDE);
      lightIds.shift();
      lightN3 = MAX_LIGHTS - 1;
    }
    const cx = (sim.boxMin[0] + sim.boxMax[0]) * 0.5;
    const cz = (sim.boxMin[2] + sim.boxMax[2]) * 0.5;
    const kind = opts?.kind ?? 'point';
    const sw = (kind === 'neon' || kind === 'led')
      ? NEON_LED_PALETTE[colorfulLightSeq++ % NEON_LED_PALETTE.length]
      : [1, 0.96, 0.82] as const;
    const defaultY = kind === 'neon'
      ? Math.min(y, Math.max(sim.boxMin[1] + 22, lightWaterY() - 28))
      : kind === 'led'
        ? Math.min(y, sim.boxMin[1] + 24)
        : y;
    const clampedY = clampLightHeight(opts?.kind ? defaultY : y, lightBox());
    writeLight3(lights3, lightN3, {
      x,
      y: opts?.intensity !== undefined ? clampLightHeight(y, lightBox()) : clampedY,
      z,
      kind,
      intensity: opts?.intensity ?? (kind === 'neon' ? 1.55 : kind === 'led' ? 1.45 : 1.15),
      ax: opts?.ax ?? (kind === 'neon' ? 1 : cx - x),
      ay: opts?.ay ?? (kind === 'neon' ? 0 : (sim.boxMin[1] + 40) - clampedY),
      az: opts?.az ?? (kind === 'neon' ? 0 : cz - z),
      cone: opts?.cone ?? 32,
      r: opts?.r ?? sw[0],
      g: opts?.g ?? sw[1],
      b: opts?.b ?? sw[2],
    });
    lightIds.push(nextObjectId('light', usedObjectIds()));
    lightN3++;
    scheduleScene();
    noteUserAddLight();
    return lightN3 - 1;
  };
  const removeLight3 = (i: number) => {
    if (i < 0 || i >= lightN3) return;
    lights3.copyWithin(i * LIGHT3_STRIDE, (i + 1) * LIGHT3_STRIDE);
    lightIds.splice(i, 1);
    lightN3--;
    lights3.fill(0, lightN3 * LIGHT3_STRIDE);
    sel = shiftSelection(sel, 'light', i);
    if (dragLight === i) dragLight = -1;
    else if (dragLight > i) dragLight--;
    scheduleScene();
  };
  const setTool3 = (next: Tool3) => {
    tool = next;
    if (next !== 'interact') {
      stirDrag = false; stirCommand.abort();
      sim.mouse.on = false; sim.mouse.force = 0; sim.mouse.mv = [0, 0, 0];
    }
    rockMode = next === 'rock';
    pouring = false;
    sim.pour = null;
    if (!isLightPlaceTool(next)) {
      lightPreviewArmed = false;
      hideLightPreview();
    }
    document.querySelectorAll('#tools [data-tool]').forEach(b => {
      const active = (b as HTMLElement).dataset.tool === next;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (!handMode) hud.textContent = helpHud();
    syncToolChrome(next);
    syncCursor();
    publishScene();
  };
  document.getElementById('tools')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest('button[data-tool]') as HTMLButtonElement | null;
    const t = btn?.dataset.tool;
    if (!t) return;
    setTool3(t as Tool3);
  }, so);
  syncLampTool = () => { if (isLightPlaceTool(tool) && lampCapabilityMessage(ren.kind)) setTool3('interact'); };
  setTool3('interact');
  const deleteSel = () => {
    if (!sel) return;
    if (sel.kind === 'tap'){
      sim.tap.on = false;
      const ck = document.getElementById('o_tapOn') as HTMLInputElement | null;
      if (ck) ck.checked = false;
      fillInsp3();
      scheduleScene();
      return;
    }
    const id = selectedObjectId();
    const object = id ? sceneObject(id) : undefined;
    announceAction('Objet supprimé');
    if (sel.kind === 'light'){
      removeLight3(sel.index);
      selectObj(sel);
      if (object) pushAndSync({ type: 'remove', object });
      return;
    }
    if (sel.kind === 'rock'){
      const i = sel.index;
      sim.removeRock(i);
      rockIds.splice(i, 1);
      if (dragRock === i) dragRock = -1;
      else if (dragRock > i) dragRock--;
      if (sim.rockHeld === i) sim.rockHeld = -1;
      else if (sim.rockHeld > i) sim.rockHeld--;
      selectObj(shiftSelection(sel, 'rock', i));
      scheduleScene();
      if (object) pushAndSync({ type: 'remove', object });
      return;
    }
    const i = sel.index;
    if (grabbed === i){
      const b = sim.bodies[i];
      if (b) b.tx = b.ty = b.tz = null;
      grabbed = -1;
    } else if (grabbed > i) grabbed--;
    sim.removeBody(i);
    selectObj(shiftSelection(sel, 'body', i));
    scheduleScene();
    if (object) pushAndSync({ type: 'remove', object });
  };
  {
    const insp = document.getElementById('insp');
    const title = document.getElementById('insp_title');
    const hint = document.getElementById('insp_hint');
    const empty = document.getElementById('insp_empty');
    const pick = document.getElementById('insp_pick') as HTMLSelectElement | null;
    const delBtn = document.getElementById('insp_del') as HTMLButtonElement | null;
    const dupBtn = document.getElementById('insp_dup') as HTMLButtonElement | null;
    const lamp = document.getElementById('insp_lamp');
    const obj = document.getElementById('insp_obj');
    const ratioLab = document.getElementById('insp_ratioLab');
    const ratioHint = document.getElementById('insp_ratioHint');
    const sizeLab = document.getElementById('insp_sizeLab');
    const tapLab = document.getElementById('insp_tapLab');
    const iRatio = document.getElementById('insp_ratio') as HTMLInputElement | null;
    const iSize = document.getElementById('insp_size') as HTMLInputElement | null;
    const iTap = document.getElementById('insp_tapOn') as HTMLInputElement | null;
    const iKind = document.getElementById('insp_kind') as HTMLSelectElement | null;
    const iInt = document.getElementById('insp_int') as HTMLInputElement | null;
    const iHeight = document.getElementById('insp_height') as HTMLInputElement | null;
    const iCol = document.getElementById('insp_col') as HTMLInputElement | null;
    const iDir = document.getElementById('insp_dir') as HTMLInputElement | null;
    const iCone = document.getElementById('insp_cone') as HTMLInputElement | null;
    const labDir = document.getElementById('insp_dirLab');
    const labCone = document.getElementById('insp_coneLab');
    const heightLab = document.getElementById('insp_heightLab');
    const vInt = document.getElementById('v_inspInt');
    const vHeight = document.getElementById('v_inspHeight');
    const vDir = document.getElementById('v_inspDir');
    const vCone = document.getElementById('v_inspCone');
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
      applyFloatReadout(floatRoot, floatMark, floatText, floatReadout({
        ratio: body.ratio,
        centerY: body.y,
        radius: body.type === SURFBOARD_TYPE
          ? surfboardExtent(qRotate([-body.qx, -body.qy, -body.qz, body.qw], [0, -1, 0]), body.r)
          : body.r,
        waterY: lightWaterY(),
        yDown: false,
        maxDisplacement: displacementCeiling('3d', body.type === 1, DUCK_PROXY_VOLUME_RATIO),
      }));
    };
    if (iRatio) configureRatioControl(iRatio, '3d');
    const sceneItems = () => {
      const items: { sel: Selection; label: string }[] = [];
      for (let i = 0; i < sim.bodies.length; i++){
        items.push({ sel: { kind: 'body', index: i }, label: bodyName(sim.bodies[i].type) + ' ' + (i + 1) });
      }
      for (let i = 0; i < sim.rockN; i++) items.push({ sel: { kind: 'rock', index: i }, label: 'Rocher ' + (i + 1) });
      for (let i = 0; i < lightN3; i++) items.push({ sel: { kind: 'light', index: i }, label: lightKindLabel(i) + ' ' + (i + 1) });
      items.push({ sel: { kind: 'tap', index: 0 }, label: 'Robinet' });
      return items;
    };
    const paintPick = () => {
      if (insp) insp.hidden = false;
      syncSceneSelect(pick, sceneItems(), sel);
    };
    refreshSceneList = paintPick;
    hideInsp3 = () => {
      if (lamp) lamp.hidden = true;
      if (obj) obj.hidden = true;
      if (empty) empty.hidden = false;
      if (hint) hint.hidden = true;
      if (delBtn) delBtn.hidden = true;
      if (dupBtn) dupBtn.hidden = true;
      if (title) title.textContent = 'Objets';
      paintPick();
      setInspectorSelection(false);
      paintFloat();
    };
    fillInsp3 = () => {
      if (!sel){ hideInsp3(); return; }
      setInspectorSelection(true);
      if (insp) insp.hidden = false;
      if (empty) empty.hidden = true;
      if (hint) hint.hidden = false;
      if (delBtn) delBtn.hidden = sel.kind === 'tap';
      if (dupBtn) dupBtn.hidden = sel.kind === 'tap';
      if (title) title.textContent = 'Objets';
      inspLock = true;
      const isLamp = sel.kind === 'light';
      const isTap = sel.kind === 'tap';
      const isBody = sel.kind === 'body';
      const isRock = sel.kind === 'rock';
      if (lamp) lamp.hidden = !isLamp;
      if (heightLab) heightLab.style.display = isLamp ? '' : 'none';
      if (obj) obj.hidden = isLamp;
      if (hint) hint.textContent = isLamp
        ? 'Glisser pour déplacer. Hauteur dans l’inspecteur. Spot : viser le bac. Point : omni.'
        : isTap
          ? 'Glisser pour déplacer. Case pour ouvrir ou fermer.'
          : isRock
            ? 'Glisser pour déplacer. Taille : rayon au sol.'
            : 'Glisser pour déplacer.';
      if (ratioLab) ratioLab.style.display = isBody ? '' : 'none';
      if (ratioHint) ratioHint.style.display = isBody ? '' : 'none';
      if (sizeLab) sizeLab.style.display = (isBody || isRock) ? '' : 'none';
      if (tapLab) tapLab.style.display = isTap ? '' : 'none';
      if (isLamp && sel.index >= 0 && sel.index < lightN3){
        const kind = light3KindOf(lights3, sel.index);
        const o = sel.index * LIGHT3_STRIDE;
        const volume = lightPlaceVolume(sim.boxMin, sim.boxMax);
        const height = clampLightHeight(lights3[o + 1], lightBox());
        if (iKind) iKind.value = kind;
        if (iInt) iInt.value = String(lights3[o + LIGHT3_SLOT.intensity]);
        if (vInt) vInt.textContent = Number(iInt?.value || 0).toFixed(2);
        if (heightLab) heightLab.style.display = '';
        if (iHeight) {
          iHeight.min = String(Math.round(volume.min[1]));
          iHeight.max = String(Math.round(volume.max[1]));
          iHeight.value = String(Math.round(height));
        }
        if (vHeight) vHeight.textContent = String(Math.round(height));
        if (iCol) iCol.value = rgbToHex(lights3[o + LIGHT3_SLOT.r], lights3[o + LIGHT3_SLOT.g], lights3[o + LIGHT3_SLOT.b]);
        if (iDir) iDir.value = String(Math.round(light3DirDeg(lights3, sel.index)));
        if (vDir) vDir.textContent = Math.round(light3DirDeg(lights3, sel.index)) + '°';
        if (iCone) iCone.value = String(lights3[o + LIGHT3_SLOT.cone] || 32);
        if (vCone) vCone.textContent = Math.round(Number(iCone?.value || 32)) + '°';
        if (labDir) labDir.style.display = (kind === 'spot' || kind === 'neon') ? '' : 'none';
        if (labCone) labCone.style.display = kind === 'spot' ? '' : 'none';
      }
      if (isBody){
        const b = sim.bodies[sel.index];
        if (b){
          syncRatioControl(iRatio, vRatio, b.ratio, '3d', ratioHint);
          if (iSize) iSize.value = String(Math.round(b.r));
          if (vSize) vSize.textContent = String(Math.round(b.r));
        }
      } else {
        iRatio?.classList.remove('ratio-preserved');
        if (isRock){
          const r = sim.rocks[sel.index * 4 + 3];
          if (iSize) iSize.value = String(Math.round(r));
          if (vSize) vSize.textContent = String(Math.round(r));
        } else if (isTap && iTap){
          iTap.checked = sim.tap.on;
        }
      }
      paintPick();
      inspLock = false;
      paintFloat();
    };
    const applyInsp3 = (fields: { ratio?: boolean; size?: boolean } | Event = {}) => {
      const which = fields instanceof Event ? {} : fields;
      if (inspLock || !sel) return;
      const skipHistory = sel.kind === 'tap';
      const id = skipHistory ? null : selectedObjectId();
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
          if (applyBodyInspectorField(b, 'ratio', iRatio.value, '3d').wrote) wrote = true;
          syncRatioControl(iRatio, vRatio, b.ratio, '3d', ratioHint);
        }
        if (which.size && iSize){
          if (applyBodyInspectorField(b, 'size', iSize.value, '3d').wrote) wrote = true;
          if (vSize) vSize.textContent = String(Math.round(b.r));
        }
        if (wrote) {
          sim._bodyDirty = true;
          scheduleScene();
          paintFloat();
        }
      } else if (sel.kind === 'rock'){
        const i = sel.index;
        if (i < 0 || i >= sim.rockN || !iSize) return;
        const r = Math.min(56, Math.max(10, parseFloat(iSize.value) || sim.rocks[i * 4 + 3]));
        sim.rocks[i * 4 + 3] = r;
        sim.rocks[i * 4 + 1] = r * 0.55;
        if (vSize) vSize.textContent = String(Math.round(r));
        sim._rockDirty = true;
        scheduleScene();
      } else if (sel.kind === 'tap' && iTap){
        sim.tap.on = iTap.checked;
        const ck = document.getElementById('o_tapOn') as HTMLInputElement | null;
        if (ck) ck.checked = iTap.checked;
        scheduleScene();
      } else if (sel.kind === 'light' && sel.index >= 0 && sel.index < lightN3){
        const o = sel.index * LIGHT3_STRIDE;
        const rawKind = iKind?.value;
        const kind: Light3Kind =
          rawKind === 'point' || rawKind === 'neon' || rawKind === 'led' ? rawKind : 'spot';
        const rgb = hexToRgb(iCol?.value || '#fff4d0');
        writeLight3(lights3, sel.index, {
          x: lights3[o], y: clampLightHeight(parseFloat(iHeight?.value || String(lights3[o + 1])), lightBox()), z: lights3[o + 2], kind,
          intensity: parseFloat(iInt?.value || '1'),
          ax: lights3[o + LIGHT3_SLOT.ax], ay: lights3[o + LIGHT3_SLOT.ay], az: lights3[o + LIGHT3_SLOT.az],
          cone: parseFloat(iCone?.value || '32'),
          r: rgb[0], g: rgb[1], b: rgb[2]
        });
        if (iDir && (kind === 'spot' || kind === 'neon')) setLight3DirDeg(lights3, sel.index, parseFloat(iDir.value));
        if (vInt) vInt.textContent = Number(iInt?.value || 0).toFixed(2);
        if (vHeight) vHeight.textContent = String(Math.round(lights3[o + 1]));
        if (vDir) vDir.textContent = Math.round(parseFloat(iDir?.value || '90')) + '°';
        if (vCone) vCone.textContent = Math.round(parseFloat(iCone?.value || '32')) + '°';
        if (labDir) labDir.style.display = (kind === 'spot' || kind === 'neon') ? '' : 'none';
        if (labCone) labCone.style.display = kind === 'spot' ? '' : 'none';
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
    const endInspModify = () => { inspModify = clearInspectorField(editHistory); };
    iRatio?.addEventListener('input', () => applyInsp3({ ratio: true }), so);
    iSize?.addEventListener('input', () => applyInsp3({ size: true }), so);
    iTap?.addEventListener('change', applyInsp3, so);
    iKind?.addEventListener('change', applyInsp3, so);
    iInt?.addEventListener('input', applyInsp3, so);
    iHeight?.addEventListener('input', applyInsp3, so);
    iCol?.addEventListener('input', applyInsp3, so);
    document.getElementById('insp_swatches')?.addEventListener('click', e => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-swatch]');
      const hex = btn?.dataset.swatch;
      if (!hex || !iCol) return;
      iCol.value = hex;
      applyInsp3();
      endInspModify();
    }, so);
    iDir?.addEventListener('input', applyInsp3, so);
    iCone?.addEventListener('input', applyInsp3, so);
    for (const el of [iRatio, iSize, iInt, iHeight, iDir, iCone, iCol, iKind]) {
      el?.addEventListener('pointerup', endInspModify, so);
      el?.addEventListener('change', endInspModify, so);
    }
    pick?.addEventListener('change', () => {
      if (inspLock) return;
      selectObj(parseSceneItemKey(pick.value));
    }, so);
    document.getElementById('insp_del')?.addEventListener('click', () => { if (sel) deleteSel(); }, so);
    hideInsp3();
    document.getElementById('o_tapOn')?.addEventListener('change', () => {
      hearWorld(0);
      if (sel?.kind === 'tap') fillInsp3();
    }, so);
  }
  const gizmoAnchor3D = createSmoothAnchor(14);
  const inspAnchor3D = createSmoothAnchor(7.0);
  let lastGizmoMs3D = performance.now();
  const updateGizmo = () => {
    refreshSceneList();
    const now = performance.now();
    const dtSec = Math.min(0.05, Math.max(0.001, (now - lastGizmoMs3D) * 0.001));
    lastGizmoMs3D = now;
    const el = gizmoEl();
    const inspEl = document.getElementById('insp');
    if (!sel){
      gizmoAnchor3D.reset();
      hideGizmo(el);
      resetFloatingInspector(inspEl, inspAnchor3D);
      updateLightPreview();
      return;
    }
    let wx = 0, wy = 0, wz = 0, r = 20;
    if (sel.kind === 'tap'){
      const p = sim.holeCenter3();
      wx = p[0]; wy = p[1]; wz = p[2]; r = 28;
    } else if (sel.kind === 'light'){
      if (sel.index < 0 || sel.index >= lightN3){ selectObj(null); return; }
      const o = sel.index * LIGHT3_STRIDE;
      wx = lights3[o]; wy = lights3[o + 1]; wz = lights3[o + 2];
      r = light3KindOf(lights3, sel.index) === 'neon' ? 24 : 12;
    } else if (sel.kind === 'rock'){
      if (sel.index < 0 || sel.index >= sim.rockN){ selectObj(null); return; }
      wx = sim.rocks[sel.index * 4];
      wy = sim.rocks[sel.index * 4 + 1];
      wz = sim.rocks[sel.index * 4 + 2];
      r = sim.rocks[sel.index * 4 + 3];
    } else {
      const b = sim.bodies[sel.index];
      if (!b){ selectObj(null); return; }
      wx = b.x; wy = b.y; wz = b.z; r = b.r;
    }
    const rect = { left: 0, top: 0, width: ren.cssW || innerWidth, height: ren.cssH || innerHeight };
    const cam = ren._camBasis();
    const p = projectWorldToCss([wx, wy, wz], cam, rect);
    if (!p.visible){
      gizmoAnchor3D.reset();
      hideGizmo(el);
      resetFloatingInspector(inspEl, inspAnchor3D);
      updateLightPreview();
      return;
    }
    const sz = gizmoSizePx(r, p.depth, rect.height);
    const key = sceneItemKey(sel);
    placeSmoothGizmo(el, gizmoAnchor3D, p.x, p.y, sz, key, dtSec, { axes: 3 });
    const panelEl = document.getElementById('panel');
    const rightRes = panelEl && !panelEl.classList.contains('closed') ? (panelEl.offsetWidth + 24) : 16;
    placeFloatingInspector(inspEl, inspAnchor3D, p.x, p.y, sz * 0.5, key, dtSec, { rightReserved: rightRes });
    updateLightPreview();
  };
  const pick3D = (eye: number[], rd: number[]): { kind: 'body' | 'rock' | 'tap' | 'light'; index: number; t: number } | null => {
    const rocks = Array.from({ length: sim.rockN }, (_, i) => ({
      x: sim.rocks[i * 4], y: sim.rocks[i * 4 + 1], z: sim.rocks[i * 4 + 2], radius: sim.rocks[i * 4 + 3],
    }));
    const lights = Array.from({ length: lightN3 }, (_, i) => {
      const o = i * LIGHT3_STRIDE;
      return { x: lights3[o], y: lights3[o + 1], z: lights3[o + 2], radius: PICK_LIGHT_RADIUS };
    });
    const hit = pickScene3D({
      eye,
      rd,
      bodies: sim.bodies,
      rocks,
      lights,
      tapAnchor: sim.holeCenter3(),
      viewportHeight: ren.cssH || innerHeight,
      pickDuckMesh,
      pickSurfboardMesh,
      pickTapMesh: (e, d, anchor) => pickTapMesh(e as number[], d as number[], anchor),
    });
    return hit ? { kind: hit.kind, index: hit.index, t: hit.t } : null;
  };
  const hitPlaneY = (eye: number[], rd: number[], y: number): [number, number, number] | null => {
    if (Math.abs(rd[1]) < 0.02) return null;
    const t = (y - eye[1]) / rd[1];
    if (t < 0 || t > 3000) return null;
    return [eye[0] + rd[0] * t, y, eye[2] + rd[2] * t];
  };
  const pourPoint = (eye: number[], rd: number[]): { x: number; y: number; z: number } => {
    const yPlane = sim.boxMax[1] - 8;
    let p = hitPlaneY(eye, rd, yPlane);
    if (!p){
      const t = 160;
      p = [eye[0] + rd[0] * t, Math.min(yPlane, Math.max(40, eye[1] + rd[1] * t)), eye[2] + rd[2] * t];
    }
    const m = 24;
    return {
      x: Math.min(sim.boxMax[0] - m, Math.max(sim.boxMin[0] + m, p[0])),
      y: Math.min(sim.boxMax[1] + 40, Math.max(sim.boxMin[1] + 40, p[1])),
      z: Math.min(sim.boxMax[2] - m, Math.max(sim.boxMin[2] + m, p[2]))
    };
  };
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); }, so);
  canvas.addEventListener('pointerleave', () => {
    lightPreviewArmed = false;
    hideLightPreview();
    if (solver === 'flex' && !stirDrag){
      sim.mouse.on = false;
      sim.mouse.force = 0;
      stirCommand.setPose({ ...stirCommand.poseSnapshot(), force: 0 });
    }
  }, so);
  canvas.addEventListener('pointerdown', e => {
    if (!isTrackedPointer3D(gesture, e.pointerId)) {
      e.preventDefault();
      return;
    }
    sim.mouse.mv = [0, 0, 0];
    stirDrag = false;
    capturePointer3D(canvas, gesture, e.pointerId);
    cameraDrag = cameraPointerMode3D(e.button, isHand());
    if (!cameraDrag && ren.flyEye && e.button === 0 && isHand()) cameraDrag = 'pan';
    if (cameraDrag){
      e.preventDefault();
      dragging = true; lastX = e.clientX; lastY = e.clientY;
      if (cameraDrag === 'pan' && spaceHeld) spaceUsedAsHand = true;
      noteVoluntaryCamera();
      sim.mouse.on = false;
      syncCursor();
      return;
    }
    const { eye, rd } = rayFromEvent(e);
    lastAimEye = eye;
    lastAimRd = rd;
    if (tool === 'pour'){
      pouring = true;
      sim.pour = pourPoint(eye, rd);
      return;
    }
    if (tool === 'erase'){
      const hit = pick3D(eye, rd);
      if (hit && hit.kind !== 'tap'){
        selectObj({ kind: hit.kind, index: hit.index });
        deleteSel();
      }
      return;
    }
    if (isLightPlaceTool(tool)){
      const existing = pick3D(eye, rd);
      if (existing?.kind === 'light'){
        hideLightPreview();
        selectObj(existing);
        dragLight = existing.index;
        dragging = true;
        lastX = e.clientX; lastY = e.clientY;
        beginObjectDrag(lightIds[existing.index] ?? null);
        return;
      }
      const placed = placeLightFromAim(eye, rd);
      if (!placed.ok) {
        hud.textContent = LIGHT_PLACE_MISS_HUD;
        announceAction(LIGHT_PLACE_MISS_HUD);
        hideLightPreview();
        return;
      }
      const placeKind: Light3Kind = tool === 'neon' ? 'neon' : tool === 'led' ? 'led' : 'point';
      const i = addLight3(placed.point[0], placed.point[1], placed.point[2], { kind: placeKind });
      if (i === null) return;
      hideLightPreview();
      selectObj({ kind: 'light', index: i });
      dragLight = i;
      dragging = true;
      lastX = e.clientX; lastY = e.clientY;
      beginObjectDrag(lightIds[i] ?? null);
      return;
    }
    if (tool === 'duck' || tool === 'ball' || tool === 'surfboard'){
      const y = sim.boxMin[1] + (sim.boxMax[1] - sim.boxMin[1]) * 0.58;
      const plane = hitPlaneY(eye, rd, y);
      const p = plane ? { x: plane[0], y: plane[1], z: plane[2] } : pourPoint(eye, rd);
      sim.dropBody(tool === 'surfboard' ? SURFBOARD_TYPE : tool === 'duck' ? 1 : 0, p.x, y, p.z);
      scheduleScene();
      selectObj({ kind: 'body', index: sim.bodies.length - 1 });
      noteUserAddBody();
      return;
    }
    if (tool === 'select' || tool === 'interact'){
      // En mode « agiter », un clic sur un objet le sélectionne et le saisit ;
      // le vide agite l'eau (suite du gestionnaire).
      const hit = pick3D(eye, rd);
      if (hit && e.button !== 2){
        selectObj({ kind: hit.kind, index: hit.index });
        dragging = true; lastX = e.clientX; lastY = e.clientY;
        if (hit.kind === 'body'){
          grabbed = hit.index; grabDist = hit.t;
          const b = sim.bodies[hit.index];
          grabOffset = [b.x, b.y, b.z].map((v, axis) => v - eye[axis] - rd[axis] * hit.t);
          b.tx = b.x; b.ty = b.y; b.tz = b.z;
          bodyThrow = b.type === 0 || b.type === SURFBOARD_TYPE ? new BodyThrow3D() : null;
          bodyThrow?.sample(b.x, b.y, b.z, performance.now());
          beginObjectDrag(ensureBodyId(b));
        } else if (hit.kind === 'rock'){
          dragRock = hit.index;
          sim.rockHeld = hit.index;
          beginObjectDrag(rockIds[hit.index] ?? null);
        } else if (hit.kind === 'light'){
          dragLight = hit.index;
          beginObjectDrag(lightIds[hit.index] ?? null);
        } else {
          dragTap = true;
        }
        return;
      }
      if (e.button !== 2) selectObj(null);
      if (tool === 'select') return;
    }
    if (heightfield && pointerMayDisturbHeightfield3D({
      paused, tool, button: e.button, shiftKey: e.shiftKey, hitPickable: false,
    })) {
      const waveHit = hitPlaneY(eye, rd, heightfield.waterLevel);
      if (waveHit) {
        heightfield.disturbWorld({ x: waveHit[0], z: waveHit[2], radius: 18, strength: -28, source: 'pointer' });
      }
    }
    if (tool === 'rock' || rockMode){
      const t = rd[1] < -0.01 ? -eye[1] / rd[1] : -1;
      if (t > 0 && t < 3000){
        const hx = eye[0] + rd[0] * t, hz = eye[2] + rd[2] * t;
        placeRock3(hx, hz, 18 + Math.random() * 26);
        selectObj({ kind: 'rock', index: sim.rockN - 1 });
        scheduleScene();
        return;
      }
    }
    if (ren.flyEye && e.button === 0){
      cameraDrag = 'orbit';
      stirDrag = false;
    } else {
      stirDrag = tool === 'interact' && e.button === 0 && !e.shiftKey;
      cameraDrag = stirDrag ? null : 'orbit';
    }
    if (paused) stirDrag = false;
    if (stirDrag) {
      lastMX = e.clientX; lastMY = e.clientY;
      stirCommand.begin();
      stirCommand.setPose({ ro: eye as [number, number, number], rd: rd as [number, number, number], force: 1 });
    }
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    syncCursor();
  }, so);
  addEventListener('pointerup', e => { endPointerGesture('pointerup', e.pointerId); }, so);
  addEventListener('pointercancel', e => { endPointerGesture('pointercancel', e.pointerId); }, so);
  canvas.addEventListener('lostpointercapture', e => { endPointerGesture('lostpointercapture', e.pointerId); }, so);
  addEventListener('blur', () => { endPointerGesture('blur'); }, so);
  document.addEventListener('visibilitychange', () => {
    clock.update(performance.now(), !paused && !document.hidden, playback.scale());
    if (document.hidden) endPointerGesture('hidden');
    hearWorld(0);
  }, so);
  function norm3(a: number[]){ const l = Math.hypot(a[0],a[1],a[2]) || 1; return [a[0]/l,a[1]/l,a[2]/l]; }
  function add3(a: number[], b: number[]): number[] { return [a[0]+b[0], a[1]+b[1], a[2]+b[2]]; }
  function scale3(a: number[], s: number): number[] { return [a[0]*s, a[1]*s, a[2]*s]; }
  addEventListener('pointermove', e => {
    if (dragging && !isTrackedPointer3D(gesture, e.pointerId)) return;
    const { eye, rd } = rayFromEvent(e);
    lastAimEye = eye;
    lastAimRd = rd;
    if (!dragging) {
      const overCanvas = e.target === canvas || (e.target instanceof Node && canvas.contains(e.target));
      lightPreviewArmed = overCanvas && tool === 'light';
      if (overCanvas) updateLightPreview(eye, rd);
      else if (tool === 'light') hideLightPreview();
    }
    if (pouring || keyboardPouring) sim.pour = pourPoint(eye, rd);
    const stirring = dragging && grabbed < 0 && dragRock < 0 && dragLight < 0 && !dragTap && stirDrag && !isHand() && !pouring;
    stirCommand.setPose({
      ro: eye as [number, number, number],
      rd: rd as [number, number, number],
      force: stirring && !paused ? 1 : 0,
    });
    if (stirring && !paused) {
      if (!stirCommand.isLive) stirCommand.begin();
      if (lastMX !== null && lastMY !== null) {
        const cam = ren._camBasis();
        stirCommand.addPixelDelta(e.clientX - lastMX, e.clientY - lastMY, cam.right, cam.up);
      }
    }
    lastMX = e.clientX; lastMY = e.clientY;
    if (dragging && grabbed < 0 && cameraDrag === 'pan'){
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      const cam = ren._camBasis();
      if (ren.flyEye){
        const k = 0.55;
        ren.flyEye = moveCameraInTank3D(ren.flyEye, [
          -cam.right[0] * dx * k + cam.up[0] * dy * k,
          -cam.right[1] * dx * k + cam.up[1] * dy * k,
          -cam.right[2] * dx * k + cam.up[2] * dy * k,
        ], tank());
        markCameraDirty();
      } else {
        const k = 0.85 * (ren.dist / 900);
        const pad = 120;
        ren.target[0] = Math.min(sim.boxMax[0] + pad, Math.max(sim.boxMin[0] - pad, ren.target[0] - (cam.right[0] * dx * k - cam.up[0] * dy * k)));
        ren.target[1] = Math.min(sim.boxMax[1] + pad, Math.max(sim.boxMin[1] - 40, ren.target[1] - (cam.right[1] * dx * k - cam.up[1] * dy * k)));
        ren.target[2] = Math.min(sim.boxMax[2] + pad, Math.max(sim.boxMin[2] - pad, ren.target[2] - (cam.right[2] * dx * k - cam.up[2] * dy * k)));
      }
      if (spaceHeld) spaceUsedAsHand = true;
      lastX = e.clientX; lastY = e.clientY;
      syncCursor();
      markCameraDirty();
    } else if (dragging && grabbed < 0 && dragRock < 0 && dragLight < 0 && !dragTap && cameraDrag === 'orbit'){
      ren.yaw -= (e.clientX - lastX) * 0.008;
      ren.pitch = Math.max(-1.45, Math.min(1.32, ren.pitch - (e.clientY - lastY) * 0.006));
      lastX = e.clientX; lastY = e.clientY;
      markCameraDirty();
    }
    if (grabbed >= 0){
      const b = sim.bodies[grabbed];
      const m = b.r + 8;
      b.tx = Math.min(sim.boxMax[0] - m, Math.max(sim.boxMin[0] + m, eye[0] + rd[0] * grabDist + grabOffset[0]));
      b.ty = Math.min(sim.boxMax[1] - m, Math.max(sim.boxMin[1] + m, eye[1] + rd[1] * grabDist + grabOffset[1]));
      b.tz = Math.min(sim.boxMax[2] - m, Math.max(sim.boxMin[2] + m, eye[2] + rd[2] * grabDist + grabOffset[2]));
      b.x = b.tx; b.y = b.ty; b.z = b.tz;
      bodyThrow?.sample(b.x, b.y, b.z, performance.now());
      sim._bodyDirty = true;
      sim._solidDirty = true;
    }
    if (dragTap){
      const y = sim.holeCenter3()[1];
      const p = hitPlaneY(eye, rd, y);
      if (p){
        const bw = Math.max(1, sim.boxMax[0] - sim.boxMin[0]);
        sim.tap.x = Math.min(0.92, Math.max(0.08, (p[0] - sim.boxMin[0]) / bw));
        const slx = document.getElementById('o_tapX') as HTMLInputElement | null;
        const slz = document.getElementById('o_tapZ') as HTMLInputElement | null;
        if (slx) slx.value = String(Math.round(sim.tap.x * 100));
        if (slz) slz.value = String(Math.round(sim.tap.z * 100));
        const vlz = document.getElementById('v_tapZ');
        if (vlz) vlz.textContent = Math.round(sim.tap.z * 100) + '%';
      }
    }
    if (dragRock >= 0 && dragRock < sim.rockN){
      const y = sim.rocks[dragRock * 4 + 1];
      if (Math.abs(rd[1]) > 0.02){
        const t = (y - eye[1]) / rd[1];
        if (t > 0 && t < 3000){
          sim.rocks[dragRock * 4] = eye[0] + rd[0] * t;
          sim.rocks[dragRock * 4 + 2] = eye[2] + rd[2] * t;
          sim._rockDirty = true;
        }
      }
    }
    if (dragLight >= 0 && dragLight < lightN3){
      const o = dragLight * LIGHT3_STRIDE;
      const y = lights3[o + 1];
      const dragged = dragLightFromRay(eye, rd, y, lightBox());
      if (dragged.ok){
        lights3[o] = dragged.x;
        lights3[o + 2] = dragged.z;
      }
    }
    if (grabbed >= 0 || dragTap || dragRock >= 0 || dragLight >= 0) markRenderDirty();
  }, so);
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (ren.flyEye){
      const cam = ren._camBasis();
      const s = e.deltaY * 0.28;
      ren.flyEye = moveCameraInTank3D(ren.flyEye, [
        -cam.fwd[0] * s, -cam.fwd[1] * s, -cam.fwd[2] * s,
      ], tank());
      markCameraDirty();
      return;
    }
    noteVoluntaryCamera();
    ren.dist = Math.min(VIEW3_DIST_MAX, Math.max(VIEW3_DIST_MIN, ren.dist * Math.exp(e.deltaY * 0.0012)));
    markCameraDirty();
  }, { passive: false, signal });
  addEventListener('keydown', e => {
    if (isSceneShortcutSuppressed(e.target)) return;
    if (isFieldTarget(e.target)) return;
    if (e.code === 'Space' && isButtonLikeKeyboardTarget(e.target)) return;
    if (e.code === 'KeyF'){
      if (e.repeat) return;
      e.preventDefault();
      applyCameraMode(ren.flyEye ? 'orbit' : 'swim');
      return;
    }
    if (ren.flyEye && CAMERA_MOVE_CODES_3D.has(e.code)){
      e.preventDefault();
      flyKeys.add(e.code);
      return;
    }
    if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && viewEl){
      e.preventDefault();
      viewEl.value = cycleSsfrViewValue(viewEl.value, e.code === 'BracketRight' ? 1 : -1);
      applyView();
      hud.textContent = 'Vue debug : ' + viewEl.options[viewEl.selectedIndex]?.text;
      return;
    }
    if (e.code === 'Space'){
      e.preventDefault();
      if (!e.repeat){ spaceHeld = true; spaceUsedAsHand = false; abortStirGesture(); syncCursor(); }
      return;
    }
    const action = resolveKeyboardAction(
      { code: e.code, repeat: e.repeat, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey },
      { mode: '3d', swim: !!ren.flyEye, hasSelection: !!sel && sel.kind !== 'tap', paused },
    );
    if (action.type === 'undo') { e.preventDefault(); undoEdit(); return; }
    if (action.type === 'redo') { e.preventDefault(); redoEdit(); return; }
    if (action.type === 'duplicate') { e.preventDefault(); duplicateSelected(); return; }
    if (action.type === 'ignore' || action.type === 'swim-keys') {
      if (ren.flyEye) return;
      if (e.code === 'KeyQ'){ e.preventDefault(); ren.target[1] += 18; markCameraDirty(); }
      if (e.code === 'KeyE'){ e.preventDefault(); ren.target[1] -= 18; markCameraDirty(); }
      return;
    }
    if (action.type === 'hand') {
      handMode = !handMode;
      if (handMode) abortStirGesture();
      hud.textContent = helpHud();
      syncCursor();
      return;
    }
    if (action.type === 'escape') {
      e.preventDefault();
      finishObjectDrag('abort');
      if (grabbed >= 0) {
        const b = sim.bodies[grabbed];
        if (b) b.tx = b.ty = b.tz = null;
        grabbed = -1;
      }
      dragRock = -1;
      sim.rockHeld = -1;
      dragLight = -1;
      dragTap = false;
      stirDrag = false;
      stirCommand.abort();
      sim.mouse.on = false;
      sim.mouse.force = 0;
      sim.mouse.mv = [0, 0, 0];
      keyboardPouring = false;
      sim.pour = null;
      lightPreviewArmed = false;
      hideLightPreview();
      selectObj(null);
      return;
    }
    if (action.type === 'stir') {
      e.preventDefault();
      if (paused) return;
      const cam = ren._camBasis();
      stirCommand.setPose({
        ro: cam.eye as [number, number, number],
        rd: cam.fwd as [number, number, number],
        force: 1,
      });
      if (!stirCommand.isLive) stirCommand.begin();
      stirCommand.addPixelDelta(24, 0, cam.right, cam.up);
      stirCommand.release();
      return;
    }
    if (action.type === 'place') {
      if (e.repeat) return;
      e.preventDefault();
      const { eye, rd } = aimRay3();
      if (action.object === 'pour') {
        keyboardPouring = true;
        sim.pour = pourPoint(eye, rd);
        return;
      }
      if (action.object === 'duck' || action.object === 'ball') {
        const y = sim.boxMin[1] + (sim.boxMax[1] - sim.boxMin[1]) * 0.58;
        const plane = hitPlaneY(eye, rd, y);
        const p = plane ? { x: plane[0], y, z: plane[2] } : pourPoint(eye, rd);
        sim.dropBody(action.object === 'duck' ? 1 : 0, p.x, y, p.z);
        selectObj({ kind: 'body', index: sim.bodies.length - 1 });
        noteUserAddBody();
        scheduleScene();
        return;
      }
      if (action.object === 'rock') {
        const t = rd[1] < -0.01 ? -eye[1] / rd[1] : -1;
        if (t > 0 && t < 3000) placeRock3(eye[0] + rd[0] * t, eye[2] + rd[2] * t, 40);
        else {
          const p = pourPoint(eye, rd);
          placeRock3(p.x, p.z, 40);
        }
        if (sim.rockN > 0) selectObj({ kind: 'rock', index: sim.rockN - 1 });
        scheduleScene();
        return;
      }
      const placed = placeLightFromAim(eye, rd);
      if (!placed.ok) {
        hud.textContent = LIGHT_PLACE_MISS_HUD;
        announceAction(LIGHT_PLACE_MISS_HUD);
        return;
      }
      const placeKind: Light3Kind = tool === 'neon' ? 'neon' : tool === 'led' ? 'led' : 'point';
      const i = addLight3(placed.point[0], placed.point[1], placed.point[2], { kind: placeKind });
      if (i === null) return;
      selectObj({ kind: 'light', index: i });
      return;
    }
    if (action.type === 'recenter') {
      e.preventDefault();
      recenterCamera();
      return;
    }
    if (action.type === 'focus') {
      e.preventDefault();
      const p = selectedWorld3();
      if (!p) return;
      const rect = canvas.getBoundingClientRect();
      const pose = cameraPoseOf();
      noteVoluntaryCamera();
      applyCameraCommand3D(pose, { kind: 'focus', x: p.x, y: p.y, z: p.z, radius: p.r }, tank(), Math.max(rect.width, 1) / Math.max(rect.height, 1));
      applyCameraPose(pose);
      swimMotion.reset();
      flyKeys.clear();
      hud.textContent = helpHud();
      syncCameraChrome();
      markCameraDirty();
      return;
    }
    if (action.type === 'pan-view') {
      e.preventDefault();
      noteVoluntaryCamera();
      const cam = ren._camBasis();
      const step = 24 * (ren.dist / 900);
      const sx = action.dx < 0 ? step : action.dx > 0 ? -step : 0;
      const sy = action.dy < 0 ? -step : action.dy > 0 ? step : 0;
      ren.target[0] += cam.right[0] * sx + cam.up[0] * sy;
      ren.target[1] += cam.right[1] * sx + cam.up[1] * sy;
      ren.target[2] += cam.right[2] * sx + cam.up[2] * sy;
      markCameraDirty();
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
        const m = b.r + 8;
        b.x = Math.min(sim.boxMax[0] - m, Math.max(sim.boxMin[0] + m, b.x + action.dx));
        b.z = Math.min(sim.boxMax[2] - m, Math.max(sim.boxMin[2] + m, b.z + action.dy));
        sim._bodyDirty = true;
        sim._solidDirty = true;
      } else if (sel.kind === 'rock') {
        sim.rocks[sel.index * 4] += action.dx;
        sim.rocks[sel.index * 4 + 2] += action.dy;
        sim._rockDirty = true;
      } else if (sel.kind === 'light') {
        const o = sel.index * LIGHT3_STRIDE;
        const next = clampLightToVolume(lights3[o] + action.dx, lights3[o + 1], lights3[o + 2] + action.dy, lightBox());
        lights3[o] = next[0];
        lights3[o + 1] = next[1];
        lights3[o + 2] = next[2];
      } else {
        const bw = Math.max(1, sim.boxMax[0] - sim.boxMin[0]);
        const bd = Math.max(1, sim.boxMax[2] - sim.boxMin[2]);
        sim.tap.x = Math.min(0.92, Math.max(0.08, sim.tap.x + action.dx / bw));
        sim.tap.z = Math.min(0.92, Math.max(0.08, sim.tap.z + action.dy / bd));
      }
      fillInsp3();
      scheduleScene();
      if (id && from && sel.kind !== 'tap') {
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
        const sign = action.delta >= 0 ? 1 : -1;
        const q = integrateQuaternionWorld(
          [b.qx, b.qy, b.qz, b.qw],
          [0, sign, 0],
          Math.abs(action.delta),
        );
        b.qx = q[0]; b.qy = q[1]; b.qz = q[2]; b.qw = q[3];
        sim._bodyDirty = true;
        sim._solidDirty = true;
      } else if (sel.kind === 'light') {
        setLight3DirDeg(lights3, sel.index, light3DirDeg(lights3, sel.index) + action.delta * (180 / Math.PI));
      }
      fillInsp3();
      scheduleScene();
      if (id && before && isSceneBody(before)) {
        const after = sceneObject(id);
        if (after && isSceneBody(after) && after.quaternion && before.quaternion) {
          editHistory.beginCoalesce(`rotate:${id}`);
          pushAndSync({ type: 'rotate', id, from: before.quaternion, to: after.quaternion });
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
      sim.clearRocks();
      rockIds.length = 0;
      if (sel?.kind === 'rock') selectObj(null);
      scheduleScene();
      const to = captureSceneDocument();
      if (from.objects.some(object => object.kind === 'rock')) {
        pushAndSync({ type: 'import', from, to, restoreCamera: false });
      }
      return;
    }
    if (action.type === 'drain') {
      sim.floorOn = sim.floorOn > 0.5 ? 0.0 : 1.0;
      hud.textContent = helpHud();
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
    if (CAMERA_MOVE_CODES_3D.has(e.code)) flyKeys.delete(e.code);
    if (e.code === 'KeyP' && keyboardPouring) {
      keyboardPouring = false;
      sim.pour = null;
    }
    if (e.code !== 'Space') return;
    if (isSceneShortcutSuppressed(e.target) || isFieldTarget(e.target) || isButtonLikeKeyboardTarget(e.target)) return;
    e.preventDefault();
    const tapReset = spaceResetsFluid3D(spaceHeld, spaceUsedAsHand, 'keyup');
    spaceHeld = false;
    syncCursor();
    if (tapReset) void resetWater().catch(() => undefined);
  }, so);

  const aimRay3 = (): { eye: number[]; rd: number[] } => {
    if (lastAimEye && lastAimRd) return { eye: lastAimEye, rd: lastAimRd };
    const cam = ren._camBasis();
    return { eye: cam.eye, rd: cam.fwd };
  };
  const selectedWorld3 = (): { x: number; y: number; z: number; r: number } | null => {
    if (!sel) return null;
    if (sel.kind === 'tap') {
      const p = sim.holeCenter3();
      return { x: p[0], y: p[1], z: p[2], r: 28 };
    }
    if (sel.kind === 'light') {
      const o = sel.index * LIGHT3_STRIDE;
      return { x: lights3[o], y: lights3[o + 1], z: lights3[o + 2], r: 10 };
    }
    if (sel.kind === 'rock') {
      return {
        x: sim.rocks[sel.index * 4],
        y: sim.rocks[sel.index * 4 + 1],
        z: sim.rocks[sel.index * 4 + 2],
        r: sim.rocks[sel.index * 4 + 3],
      };
    }
    const b = sim.bodies[sel.index];
    return b ? { x: b.x, y: b.y, z: b.z, r: b.r } : null;
  };

  // tap, bornes, soleil/sélection, lumière/bloom, puis compteurs actifs.
  const env = new Float32Array(32);
  const heightfieldBodyWasClear = new WeakMap<object, boolean>();

  const coupleBodiesToHeightfield = () => {
    if (!heightfield) return;
    for (const body of sim.bodies){
      // Une impulsion au premier contact, puis aucune alimentation artificielle
      // pendant le flottement. Si l'objet est ressorti entièrement de l'eau,
      // un futur lâcher pourra naturellement créer une nouvelle onde.
      const localDown = qRotate([-body.qx, -body.qy, -body.qz, body.qw], [0, -1, 0]);
      const bottomExtent = bodyExtentDown(body.type, localDown, body.r);
      const clearOfSurface = body.y - bottomExtent > heightfield.waterLevel;
      const wasClear = heightfieldBodyWasClear.get(body);
      heightfieldBodyWasClear.set(body, clearOfSurface);
      if (wasClear === undefined || !wasClear || clearOfSurface) continue;
      const strength = bodyHeightfieldImpulse3D(body.vy);
      if (Math.abs(strength) < 1e-4) continue;
      heightfield.disturbWorld({
        x: body.x, z: body.z,
        radius: Math.max(12, body.r * 1.15),
        strength,
        source: 'body',
      });
    }
  };

  let lastRenderTime: number | null = null;
  async function frameOnce(maxPass = 99, rmax = 99, frameDt = FRAME_DT, advanceSimulation = true,
    frameSubsteps = substeps, frameLease = activeFrameLease){
    const physicsStarted = performance.now();
    let frameSplash = 0;
    if (advanceSimulation){
      const ticks = Math.round(frameDt / FRAME_DT);
      if (Math.abs(ticks * FRAME_DT - frameDt) > 1e-9) throw new Error('durée hors grille physique');
      const admission = sim.preflightMaterialSteps(ticks * frameSubsteps, maxPass, frameLease, FRAME_DT / frameSubsteps);
      if (!admission.ok) throw new Error('Encre 3D : ' + admission.reason);
      if (sim.materialNeedsFlush) {
        const flushed = await sim.flushMaterialCommands(session.signal, frameLease);
        if (!flushed.ok) throw new Error('Encre 3D : ' + flushed.reason);
      }
      sim._maxPass = maxPass;
      await physicsTicks.advance(ticks, frameSubsteps, {
        checkAlive() { if (dead || signal?.aborted || fatalGpuError) throw new DOMException('scène annulée', 'AbortError'); },
        solve(dt, prepareRender) {
          const encodeStarted = performance.now();
          // The grid still covers the original width; its origin never moves.
          sim.boxMax[0] = piston.advance(dt, { left: sim.boxMin[0], right: sim.boxMax[0] });
          if (splashPending) {
            splashPending = false;
            const level = sim.measuredWaterLevel ?? estimateWaterLevel3(sim.aliveN || sim.N, S3, sim.boxMin, sim.boxMax);
            const radius = Math.min(90, (sim.boxMax[0] - sim.boxMin[0]) * 0.2);
            const x = (sim.boxMin[0] + sim.boxMax[0]) * 0.5, z = (sim.boxMin[2] + sim.boxMax[2]) * 0.5;
            const ballImpact = waterBall && sim.gravityMode === 'sphere';
            const axis = ballImpact ? [0, 0.6, 0.8] : [0, 1, 0];
            const ballRadius = S3 * Math.cbrt(3 * sim.aliveN / (4 * Math.PI));
            // A slightly wider aquarium impulse lifts a fuller sheet at the same peak strength.
            const reach = ballImpact ? Math.min(radius, ballRadius * 0.78) : radius * 1.1;
            const shell = Math.max(0, ballRadius - 0.32 * reach);
            const center = ballImpact
              ? [x, (sim.boxMin[1] + sim.boxMax[1]) * 0.5 + axis[1]*shell, z + axis[2]*shell]
              : [x, level - reach * 0.15, z];
            splashGpu.apply(sim.N, sim.pvBuf, sim.aliveBuf, { center, radius: reach, strength: 880, axis }, sim.velBuf);
            heightfield?.disturbWorld({ x, z, radius: radius * 0.5, strength: 45, source: 'pointer' });
            frameSplash += 42;
            syncFluidControls();
          }
          const sample = stirCommand.consume(PHYSICS_TICK_SECONDS, physicsTicks.completedTicks);
          frameSplash += Math.hypot(sample.impulse[0], sample.impulse[1], sample.impulse[2]);
          applyStirCommand3D(sim.mouse, sample, stirControls.strength());
          if (heightfield) {
            const wave = heightfieldStirFromTick3D(sample, stirControls.strength(), sim.mouse.rad);
            if (wave) {
              const hit = hitPlaneY(sample.pose.ro, sample.pose.rd, heightfield.waterLevel);
              if (hit) heightfield.disturbWorld({ x: hit[0], z: hit[2], ...wave, source: 'pointer' });
            }
          }
          sim.step(dt, false, prepareRender, frameLease);
          batchCpuEncodeMs += performance.now() - encodeStarted;
        },
        async syncTelemetry() {
          const started = performance.now();
          await sim.syncTelemetry(frameLease);
          batchTelemetryWaitMs += performance.now() - started;
        },
        guide(dt) {
          const encodeStarted = performance.now();
          syncPistonControls();
          if (heightfield){
            heightfield.setDomain(sim.boxMin[0], sim.boxMax[0], sim.boxMin[2], sim.boxMax[2]);
            heightfield.waterLevel = sim.measuredWaterLevel ?? estimateWaterLevel3(sim.aliveN || sim.N, S3, sim.boxMin, sim.boxMax);
            coupleBodiesToHeightfield();
            heightfield.step(dt);
          }
          simulationElapsedTime += dt;
          batchCpuEncodeMs += performance.now() - encodeStarted;
        },
      });
    }
    assertSessionAlive();
    if (!advanceSimulation) sim.syncSceneForRender(frameLease);
    heightfield?.setDomain(sim.boxMin[0], sim.boxMax[0], sim.boxMin[2], sim.boxMax[2]);
    batchPhysicsWallMs += performance.now() - physicsStarted;
    const renderEncodeStarted = performance.now();
    const tap = sim.holeCenter3();
    const liveRenderTime = requestedVisualSequenceFrames > 0 || selftest !== null
      ? simulationElapsedTime
      : performance.now() / 1000;
    if (!paused || lastRenderTime === null) lastRenderTime = liveRenderTime;
    const renderTime = lastRenderTime;
    writeEnv3(env, {
      tap,
      tapOn: 1,
      bmin: [sim.boxMin[0], sim.boxMin[1], sim.boxMin[2]],
      floorOn: sim.floorOn,
      bmax: [sim.boxMax[0], sim.boxMax[1], sim.boxMax[2]],
      time: renderTime,
      sunAz,
      sunEl,
      cutawayOff,
      sel: !sel ? 0
        : sel.kind === 'body' ? sel.index + 1
        : sel.kind === 'rock' ? 10 + sel.index
        : sel.kind === 'light' ? 80 + sel.index
        : 50,
      keyI: keyI3,
      fillI: fillI3,
      solidPts: solver === 'flex' ? solidPts : 0,
      bloom: bloom3,
      bodies: sim.bodies.length,
      rocks: sim.rockN,
      lights: lightN3,
      solids: solver === 'flex' ? Math.min(MAX_SOLID, sim.bodies.length * SOLID_PER_BODY) : 0,
      waterY: sim.measuredWaterLevel ?? estimateWaterLevel3(sim.aliveN || sim.N, S3, sim.boxMin, sim.boxMax),
    });
    env[ENV3_EXTRA_SLOT.containerMode] = waterBall && containerMode === 1 ? 2 : containerMode;
    env[ENV3_EXTRA_SLOT.gravityMode] = gravityModeToCode3D(gravityMode);
    ren.setLights(lights3, lightN3);
    ren.setSurfaceSelectionCounts(sim.renderSelectedN, sim.renderSurfaceN, sim.renderInteriorStride);
    ren.updateMeshWaterline?.(sim.bodies, heightfield?.waterLevel ?? sim.measuredWaterLevel ?? 150);
    ren.frame(sim.aliveN || sim.N, renderTime, env, rmax);
    batchCpuEncodeMs += performance.now() - renderEncodeStarted;
    submittedFrameCount += 1;
    lastSubmittedFrameAt = performance.now();
    hearWorld(frameSplash);
  }

  const gpuFrameTimeoutMs = soft ? 30_000 : 5_000;
  const waitForGpu = () => ren.device.queue.onSubmittedWorkDone();
  const runFrameAndWait = (run: () => void | Promise<void>, timeoutMs = gpuFrameTimeoutMs,
    beforeWork?: () => void): Promise<void> => {
    const reservation = gpuGate.acquire('frame', { signal: session.signal });
    const work = (async () => {
      const lease = await reservation;
      activeFrameLease = lease;
      gpuFramePending = true;
      const startedAt = performance.now(), ticksBefore = physicsTicks.completedTicks;
      batchPhysicsWallMs = batchCpuEncodeMs = batchTelemetryWaitMs = 0;
      let completed = false;
      const framesBefore = submittedFrameCount;
      try {
        assertSessionAlive();
        beforeWork?.();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            (async () => { await run(); gpuGate.check(lease); assertSessionAlive(); await waitForGpu(); })(),
            new Promise<never>((_, reject) => { timer = setTimeout(() => {
              terminateGpu('GPU timeout'); reject(new Error('GPU timeout'));
            }, timeoutMs); }),
          ]);
        } finally { clearTimeout(timer); }
        gpuGate.check(lease);
        assertSessionAlive();
        if (fatalGpuError || ren.lastErr || sim.lastErr) throw new Error(fatalGpuError || ren.lastErr || sim.lastErr || 'GPU error');
        completed = true;
        if (!dead && submittedFrameCount > framesBefore) {
          const frames = submittedFrameCount - framesBefore;
          completedFrameCount += frames;
          rendererFrameCount += frames;
          firstFrameAt ??= performance.now();
          frameMetrics.completed({ startedAt, completedAt: performance.now(),
            physicsWallMs: batchPhysicsWallMs, cpuEncodeMs: batchCpuEncodeMs,
            telemetryWaitMs: batchTelemetryWaitMs, ticks: physicsTicks.completedTicks - ticksBefore });
        }
      } finally {
        gpuFramePending = false;
        activeFrameLease = undefined;
        gpuGate.release(lease);
        if (completed) flushDeferredResize();
      }
    })();
    return work;
  };
  window.__ink3D = {
    state: () => ({ ...sim.materialState, refusal: materialRefusal }),
    enable: profile => withMaterialLease('material-enable', async lease => {
      const result = await sim.enablePassiveInk(profile ?? {
        schema: 1, speciesId: 1, reference: 'artistic-dilute',
        absorptionPerUnitAtReference: [0.01, 0.025, 0.04], diffusionPerSecond: 0,
      }, session.signal, lease);
      if (result.ok) materialRefusal = null;
      return result;
    }),
    inject: command => withMaterialLease('material-injection', async lease => {
      const result = sim.addInk(command, lease);
      if (!result.ok) return result;
      return sim.flushMaterialCommands(session.signal, lease);
    }),
    setEmitter: c => withMaterialLease('material-emitter', lease => sim.setInkEmitter(c, lease)),
    flush: () => withMaterialLease('material-flush', lease => sim.flushMaterialCommands(session.signal, lease)),
    snapshot: () => withMaterialLease('material-snapshot', lease => sim.getMaterialSnapshot(session.signal, lease)),
    async reset(frac = 1) {
      if (!Number.isFinite(frac) || frac < 0 || frac > 1) throw new Error('Fraction d’eau encre 3D invalide');
      await resetWater(frac);
      assertSessionAlive();
      materialRefusal = null;
      markRenderDirty();
    },
    grow: requested => {
      if (!Number.isSafeInteger(requested) || requested < 1 || requested > 100_000) {
        return Promise.reject(new Error('Capacité encre 3D invalide'));
      }
      return applyCapacityGrowth(requested);
    },
    async advance(frames) {
      if (!Number.isSafeInteger(frames) || frames < 0 || frames > 3600) throw new Error('Lot encre 3D invalide');
      const batchSubsteps = substeps;
      await runFrameAndWait(async () => {
        for (let i = 0; i < frames; i++) await frameOnce(99, 99, FRAME_DT, true, batchSubsteps);
        await sim.syncTelemetry(activeFrameLease);
        if (sim.materialEnabled) {
          const valid = await sim.validateMaterialState(session.signal, activeFrameLease);
          if (!valid.ok) throw new Error('Encre 3D : ' + valid.reason);
        }
      }, Math.max(60_000, gpuFrameTimeoutMs), () => {
        const admission = sim.preflightMaterialSteps(frames * batchSubsteps, 99, activeFrameLease, FRAME_DT / batchSubsteps);
        if (!admission.ok) { materialRefusal = admission.reason; throw new Error('Encre 3D : ' + admission.reason); }
      });
      return { frames, state: sim.materialState };
    },
    capture: () => withMaterialLease('material-image-capture', async lease => {
      checkMaterialCaptureBudget(ren.bw, ren.bh);
      if (sim.materialEnabled) {
        const valid = await sim.validateMaterialState(session.signal, lease);
        if (!valid.ok) throw new Error('Encre 3D : ' + valid.reason);
      }
      await frameOnce(99, 99, FRAME_DT, false, substeps, lease);
      const texture = ren.frameColorTex;
      if (!texture) throw new Error('Aucune image à capturer');
      checkMaterialCaptureBudget(texture.width, texture.height);
      return readGpuTextureRgba(ren.device, texture);
    }),
    async switchRenderer(kind) {
      if (!FLUID_RENDERER_KINDS_3D.includes(kind)) throw new Error('Renderer encre 3D invalide');
      await switchRenderer(kind);
    },
  };
  window.__renderSsfrDiagnostic = async (view: string) => {
    const previous = ren.ssfr.view;
    ren.ssfr.view = ssfrViewId(view);
    await runFrameAndWait(() => frameOnce(99, 99, FRAME_DT, false));
    return { view, id: ren.ssfr.view, previous };
  };
  window.__readWaterContactProbe = async (fullField = false) => {
    if (!('fieldA' in ren)) return null;
    await sim.syncTelemetry();
    const texture = ren.fieldA as GPUTexture;
    const width = texture.width, height = texture.height;
    const bytesPerRow = Math.ceil(width * 8 / 256) * 256;
    const buffer = ren.device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = ren.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height]);
    ren.device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const values = new Uint16Array(buffer.getMappedRange());
    const half = (bits: number) => {
      const exponent = (bits >> 10) & 31, fraction = bits & 1023;
      return (bits & 32768 ? -1 : 1) * (exponent === 0 ? fraction * 2 ** -24
        : exponent === 31 ? (fraction ? NaN : Infinity) : (1 + fraction / 1024) * 2 ** (exponent - 15));
    };
    const camera = ren._camBasis(), tanF = Math.tan(50 * Math.PI / 360);
    const dot = (a: number[], b: number[]) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
    const body = sim.bodies[0];
    const probes = [];
    if (body) {
      const delta = [body.x, body.y, body.z].map((value, axis) => value - camera.eye[axis]);
      const along = dot(delta, camera.fwd);
      const center = [(dot(delta, camera.right) / (along * tanF * ren.bw / ren.bh) + 1) * ren.bw / 2,
        (1 - dot(delta, camera.up) / (along * tanF)) * ren.bh / 2];
      const radiusPixels = body.r / (along * tanF) * ren.bh / 2;
      for (let dy = -Math.ceil(radiusPixels); dy <= Math.ceil(radiusPixels); dy += 2) {
        const pixel = [Math.floor(center[0]), Math.floor(center[1]) + dy];
        const tx = Math.max(0, Math.min(width - 1, Math.floor(pixel[0] * width / ren.bw)));
        const ty = Math.max(0, Math.min(height - 1, Math.floor(pixel[1] * height / ren.bh)));
        const depth = half(values[ty * bytesPerRow / 2 + tx * 4]);
        const ray = camera.fwd.map((value, axis) => value
          + camera.right[axis] * ((pixel[0] + 0.5) / ren.bw * 2 - 1) * tanF * ren.bw / ren.bh
          + camera.up[axis] * (1 - (pixel[1] + 0.5) / ren.bh * 2) * tanF);
        const length = Math.hypot(...ray);
        const rd = ray.map(value => value / length);
        const oc = delta.map(value => -value);
        const b = dot(oc, rd), discriminant = b * b - dot(oc, oc) + body.r * body.r;
        const bodyDepth = discriminant >= 0 ? -b - Math.sqrt(discriminant) : null;
        probes.push({ pixel, depth, waterY: camera.eye[1] + rd[1] * depth, bodyDepth,
          bodyY: bodyDepth === null ? null : camera.eye[1] + rd[1] * bodyDepth });
      }
    }
    // Optional raw input for the independent screen-contact oracle. This is
    // the reconstructed water field, never the candidate contact mask.
    let field: { width: number; height: number; halfDepth: number[]; range: number } | undefined;
    if (fullField) {
      const halfDepth: number[] = [];
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        halfDepth.push(values[y * bytesPerRow / 2 + x * 4]);
      }
      field = { width, height, halfDepth, range: ren.ssfr.range };
    }
    buffer.unmap(); buffer.destroy();
    const sheetState = fullField && ren.kind === 'hybrid' && heightfield
      ? await heightfield.readState() : null;
    const sheet = sheetState && heightfield ? {
      resolution: heightfield.resolution, waterLevel: heightfield.waterLevel,
      minX: heightfield.minX, maxX: heightfield.maxX, minZ: heightfield.minZ, maxZ: heightfield.maxZ,
      heights: Array.from(sheetState.filter((_, i) => i % 2 === 0)), particleRadius: ren.ptR,
    } : undefined;
    return { camera, body, bodyDepthModel: 'sphere-envelope', sampling: 'nearest-field-texel', probes,
      waterLevel: sim.measuredWaterLevel, field, sheet, width: ren.bw, height: ren.bh,
      tanF, bounds: { min: [...sim.boxMin], max: [...sim.boxMax] } };
  };
  window.__renderPlaneContactAudit = async () => {
    // Contrôle isolé après le self-test : aucun changement de pose, de niveau
    // ni de simulation. La nappe d'origine est restaurée même si le rendu échoue.
    if (selftest === null || window.__done !== true || gpuFramePending) {
      throw new Error('oracle plan disponible uniquement après un self-test terminé');
    }
    if (ren.kind !== 'heightfield' || !heightfield || sim.bodies.length !== 1) {
      throw new Error('oracle plan : heightfield et un seul flotteur requis');
    }
    const surface = heightfield;
    const bytes = surface.resolution * surface.resolution * 8;
    const backup = sim.device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    const bodyReadback = sim.device.createBuffer({ size: 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const previousView = ren.ssfr.view;
    let saved = false;
    try {
      await runFrameAndWait(async () => {
        const encoder = sim.device.createCommandEncoder();
        encoder.copyBufferToBuffer(surface.stateBuffer, 0, backup, 0, bytes);
        encoder.clearBuffer(surface.stateBuffer);
        encoder.copyBufferToBuffer(sim.bOutBuf, 0, bodyReadback, 0, 64);
        sim.device.queue.submit([encoder.finish()]);
        saved = true;
        ren.ssfr.view = ssfrViewId('bodyContact');
        await frameOnce(99, 99, FRAME_DT, false);
      });
      await bodyReadback.mapAsync(GPUMapMode.READ);
      const pack = Array.from(new Float32Array(bodyReadback.getMappedRange().slice(0)));
      bodyReadback.unmap();
      const flat = await surface.getDiagnostics();
      if (!flat.finite || flat.maxAbsHeight !== 0 || flat.meanAbsVelocity !== 0) {
        throw new Error('oracle plan : la nappe de contrôle n’est pas plane');
      }
      return {
        surfaceModel: 'controlled-plane', flat,
        renderer: ren.kind, width: ren.bw, height: ren.bh,
        camera: ren._camBasis(), tanF: Math.tan(50 * Math.PI / 360),
        waterLevel: surface.waterLevel,
        bounds: { minX: surface.minX, maxX: surface.maxX, minZ: surface.minZ, maxZ: surface.maxZ },
        body: { type: pack[7] < 0 ? 'surfboard' : pack[3] > 0 ? 'duck' : 'ball', radius: Math.abs(pack[3]),
          position: pack.slice(0, 3), quaternion: pack.slice(12, 16) },
      };
    } finally {
      ren.ssfr.view = previousView;
      if (saved) {
        const encoder = sim.device.createCommandEncoder();
        encoder.copyBufferToBuffer(backup, 0, surface.stateBuffer, 0, bytes);
        sim.device.queue.submit([encoder.finish()]);
        await sim.device.queue.onSubmittedWorkDone();
      }
      bodyReadback.destroy(); backup.destroy();
    }
  };
  window.__advanceWaterAudit = async (frames: number) => {
    const count = Math.min(3600, Math.max(0, Math.trunc(frames)));
    const checkpoints = [];
    for (let i = 0; i < count; i++) {
      await runFrameAndWait(() => frameOnce());
      if ((i + 1) % 60 === 0 || i + 1 === count) {
        await sim.syncTelemetry();
        const bodies = sim.bodies.map(body => {
          const quaternion = [body.qx, body.qy, body.qz, body.qw];
          const down = qRotate([-body.qx, -body.qy, -body.qz, body.qw], [0, -1, 0]);
          const extent = bodyExtentDown(body.type, down, body.r);
          const state = {
            type: body.type, position: [body.x, body.y, body.z],
            speed: Math.hypot(body.vx, body.vy, body.vz),
            floorClearance: body.y - extent - sim.boxMin[1],
            quaternionNorm: Math.hypot(...quaternion),
          };
          if (![...state.position, state.speed, state.quaternionNorm].every(Number.isFinite)
            || state.floorClearance < -0.01 || Math.abs(state.quaternionNorm - 1) > 0.001) {
            throw new Error('water audit: état physique du flotteur invalide');
          }
          return state;
        });
        const fluid = await sim.getPhysicalDiagnostics();
        if (fluid.readError || !fluid.finitePositions || !fluid.finiteVelocities
          || !fluid.finiteBodies || fluid.outsideDomain > 0 || fluid.particleCount !== sim.N) {
          throw new Error('water audit: fluide non fini, perdu ou hors du domaine');
        }
        checkpoints.push({ frame: i + 1, waterLevel: sim.measuredWaterLevel, bodies, fluid });
      }
    }
    return { frames: count, checkpoints };
  };
  // Controlled fixture for live-loop measurements. Never called by product UI.
  window.__prepareQualityAudit = async () => {
    if (!paused || gpuFramePending || rendererSwitchPending || resizeController.pending) {
      throw new Error('qualification : pause et GPU inactif requis');
    }
    const random = Math.random;
    let seed = 0x20260904;
    Math.random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 0x100000000; };
    try {
      while (sim.bodies.length) sim.removeBody(sim.bodies.length - 1);
      sim.spawn(1);
      sim.dropBody(1, 0, 150, 0);
      heightfield?.reset();
      if (heightfield) heightfield.waterLevel = estimateWaterLevel3(sim.N, S3, sim.boxMin, sim.boxMax);
      physicsTicks.completedTicks = 0;
      simulationElapsedTime = 0;
    } finally { Math.random = random; }
    await sim.device.queue.onSubmittedWorkDone();
    return { particles: sim.N, body: { ...sim.bodies[0] }, seed: '0x20260904', guideSeconds: heightfield?.elapsedSeconds };
  };

  if (selftest !== null) window.__clockAudit = createClockAudit3D({
    sim, surface: () => heightfield,
    assertIdle() {
      if (dead || signal?.aborted || window.__done !== true || gpuFramePending || rendererSwitchPending) {
        throw new Error('audit horloge : self-test terminé et GPU inactif requis');
      }
    },
    frame: ticks => runFrameAndWait(() => frameOnce(99, 99, ticks * FRAME_DT)),
  });
  if (selftest !== null) window.__stirAudit = createStirAudit3D({
    sim, stir: stirCommand,
    assertIdle() {
      if (dead || signal?.aborted || window.__done !== true || gpuFramePending || rendererSwitchPending) {
        throw new Error('audit agitation : self-test terminé et GPU inactif requis');
      }
    },
    frame: ticks => runFrameAndWait(() => frameOnce(99, 99, ticks * FRAME_DT)),
  });

  if (flags.bisect){
    void runBisect3D({
      computePasses: sim._passCount || 22,
      renderPasses: ren._renderPassCount || 6,
      clearErrors() { sim.lastErr = null; ren.lastErr = null; },
      lastError() { return sim.lastErr || ren.lastErr; },
      frameOnce,
      runFrameAndWait,
      dbg,
      setHud: text => { hud.textContent = text; },
    }).then(() => { window.__bisectDone = true; });
    return;
  }

  if (selftest !== null && requestedResizeCapacity > sim.CAP){
    capacityGrowBusy = true;
    try {
      const before = await sim.getPhysicalState();
      const started = performance.now();
      const resize = await applyCapacityGrowth(requestedResizeCapacity);
      const after = await sim.getPhysicalState();
      const target = Math.min(requestedResizeCapacity, sim.CAP);
      if (target > sim.spawnMax) await sim.fitBoxForParticleCount(target);
      sim.maxN = target;
      sim.spawn();
      await sim.device.queue.onSubmittedWorkDone();
      refreshParticleLimit();
      capacityTransition = {
        ...resize,
        durationMs: +(performance.now() - started).toFixed(3),
        before,
        after,
        spawnedCount: sim.N,
      };
      dbg(`RESIZE ${resize.previousCapacity}->${resize.capacity} preserve=${resize.preservedCount} spawn=${sim.N}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      window.__result = { ok: false, error: 'capacity resize: ' + message };
      window.__done = true;
      return;
    } finally {
      capacityGrowBusy = false;
    }
  }

  if (selftest !== null && gpuTractionRequested){
    const steps = Math.min(Math.max(flags.steps ?? TRACTION_STEPS_3D, 1), 1000);
    try {
      const lattice = sim.configureTractionScene();
      await sim.device.queue.onSubmittedWorkDone();
      const samples: TractionSample3D[] = [{
        step: 0,
        diagnostics: await sim.getTractionDiagnostics(lattice.referenceSeparation),
      }];
      const started = performance.now();
      for (let step = 1; step <= steps; step++){
        sim.step(TRACTION_DT_3D, false, false);
        if (step % 25 === 0) await sim.device.queue.onSubmittedWorkDone();
        if (step <= 10 || step % TRACTION_SAMPLE_EVERY_3D === 0 || step === steps){
          samples.push({
            step,
            diagnostics: await sim.getTractionDiagnostics(lattice.referenceSeparation),
          });
        }
      }
      const runtimeMs = performance.now() - started;
      const curve = summarizeTractionCurve3D(samples, TRACTION_DT_3D);
      const initial = samples[0].diagnostics;
      const final = samples.at(-1)!.diagnostics;
      const failures: string[] = [];
      if (fatalGpuError || ren.lastErr || sim.lastErr) failures.push(fatalGpuError || ren.lastErr || sim.lastErr || 'erreur GPU');
      if (initial.particleCount !== TRACTION_PARTICLE_COUNT_3D || !curve.countConserved) failures.push('compte de particules modifié');
      if (!curve.finite) failures.push('NaN ou infini détecté');
      if (!curve.domainConserved) failures.push('particule hors du domaine fermé');
      if (Math.abs(initial.axialStrain - TRACTION_AXIAL_STRAIN_3D) > 1e-4) failures.push('déformation initiale incorrecte');
      if (initial.kineticEnergyPerParticle > 1e-8) failures.push('énergie cinétique initiale non nulle');
      if (samples.length < 12) failures.push('courbe force–déplacement trop peu échantillonnée');
      if (samples.some(sample => sample.diagnostics.leftCount === 0 || sample.diagnostics.rightCount === 0)) {
        failures.push('une demi-éprouvette est vide');
      }
      window.__result = {
        ok: failures.length === 0,
        error: failures.length > 0 ? failures.join(' | ') : null,
        devErr: ren.lastErr,
        simErr: sim.lastErr,
        dim: 3,
        solver: sim.ipbf ? 'ipbf' : solver,
        constraintIterations: sim.iters,
        adaptiveIterations: sim.adaptiveIterations,
        jacobiPingPong: sim.optimizeJacobiPingPong,
        ipbfInteriorTension: sim.ipbfInteriorTension,
        ipbfDamping: sim.ipbfDamping,
        simGpu: true,
        N: final.particleCount,
        bodyStates: snapshotBodyStates(),
        gpuTraction: {
          schemaVersion: 1,
          steps,
          dt: TRACTION_DT_3D,
          sampleEvery: TRACTION_SAMPLE_EVERY_3D,
          particles: lattice.particleCount,
          side: lattice.side,
          restSpacing: TRACTION_REST_SPACING_3D,
          axialSpacing: lattice.axialSpacing,
          imposedAxialStrain: lattice.initialAxialStrain,
          referenceSeparation: lattice.referenceSeparation,
          isolatedForces: { gravity: 0, vorticity: 0, cohesion: 0, initialVelocity: 0 },
          runtimeMs,
          initial,
          final,
          samples,
          curve,
          failures,
        },
      };
      dbg(JSON.stringify(window.__result));
    } catch (error) {
      window.__result = {
        ok: false,
        error: `traction: ${error instanceof Error ? error.message : String(error)}`,
        dim: 3,
        bodyStates: snapshotBodyStates(),
      };
    }
    window.__done = true;
    return;
  }

  if (selftest !== null && gpuLongrunScene !== null){
    const steps = Math.min(Math.max(flags.steps ?? 10_000, 1), 10_000);
    const sampleEvery = Math.max(1, Math.ceil(steps / 20));
    const earlyCheckpoints = new Set([1, 10, 50, 100, 250].filter(step => step <= steps));
    sim.configureCanonicalScene(gpuLongrunScene);
    await sim.device.queue.onSubmittedWorkDone();
    const initial = await sim.getPhysicalDiagnostics();
    const samples: Array<Record<string, unknown>> = [];
    const started = performance.now();
    for (let step = 1; step <= steps; step++){
      sim.step(1 / 120, false, false);
      if (step % 25 === 0) await sim.device.queue.onSubmittedWorkDone();
      if (earlyCheckpoints.has(step) || step % sampleEvery === 0 || step === steps){
        await sim.device.queue.onSubmittedWorkDone();
        await sim.syncTelemetry();
        const physical = await sim.getPhysicalDiagnostics();
        const postProjectionDensity = await sim.measurePostProjectionDensity();
        samples.push({
          step,
          constraintIterations: sim.iters,
          jacobiPingPong: sim.optimizeJacobiPingPong,
          physical,
          densityIterationMaximumRelativeError: sim.densityErr ?? null,
          densityIterationMeanAbsoluteRelativeError: sim.densityMeanError ?? null,
          densityPostProjectionMaximumRelativeError: postProjectionDensity.maximumRelativeError,
          densityPostProjectionMeanAbsoluteRelativeError: postProjectionDensity.meanAbsoluteRelativeError,
          densityPostProjectionParticleSamples: postProjectionDensity.particleSamples,
          densityPostProjectionInteriorMaximumRelativeError: postProjectionDensity.interiorMaximumRelativeError,
          densityPostProjectionInteriorMeanAbsoluteRelativeError: postProjectionDensity.interiorMeanAbsoluteRelativeError,
          densityPostProjectionInteriorMeanSignedRelativeError: postProjectionDensity.interiorMeanSignedRelativeError,
          densityPostProjectionInteriorParticleSamples: postProjectionDensity.interiorParticleSamples,
        });
      }
    }
    const runtimeMs = performance.now() - started;
    const final = samples.at(-1)?.physical as Awaited<ReturnType<Sim3D['getPhysicalDiagnostics']>>;
    const drift = measurePhysicalDrift(initial, final);
    const failures: string[] = [];
    if (fatalGpuError || ren.lastErr || sim.lastErr) failures.push(fatalGpuError || ren.lastErr || sim.lastErr || 'erreur GPU');
    if (!initial.finitePositions || !initial.finiteVelocities || !initial.finiteBodies || initial.readError) failures.push('état initial non fini');
    if (samples.some(sample => {
      const physical = sample.physical as Awaited<ReturnType<Sim3D['getPhysicalDiagnostics']>>;
      return !physical.finitePositions || !physical.finiteVelocities || !physical.finiteBodies || !!physical.readError;
    })) failures.push('NaN ou infini détecté');
    if (samples.some(sample => {
      const physical = sample.physical as Awaited<ReturnType<Sim3D['getPhysicalDiagnostics']>>;
      return physical.outsideDomain > 0;
    })) failures.push('particule hors du domaine fermé');
    if (final.particleCount !== initial.particleCount) failures.push('compte de particules modifié');
    if (Math.abs(drift.totalVolume?.relativeDelta ?? Number.POSITIVE_INFINITY) > 0.01) failures.push('dérive de volume > 1 %');
    const densityIterationMaximum = samples.map(sample => Number(sample.densityIterationMaximumRelativeError));
    const densityIterationMean = samples.map(sample => Number(sample.densityIterationMeanAbsoluteRelativeError));
    const densityPostProjectionMaximum = samples.map(sample => Number(sample.densityPostProjectionMaximumRelativeError));
    const densityPostProjectionMean = samples.map(sample => Number(sample.densityPostProjectionMeanAbsoluteRelativeError));
    const densityPostProjectionInteriorMaximum = samples.map(sample => Number(sample.densityPostProjectionInteriorMaximumRelativeError));
    const densityPostProjectionInteriorMean = samples.map(sample => Number(sample.densityPostProjectionInteriorMeanAbsoluteRelativeError));
    const densityPostProjectionInteriorSigned = samples.map(sample => Number(sample.densityPostProjectionInteriorMeanSignedRelativeError));
    if ([...densityIterationMaximum, ...densityIterationMean, ...densityPostProjectionMaximum, ...densityPostProjectionMean,
      ...densityPostProjectionInteriorMaximum, ...densityPostProjectionInteriorMean, ...densityPostProjectionInteriorSigned]
      .some(value => !Number.isFinite(value))){
      failures.push('diagnostic de densité invalide');
    }
    if (samples.some(sample => Number(sample.densityPostProjectionInteriorParticleSamples) <= 0)) {
      failures.push('diagnostic de densité intérieure vide');
    }
    if (!sim.adaptiveIterations && samples.some(sample => sample.constraintIterations !== sim.iters)) {
      failures.push('budget d’itérations fixe modifié pendant le long-run');
    }
    const observedKineticEnergy = Math.max(
      initial.kineticEnergy ?? 0,
      ...samples.map(sample => Number((sample.physical as Awaited<ReturnType<Sim3D['getPhysicalDiagnostics']>>).kineticEnergy) || 0),
    );
    const observedBodySpeed = Math.max(
      initial.maxBodySpeed,
      ...samples.map(sample => Number((sample.physical as Awaited<ReturnType<Sim3D['getPhysicalDiagnostics']>>).maxBodySpeed) || 0),
    );
    const motionObserved = gpuLongrunScene === 'rest' || observedKineticEnergy > 1 || observedBodySpeed > 1;
    if (!motionObserved) failures.push('aucun mouvement observé dans une scène dynamique');
    const settlingRatio = observedKineticEnergy > 0
      ? (final.kineticEnergy ?? 0) / observedKineticEnergy
      : 0;
    if (gpuLongrunScene === 'rest' && settlingRatio > 0.1) {
      failures.push('repos non amorti : énergie finale > 10 % du pic');
    }
    window.__result = {
      ok: failures.length === 0,
      error: failures.length > 0 ? failures.join(' | ') : null,
      devErr: ren.lastErr,
      simErr: sim.lastErr,
      dim: 3,
      solver: sim.ipbf ? 'ipbf' : solver,
      constraintIterations: sim.iters,
      adaptiveIterations: sim.adaptiveIterations,
      jacobiPingPong: sim.optimizeJacobiPingPong,
      ipbfInteriorTension: sim.ipbfInteriorTension,
      ipbfDamping: sim.ipbfDamping,
      simGpu: true,
      N: final.particleCount,
      bodyStates: snapshotBodyStates(),
      gpuLongrun: {
        scene: gpuLongrunScene,
        steps,
        particles: initial.particleCount,
        constraintIterations: sim.iters,
        adaptiveIterations: sim.adaptiveIterations,
        jacobiPingPong: sim.optimizeJacobiPingPong,
        densityTargetScale: sim.densityTargetScale,
        dt: 1 / 120,
        runtimeMs,
        initial,
        final,
        drift,
        samples,
        densityIterationMaximumRelativeError: summarizeTimings(densityIterationMaximum),
        densityIterationMeanAbsoluteRelativeError: summarizeTimings(densityIterationMean),
        densityPostProjectionMaximumRelativeError: summarizeTimings(densityPostProjectionMaximum),
        densityPostProjectionMeanAbsoluteRelativeError: summarizeTimings(densityPostProjectionMean),
        densityPostProjectionInteriorMaximumRelativeError: summarizeTimings(densityPostProjectionInteriorMaximum),
        densityPostProjectionInteriorMeanAbsoluteRelativeError: summarizeTimings(densityPostProjectionInteriorMean),
        densityPostProjectionInteriorMeanSignedRelativeError: summarizeTimings(
          densityPostProjectionInteriorSigned.map(value => Math.abs(value)),
        ),
        densityPostProjectionInteriorSignedSamples: densityPostProjectionInteriorSigned,
        countConserved: final.particleCount === initial.particleCount,
        motionObserved,
        observedKineticEnergy,
        observedBodySpeed,
        settlingRatio,
        finite: initial.finitePositions && initial.finiteVelocities && initial.finiteBodies && samples.every(sample => {
          const physical = sample.physical as Awaited<ReturnType<Sim3D['getPhysicalDiagnostics']>>;
          return physical.finitePositions && physical.finiteVelocities && physical.finiteBodies && !physical.readError;
        }),
        failures,
      },
    };
    dbg(JSON.stringify(window.__result));
    window.__done = true;
    return;
  }

  if (selftest !== null){
    const nFrames = Math.min(Math.max(parseInt(selftest, 10) || 60, 1), 300);
    const warmupFrames = flags.warmup;
    const frameTimes: number[] = [];
    const gpuPassSamples = new Map<string, number[]>();
    const visualSequenceFrames = Math.min(requestedVisualSequenceFrames, nFrames);
    const firstVisualFrame = nFrames - visualSequenceFrames;
    window.__visualSequenceFrames = visualSequenceFrames;
    window.__visualFrame = 0;
    window.__visualFrameAck = 0;
    const publishVisualFrame = async (frame: number) => {
      window.__visualFrame = frame;
      const deadline = performance.now() + 30_000;
      while ((window.__visualFrameAck ?? 0) < frame) {
        if (performance.now() >= deadline) throw new Error(`timeout capture temporelle frame ${frame}`);
        await new Promise(resolve => setTimeout(resolve, 5));
      }
    };
    const readPhysical = async (): Promise<PhysicalState | null> => {
      try {
        return await Promise.race<PhysicalState | null>([
          sim.getPhysicalState(),
          new Promise(resolve => setTimeout(() => resolve(null), 5000)),
        ]);
      } catch {
        return null;
      }
    };
    for (let f = 0; f < warmupFrames; f++){
      await runFrameAndWait(() => frameOnce());
    }
    const initialHeightfield = heightfield ? await heightfield.getDiagnostics() : null;
    if (warmupFrames > 0){
      await sim.readGpuProfile();
      await ren.readGpuProfile();
      await heightfield?.readGpuProfile();
    }
    if (requestedRendererSwitch && requestedRendererSwitch !== ren.kind){
      try {
        await switchRenderer(requestedRendererSwitch);
        syncRendererUi();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        window.__result = { ok: false, error: 'renderer switch: ' + message };
        window.__done = true;
        return;
      }
    }
    const initialPhysical = await readPhysical();
    dbg('N0=' + sim.N);
    for (let f = 0; f < nFrames; f++){
      if (flags.heightfieldLateBody && f === Math.max(0, nFrames - 30)) sim.dropBody(1);
      const started = performance.now();
      await runFrameAndWait(() => frameOnce());
      frameTimes.push(performance.now() - started);
      if (visualSequenceFrames > 0 && f >= firstVisualFrame) {
        await publishVisualFrame(f - firstVisualFrame + 1);
      }
      for (const [prefix, timings] of [
        ['sim', await sim.readGpuProfile()],
        ['render', await ren.readGpuProfile()],
        ['heightfield', heightfield ? await heightfield.readGpuProfile() : null],
      ] as const){
        for (const timing of timings ?? []){
          const name = `${prefix}.${timing.name}`;
          const samples = gpuPassSamples.get(name) ?? [];
          samples.push(timing.ms);
          gpuPassSamples.set(name, samples);
        }
      }
    }
    dbg('FRAMES ' + ((ren.lastErr || sim.lastErr) ? (ren.lastErr || '') + (sim.lastErr || '') : 'noErr'));
    // Publie aussi l'état GPU réel des corps : les diagnostics limités aux
    // particules laissaient auparavant passer un canard ou une balle au sol.
    await sim.syncTelemetry();
    const bodyStates = snapshotBodyStates();
    const finalPhysical = await readPhysical();
    const finalHeightfield = heightfield ? await heightfield.getDiagnostics() : null;
    const completedRendererTransition = rendererTransition as Record<string, unknown> | null;
    const rendererSwitchOk = !requestedRendererSwitch || (
      completedRendererTransition?.to === requestedRendererSwitch
      && completedRendererTransition.sameSimulation === true
      && completedRendererTransition.sameParticleBuffer === true
      && completedRendererTransition.countConserved === true
    );
    const heightfieldRequested = requestedRendererKind === 'heightfield' || requestedRendererSwitch === 'heightfield';
    const heightfieldWaveObserved = !heightfieldRequested || !!finalHeightfield && (
      finalHeightfield.maxAbsHeight > 0.005 || (initialHeightfield?.maxAbsHeight ?? 0) > 0.005
    );
    const heightfieldObjectOk = !heightfieldRequested
      || (!flags.ball && !flags.duck && !flags.heightfieldLateBody)
      || (finalHeightfield?.objectDisturbanceCount ?? 0) > 0;
    const heightfieldStateOk = !heightfieldRequested || !!finalHeightfield
      && finalHeightfield.resolution === 256 && finalHeightfield.finite && finalHeightfield.stepCount > 0;
    const finalError = fatalGpuError || ren.lastErr || sim.lastErr
      || (rendererSwitchOk ? null : 'renderer switch continuity failed')
      || (heightfieldStateOk ? null : 'heightfield state validation failed')
      || (heightfieldWaveObserved ? null : 'heightfield wave was not observed')
      || (heightfieldObjectOk ? null : 'heightfield object displacement was not observed');
    window.__result = {
      ok: !finalError,
      error: finalError,
      dim: 3,
      solver: sim.ipbf ? 'ipbf' : solver,
      constraintIterations: sim.iters,
      adaptiveIterations: sim.adaptiveIterations,
      jacobiPingPong: sim.optimizeJacobiPingPong,
      ipbfInteriorTension: sim.ipbfInteriorTension,
      ipbfDamping: sim.ipbfDamping,
      simGpu: true,
      rendererKind: ren.kind,
      rendererTransition,
      N: sim.aliveN,
      bw: ren.bw, bh: ren.bh,
      devErr: ren.lastErr,
      simErr: sim.lastErr,
      bodyStates,
      surfaceLevel: {
        nominal: estimateWaterLevel3(sim.aliveN || sim.N, S3, sim.boxMin, sim.boxMax),
        measured: sim.measuredWaterLevel,
        rendered: env[ENV3_SLOT.waterY],
      },
      frameTiming: summarizeTimings(frameTimes),
      frameTimes: frameTimes.map(value => +value.toFixed(3)),
      gpuTimestampSupported: sim.gpuTimestampSupported && ren.gpuTimestampSupported
        && (!heightfield || heightfield.gpuTimestampSupported),
      gpuPassTiming: Object.fromEntries(
        [...gpuPassSamples].map(([name, samples]) => [name, summarizeTimings(samples)]),
      ),
      renderParticleLod: ren.lastParticleLod,
      heightfield: heightfield ? {
        schemaVersion: 1,
        initial: initialHeightfield,
        final: finalHeightfield,
        waveObserved: heightfieldWaveObserved,
        objectDisplacementObserved: (finalHeightfield?.objectDisturbanceCount ?? 0) > 0,
        objectDisplacementGatePassed: heightfieldObjectOk,
        persistentStateBuffer: heightfield.stateBuffer === _heightfield?.stateBuffer,
      } : null,
      vorticityPassActive: sim.vorticityPassActive,
      hierarchicalAliveScanActive: sim.hierarchicalAliveScanActive,
      subgroupScanActive: sim.subgroupScanActive,
      capacity: sim.CAP,
      capacityResizeCount: sim.capacityResizeCount,
      capacityTransition,
      aliveCompaction: {
        hierarchicalSteps: sim.hierarchicalAliveScanSteps,
        emittedTotal: sim.emittedTotal,
        capacity: sim.CAP,
      },
      physical: {
        initial: initialPhysical,
        final: finalPhysical,
        drift: initialPhysical && finalPhysical
          ? measurePhysicalDrift(initialPhysical, finalPhysical)
          : null,
        densityError: sim.densityErr ?? null,
      },
      preset: {
        id: presetEl?.value ?? null,
        controls: readPresetControls(QUALITY_PRESETS_3D[qualityPresetId(presetEl?.value) ?? 'med']),
        effective: {
          particleCount: sim.aliveN,
          maximumParticleCount: sim.maxN,
          substeps,
          blurIterations: ren.blurIterations,
          curvatureFlowIterations: ren.cfIterations,
          resolutionScale: resScale,
          dprCap,
        },
      },
      visualSequence: {
        requestedFrames: visualSequenceFrames,
        publishedFrames: window.__visualFrame ?? 0,
      },
    };
    dbg(JSON.stringify(window.__result));
    window.__done = true;
    return;
  }

  let lastT = performance.now();
  let fpsAcc = 0, fpsN = 0;
  const requestedFps = flags.fps;
  let fpsCap = soft
    ? Math.min(Number.isFinite(requestedFps) && requestedFps > 0 ? requestedFps : 15, 15)
    : Math.min(Number.isFinite(requestedFps) && requestedFps > 0 ? requestedFps : 30, 60);
  let qualityProfile = frameBudgetProfile3D({ softwareAdapter: soft, fpsCap });
  const capControl = document.getElementById('o_fps') as HTMLSelectElement;
  document.getElementById('lab_fps')!.hidden = false;
  capControl.value = fpsCap >= 45 ? '60' : '30';
  capControl.addEventListener('change', () => {
    autoQualityWindow.invalidate();
    fpsCap = soft ? 15 : capControl.value === '60' ? 60 : 30;
    qualityProfile = frameBudgetProfile3D({ softwareAdapter: soft, fpsCap });
  }, so);
  window.__quality = () => ({ mode: '3d', preset: presetEl?.value ?? 'med', automatic: autoQ,
    automaticScale: autoScale, pending: resizeController.pending || resizeInFlight, limited: ren.resolutionLimited,
    resizeError,
    targetFps: Math.min(qualityProfile, fpsCap),
    requested: { scale: resScale, dprCap, ...qualityIntent,
      taa: Number((document.getElementById('o_taa3') as HTMLInputElement).value) },
    effective: { scale: Math.min(ren.bw / innerWidth, ren.bh / innerHeight) / Math.min(devicePixelRatio || 1, dprCap),
      dpr: Math.min(ren.bw / innerWidth, ren.bh / innerHeight),
      cf: ren.cfIterations, blur: ren.blurIterations, taa: ren.temporalWeight, width: ren.bw, height: ren.bh,
      fieldWidth: 'fw' in ren ? Number(ren.fw) : undefined, fieldHeight: 'fh' in ren ? Number(ren.fh) : undefined } });
  const prof: NonNullable<Window['__prof']> = window.__prof = { dt: [], tSim: 0, tRen: 0, n: 0 };
  const wantProf = flags.prof;
  let lastRun = 0;
  const urlOwnedControls = new Set<string>();
  if (Number.isFinite(requestedFps) && requestedFps > 0) urlOwnedControls.add('o_fps');
  if (qs.has('renderer')) urlOwnedControls.add('o_renderer3d');
  if (requestedPreset) {
    urlOwnedControls.add('o_preset');
    for (const id of Object.keys(QUALITY_PRESETS_3D[requestedPreset])) urlOwnedControls.add(id);
  }
  if (Number.isSafeInteger(requestedParticleCount) && requestedParticleCount > 0) urlOwnedControls.add('o_pcount');
  if (flags.ssfrView) urlOwnedControls.add('o_view');
  if (flags.ambiance) {
    urlOwnedControls.add('o_ambiance3');
    urlOwnedControls.add('o_sunAz3');
    urlOwnedControls.add('o_sunEl3');
    urlOwnedControls.add('o_keyI3');
    urlOwnedControls.add('o_fillI3');
  }
  if (qs.get('container')) urlOwnedControls.add('o_container3');
  if (qs.get('gravity')) urlOwnedControls.add('o_gravMode3');
  if (boardAngle === null) attachPersist('pbody', solver, () => {
    applyContainerMode();
    applyGravityMode();
  }, signal, urlOwnedControls);
  // La restauration locale intervient tard et pouvait écraser une vue debug
  // explicitement demandée dans l'URL. Les liens d'audit doivent rester
  // reproductibles, comme les angles de caméra nommés.
  if (flags.ssfrView && viewEl) {
    viewEl.value = flags.ssfrView;
    applyView();
  }
  if (flags.ambiance) applyLightingAmbiance(flags.ambiance);
  const scenePoolBtn = document.getElementById('scenePoolBtn') as HTMLButtonElement | null;
  let poolNightActive = false;
  const applyPoolNightScene = () => {
    poolNightActive = true;
    scenePoolBtn?.setAttribute('aria-pressed', 'true');
    applyLightingAmbiance('nuit');
    setOpt('o_bloom', 1.1);
    setOpt('o_caustics', 1.9);
    if (lampCapabilityMessage(ren.kind) && rendererEl && !rendererEl.disabled) {
      rendererEl.value = 'hybrid';
      rendererEl.dispatchEvent(new Event('change'));
    }
    lights3.fill(0);
    lightN3 = 0;
    lightIds.length = 0;
    const minX = sim.boxMin[0], maxX = sim.boxMax[0];
    const minY = sim.boxMin[1];
    const minZ = sim.boxMin[2], maxZ = sim.boxMax[2];
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const spanX = (maxX - minX) * 0.36;
    const spanZ = (maxZ - minZ) * 0.36;
    const poolLights: Array<{
      x: number; y: number; z: number; kind: Light3Kind; intensity: number;
      ax: number; ay: number; az: number; r: number; g: number; b: number;
    }> = [
      // 4 LEDs submersibles aux angles de la piscine
      { x: cx - spanX, y: minY + 24, z: cz - spanZ, kind: 'led', intensity: 1.75, ax: 0, ay: 1, az: 0, r: 0.0, g: 0.90, b: 1.0 },
      { x: cx + spanX, y: minY + 24, z: cz - spanZ, kind: 'led', intensity: 1.65, ax: 0, ay: 1, az: 0, r: 0.14, g: 0.48, b: 1.0 },
      { x: cx - spanX, y: minY + 24, z: cz + spanZ, kind: 'led', intensity: 1.65, ax: 0, ay: 1, az: 0, r: 0.0, g: 1.0, b: 0.68 },
      { x: cx + spanX, y: minY + 24, z: cz + spanZ, kind: 'led', intensity: 1.70, ax: 0, ay: 1, az: 0, r: 1.0, g: 0.17, b: 0.84 },
      // 2 tubes néon immergés le long des parois latérales
      { x: cx - spanX * 0.92, y: minY + 44, z: cz, kind: 'neon', intensity: 1.80, ax: 0, ay: 0, az: 1, r: 0.12, g: 0.95, b: 1.0 },
      { x: cx + spanX * 0.92, y: minY + 44, z: cz, kind: 'neon', intensity: 1.65, ax: 0, ay: 0, az: 1, r: 0.72, g: 0.28, b: 1.0 },
    ];
    for (const pl of poolLights) {
      if (lightN3 >= MAX_LIGHTS) break;
      writeLight3(lights3, lightN3, {
        x: pl.x, y: clampLightHeight(pl.y, lightBox()), z: pl.z,
        kind: pl.kind, intensity: pl.intensity,
        ax: pl.ax, ay: pl.ay, az: pl.az,
        cone: 50, r: pl.r, g: pl.g, b: pl.b,
      });
      lightIds.push(nextObjectId('light', usedObjectIds()));
      lightN3++;
    }
    const hasBall = sim.bodies.some(b => b.type === 0);
    if (!hasBall) {
      const yDrop = Math.max(minY + 120, lightWaterY() + 30);
      sim.dropBody(0, cx + 42, yDrop, cz - 24);
    }
    selectObj(null);
    refreshSceneList();
    scheduleScene();
    markRenderDirty();
    hud.textContent = 'Piscine LED de nuit — cliquez un néon ou une LED pour jouer avec les couleurs.';
    announceAction('Piscine LED de nuit activée');
  };
  scenePoolBtn?.addEventListener('click', () => {
    if (poolNightActive) {
      poolNightActive = false;
      scenePoolBtn.setAttribute('aria-pressed', 'false');
      lights3.fill(0);
      lightN3 = 0;
      lightIds.length = 0;
      applyLightingAmbiance('midi');
      selectObj(null);
      refreshSceneList();
      scheduleScene();
      markRenderDirty();
      hud.textContent = helpHud();
      announceAction('Ambiance jour restaurée');
    } else {
      applyPoolNightScene();
    }
  }, so);
  if (poolNight) {
    applyPoolNightScene();
  }
  const applyCameraFromDocument = flags.cameraAngle === 'default';
  restoreSceneDocument = (doc: SceneDocument, opts: { applyCamera: boolean; selectId?: string | null }) => {
    const live = documentToLiveCapture(doc);
    sceneDocId = doc.id;
    sceneSeed = doc.seed;
    sceneTitle = doc.title;
    sim.bodies.length = 0;
    for (const body of live.bodies) {
      const next = sim.dropBody(body.type, body.x, body.y, body.z);
      next.r = body.r;
      next.ratio = body.ratio;
      next.id = body.id;
      const q = body.quaternion ?? [0, 0, 0, 1];
      next.qx = q[0]; next.qy = q[1]; next.qz = q[2]; next.qw = q[3];
    }
    sim.clearRocks();
    rockIds.length = 0;
    for (const rock of live.rocks) {
      const n = sim.rockN;
      sim.addRock(rock.x, rock.z ?? 0, rock.r);
      if (sim.rockN > n) {
        sim.rocks[(sim.rockN - 1) * 4 + 1] = rock.y;
        if (rock.id) rockIds.push(rock.id);
      }
    }
    syncPackedIds(rockIds, sim.rockN, 'rock', usedObjectIds());
    lights3.fill(0);
    lightN3 = 0;
    lightIds.length = 0;
    for (const lamp of live.lights) {
      if (lightN3 >= MAX_LIGHTS) break;
      writeLight3(lights3, lightN3, {
        x: lamp.x,
        y: clampLightHeight(lamp.y, lightBox()),
        z: lamp.z ?? (sim.boxMin[2] + sim.boxMax[2]) * 0.5,
        kind: lamp.kind, intensity: lamp.intensity,
        ax: lamp.ax, ay: lamp.ay, az: lamp.az ?? -1,
        cone: lamp.cone, r: lamp.r, g: lamp.g, b: lamp.b,
      });
      if (lamp.id) lightIds.push(lamp.id);
      lightN3++;
    }
    syncPackedIds(lightIds, lightN3, 'light', usedObjectIds());
    if (doc.tank.kind === '3d') {
      sim.boxMin = [doc.tank.min[0], doc.tank.min[1], doc.tank.min[2]];
      sim.boxMax = [doc.tank.max[0], doc.tank.max[1], doc.tank.max[2]];
    }
    if (doc.simulation?.gravity != null) {
      TUNE3.grav = doc.simulation.gravity;
      setControlQuiet('o_grav', doc.simulation.gravity, 'v_grav');
    }
    if (doc.simulation?.waterFill != null) {
      setControlQuiet('o_water', Math.round(doc.simulation.waterFill * 100), 'v_water', v => `${v}%`);
    }
    if (doc.simulation?.particleCount != null) {
      sim.maxN = Math.min(doc.simulation.particleCount, sim.CAP);
      setControlQuiet('o_pcount', sim.maxN, 'v_pcount');
    }
    if (doc.ambiance === 'midi' || doc.ambiance === 'nuit') {
      applyLightingAmbiance(doc.ambiance);
    }
    if (opts.applyCamera && doc.camera?.kind === '3d') {
      ren.yaw = doc.camera.yaw;
      ren.pitch = doc.camera.pitch;
      ren.dist = doc.camera.dist;
      const pad = 140;
      const outOfBounds =
        doc.camera.tx < sim.boxMin[0] - pad || doc.camera.tx > sim.boxMax[0] + pad
        || doc.camera.ty < sim.boxMin[1] - 60 || doc.camera.ty > sim.boxMax[1] + pad
        || doc.camera.tz < sim.boxMin[2] - pad || doc.camera.tz > sim.boxMax[2] + pad;
      ren.target = (!doc.camera.fly && outOfBounds)
        ? tankCenter()
        : [doc.camera.tx, doc.camera.ty, doc.camera.tz];
      ren.flyEye = doc.camera.fly ? clampFlyEye([doc.camera.fx, doc.camera.fy, doc.camera.fz]) : null;
      noteVoluntaryCamera();
      hud.textContent = helpHud();
      syncCameraChrome();
    }
    sim._bodyDirty = true;
    sim._rockDirty = true;
    if (opts.selectId !== undefined) selectObj(selectionFromId(reconcileSelection(opts.selectId, doc)));
    else selectObj(null);
    refreshSceneList();
  };
  let skipViewRestore = false;
  if (selftest === null && boardAngle === null){
    if (!waterBall && !hasExplicitScene3D(flags)) {
      const persist = attachSceneDocumentPersist(
        solver,
        captureSceneDocument,
        doc => restoreSceneDocument(doc, { applyCamera: applyCameraFromDocument }),
        signal,
        code => publishSceneFileStatus(sceneStatusMessage(code), sceneStatusKind(code)),
      );
      persistScene = persist.schedule;
      skipViewRestore = !!(persist.restored?.camera && applyCameraFromDocument);
      if (shouldSeedDefaultDuck3D({
        explicitScene: false,
        savedScene: localSceneKeyPresent(solver) ? {} : null,
      })) {
        if (cameraFramingFollow === 'overview' && !ren.flyEye) {
          const rect = canvas.getBoundingClientRect();
          const pose = cameraPoseOf();
          recenterCamera3D(pose, tank(), cssAspect3D(rect.width || innerWidth, rect.height || innerHeight));
          applyCameraPose(pose);
        }
        const pose = defaultDuckPose3D(sim.boxMin, sim.boxMax);
        sim.dropBody(1, pose.x, pose.y, pose.z);
        scheduleScene();
        refreshSceneList();
        publishScene();
      }
    }
    bindSceneFileControls({
      persistMode: solver,
      capture: captureSceneDocument,
      applyImported: doc => {
        const from = captureSceneDocument();
        restoreSceneDocument(doc, { applyCamera: applyCameraFromDocument });
        pushAndSync({ type: 'import', from, to: doc, restoreCamera: true });
      },
      write: doc => writeLocalSceneDocument(solver, doc),
      onStatus: kind => publishSceneFileStatus(sceneStatusMessage(kind), sceneStatusKind(kind)),
      signal,
    });
    installSceneLibraryBar({
      mode: persistModeToSceneMode(solver),
      captureDoc: captureSceneDocument,
      applyDoc: doc => {
        const from = captureSceneDocument();
        restoreSceneDocument(doc, { applyCamera: applyCameraFromDocument });
        pushAndSync({ type: 'import', from, to: doc, restoreCamera: true });
      },
      grabPixels: async () => {
        autoQualityWindow.invalidate();
        let lease: Awaited<ReturnType<typeof gpuGate.acquire>> | null = null;
        try {
          lease = await gpuGate.acquire('capture', {
            signal: session.signal, timeoutMs: GPU_GRAB_BUSY_MS, timeoutMessage: GPU_GRAB_BUSY_MESSAGE,
          });
          assertSessionAlive();
          gpuFramePending = capturePending = true;
          const captureRenderer = ren;
          checkMaterialCaptureBudget(captureRenderer.bw, captureRenderer.bh);
          if (sim.materialEnabled) {
            const valid = await sim.validateMaterialState(session.signal, lease);
            if (!valid.ok) throw new Error('Encre 3D : ' + valid.reason);
          }
          await frameOnce(99, 99, FRAME_DT, false, substeps, lease);
          gpuGate.check(lease);
          assertSessionAlive();
          const tex = captureRenderer.frameColorTex;
          if (!tex) throw new Error('aucune image à capturer');
          checkMaterialCaptureBudget(tex.width, tex.height);
          const pixels = await readGpuTextureRgba(captureRenderer.device, tex);
          gpuGate.check(lease);
          assertSessionAlive();
          return pixels;
        } catch (error) {
          if (!dead && !session.signal.aborted) window.__lastCaptureError = captureErrorMessage(error);
          throw error;
        } finally {
          if (lease) {
            gpuFramePending = capturePending = false;
            autoQualityWindow.invalidate();
            gpuGate.release(lease);
          }
        }
      },
      hudText: () => hud.textContent ?? 'Bassin 3D',
    }, signal);
    // Les vues nommées sont des plans de contrôle : elles ne doivent ni lire
    // ni écraser la caméra personnelle enregistrée pour la vue libre.
    if (!waterBall && flags.cameraAngle === 'default') {
      scheduleView = attachView3Persist(solver, () => ({
        yaw: ren.yaw,
        pitch: ren.pitch,
        dist: ren.dist,
        tx: ren.target[0], ty: ren.target[1], tz: ren.target[2],
        fly: !!ren.flyEye,
        fx: ren.flyEye ? ren.flyEye[0] : 0,
        fy: ren.flyEye ? ren.flyEye[1] : 48,
        fz: ren.flyEye ? ren.flyEye[2] : 90
      }), v => {
        if (skipViewRestore) return;
        ren.yaw = v.yaw;
        ren.pitch = v.pitch;
        ren.dist = v.dist;
        const pad = 140;
        const outOfBounds =
          v.tx < sim.boxMin[0] - pad || v.tx > sim.boxMax[0] + pad
          || v.ty < sim.boxMin[1] - 60 || v.ty > sim.boxMax[1] + pad
          || v.tz < sim.boxMin[2] - pad || v.tz > sim.boxMax[2] + pad;
        ren.target = (!v.fly && outOfBounds) ? tankCenter() : [v.tx, v.ty, v.tz];
        ren.flyEye = v.fly ? clampFlyEye([v.fx, v.fy, v.fz]) : null;
        noteVoluntaryCamera();
        hud.textContent = helpHud();
        syncCameraChrome();
      }, signal);
    }
  }
  applyRes3();
  const fpsEl = (document.getElementById('pfps') as HTMLElement);
  function loop(now: number){
    const resize = resizeController;
    if (dead || signal?.aborted || !resize) return;
    const dtms = now - lastT;
    lastT = now;
    if (ren.flyEye){
      const prev = ren.flyEye;
      const next = swimMotion.step(
        prev,
        ren._camBasis(),
        flyKeys,
        Math.min(Math.max(dtms / 1000, 0), 0.05),
        tank(),
      );
      if (next[0] !== prev[0] || next[1] !== prev[1] || next[2] !== prev[2]) {
        ren.flyEye = next;
        // Crossing the optical medium cannot redirect a movement in progress.
        markCameraDirty();
      }
    }
    prof.dt.push(dtms);
    frameMetrics.animationFrame(now, dtms);
    if (prof.dt.length > 120) prof.dt.shift();
    const devErr = fatalGpuError || sim.lastErr || ren.lastErr;
    if (devErr) terminateGpu(devErr);
    if (devErr && onRuntimeError) { onRuntimeError(devErr); return; }
    if (devErr && !paused){
      paused = true;
      syncPistonControls();
      if (pauseBtn) setPlaybackAction(pauseBtn, 'Reprendre');
      playback.sync(true);
      hud.textContent = '⚠ GPU arrêté : ' + devErr;
    }
    const gpuIdle = gpuGate.idle && !capacityGrowBusy && !resize.pending;
    let materialReady = true;
    if (sim.materialEnabled && gpuIdle) {
      const admission = sim.preflightMaterialSteps(MAX_CATCH_UP_TICKS * substeps, 99, undefined, FRAME_DT / substeps);
      materialReady = admission.ok;
      if (!admission.ok) {
        materialRefusal = admission.reason;
        if (admission.reason === 'budget' && sim.materialJournalNeedsDrain && !materialFlushPending) {
          materialFlushPending = true;
          void withMaterialLease('material-checkpoint', lease => sim.drainMaterialJournal(session.signal, lease))
            .then(result => { if (result.ok) materialRefusal = null; })
            .catch(() => undefined)
            .finally(() => { materialFlushPending = false; });
        }
      }
    }
    let ticks = 0;
    if (materialReady) {
      ticks = clock.take(performance.now(), !paused && !document.hidden,
        gpuIdle && now - lastRun >= 1000 / fpsCap - 1.5, MAX_CATCH_UP_TICKS, playback.scale());
    } else clock.hold(performance.now());
    if (ticks === 0 && playback.pullStep(paused && !document.hidden && gpuIdle && materialReady)) {
      clock.commitTick();
      ticks = 1;
    }
    paintFloat();
    const renderOnly = ticks === 0 && shouldRenderWhilePaused(paused, renderEdits.pending, !gpuIdle, document.hidden);
    if (ticks > 0 || renderOnly) {
      const t0 = performance.now();
      const qualityGeneration = autoQualityWindow.token();
      lastRun = now;
      const renderedRevision = renderEdits.capture();
      void runFrameAndWait(() => frameOnce(99, 99, ticks * FRAME_DT, ticks > 0)).then(() => {
        if (dead) return;
        renderEdits.complete(renderedRevision);
        fpsN++;
        autoQualityWindow.frameCompleted(qualityGeneration);
        prof.tSim += performance.now() - t0;
        prof.n++;
      }).catch(error => {
        if (dead || session.signal.aborted) return;
        if (sim.materialState.faulted && !ren.lastErr && !sim.lastErr) {
          materialRefusal = 'faulted';
          clock.hold(performance.now());
          hud.textContent = 'Encre 3D arrêtée — réinitialisez l’eau pour reprendre';
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        terminateGpu(message);
        if (onRuntimeError) { onRuntimeError(message); return; }
        paused = true;
        syncPistonControls();
        clock.update(performance.now(), false, playback.scale());
        if (pauseBtn) setPlaybackAction(pauseBtn, 'Reprendre');
        playback.sync(true);
        hud.textContent = '⚠ GPU arrêté : ' + fatalGpuError;
      });
    }
    fpsAcc += dtms;
    if (fpsAcc >= 500){
      const fps = Math.round(1000 * fpsN / Math.max(fpsAcc, 1));
      if (fpsEl) fpsEl.textContent = (solver === 'flex' ? 'PBF+S' : sim.ipbf ? 'IPBF' : 'PBF') + ' • ' + fps + ' fps • ' + (sim.aliveN || sim.N) + ' part.'
        + ' • ' + ren.bw + '×' + ren.bh
        + (ren.lastParticleLod.mode === 'surface'
          ? ` • surface ${ren.lastParticleLod.surfaceCount}/${ren.lastParticleLod.renderedCount} (int. 1/${ren.lastParticleLod.stride})`
          : ren.lastParticleLod.stride > 1 ? ' • rendu 1/' + ren.lastParticleLod.stride : '')
        + (sim.iters !== 3 ? ' • ' + sim.iters + 'it' : '')
        + (ren.resolutionLimited ? ' • résolution bornée' : '')
        + (paused ? ` • pause t=${simulationElapsedTime.toFixed(2)}s` : '')
        + (ren.flyEye ? ' • nager' : '')
        + ' • ' + (ren.kind === 'billboard' ? 'Particules' : viewEl?.selectedOptions[0]?.text ?? ren.kind);
      if (wantProf && prof.dt.length > 10){
        const timing = summarizeTimings(prof.dt);
        const p50 = timing.p50.toFixed(1), p95 = timing.p95.toFixed(1), mx = timing.max.toFixed(1);
        const perfMem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
        const mem = perfMem ? (perfMem.usedJSHeapSize / 1048576).toFixed(0) + 'Mo' : 'n/d';
        const perFrame = prof.n ? (prof.tSim / prof.n).toFixed(1) : '?';
        fpsEl.textContent += `\nrAF p50 ${p50}ms • p95 ${p95}ms • max ${mx}ms • lot achevé moyen ${perFrame}ms • heap ${mem}`;
        prof.tSim = 0; prof.n = 0;
      }
      if (flags.debug && fpsEl){
        const recent = frameMetrics.read(Math.max(0, completedFrameCount - 120)).frames;
        if (recent.length) {
          const completed = summarizeTimings(recent.map(frame => frame.totalMs));
          const cpu = summarizeTimings(recent.map(frame => frame.cpuEncodeMs));
          fpsEl.textContent += `\nlot achevé p95 ${completed.p95.toFixed(1)} ms · CPU encodage p95 ${cpu.p95.toFixed(1)} ms`;
        }
        const lod = ren.lastParticleLod;
        fpsEl.textContent += '\n' + formatDebugHud3D({
          renderer: ren.kind,
          view: ren.ssfr.view,
          hybrid: ren.kind === 'hybrid',
          wallAdhesion: ren.wallAdhesion,
          particleLod: lod.mode === 'surface'
            ? `surface ${lod.surfaceCount}/${lod.renderedCount}`
            : `1/${lod.stride}`,
          gpuError: fatalGpuError || ren.lastErr || sim.lastErr,
          lastPass: null,
          gpuTimings: null,
        });
      }
      const gpuMsg = fatalGpuError || ren.lastErr || sim.lastErr;
      if (gpuMsg) hud.textContent = formatGpuErrorOverlay('ssfr', gpuMsg);
      else if (resizeError) hud.textContent = resizeError;
      publishQuality(window.__quality!());
      fpsAcc = 0; fpsN = 0;
    }
    const stepped = autoQualityWindow.sample(now,
      autoQ && !resizeError && !paused && !document.hidden && !capturePending && !rendererSwitchPending
        && !capacityGrowBusy && !resize.pending && !resizeInFlight && !fatalGpuError && !ren.lastErr && !sim.lastErr,
      { enabled: autoQ, profile: qualityProfile, fpsCap, autoScale,
        cf: ren.cfIterations, blur: ren.blurIterations,
        requestedScale: 1, requestedCf: qualityIntent.cf, requestedBlur: qualityIntent.blur });
    if (stepped) {
      ren.cfIterations = stepped.cf;
      ren.blurIterations = stepped.blur;
      autoScale = stepped.autoScale;
      if (stepped.applyScale) applyRes3();
      if (stepped.transition && flags.debug && fpsEl) {
        fpsEl.textContent += `\nqualité ${stepped.transition} · cible ${qualityProfile}`;
      }
    }
    updateGizmo();
    raf = requestAnimationFrame(loop);
  }
  if (boardAngle !== null) {
    await Promise.all([boxScaleChain, particleSpawnChain]);
    assertSessionAlive();
    sim.tap.on = false;
    sim.pour = null;
    sim.clearRocks();
    while (sim.bodies.length) sim.removeBody(sim.bodies.length - 1);
    setOpt('o_sub', 2);
    setOpt('o_ww', 0);
    sim.spawn(1, undefined, boardReplayRandom());
    heightfield?.reset();
    await runFrameAndWait(async () => {
      for (let tick = 0; tick < 65; tick++) await frameOnce(99, 99, FRAME_DT, true, 2);
      await sim.syncTelemetry(activeFrameLease);
      assertSessionAlive();
      const level = sim.measuredWaterLevel;
      if (level === null || !Number.isFinite(level)) throw new Error('Niveau du bain indisponible');
      const body = sim.dropBody(SURFBOARD_TYPE, 0, level + 37, -19);
      const halfRoll = boardAngle * Math.PI / 360;
      Object.assign(body, { vy: -160, vz: 138, qz: Math.sin(halfRoll), qw: Math.cos(halfRoll) });
      setOpt('o_ww', 1);
      ren.yaw = 0.14;
      ren.pitch = -0.74;
      ren.dist = 129;
      ren.target = [0, level + 8, 11];
      ren.flyEye = null;
      await frameOnce(99, 99, FRAME_DT, false);
    }, 90_000);
    assertSessionAlive();
    paused = boardPaused;
    setPlaybackAction(pauseBtn, paused ? 'Reprendre' : 'Pause');
    playback.sync(paused);
    syncFluidControls();
    syncPistonControls();
    refreshSceneList();
    publishScene();
    syncCameraChrome();
    clock.update(performance.now(), !paused && !document.hidden, playback.scale());
  }
  raf = requestAnimationFrame(t => { lastT = t; loop(t); });
}
