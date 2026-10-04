import { createParamRegistry } from './registry';
import { legacyParamDefs } from './migrations/legacy-controls';
import { uniformParamDefs } from './uniforms';
import type { UniformParamDef } from './uniformLayout';

export const params = createParamRegistry([...legacyParamDefs, ...uniformParamDefs]);
/** GPU structs and host writers consume the same full registry as UI/URL/persistence. */
export const uniformParams = params.defs.filter((def): def is typeof def & UniformParamDef => !!def.uniform);
