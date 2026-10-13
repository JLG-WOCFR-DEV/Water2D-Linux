import type { GpuPassProfiler } from '../../gpuProfiler';
import type { Result } from '../contracts/common';
import { FrameGraph, type FrameGraphPlan } from './FrameGraph';

export const FIVE_PASS_DEMO_SHADER = `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var destination: texture_storage_2d<r32float, write>;
@compute @workgroup_size(4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(destination))) { return; }
  textureStore(destination, vec2i(id.xy), vec4f(textureLoad(source, vec2i(id.xy), 0).x + 1.0));
}`;

export interface FivePassDemoContext {
  readonly device: GPUDevice;
  readonly encoder: GPUCommandEncoder;
  readonly textures: ReadonlyMap<string, GPUTexture>;
  readonly profiler?: Pick<GpuPassProfiler, 'computePassDescriptor'>;
}

/** Build a real GPU demo. FrameGraphExecutor can own the two alias slots and
 * submission fence; the caller still owns `input`, pipeline, optional profiler
 * and output lease. Use an unfilterable-float binding for r32float. */
export function createFivePassDemoGraph(pipeline: GPUComputePipeline): Result<FrameGraphPlan<FivePassDemoContext>> {
  const ids = ['a', 'b', 'c', 'd', 'output'];
  const descriptor: GPUTextureDescriptor = { size: [4, 4, 1], format: 'r32float',
    // COPY_SRC | TEXTURE_BINDING | STORAGE_BINDING; numeric for CPU planner tests.
    usage: 1 | 4 | 8 };
  return new FrameGraph<FivePassDemoContext>({
    resources: [{ id: 'input', kind: 'imported' }, ...ids.map(id => ({ id,
      kind: 'transient-texture' as const, descriptor }))],
    passes: ids.map((id, index) => ({ id: `increment-${index + 1}`, profileLabel: `next.demo.increment-${index + 1}`,
      reads: [index === 0 ? 'input' : ids[index - 1]], writes: [id],
      encode(context, info) {
        const source = context.textures.get(info.reads[0]), destination = context.textures.get(info.writes[0]);
        if (!source || !destination) throw new Error('Demo texture owner missing');
        const group = context.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
          { binding: 0, resource: source.createView() }, { binding: 1, resource: destination.createView() },
        ] });
        const pass = context.encoder.beginComputePass({ label: info.profileLabel,
          ...context.profiler?.computePassDescriptor(info.profileLabel) });
        pass.setPipeline(pipeline); pass.setBindGroup(0, group); pass.dispatchWorkgroups(1); pass.end();
      } })),
  }).compile(['output']);
}
