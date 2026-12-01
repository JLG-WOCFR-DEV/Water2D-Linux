export interface ShaderConstants {
  DIM: 2 | 3;
  WORKGROUP: number;
  HAS_SUBGROUPS: boolean;
}
export interface SourceLine {
  file: string;
  line: number;
}
export interface PreparedShader {
  code: string;
  lines: readonly SourceLine[];
  dependencies: readonly string[];
}

function canonical(file: string): string {
  if (!file || file.startsWith('/') || /[\\:\0]/.test(file)) throw new Error(`Invalid shader path: ${file}`);
  const parts: string[] = [];
  for (const part of file.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) throw new Error(`Include escapes shader root: ${file}`);
      parts.pop();
    } else parts.push(part);
  }
  if (!parts.length) throw new Error(`Invalid shader path: ${file}`);
  return parts.join('/');
}

/** Includes are standalone directives outside WGSL's nested block comments. */
export function prepareShader(
  entry: string,
  sources: Readonly<Record<string, string>>,
  constants: ShaderConstants,
): PreparedShader {
  if (
    ![2, 3].includes(constants.DIM) ||
    !Number.isInteger(constants.WORKGROUP) ||
    constants.WORKGROUP < 1 ||
    constants.WORKGROUP > 256 ||
    constants.WORKGROUP & (constants.WORKGROUP - 1) ||
    typeof constants.HAS_SUBGROUPS !== 'boolean'
  )
    throw new Error('Invalid shader constants');
  const lines: SourceLine[] = [],
    output: string[] = [],
    dependencies = new Set<string>();
  const emit = (code: string, file: string, line: number) => {
    output.push(code);
    lines.push({ file, line });
    if (output.length > 32768) throw new Error('Shader expansion exceeds 32768 lines');
  };
  emit(`const DIM: u32 = ${constants.DIM}u;`, '<constants>', 1);
  emit(`const WORKGROUP: u32 = ${constants.WORKGROUP}u;`, '<constants>', 2);
  emit(`const HAS_SUBGROUPS: bool = ${constants.HAS_SUBGROUPS};`, '<constants>', 3);
  const visit = (file: string, stack: string[]) => {
    file = canonical(file);
    if (stack.includes(file)) throw new Error(`Shader include cycle: ${[...stack, file].join(' -> ')}`);
    if (stack.length >= 32) throw new Error('Shader include depth exceeds 32');
    if (!Object.hasOwn(sources, file)) throw new Error(`Missing shader: ${file}`);
    dependencies.add(file);
    let depth = 0;
    for (const [index, code] of sources[file].split(/\r?\n/).entries()) {
      const directive = depth === 0 && code.trimStart().startsWith('#');
      if (directive) {
        const match = /^\s*#include\s+"([^"\n]+)"\s*(?:\/\/.*)?$/.exec(code);
        if (!match) throw new Error(`Invalid directive in ${file}:${index + 1}`);
        const parent = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
        visit(parent + match[1], [...stack, file]);
        continue;
      }
      for (let i = 0; i < code.length - 1; i++) {
        const pair = code.slice(i, i + 2);
        if (depth === 0 && pair === '//') break;
        if (pair === '/*') {
          depth++;
          i++;
        } else if (depth > 0 && pair === '*/') {
          depth--;
          i++;
        }
      }
      emit(code, file, index + 1);
    }
    if (depth !== 0) throw new Error(`Unclosed block comment in ${file}`);
  };
  visit(entry, []);
  return { code: output.join('\n'), lines, dependencies: [...dependencies] };
}

/** WebGPU diagnostics have one-based lines; zero means no source location. */
export function shaderLocation(shader: PreparedShader, line: number): SourceLine | null {
  return Number.isInteger(line) && line > 0 ? (shader.lines[line - 1] ?? null) : null;
}
