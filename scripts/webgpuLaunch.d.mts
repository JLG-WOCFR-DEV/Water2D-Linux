export declare const LINUX_VULKAN_ARGS: readonly string[];
export declare const SOFTWARE_WEBGPU_ARGS: readonly string[];
export interface WebGpuLaunchOptions {
  headless: boolean;
  executablePath?: string;
  args: string[];
  adapter: 'hardware' | 'software';
}
export declare function webgpuLaunchOptions(options?: {
  platform?: string;
  software?: boolean;
  executablePath?: string;
}): WebGpuLaunchOptions;
export interface AdapterInfoData {
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
  isFallbackAdapter?: boolean;
}
export declare function hardwareAdapterProblem(info: AdapterInfoData | null | undefined): string | null;
