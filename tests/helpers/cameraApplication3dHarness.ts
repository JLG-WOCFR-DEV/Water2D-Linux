import { readFileSync } from 'node:fs';
import * as ts from 'typescript';
import { camBasis } from '../../src/camera3d';
import {
  aimUnderwaterSnell3D, isEyeUnderSheet3D, setCameraMode3D, SwimMotion3D,
  type CameraMode3D, type CameraPose3D,
} from '../../src/navigation3d';

/** Execute the actual application callbacks without starting a GPU renderer.
 * Only UI/render scheduling is replaced; pose conversion and motion are real.
 */
export function cameraApplication3dHarness(initial: CameraPose3D, waterY = 150) {
  const source = readFileSync(new URL('../../src/main3d.ts', import.meta.url), 'utf8');
  const modeStart = source.indexOf('  const applyCameraMode = (mode: CameraMode3D) => {');
  const modeEnd = source.indexOf('  const recenterCamera =', modeStart);
  const loopStart = source.indexOf('    if (ren.flyEye){', source.indexOf('  function loop(now: number)'));
  const loopEnd = source.indexOf('    prof.dt.push(dtms);', loopStart);
  if (modeStart < 0 || modeEnd < 0 || loopStart < 0 || loopEnd < 0) throw new Error('Camera callback seam moved');
  const camera = structuredClone(initial);
  const ren = Object.assign(camera, {
    _camBasis: () => camBasis(camera.yaw, camera.pitch, camera.dist, camera.target, camera.flyEye),
  });
  const keys = new Set<string>();
  const noop = () => {};
  const dependencies = {
    ren, flyKeys: keys, swimMotion: new SwimMotion3D(),
    setCameraMode3D, aimUnderwaterSnell3D, isEyeUnderSheet3D,
    cameraPoseOf: () => ({
      yaw: camera.yaw, pitch: camera.pitch, dist: camera.dist,
      target: [...camera.target], flyEye: camera.flyEye ? [...camera.flyEye] : null,
    }), applyCameraPose: (pose: CameraPose3D) => Object.assign(camera, pose),
    lightWaterY: () => waterY, tankCenter: () => [0, 150, 0],
    tank: () => ({ min: [-220, 0, -220], max: [220, 300, 220] }),
    abortStirGesture: noop, syncCameraChrome: noop, markCameraDirty: noop,
    document: { activeElement: null }, HTMLElement: class {}, canvas: {},
    hud: { textContent: '' }, helpHud: () => '',
  };
  const code = `const { ${Object.keys(dependencies).join(',')} } = deps;
    let swimWasAboveSheet = true;
    ${source.slice(modeStart, modeEnd)}
    function step(dtms: number) { ${source.slice(loopStart, loopEnd)} }
    return { mode: applyCameraMode, step };`;
  const javascript = ts.transpile(code, { target: ts.ScriptTarget.ES2022 });
  const handlers = new Function('deps', javascript)(dependencies) as {
    mode(mode: CameraMode3D): void; step(dtms: number): void;
  };
  return { camera, basis: ren._camBasis, keys, ...handlers };
}
