import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hardwareAdapterProblem, LINUX_VULKAN_ARGS, webgpuLaunchOptions } from '../scripts/webgpuLaunch.mjs';

describe('WebGPU smoke launch options', () => {
  it('uses the headless shell with the full Vulkan feature set on Linux', () => {
    const linux = webgpuLaunchOptions({ platform: 'linux' });
    expect(linux.headless).toBe(true);
    expect(linux.adapter).toBe('hardware');
    expect(linux.args).toContain('--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan');
    expect(linux.args).toContain('--use-angle=vulkan');
    // These made the headless shell fall back to SwiftShader.
    expect(linux.args).not.toContain('--ozone-platform=x11');
    expect(linux.args).not.toContain('--enable-features=Vulkan');
    expect(linux).not.toHaveProperty('executablePath');
    expect(webgpuLaunchOptions({ platform: 'linux', executablePath: '/x/chrome' }).executablePath).toBe('/x/chrome');
  });

  it('keeps the default Metal backend on macOS and SwiftShader on request', () => {
    const mac = webgpuLaunchOptions({ platform: 'darwin' });
    expect(mac.headless).toBe(false);
    expect(mac.args.some(arg => arg.includes('angle'))).toBe(false);
    const software = webgpuLaunchOptions({ platform: 'linux', software: true });
    expect(software.adapter).toBe('software');
    expect(software.args).toContain('--use-webgpu-adapter=swiftshader');
    expect(LINUX_VULKAN_ARGS).toHaveLength(4);
  });

  it('rejects fallback and software adapters', () => {
    expect(hardwareAdapterProblem({ vendor: 'nvidia', architecture: 'pascal', isFallbackAdapter: false })).toBeNull();
    expect(hardwareAdapterProblem({ vendor: 'google', isFallbackAdapter: true })).toMatch(/repli logiciel/);
    expect(hardwareAdapterProblem({ vendor: 'google', description: 'SwiftShader Device' })).toMatch(/logiciel/);
    expect(hardwareAdapterProblem(null)).toMatch(/absent/);
  });

  it('is used by the board drop smoke, which refuses software adapters', () => {
    const board = readFileSync(new URL('../scripts/board-drop-smoke.mjs', import.meta.url), 'utf8');
    expect(board).toContain("import { hardwareAdapterProblem, webgpuLaunchOptions } from './webgpuLaunch.mjs';");
    expect(board).toContain('if (problem) throw new Error(problem);');
    expect(board).toContain('assert(d.crown?.openEnds >= 2');
    expect(board).toContain('assert(d.crown.extended');
    expect(board).toContain('assert(tap.poking <= 0.01');
  });

  it('is used by the navigation smoke and the GPU selftest', () => {
    const navigation = readFileSync(new URL('../scripts/navigation-smoke.mjs', import.meta.url), 'utf8');
    const selftest = readFileSync(new URL('../scripts/gpu-selftest.mjs', import.meta.url), 'utf8');
    expect(navigation).toContain("from './webgpuLaunch.mjs'");
    expect(navigation).toContain('headless: launch.headless');
    expect(navigation).toContain('window.__gpuAdapter?.info?.isFallbackAdapter');
    expect(navigation).not.toContain("'/usr/bin/chromium'");
    expect(selftest).toContain("from './webgpuLaunch.mjs'");
    expect(selftest).toContain("process.platform !== 'linux'");
    expect(selftest).toContain("launch.adapter === 'hardware' ? hardwareAdapterProblem(result.adapter) : null");
  });
});
