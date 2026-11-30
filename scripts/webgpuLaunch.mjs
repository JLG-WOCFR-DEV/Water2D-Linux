/**
 * Chromium launch options for the WebGPU smokes.
 *
 * Linux/NVIDIA: Playwright's headless shell reaches the hardware adapter only
 * with the full Vulkan feature set. With `--enable-features=Vulkan` alone, or
 * through system Chromium in headless, it silently falls back to SwiftShader
 * and the app never becomes ready. macOS keeps the default Metal backend.
 */

export const LINUX_VULKAN_ARGS = Object.freeze([
  '--enable-unsafe-webgpu',
  '--ignore-gpu-blocklist',
  '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
  '--use-angle=vulkan',
]);

export const SOFTWARE_WEBGPU_ARGS = Object.freeze([
  '--enable-unsafe-webgpu',
  '--use-angle=swiftshader',
  '--use-webgpu-adapter=swiftshader',
  '--enable-features=SkiaGraphite',
  '--no-sandbox',
]);

/**
 * @param {{ platform?: string, software?: boolean, executablePath?: string }} [options]
 * @returns {{ headless: boolean, executablePath?: string, args: string[], adapter: 'hardware' | 'software' }}
 */
export function webgpuLaunchOptions({ platform = process.platform, software = false, executablePath } = {}) {
  const path = executablePath ? { executablePath } : {};
  if (software) return { headless: true, ...path, args: [...SOFTWARE_WEBGPU_ARGS], adapter: 'software' };
  if (platform === 'linux') return { headless: true, ...path, args: [...LINUX_VULKAN_ARGS], adapter: 'hardware' };
  return {
    headless: false, ...path,
    args: ['--enable-unsafe-webgpu', '--no-sandbox', '--ignore-gpu-blocklist'],
    adapter: 'hardware',
  };
}

const SOFTWARE_ADAPTER = /swiftshader|llvmpipe|lavapipe|software|basic render/i;

/**
 * Why `info` (GPUAdapterInfo as plain data) is not a hardware adapter, or null.
 * @param {{ vendor?: string, architecture?: string, device?: string, description?: string, isFallbackAdapter?: boolean } | null | undefined} info
 */
export function hardwareAdapterProblem(info) {
  if (!info) return 'adaptateur WebGPU absent';
  const name = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ');
  if (info.isFallbackAdapter) return `adaptateur de repli logiciel (${name || 'inconnu'})`;
  if (SOFTWARE_ADAPTER.test(name)) return `adaptateur logiciel (${name})`;
  return null;
}
