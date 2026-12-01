/** Mip chains built on the GPU, one render pass per level, each level the 2x2 box of the one above. */

/** Levels down to 1x1. */
export function mipLevelCount(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height, 1))) + 1;
}

/**
 * colour: plain average (an sRGB view is decoded on load and encoded on store, so the average is linear).
 * surface: R, G an OpenGL tangent normal's x, y and B perceptual roughness. The four normals are averaged and
 * renormalized; the shortening of their mean (the spread the mip hides) widens the roughness, so a distant table
 * keeps a soft highlight instead of a sparkling one (Toksvig 2005, "Mipmapping Normal Maps"; as a von Mises-Fisher
 * lobe, Neubelt & Pettineo 2013, "Crafting a Next-Gen Material Pipeline for The Order: 1886").
 */
export type MipFilter = 'colour' | 'surface';

const MIP_SHADER = /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@vertex fn fullscreenVs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0);
}
fn texel(pixel: vec4f, k: u32) -> vec4f {
  let last = vec2i(textureDimensions(source)) - 1;
  return textureLoad(source, min(vec2i(pixel.xy) * 2 + vec2i(i32(k & 1u), i32(k >> 1u)), last), 0);
}
@fragment fn colour(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  return 0.25 * (texel(pixel, 0u) + texel(pixel, 1u) + texel(pixel, 2u) + texel(pixel, 3u));
}
@fragment fn surface(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  var normal = vec3f(0.0);
  var alpha2 = 0.0;
  for (var k = 0u; k < 4u; k++) {
    let t = texel(pixel, k);
    let xy = t.xy * 2.0 - 1.0;
    normal += vec3f(xy, sqrt(max(1.0 - dot(xy, xy), 0.0)));
    let alpha = t.z * t.z;
    alpha2 += alpha * alpha;
  }
  normal *= 0.25;
  let r = clamp(length(normal), 1e-3, 0.9999);
  let kappa = (3.0 * r - r * r * r) / (1.0 - r * r);
  let widened = min(0.25 * alpha2 + 1.0 / kappa, 1.0);
  return vec4f(normalize(normal).xy * 0.5 + 0.5, sqrt(sqrt(widened)), 1.0);
}
`;

const pipelines = new WeakMap<GPUDevice, Map<string, GPURenderPipeline>>();

function pipeline(device: GPUDevice, format: GPUTextureFormat, filter: MipFilter): GPURenderPipeline {
  let cache = pipelines.get(device);
  if (!cache) pipelines.set(device, (cache = new Map()));
  const key = `${format} ${filter}`;
  let found = cache.get(key);
  if (!found) {
    const module = device.createShaderModule({ label: 'mipmaps', code: MIP_SHADER });
    found = device.createRenderPipeline({
      label: `mipmaps ${key}`,
      layout: 'auto',
      vertex: { module, entryPoint: 'fullscreenVs' },
      fragment: { module, entryPoint: filter, targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    cache.set(key, found);
  }
  return found;
}

/** Fills levels 1.. of a 2D texture from its level 0; the texture needs RENDER_ATTACHMENT and TEXTURE_BINDING. */
export function generateMipmaps(device: GPUDevice, texture: GPUTexture, filter: MipFilter = 'colour'): void {
  const level = pipeline(device, texture.format, filter);
  const encoder = device.createCommandEncoder({ label: `mipmaps ${texture.label}` });
  for (let target = 1; target < texture.mipLevelCount; target++) {
    const pass = encoder.beginRenderPass({
      label: `mip ${target}`,
      colorAttachments: [
        {
          view: texture.createView({ baseMipLevel: target, mipLevelCount: 1 }),
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    pass.setPipeline(level);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: level.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: texture.createView({ baseMipLevel: target - 1, mipLevelCount: 1 }) },
        ],
      }),
    );
    pass.draw(3);
    pass.end();
  }
  device.queue.submit([encoder.finish()]);
}
