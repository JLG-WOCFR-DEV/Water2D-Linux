import assert from 'node:assert/strict'

// Use the application's device, shader source, reconstructed surface and mesh.
// The application itself allocates no diagnostic resources.
export function installOpticsProbe() {
  const labels = [
    'Basin camera and scene',
    'Basin duck BVH',
    'Basin duck triangles',
    'Basin particle surface heights',
  ]
  const columns = 'Basin duck waterline columns'
  const caps = 'Basin temporary particle caps'
  const resolved = 'Basin caps with solid continuation'
  const probe = window.basinOptics = { labels, columns, caps, resolved, buffers: {} }
  const createBuffer = GPUDevice.prototype.createBuffer
  GPUDevice.prototype.createBuffer = function (descriptor) {
    const buffer = createBuffer.call(this, descriptor)
    if (labels.includes(descriptor.label) || [columns, caps, resolved].includes(descriptor.label)) {
      probe.buffers[descriptor.label] = buffer
    }
    return buffer
  }
  const createShaderModule = GPUDevice.prototype.createShaderModule
  GPUDevice.prototype.createShaderModule = function (descriptor) {
    if (descriptor.label === 'Basin optical transport') {
      probe.device = this
      probe.code = descriptor.code
    }
    return createShaderModule.call(this, descriptor)
  }
}

const diagnostics = /* wgsl */ `
@group(0) @binding(5) var<storage, read_write> probe: array<vec4f>;

fn trace_probe(ray: Ray) -> vec4f {
    let wet = in_water(ray.origin);
    let hit = world_hit(ray);
    let surface = surface_hit(ray, hit.distance, wet);
    if (surface.distance >= hit.distance) { return vec4f(f32(hit.kind), surface.distance, 0., 0.); }
    let point = ray.origin + surface.distance * ray.direction;
    let optics = surface_interface(ray, surface, wet);
    let refl = world_hit(ray_at(point + optics.reflected * EPS, optics.reflected));
    var transmitted_kind = -1.;
    if (!optics.tir) {
        let refr = world_hit(ray_at(point + optics.transmitted * EPS, optics.transmitted));
        transmitted_kind = f32(refr.kind);
    }
    return vec4f(f32(hit.kind), surface.distance, f32(refl.kind), transmitted_kind);
}

fn probe_surface_at(xz: vec2f) -> Interface {
    let grid = field_grid(xz);
    let cell = field_index(grid);
    let h = field_cell(cell);
    let uv = grid - vec2f(cell);
    let slope = (h.yz - vec2f(h.x) + (h.w - h.y - h.z + h.x) * uv.yx) / SPACING;
    let normal = normalize(vec3f(-slope.x, 1., -slope.y));
    let point = vec3f(xz.x, field_height(xz), xz.y);
    let direction = normalize(vec3f(.10, -.99, .045));
    return surface_interface(ray_at(point - direction, direction), SurfaceHit(1., normal), false);
}

fn angular_jump(a: vec3f, b: vec3f) -> f32 {
    return degrees(2. * asin(clamp(length(a - b) / 2., 0., 1.)));
}

fn probe_edge(center: vec2f, offset: vec2f) -> f32 {
    let a = probe_surface_at(center - offset);
    let b = probe_surface_at(center + offset);
    return max(angular_jump(a.reflected, b.reflected), angular_jump(a.transmitted, b.transmitted));
}

@compute @workgroup_size(64) fn optical_field_probe(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= HEIGHT_COUNT) { return; }
    let ix = id.x % NX;
    let iz = id.x / NX;
    let xz = vec2f(f32(ix), f32(iz)) * SPACING - HALF;
    let ray = ray_at(vec3f(xz.x, FLOOR + 0.001, xz.y), vec3f(0., 1., 0.));
    let duck = duck_hit(ray, Hit(FAR, 0u, vec3f(0.), vec3f(0.)));
    let surface = surface_hit(ray, duck.distance, true);
    var jump = 0.;
    if (ix > 0u && ix + 1u < NX && iz + 1u < NZ) {
        jump = probe_edge(xz + vec2f(0., .37 * SPACING.y), vec2f(.00001, 0.));
    }
    if (iz > 0u && iz + 1u < NZ && ix + 1u < NX) {
        jump = max(jump, probe_edge(xz + vec2f(.37 * SPACING.x, 0.), vec2f(0., .00001)));
    }
    probe[id.x] = vec4f(f32(duck.kind), duck.distance, surface.distance, jump);
}

@compute @workgroup_size(1) fn optical_probe() {
    let up = vec3f(0., 1., 0.);
    let air = optical_interface(-up, up, false);
    let water = optical_interface(up, up, true);
    let oblique = optical_interface(vec3f(.5, -sqrt(.75), 0.), up, false);
    let steep = optical_interface(vec3f(.6, .8, 0.), up, true);
    let shallow = optical_interface(vec3f(sqrt(.75), .5, 0.), up, true);
    probe[0] = vec4f(air.fresnel, water.fresnel, oblique.transmitted.x, oblique.fresnel);
    probe[1] = vec4f(shallow.fresnel, length(shallow.transmitted), shallow.reflected.y, steep.transmitted.x);
    probe[2] = vec4f(beer(.75), 0.);
    probe[3] = vec4f(beer(2.), 0.);
    probe[4] = vec4f(water_radiance(vec3f(1., .65, .25), .75, vec3f(0., 0., 1.)), 0.);
    probe[5] = trace_probe(ray_at(vec3f(1.30, .85, .90), -up));
    probe[6] = trace_probe(ray_at(vec3f(0., -.30, 0.), up));
    probe[7] = trace_probe(ray_at(vec3f(1.20, -.28, -.65), up));
    probe[8] = trace_probe(ray_at(vec3f(1.18, -.24, .70), vec3f(.8, .6, 0.)));
    let submerged_ray = ray_at(vec3f(0., -.30, 0.), up);
    let submerged_hit = world_hit(submerged_ray);
    probe[10] = vec4f(trace_radiance(submerged_ray, true), submerged_hit.distance);
    probe[11] = vec4f(hit_radiance(submerged_ray, submerged_hit, true), 0.);
    let dry_ray = ray_at(vec3f(1.30, .85, .90), -up);
    let surface = surface_hit(dry_ray, world_hit(dry_ray).distance, false);
    let resolved = surface_interface(dry_ray, surface, false);
    let point = dry_ray.origin + surface.distance * dry_ray.direction;
    let reflected = ray_at(point + resolved.reflected * EPS, resolved.reflected);
    let transmitted = ray_at(point + resolved.transmitted * EPS, resolved.transmitted);
    let bottom = world_hit(transmitted);
    probe[12] = vec4f(trace_radiance(dry_ray, false), surface.distance);
    probe[13] = vec4f(hit_radiance(reflected, world_hit(reflected), false), resolved.fresnel);
    probe[14] = vec4f(hit_radiance(transmitted, bottom, true), bottom.distance);
    probe[15] = vec4f(resolved.transmitted, resolved.eta);
    let direction = normalize(vec3f(-.82, -PINNED_RAY.y, 0.));
    probe[16] = trace_probe(ray_at(vec3f(.90000004,.48,.24), normalize(vec3f(-.82,-.70,0.))));
    probe[9] = trace_probe(ray_at(vec3f(PINNED_RAY.x, .48, PINNED_RAY.z), direction));
}
`

export async function verifyOptics(page, state) {
  // x and z are the launch point at y=.48. The middle component specifies
  // the downward component of the incident direction before normalization.
  const duckRay = {
    rest: [1.0, 0.57, 0.23999999463558197],
    stirred: [1.0, 0.57, 0.23999999463558197],
  }[state]
  assert.ok(duckRay, `unknown optical fixture ${state}`)
  const pinnedRay = `\nconst PINNED_RAY = vec3f(${duckRay.join(', ')});\n`
  const { rows, field, columns, rawCaps, resolved, heights } = await page.evaluate(async code => {
    const { device, labels, buffers, code: renderCode } = window.basinOptics
    const module = device.createShaderModule({ label: 'Basin optics test', code: renderCode + code })
    const errors = (await module.getCompilationInfo()).messages.filter(message => message.type === 'error')
    if (errors.length) throw Error(errors.map(({ lineNum, message }) => `${lineNum} ${message}`).join('\n'))
    const pipelines = await Promise.all(['optical_probe', 'optical_field_probe'].map(entryPoint =>
      device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } })))
    const rowCount = 17
    const nodeCount = 81 * 57
    const makeOutput = size => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
    const output = makeOutput(rowCount * 16)
    const fieldOutput = makeOutput(nodeCount * 16)
    const snapshots = [output, fieldOutput, buffers[window.basinOptics.columns], buffers[window.basinOptics.caps],
      buffers[window.basinOptics.resolved], buffers[labels[3]]]
    const offsets = [0]
    snapshots.forEach(buffer => offsets.push(offsets.at(-1) + buffer.size))
    const staging = device.createBuffer({ size: offsets.at(-1), usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
    try {
      const encoder = device.createCommandEncoder()
      const outputs = [output, fieldOutput]
      outputs.forEach((result, i) => {
        const pipeline = pipelines[i]
        const group = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [...labels.map(label => buffers[label]), result].map((buffer, binding) => ({ binding: buffer===result ? 5 : binding, resource: { buffer } })),
        })
        const pass = encoder.beginComputePass()
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, group)
        pass.dispatchWorkgroups(i === 0 ? 1 : Math.ceil(nodeCount / 64))
        pass.end()
      })
      snapshots.forEach((buffer, i) => encoder.copyBufferToBuffer(buffer, 0, staging, offsets[i], buffer.size))
      device.queue.submit([encoder.finish()])
      await staging.mapAsync(GPUMapMode.READ)
      const mapped = staging.getMappedRange()
      const read = index => Array.from(new Float32Array(mapped, offsets[index], snapshots[index].size / 4))
      const data = read(0)
      return {
        rows: Array.from({ length: rowCount }, (_, row) => data.slice(row * 4, row * 4 + 4)),
        field: read(1),
        columns: read(2),
        rawCaps: read(3),
        resolved: read(4),
        heights: read(5),
      }
    } finally {
      staging.destroy()
      output.destroy()
      fieldOutput.destroy()
    }
  }, diagnostics + pinnedRay)

  const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 2e-5, `${label}: ${actual} vs ${expected}`)
  const ior = 1.333
  const normalReflectance = ((ior - 1) / (ior + 1)) ** 2
  const eta = 1 / ior
  const cosI = Math.sqrt(0.75)
  const cosT = Math.sqrt(1 - (eta * 0.5) ** 2)
  const obliqueReflectance = (((eta * cosI - cosT) / (eta * cosI + cosT)) ** 2
    + ((cosI - eta * cosT) / (cosI + eta * cosT)) ** 2) / 2
  near(rows[0][0], normalReflectance, 'normal air-to-water Fresnel')
  near(rows[0][1], normalReflectance, 'normal water-to-air Fresnel')
  near(rows[0][2], eta * 0.5, 'air-to-water Snell')
  near(rows[0][3], obliqueReflectance, 'oblique Fresnel')
  assert.deepEqual(rows[1].slice(0, 3), [1, 0, -0.5], 'total internal reflection')
  near(rows[1][3], ior * 0.6, 'water-to-air Snell')
  const extinction = [1.25, 0.48, 0.27]
  const source = [1, 0.65, 0.25]
  const scatterLow = [0.024, 0.111, 0.136]
  const scatterHigh = [0.054, 0.196, 0.213]
  const forward = [0.036, 0.064, 0.072]
  const integrateWater = (radiance, distance, ray) => {
    const zenith = 0.5 + 0.5 * ray[1]
    const phase = Math.max(-0.39036 * ray[0] + 0.86747 * ray[1] + 0.30361 * ray[2], 0) ** 12
    return extinction.map((sigma, i) => {
      const transmission = Math.exp(-sigma * distance)
      const source = scatterLow[i] * (1 - zenith) + scatterHigh[i] * zenith + forward[i] * phase
      return radiance[i] * transmission + source * (1 - transmission)
    })
  }
  for (let i = 0; i < 3; i++) {
    near(rows[2][i], Math.exp(-extinction[i] * 0.75), `short Beer channel ${i}`)
    near(rows[3][i], Math.exp(-extinction[i] * 2), `long Beer channel ${i}`)
    const scatter = (scatterLow[i] + scatterHigh[i]) * 0.5 + forward[i] * (0.30361 ** 12)
    near(rows[4][i], source[i] * rows[2][i] + scatter * (1 - rows[2][i]), `water radiance channel ${i}`)
  }
  assert.deepEqual([rows[5][0], ...rows[5].slice(2)], [2, 0, 2], 'air ray reflects sky and refracts into tiled floor')
  assert.ok(rows[5][1] > 0.5 && rows[5][1] < 1.2, `air ray surface distance ${rows[5][1]}`)
  assert.deepEqual(rows[6], [1, 64, 0, 0], 'duck occludes the interface from underwater')
  assert.deepEqual([rows[7][0], ...rows[7].slice(2)], [0, 2, 0], 'water ray reflects floor and refracts into sky')
  assert.ok(rows[7][1] > 0.1 && rows[7][1] < 0.6, `water ray surface distance ${rows[7][1]}`)
  assert.deepEqual(rows[8].slice(2), [2, -1], 'physical underwater ray internally reflects into basin')
  assert.equal(rows[9][3], 1, `fixed ${state} ray must refract into the real duck mesh: ${rows[9]}`)
  // With the new liquid surface the old stirred sightline reflects the duck
  // and transmits the tiled floor. The common ray above transmits the duck.
  if (state === 'stirred') assert.deepEqual(rows[16].slice(2), [1, 2])
  const underwater = integrateWater(rows[11], rows[10][3], [0, 1, 0])
  const throughSurface = integrateWater(rows[14], rows[14][3], rows[15])
  const [fresnel, rayEta] = [rows[13][3], rows[15][3]]
  for (let i = 0; i < 3; i++) {
    near(rows[10][i], underwater[i], `complete submerged duck ray channel ${i}`)
    near(rows[12][i], fresnel * rows[13][i] + (1 - fresnel) * rayEta ** 2 * throughSurface[i], `complete air-to-water ray channel ${i}`)
  }

  const width = 81
  const depth = 57
  const packed = new Uint32Array(Float32Array.from(columns).buffer)
  const bearings = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
  let covered = 0
  let predicted = 0
  let maxAngleDegrees = 0
  for (let index = 0; index < width * depth; index++) {
    const [duck, solidDistance, prematureSurface, angle] = field.slice(4 * index, 4 * index + 4)
    assert.ok(Number.isFinite(angle), `undefined angle on grid edge ${index}`)
    maxAngleDegrees = Math.max(maxAngleDegrees, angle)
    const offset = packed[index * 2]
    const count = packed[index * 2 + 1]
    const lower = resolved[index * 2 + 1]
    if (count === 0) {
      assert.equal(lower, 0, `water extended in unoccluded column ${index}`)
      continue
    }
    const row = Math.floor(index / width)
    const col = index % width
    const samples = []
    for (const [dx, dz] of bearings) {
      let clear = 0
      for (let step = 1; step <= 18; step++) {
        const x = col + dx * step
        const z = row + dz * step
        if (x < 0 || x >= width || z < 0 || z >= depth) break
        const tap = z * width + x
        if (packed[2 * tap + 1] > 0) continue
        clear++
        if (clear > 1 && rawCaps[tap] !== 0) samples.push([rawCaps[tap] - 1, 1 / Math.hypot(dx * step, dz * step)])
        if (clear === 3) break
      }
    }
    const weight = samples.reduce((sum, [, w]) => sum + w, 0)
    const level = samples.reduce((sum, [height, w]) => sum + height * w, 0) / weight
    const intervals = Array.from({ length: count }, (_, i) => columns.slice(2 * (offset + i), 2 * (offset + i + 1)))
    const expected = intervals.some(([low, high]) => level > low + 1e-5 && level < high - 1e-5)
    if (expected) {
      predicted++
      assert.ok(lower > 0, `supported hull column ${index} lost the exterior surface`)
    }
    if (lower > 0) {
      covered++
      assert.equal(duck, 1, `solid column ${index} lacks an actual triangle hit`)
      assert.ok(heights[index] >= lower - 1.000002, `filter dropped water below the solid at column ${index}`)
      assert.equal(prematureSurface, 64, `interface ${prematureSurface} in front of duck ${solidDistance} at column ${index}`)
    }
  }
  assert.ok(predicted >= 100 && covered >= predicted, `insufficient hull samples ${covered}/${predicted}`)
  assert.ok(maxAngleDegrees < 0.5, `cell-edge optics jump up to ${maxAngleDegrees}°`)
  return {
    rows,
    hull: { covered, predicted, maxAngleDegrees },
    duckRay,
  }
}
