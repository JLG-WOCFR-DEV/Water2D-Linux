/** Stable runtime failure codes for a localised error page. The diagnostic message is not UI copy. */
export type LiquidFaultCode =
  | 'webgpu-unavailable'
  | 'adapter-unavailable'
  | 'device-request-failed'
  | 'device-lost'
  | 'gpu-error'
  | 'context-unavailable'
  | 'initialization-failed';
export class LiquidGpuError extends Error {
  constructor(
    readonly code: LiquidFaultCode,
    message: string,
  ) {
    super(message);
  }
}
export async function requestLiquidAdapter(gpu: GPU | undefined): Promise<GPUAdapter> {
  if (!gpu) throw new LiquidGpuError('webgpu-unavailable', 'WebGPU is unavailable');
  let adapter;
  try {
    adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  } catch (error) {
    throw new LiquidGpuError('adapter-unavailable', String(error));
  }
  if (!adapter) throw new LiquidGpuError('adapter-unavailable', 'WebGPU adapter unavailable');
  return adapter;
}
/** O2: a ninth storage buffer per stage lets g2p read particles in block order; above the WebGPU default of eight,
 * requested only when the adapter offers it (the solver falls back to particle order otherwise). */
export function liquidDeviceLimits(adapter: GPUAdapter): Record<string, number> {
  return adapter.limits.maxStorageBuffersPerShaderStage >= 9 ? { maxStorageBuffersPerShaderStage: 9 } : {};
}
export async function requestLiquidDevice(
  adapter: GPUAdapter,
  descriptor?: GPUDeviceDescriptor,
): Promise<GPUDevice> {
  try {
    return await adapter.requestDevice({
      ...descriptor,
      requiredLimits: { ...liquidDeviceLimits(adapter), ...descriptor?.requiredLimits },
    });
  } catch (error) {
    throw new LiquidGpuError('device-request-failed', error instanceof Error ? error.message : String(error));
  }
}
