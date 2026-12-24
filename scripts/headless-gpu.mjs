import { chromium } from 'playwright';

/** Linux needs Vulkan by name to reach the real card without a window; elsewhere the browser finds its own (Metal). */
export const GPU_ARGS = [
  '--enable-unsafe-webgpu',
  '--ignore-gpu-blocklist',
  ...(process.platform === 'linux'
    ? ['--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-angle=vulkan']
    : []),
];
/** Chromium on the real GPU, never with a window. */
export const launchHeadless = (...args) => chromium.launch({ headless: true, args: [...GPU_ARGS, ...args] });
