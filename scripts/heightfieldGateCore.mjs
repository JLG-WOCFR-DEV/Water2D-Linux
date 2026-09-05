export const HEIGHTFIELD_GATE_REQUIREMENTS = Object.freeze({
  schemaVersion: 1,
  sceneId: 'heightfield-calm-3d-pbf',
  resolution: 256,
  minimumTimedFrames: 60,
  combinedGpuP95BudgetMs: 4,
  visualSceneIds: Object.freeze(['heightfield-calm-3d-pbf', 'heightfield-optics-3d-pbf']),
  minimumVisualRunsPerScene: 3,
});

const finite = value => Number.isFinite(value);

/** Décision reproductible pour la ligne de roadmap « Heightfield eau calme ». */
export function evaluateHeightfieldGate(
  report,
  { capturePath = null, capturePresent = false, visualReport = null } = {},
) {
  const requirements = HEIGHTFIELD_GATE_REQUIREMENTS;
  const scene = report?.scenes?.find(candidate => candidate?.id === requirements.sceneId);
  const runs = Array.isArray(scene?.runs) ? scene.runs : [];
  const failures = [];
  const environment = report?.environment ?? {};
  const hardware = environment.software === false
    && environment.headed === true
    && String(environment.executable ?? '').includes('chromium')
    && String(environment.adapter?.vendor ?? '').length > 0;
  if (!hardware) failures.push('preuve non issue d’un Chromium système headed sur GPU matériel');
  if (runs.length === 0) failures.push('aucun run heightfield');
  if (runs.some(run => run?.ok !== true)) failures.push('au moins un run a échoué');
  if (!capturePresent) failures.push('capture Chromium absente');
  const visualScenes = new Map((visualReport?.scenes ?? []).map(scene => [scene.id, scene]));
  let visualRuns = 0;
  if (visualReport?.renderer !== 'heightfield' || visualReport?.environmentCompatible !== true
      || visualReport?.decision?.passed !== true){
    failures.push('régression visuelle heightfield absente ou rouge');
  }
  for (const id of requirements.visualSceneIds){
    const scene = visualScenes.get(id);
    const runs = scene?.runs ?? [];
    visualRuns += runs.length;
    if (!scene || scene.passed !== true || runs.length < requirements.minimumVisualRunsPerScene
        || runs.some(run => run.passed !== true || run.result?.rendererKind !== 'heightfield')){
      failures.push(`régression visuelle invalide: ${id}`);
    }
  }

  let maximumCombinedGpuP95Ms = 0;
  for (const run of runs){
    const state = run?.heightfield;
    const wave = run?.gpuPassTiming?.['heightfield.waveStep'];
    const render = run?.gpuPassTiming?.['render.heightfieldRender'];
    if (run?.rendererKind !== 'heightfield') failures.push('renderer heightfield non attesté');
    if (state?.final?.resolution !== requirements.resolution) failures.push('résolution différente de 256²');
    if (state?.initial?.finite !== true || state?.final?.finite !== true) failures.push('état d’onde non fini');
    if (state?.waveObserved !== true) failures.push('propagation d’onde non observée');
    if (state?.objectDisplacementObserved !== true || state?.final?.objectDisturbanceCount < 1) {
      failures.push('déplacement par objet non observé');
    }
    if (state?.persistentStateBuffer !== true) failures.push('buffer d’état non persistant');
    if ((wave?.count ?? 0) < requirements.minimumTimedFrames
        || (render?.count ?? 0) < requirements.minimumTimedFrames){
      failures.push('échantillonnage GPU insuffisant');
    }
    const combined = Number(wave?.p95) + Number(render?.p95);
    if (!finite(combined)) failures.push('timing GPU p95 invalide');
    else maximumCombinedGpuP95Ms = Math.max(maximumCombinedGpuP95Ms, combined);
  }
  if (maximumCombinedGpuP95Ms > requirements.combinedGpuP95BudgetMs){
    failures.push(`budget GPU p95 dépassé (${maximumCombinedGpuP95Ms.toFixed(3)} ms)`);
  }

  return {
    schemaVersion: 1,
    passed: failures.length === 0,
    failures: [...new Set(failures)],
    requirements,
    evidence: {
      sourceSchemaVersion: report?.schemaVersion ?? null,
      environment,
      runs: runs.length,
      capturePath,
      capturePresent,
      maximumCombinedGpuP95Ms,
      budgetHeadroomMs: requirements.combinedGpuP95BudgetMs - maximumCombinedGpuP95Ms,
      visual: {
        passed: visualReport?.decision?.passed === true,
        scenes: requirements.visualSceneIds.filter(id => visualScenes.has(id)).length,
        runs: visualRuns,
        reportRenderer: visualReport?.renderer ?? null,
      },
    },
  };
}
