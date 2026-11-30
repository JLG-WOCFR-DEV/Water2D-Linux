/** Assembleur des shaders 3D. Les sources vivent dans `src/shaders/3d/`. */
export {
  S3,
  HRAD3,
  SIMPARAMS3_SIZE,
  CAP3_MAX,
  MAX_BODIES_3,
  CORNERS_PER_PARTICLE,
} from './shaders/3d/head';
export {
  kGridCount, kGridCountSubgroup, kGridScan, kGridScanSubgroup, kGridScanAdd, kGridScanFinalize, kGridScatter,
  kGridOrder, kGridReorderA, kGridReorderB,
  kPredict, kLambda, kDensityAudit, kDeltaCalc, kDeltaApply,
  kIpbfConstraint, kIpbfNewton, kIpbfApply,
  kIpbfNewtonDamped, kIpbfApplyDamped, kIpbfFinalizeDamped,
  kFinalize, kVelSave, kCurl, kVCCCalc, kVCCApply,
  kAliveFlags, kAliveFinalize, kAliveScan,
  kCompactA, kCompactVelA, kCompactB, kCompactVelB,
  kRenderPack, kFillIndirect, kRenderSelect, kFillRenderIndirect,
  kBodyAccum, kBodyInt, kBodyPush, kBodyPack,
  kWwEmit3, kWwStep3, kWwBody3, kWwRock3, kAniso,
  kSolidPredict, kSolidCollide, kShapeMatch, kSolidPush,
  kRockAccum, kRockInt, kWwCluster,
} from './shaders/3d/kernels';
export {
  wwBillboardProgram,
  sphereProgram,
  ellipsoidProgram,
  thickProgram,
  blurDProgram,
  narrowRangeProgram,
  curvatureFlowProgram,
  gaussProgram,
  bloomBright3Program,
  bloomBlur3Program,
  bloomComp3Program,
  temporalResolve3Program,
} from './shaders/3d/ssfrPass';
export { shade3Program } from './shaders/3d/shade';
