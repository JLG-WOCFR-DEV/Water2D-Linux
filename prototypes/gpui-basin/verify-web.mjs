import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { installFluidProbe } from './verify-fluid.mjs'
import { installOpticsProbe, verifyOptics } from './verify-optics.mjs'
import path from 'node:path'
import { readFile } from 'node:fs/promises'

const browser = await chromium.launch({
  headless: false,
  executablePath: process.env.CHROMIUM || undefined,
  args: JSON.parse(process.env.CHROMIUM_ARGS || '[]'),
})

try {
  const page = await browser.newPage({ viewport: { width: 900, height: 580 }, deviceScaleFactor: 1 })
  const errors = []
  const commands = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
    if (message.text().startsWith('commande ')) commands.push(message.text())
  })

  // Count the scene uniforms actually written to WebGPU. No GPU readback.
  await page.addInitScript(installFluidProbe, { positions: 'PBF positions', surface: 'Basin particle surface heights' })
  await page.addInitScript(installOpticsProbe)
  await page.addInitScript(() => {
    const frames = window.basinProbe = { count: 0, time: 0, intervals: [], last: 0 }
    const write = GPUQueue.prototype.writeBuffer
    GPUQueue.prototype.writeBuffer = function (buffer, offset, data, ...args) {
      if (buffer.label === 'Basin camera and scene') {
        const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
        const start = (args[0] || 0) * (data.BYTES_PER_ELEMENT || 1)
        const uniform = new DataView(bytes.buffer, bytes.byteOffset + start)
        frames.time = uniform.getFloat32(208, true)
        frames.steps = uniform.getUint32(204, true)
        const now = performance.now()
        if (frames.count >= 60 && frames.intervals.length < 600) frames.intervals.push(now - frames.last)
        frames.last = now
        frames.count++
      }
      return write.call(this, buffer, offset, data, ...args)
    }
  })
  // The error listener is attached before the first app device is created.
  await page.addInitScript(() => {
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this, args)
      device.addEventListener('uncapturederror', e => console.error(e.error.message))
      return device
    }
  })
  await page.goto(process.env.BASIN_URL || 'http://127.0.0.1:4498/')
  const adapter = await page.evaluate(async () => {
    const gpu = await navigator.gpu?.requestAdapter()
    if (!gpu) throw Error('Aucun adaptateur WebGPU')
    const { vendor, architecture, isFallbackAdapter } = gpu.info
    return { vendor, architecture, isFallbackAdapter }
  })
  assert.equal(adapter.isFallbackAdapter, false)
  await page.waitForFunction(() => window.basinProbe.count >= 3)
  if (process.env.BASIN_TIMINGS) {
    await page.waitForFunction(() => window.basinProbe.intervals.length === 600, null, { timeout: 90000 })
    const intervals = await page.evaluate(() => window.basinProbe.intervals.slice().sort((a, b) => a - b))
    console.log('600 intervalles de soumission en ms', { p50: intervals[299], p95: intervals[569] })
  }

  async function painted() {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))))
  }

  async function photo(name) {
    if (process.env.BASIN_EVIDENCE) {
      await page.evaluate(() => window.basinOptics.device.queue.onSubmittedWorkDone())
      await painted()
      await page.screenshot({ path: path.join(process.env.BASIN_EVIDENCE, name + '.png') })
    }
  }

  async function click(x, y, command) {
    const event = page.waitForEvent('console', { predicate: m => m.text().startsWith('commande ' + command + ' ') })
    await page.mouse.click(x, y)
    await event
    await painted()
  }

  assert.equal(await page.evaluate(async () => (await import('./pkg/water_basin.js')).replay()), 'false/true/3/23/true/1')
  await click(340, 290, 'Pick(true)')
  if (process.env.BASIN_CAPTURE) await page.screenshot({ path: process.env.BASIN_CAPTURE })
  await click(20, 20, 'Pick(false)')
  await page.setViewportSize({ width: 780, height: 510 })
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#water-viewport')
    return canvas.width === 560 && canvas.height === 510
  })
  await click(280, 255, 'Pick(true)')
  await click(630, 256, 'Waves(1)')
  await click(610, 356, 'Orbit(-1)')
  // Exercise resize, then restore the native QA viewport for pixel comparison.
  await page.setViewportSize({ width: 900, height: 580 })
  await page.waitForFunction(() => document.querySelector('#water-viewport').width === 680)
  const sample = (name, ref) => page.evaluate(([key, prior]) => window.fluidSample(key, prior), [name, ref])
  const pause = () => click(720, 397, 'TogglePause')
  const step = () => click(830, 397, 'SingleStep')
  const reset = () => click(820, 485, 'ResetWater')
  const dive = () => click(780, 441, 'Dive')
  await pause()
  await reset()
  await page.waitForFunction(() => window.basinProbe.steps === 0)
  const initial = await sample('seed')
  const restOptics = await verifyOptics(page, 'rest')
  assert.equal(initial.n, 6600)
  assert.ok(initial.bounds.min[1] >= -0.48 && initial.bounds.max[1] < 0.01)
  await page.waitForTimeout(300)
  assert.equal((await sample('paused', 'seed')).maxParticleDelta, 0)
  // Compare the same four ticks from the same seed with and without an impulse.
  for (let i = 0; i < 4; i++) await step()
  await page.waitForFunction(() => window.basinProbe.steps === 8)
  const calm = await sample('calm', 'seed')
  assert.ok(calm.moved > 0)
  async function compareSnapshot(file, key) {
    const encoded = (await readFile(file)).toString('base64')
    const parity = await page.evaluate(([data, name]) => window.compareNativeFluid(data, name), [encoded, key])
    console.log('Positions natives / navigateur à huit sous-pas', key, parity)
    assert.ok(parity.max < 0.001 && parity.rms < 0.0002, JSON.stringify(parity))
    return parity
  }
  const reference = process.env.BASIN_PHYSICS_REFERENCE
  const parity = {}
  if (reference) parity.calm = await compareSnapshot(reference, 'calm')
  await photo('calm-web')
  await reset()
  const resetState = await sample('reset', 'seed')
  assert.equal(resetState.maxParticleDelta, 0)
  assert.equal(resetState.maxHeightDelta, 0)
  await click(725, 485, 'Splash')
  assert.equal((await sample('queued', 'seed')).maxParticleDelta, 0)
  for (let i = 0; i < 4; i++) await step()
  await page.waitForFunction(() => window.basinProbe.steps === 8)
  const stirred = await sample('stirred', 'calm')
  assert.ok(stirred.maxParticleDelta > 0.003 && stirred.maxHeightDelta > 0.001, JSON.stringify(stirred))
  assert.ok(stirred.bounds.min[1] >= -0.4801 && stirred.bounds.min[0] >= -2.201 && stirred.bounds.max[0] <= 2.201)
  assert.ok(stirred.bounds.min[2] >= -1.501 && stirred.bounds.max[2] <= 1.501)
  if (reference) {
    const parsed = path.parse(reference)
    parity.stirred = await compareSnapshot(path.join(parsed.dir, parsed.name + '.stirred.bin'), 'stirred')
  }
  await photo('surface-web')
  await dive()
  await photo('underwater-web')
  const optics = await verifyOptics(page, 'stirred')
  await dive()
  assert.equal((await sample('after-camera', 'stirred')).maxParticleDelta, 0)
  for (let i = 0; i < 2; i++) await step()
  await page.waitForFunction(() => window.basinProbe.steps === 12)
  const volumes = []
  for (const run of ['calm','stirred']) {
    await reset()
    if (run === 'stirred') await click(725, 485, 'Splash')
    for (const target of [8, 24, 60, 120, 240, 360, 480, 600]) {
      // Queue manual steps through the actual button, then wait for the GPU
      // uniform to reach the requested step before reading the paused buffers.
      const previous = await page.evaluate(() => window.basinProbe.steps)
      for (let i = previous; i < target; i += 2) {
        const event = page.waitForEvent('console', {predicate: m => m.text().startsWith('commande SingleStep ')})
        await page.mouse.click(830, 397)
        await event
      }
      await page.waitForFunction(n => window.basinProbe.steps === n, target)
      const state = await sample('volume')
      const drift = Math.abs(state.volume / initial.volume - 1)
      volumes.push({run, step:target, volume:state.volume, centroidY:state.centroidY, drift})
      assert.ok(drift < 0.005, JSON.stringify(volumes.at(-1)))
      assert.ok(Math.abs(state.centroidY-initial.centroidY) < 0.005)
    }
  }
  await pause()
  await page.waitForFunction(() => window.basinProbe.steps > 600)
  console.log(JSON.stringify({initial, calm, stirred, parity, restOptics, optics, volumes}))
  assert.deepEqual(errors, [])
  console.log(adapter, commands)
} finally {
  await browser.close()
}
