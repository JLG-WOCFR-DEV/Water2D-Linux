export type UniformType = 'f32' | 'i32' | 'u32' | 'vec2f' | 'vec3f' | 'vec4f' | 'mat4x4f';
export interface UniformParamDef {
  readonly id: string;
  readonly uniform: { readonly struct: string; readonly field: string; readonly type: UniformType };
}
export interface UniformField {
  readonly id: string;
  readonly name: string;
  readonly type: UniformType;
  readonly offset: number;
  readonly components: number;
}
export type UniformValue = number | readonly number[];
const formats: Record<UniformType, { align: number; size: number; components: number }> = {
  f32: { align: 4, size: 4, components: 1 },
  i32: { align: 4, size: 4, components: 1 },
  u32: { align: 4, size: 4, components: 1 },
  vec2f: { align: 8, size: 8, components: 2 },
  vec3f: { align: 16, size: 12, components: 3 },
  vec4f: { align: 16, size: 16, components: 4 },
  mat4x4f: { align: 16, size: 64, components: 16 },
};
const round = (value: number, align: number) => Math.ceil(value / align) * align;
const identifier = (value: string) =>
  /^[A-Za-z][A-Za-z0-9_]*$/.test(value) &&
  !['fn', 'var', 'let', 'const', 'struct', 'override', 'return', 'if', 'else', 'true', 'false'].includes(
    value,
  );

/** Portable uniform layout: no arrays, nested structs or f16 before RF-11 defines them. */
export function uniformLayout(name: string, registry: readonly UniformParamDef[]) {
  if (!identifier(name)) throw new Error(`Invalid uniform struct: ${name}`);
  const definitions = registry.filter((def) => def.uniform.struct === name);
  if (!definitions.length) throw new Error(`Empty uniform struct: ${name}`);
  const ids = new Set<string>(),
    names = new Set<string>();
  let size = 0;
  const fields: readonly UniformField[] = Object.freeze(
    definitions.map(({ id, uniform }, index) => {
      const format = formats[uniform.type];
      if (!id || ids.has(id) || !identifier(uniform.field) || names.has(uniform.field) || !format)
        throw new Error(`Invalid or duplicate uniform field: ${id}`);
      ids.add(id);
      names.add(uniform.field);
      const offset = round(size, index === 0 ? 16 : format.align);
      size = offset + format.size;
      return Object.freeze({
        id,
        name: uniform.field,
        type: uniform.type,
        offset,
        components: format.components,
      });
    }),
  );
  size = round(size, 16);
  const wgsl = `struct ${name} {\n${fields.map((field, i) => `  ${i === 0 ? '@align(16) ' : ''}${field.name}: ${field.type},`).join('\n')}\n};`;
  const encode = (values: Readonly<Record<string, UniformValue>>): Uint8Array<ArrayBuffer> => {
    if (Object.keys(values).some((id) => !ids.has(id))) throw new Error('Unknown uniform value');
    const data = new Uint8Array(size),
      view = new DataView(data.buffer);
    for (const field of fields) {
      const value = values[field.id];
      const components = typeof value === 'number' ? [value] : value;
      if (!components || components.length !== field.components)
        throw new Error(`Wrong component count: ${field.id}`);
      Array.from(components).forEach((component, i) => {
        if (!Number.isFinite(component)) throw new Error(`Non-finite uniform: ${field.id}`);
        const offset = field.offset + i * 4;
        if (field.type === 'u32' || field.type === 'i32') {
          const min = field.type === 'u32' ? 0 : -2147483648,
            max = field.type === 'u32' ? 4294967295 : 2147483647;
          if (!Number.isInteger(component) || component < min || component > max)
            throw new Error(`Unrepresentable integer: ${field.id}`);
          if (field.type === 'u32') view.setUint32(offset, component, true);
          else view.setInt32(offset, component, true);
        } else {
          if (!Number.isFinite(Math.fround(component))) throw new Error(`Unrepresentable float: ${field.id}`);
          view.setFloat32(offset, component, true);
        }
      });
    }
    return data;
  };
  return Object.freeze({ name, fields, size, wgsl, encode });
}
