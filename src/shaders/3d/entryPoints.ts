import { kAniso, kFillIndirect, kFillRenderIndirect, kRenderPack, kRenderSelect, kWwEmit3, kWwStep3 } from './kernels';
import { shade3Program } from './shade';
import {
  bloomBlur3Program,
  bloomBright3Program,
  bloomComp3Program,
  blurDProgram,
  curvatureFlowProgram,
  ellipsoidProgram,
  gaussProgram,
  sphereProgram,
  temporalResolve3Program,
  thickProgram,
  wwBillboardProgram,
} from './ssfrPass';
import { auditWgsl, type WgslAudit } from '../../wgslAudit';

/** Catalogue des modules de rendu 3D. Q1 : un nom de fichier par pipeline. */
export const SHADER_3D_CATALOG: { file: string; source: string }[] = [
  { file: 'src/shaders/3d/shade.wgsl', source: shade3Program },
  { file: 'src/shaders/3d/sphere.wgsl', source: sphereProgram },
  { file: 'src/shaders/3d/ellipsoid.wgsl', source: ellipsoidProgram },
  { file: 'src/shaders/3d/thick.wgsl', source: thickProgram },
  { file: 'src/shaders/3d/blur.wgsl', source: blurDProgram(12) },
  { file: 'src/shaders/3d/gauss.wgsl', source: gaussProgram(8) },
  { file: 'src/shaders/3d/curvatureFlow.wgsl', source: curvatureFlowProgram },
  { file: 'src/shaders/3d/whitewater.wgsl', source: wwBillboardProgram },
  { file: 'src/shaders/3d/bloomBright.wgsl', source: bloomBright3Program },
  { file: 'src/shaders/3d/bloomBlur.wgsl', source: bloomBlur3Program },
  { file: 'src/shaders/3d/bloomComp.wgsl', source: bloomComp3Program },
  { file: 'src/shaders/3d/temporalResolve.wgsl', source: temporalResolve3Program },
  { file: 'src/shaders/3d/renderSelect.wgsl', source: kRenderSelect },
  { file: 'src/shaders/3d/renderPack.wgsl', source: kRenderPack },
  { file: 'src/shaders/3d/fillIndirect.wgsl', source: kFillIndirect },
  { file: 'src/shaders/3d/fillRenderIndirect.wgsl', source: kFillRenderIndirect },
  { file: 'src/shaders/3d/wwEmit.wgsl', source: kWwEmit3 },
  { file: 'src/shaders/3d/wwStep.wgsl', source: kWwStep3 },
  { file: 'src/shaders/3d/aniso.wgsl', source: kAniso },
];

export function auditShader3DCatalog(): WgslAudit[] {
  return SHADER_3D_CATALOG.map(item => auditWgsl(item.file, item.source));
}
