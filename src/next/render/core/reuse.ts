/**
 * What the renderer binds stays the same from one picture to the next: the views and the bind groups are made once for
 * the resources they show, and again when one of these is replaced. The canvas has another texture for each picture:
 * its view never comes from here.
 */
const views = new WeakMap<GPUTexture, GPUTextureView>();
/** The whole texture, seen as it was made. */
export function viewOf(texture: GPUTexture): GPUTextureView {
  let view = views.get(texture);
  if (!view) views.set(texture, (view = texture.createView()));
  return view;
}

export type Binding = readonly [number, GPUBindingResource];
type Pipeline = GPURenderPipeline | GPUComputePipeline;
/** Two buffers or textures swapped at each picture, in two places at most, and a little room for what was replaced. */
const KEPT = 8;

const same = (a: GPUBindingResource, b: GPUBindingResource): boolean => {
  if (a === b) return true;
  const x = a as GPUBufferBinding,
    y = b as GPUBufferBinding;
  return x.buffer !== undefined && x.buffer === y.buffer && x.offset === y.offset && x.size === y.size;
};

export class BindGroups {
  private readonly kept = new WeakMap<
    Pipeline,
    { readonly entries: readonly Binding[]; readonly group: GPUBindGroup }[]
  >();
  constructor(private readonly device: GPUDevice) {}

  /** Group 0 of `pipeline` with these resources. */
  readonly get = (pipeline: Pipeline, entries: readonly Binding[]): GPUBindGroup => {
    let list = this.kept.get(pipeline);
    if (!list) this.kept.set(pipeline, (list = []));
    for (const known of list)
      if (
        known.entries.length === entries.length &&
        known.entries.every(
          ([binding, resource], i) => binding === entries[i][0] && same(resource, entries[i][1]),
        )
      )
        return known.group;
    const group = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: entries.map(([binding, resource]) => ({ binding, resource })),
    });
    list.push({ entries, group });
    if (list.length > KEPT) list.shift();
    return group;
  };
}
