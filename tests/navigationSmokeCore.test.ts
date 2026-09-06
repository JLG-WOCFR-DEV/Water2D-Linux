import { describe, expect, it } from 'vitest';
import { assertNavigationHealth, assertProductionResources } from '../scripts/navigationSmokeCore.mjs';

const healthy = () => ({ ready: true, frameCount: 6, cameraEye: [0, 1, 2], cameraFwd: [0, 0, -1], simulationElapsedTime: 0.1, queuePending: false });
const resource = (path = '/assets/main3d-test.js') => ({ url: `http://localhost:4200${path}`, status: 200, bytes: 100, sha256: 'a'.repeat(64) });

describe('navigation GPU : rejet des faux succès', () => {
  it('accepte une frame saine, rejette un état absent, non prêt ou jamais rendu', () => {
    expect(assertNavigationHealth(healthy(), { minFrames: 6, idle: true })).toEqual(healthy());
    expect(() => assertNavigationHealth(undefined as any)).toThrow(/non prêt/);
    expect(() => assertNavigationHealth({ ...healthy(), ready: false })).toThrow(/non prêt/);
    expect(() => assertNavigationHealth({ ...healthy(), frameCount: 0 })).toThrow(/frame/);
  });
  it.each(['fatalGpuError', 'rendererError', 'simulationError'])('rejette %s même si ready=true', key => {
    expect(() => assertNavigationHealth({ ...healthy(), [key]: 'injected' })).toThrow(/injected/);
  });
  it('refuse une pose non finie, une horloge absente et une queue non vidée', () => {
    expect(() => assertNavigationHealth({ ...healthy(), cameraEye: [NaN, 1, 2] })).toThrow(/cameraEye/);
    expect(() => assertNavigationHealth({ ...healthy(), cameraFwd: [] })).toThrow(/cameraFwd/);
    expect(() => assertNavigationHealth({ ...healthy(), simulationElapsedTime: NaN })).toThrow(/temps/);
    expect(() => assertNavigationHealth({ ...healthy(), queuePending: true }, { idle: true })).toThrow(/queue/);
  });
  it('exige un bundle vérifié et interdit toute dépendance au serveur dev', () => {
    expect(() => assertProductionResources([resource()])).not.toThrow();
    expect(() => assertProductionResources([])).toThrow(/absent/);
    expect(() => assertProductionResources([resource(), resource('/src/tapAsset3d.ts')])).toThrow(/dev/);
    expect(() => assertProductionResources([resource(), resource('/@vite/client')])).toThrow(/dev/);
    expect(() => assertProductionResources([{ ...resource(), status: 404 }])).toThrow(/non vérifiée/);
    expect(() => assertProductionResources([{ ...resource(), sha256: '' }])).toThrow(/non vérifiée/);
  });
});
