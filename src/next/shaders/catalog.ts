import { uniformParams } from '../params';
import { uniformLayout } from '../params/uniformLayout';
import { prepareShader, type ShaderConstants } from './preprocess';

const raw = import.meta.glob<string>('/src/next/**/*.wgsl', {
  query: '?raw',
  import: 'default',
  eager: true,
});
export const shaderSources: Record<string, string> = Object.fromEntries(
  Object.entries(raw).map(([file, code]) => [
    file.startsWith('/src/next/shaders/')
      ? file.slice('/src/next/shaders/'.length)
      : file.slice('/src/next/'.length),
    code,
  ]),
);
for (const name of new Set(uniformParams.map((def) => def.uniform.struct))) {
  shaderSources[`generated/${name}.wgsl`] = uniformLayout(name, uniformParams).wgsl;
}
export const shaderEntries = [
  'scan/block.wgsl',
  'scan/add.wgsl',
  'probe/layout.wgsl',
  'runtime/calibration.wgsl',
  'water/waveBodyCoupling.wgsl',
  'water/radialGravity.wgsl',
  'mpm/p2g.wgsl',
  'mpm/p2g3d.wgsl',
  'mpm/radialGridForce3d.wgsl',
  'mpm/exteriorBox3d.wgsl',
  'mpm/bodyNodeGpu.wgsl',
  'mpm/nodalPressureApply2d.wgsl',
  'mpm/nodalPressurePrepare2d.wgsl',
  'mpm/nodalPressureOperator2d.wgsl',
  'mpm/nodalPressureCg2d.wgsl',
  'mpm/nodalPressureBinned2d.wgsl',
  'mpm/multilevelSpmvProbe.wgsl',
  'mpm/multilevelSmoothProbe.wgsl',
  'mpm/multilevelRestrictProbe.wgsl',
  'mpm/multilevelProlongProbe.wgsl',
  'mpm/multilevelCoarseProbe.wgsl',
] as const;
export const shaderEntryPoints: Record<(typeof shaderEntries)[number], string> = {
  'scan/block.wgsl': 'main',
  'scan/add.wgsl': 'main',
  'probe/layout.wgsl': 'main',
  'runtime/calibration.wgsl': 'main',
  'water/waveBodyCoupling.wgsl': 'couple',
  'water/radialGravity.wgsl': 'apply',
  'mpm/p2g.wgsl': 'p2g',
  'mpm/p2g3d.wgsl': 'p2g',
  'mpm/radialGridForce3d.wgsl': 'apply',
  'mpm/exteriorBox3d.wgsl': 'projectNodes',
  'mpm/bodyNodeGpu.wgsl': 'contact',
  'mpm/nodalPressureApply2d.wgsl': 'applyPressure',
  'mpm/nodalPressurePrepare2d.wgsl': 'prepare',
  'mpm/nodalPressureOperator2d.wgsl': 'applyOperator',
  'mpm/nodalPressureCg2d.wgsl': 'initialize',
  'mpm/nodalPressureBinned2d.wgsl': 'prepareBinned',
  'mpm/multilevelSpmvProbe.wgsl': 'multiply',
  'mpm/multilevelSmoothProbe.wgsl': 'relax',
  'mpm/multilevelRestrictProbe.wgsl': 'restrictResidual',
  'mpm/multilevelProlongProbe.wgsl': 'prolong',
  'mpm/multilevelCoarseProbe.wgsl': 'coarseSolve',
};
export const shaderVariants: readonly ShaderConstants[] = [
  { DIM: 2, WORKGROUP: 256, HAS_SUBGROUPS: false },
  { DIM: 3, WORKGROUP: 256, HAS_SUBGROUPS: false },
  { DIM: 2, WORKGROUP: 64, HAS_SUBGROUPS: false },
];
export const loadShader = (entry: string, constants: ShaderConstants) =>
  prepareShader(entry, shaderSources, constants);
