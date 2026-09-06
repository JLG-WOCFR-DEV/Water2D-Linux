import type { ContactMesh } from './waterContactOracle.mjs';
import type * as Geometry from '../src/glbMesh';
export function loadContactOracleAsset(): Promise<{ mesh: ContactMesh; triangles: Geometry.MeshTriangle[]; geometry: typeof Geometry }>;
