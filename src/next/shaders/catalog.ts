import { uniformParams } from '../params/uniforms';
import { uniformLayout } from '../params/uniformLayout';
import { prepareShader, type ShaderConstants } from './preprocess';

const raw = import.meta.glob<string>('/src/next/**/*.wgsl', { query: '?raw', import: 'default', eager: true });
export const shaderSources: Record<string, string> = Object.fromEntries(Object.entries(raw).map(([file, code]) => [file.replace('/src/next/shaders/', ''), code]));
for (const name of new Set(uniformParams.map(def => def.uniform.struct))) {
  shaderSources[`generated/${name}.wgsl`] = uniformLayout(name, uniformParams).wgsl;
}
export const shaderEntries = ['scan/block.wgsl', 'scan/add.wgsl', 'probe/layout.wgsl'] as const;
export const shaderVariants: readonly ShaderConstants[] = [
  { DIM: 2, WORKGROUP: 256, HAS_SUBGROUPS: false },
  { DIM: 3, WORKGROUP: 256, HAS_SUBGROUPS: false },
  { DIM: 2, WORKGROUP: 64, HAS_SUBGROUPS: false },
];
export const loadShader = (entry: string, constants: ShaderConstants) => prepareShader(entry, shaderSources, constants);
