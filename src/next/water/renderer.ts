import { Render3D } from '../../render3d';
import { shade3Program } from '../../wgsl3d';

const legacySheet = 'ResolvedSurface(true,sheet.w,sheet.xyz,1.0,0.0,0.0,0.0,underwater || !candidate)';

/** The selected sheet owns its optics, regardless of particle coverage beneath it.
 * Keep the frozen renderer source intact; reject a changed splice seam explicitly. */
export function coherentWaterShade(source = shade3Program): string {
  if (source.split(legacySheet).length !== 2) throw Error('Water surface shader seam changed');
  return source.replace(legacySheet, 'ResolvedSurface(true,sheet.w,sheet.xyz,1.0,0.0,0.0,0.0,true)');
}

class WaterRenderer extends Render3D {
  override async allocatePipelines(modules: Parameters<Render3D['allocatePipelines']>[0]): Promise<void> {
    const shade = this.device.createShaderModule({ label: 'next.water.coherent-sheet', code: coherentWaterShade() });
    const info = await shade.getCompilationInfo();
    const error = info.messages.find(message => message.type === 'error');
    if (error) throw Error(`Water surface ${error.lineNum}:${error.linePos} ${error.message}`);
    await super.allocatePipelines({ ...modules, shade });
  }
}

export async function createWaterRenderer(canvas: HTMLCanvasElement, device: GPUDevice, signal: AbortSignal): Promise<Render3D> {
  signal.throwIfAborted();
  const renderer = new WaterRenderer(canvas, device, 'hybrid'); renderer.aniso = true; renderer.ssfr.range = 40;
  try { await renderer.init(signal); signal.throwIfAborted(); }
  catch (error) { renderer.destroy(); throw error; }
  return renderer;
}
