// Installed before GPUI starts. Readbacks only happen when verify-web requests one.
export function installFluidProbe({ positions, surface }) {
  const columns = 'Basin duck waterline columns'
  const buffers = new Map()
  const create = GPUDevice.prototype.createBuffer
  GPUDevice.prototype.createBuffer = function (descriptor) {
    const buffer = create.call(this, descriptor)
    if ([positions, surface, columns].includes(descriptor.label)) {
      buffers.set(descriptor.label, { device: this, buffer })
    }
    return buffer
  }

  async function read(label) {
    const { device, buffer } = buffers.get(label)
    const staging = device.createBuffer({ size: buffer.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
    try {
      const encoder = device.createCommandEncoder()
      encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size)
      device.queue.submit([encoder.finish()])
      await staging.mapAsync(GPUMapMode.READ)
      return new Float32Array(staging.getMappedRange().slice(0))
    } finally {
      staging.destroy()
    }
  }

  let shellData
  async function occupiedVolume(heights) {
    shellData ??= await read(columns)
    const index = new Uint32Array(shellData.buffer)
    let volume = 0
    for (let z = 0; z < 57; z++) {
      for (let x = 0; x < 81; x++) {
        const i = z * 81 + x
        const h = heights[i]
        let depth = h + 0.48
        const first = index[2*i], end = first + index[2*i + 1]
        for (let k = first; k < end; k++) {
          depth -= Math.max(0, Math.min(h, shellData[2*k+1]) - Math.max(-0.48, shellData[2*k]))
        }
        const weight = (x === 0 || x === 80 ? 0.5 : 1) * (z === 0 || z === 56 ? 0.5 : 1)
        volume += weight * depth
      }
    }
    return volume * (4.4 / 80) * (3 / 56)
  }

  const samples = new Map()
  window.compareNativeFluid = (bytes, key) => {
    const { particles } = samples.get(key)
    const decoded = Uint8Array.from(atob(bytes), c => c.charCodeAt(0))
    const native = new Float32Array(decoded.buffer)
    if (particles.length !== native.length) throw Error('Populations incompatibles')
    let sum = 0
    let max = 0
    for (let i = 0; i < native.length; i += 4) {
      const d = Math.hypot(native[i] - particles[i], native[i + 1] - particles[i + 1], native[i + 2] - particles[i + 2])
      sum += d * d
      max = Math.max(max, d)
    }
    return { max, rms: Math.sqrt(sum / (particles.length / 4)), particles: particles.length / 4 }
  }
  window.fluidSample = async (name, reference) => {
    const particles = await read(positions)
    const heights = (await read(surface)).subarray(0, 81 * 57)
    const n = particles.length / 4
    const previous = samples.get(reference)
    const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
    let maxParticleDelta = 0
    let maxHeightDelta = 0
    let moved = 0
    for (let i = 0; i < n; i++) {
      const offset = 4 * i
      let squared = 0
      for (let axis = 0; axis < 3; axis++) {
        const value = particles[offset + axis]
        if (!Number.isFinite(value)) throw Error('Coordonnée de particule non finie')
        bounds.min[axis] = Math.min(bounds.min[axis], value)
        bounds.max[axis] = Math.max(bounds.max[axis], value)
        if (previous) squared += (value - previous.particles[offset + axis]) ** 2
      }
      if (particles[offset + 3] !== 1) throw Error('Particule inactive ou corrompue')
      maxParticleDelta = Math.max(maxParticleDelta, Math.sqrt(squared))
      if (squared > 0.0001 ** 2) moved++
    }
    for (let i = 0; i < heights.length; i++) {
      if (!Number.isFinite(heights[i])) throw Error('Hauteur non finie')
      if (previous) maxHeightDelta = Math.max(maxHeightDelta, Math.abs(heights[i] - previous.heights[i]))
    }
    samples.set(name, { particles, heights })
    return { n, bounds, volume: await occupiedVolume(heights), centroidY: particles.filter((_, i) => i % 4 === 1).reduce((a,b) => a+b,0) / n, minHeight: Math.min(...heights), maxHeight: Math.max(...heights), moved, maxParticleDelta, maxHeightDelta }
  }
}
