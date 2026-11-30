/** Fail closed: a live page is not sufficient evidence of a healthy GPU frame. */
export function assertNavigationHealth(health, { minFrames = 1, idle = false } = {}) {
  if (!health) throw new Error('GPU non prêt');
  for (const key of ['fatalGpuError', 'rendererError', 'simulationError']) {
    if (health[key]) throw new Error(`${key}: ${health[key]}`);
  }
  if (health.ready !== true) throw new Error('GPU non prêt');
  if (!Number.isSafeInteger(health.frameCount) || health.frameCount < minFrames) {
    throw new Error('aucune preuve de frame rendue');
  }
  for (const key of ['cameraEye', 'cameraFwd']) {
    if (!Array.isArray(health[key]) || health[key].length !== 3 || !health[key].every(Number.isFinite)) {
      throw new Error(`${key} invalide`);
    }
  }
  if (!Number.isFinite(health.simulationElapsedTime) || health.simulationElapsedTime < 0) {
    throw new Error('temps physique invalide');
  }
  if (idle && health.queuePending !== false) throw new Error('queue GPU encore occupée');
  return health;
}

export function assertProductionResources(resources, bundle = 'main3d') {
  if (!resources.some(r => new RegExp(`/assets/${bundle}-[^/]+\\.js$`).test(new URL(r.url).pathname))) {
    throw new Error(`bundle ${bundle} de production absent`);
  }
  for (const resource of resources) {
    const path = new URL(resource.url).pathname;
    if (/\/(src|@vite|@id)\//.test(path)) throw new Error(`source dev interdite : ${path}`);
    if (resource.status !== 200 || !resource.bytes || !/^[a-f0-9]{64}$/.test(resource.sha256 ?? '')) {
      throw new Error(`ressource non vérifiée : ${path}`);
    }
  }
}
