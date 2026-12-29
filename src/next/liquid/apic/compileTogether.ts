/**
 * Compiles pipelines of one shader side by side: every one is requested before any is awaited, the check of the source
 * included. Asked for one by one they each waited for the browser's queue, behind the solver's two hundred (29 December).
 */
export async function compileTogether(
  device: GPUDevice,
  module: GPUShaderModule,
  descriptors: readonly GPUComputePipelineDescriptor[],
): Promise<GPUComputePipeline[]> {
  const pipelines = Promise.all(
    descriptors.map((descriptor) => device.createComputePipelineAsync(descriptor)),
  );
  pipelines.catch(() => {}); // a fault of the source is told first; this one is not left unobserved
  const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
  if (errors.length) throw new Error(errors.map((m) => `${m.lineNum}: ${m.message}`).join('\n'));
  return pipelines;
}
