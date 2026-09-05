export interface WgslEntryPoint {
  stage: 'vertex' | 'fragment' | 'compute';
  name: string;
  line: number;
}

export interface WgslAuditIssue {
  kind: 'entry-point-call' | 'vec2-swizzle-z' | 'missing-entry';
  message: string;
  line: number;
}

export interface WgslAudit {
  file: string;
  entries: WgslEntryPoint[];
  issues: WgslAuditIssue[];
}

const STAGE_RE = /@(vertex|fragment|compute)\b[\s\S]*?\bfn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
const FN_DEF_RE = /\bfn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
const VEC2_PARAM_RE = /\bfn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g;

function lineOf(src: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (src.charCodeAt(i) === 10) line++;
  return line;
}

export function listWgslEntryPoints(src: string): WgslEntryPoint[] {
  const entries: WgslEntryPoint[] = [];
  STAGE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = STAGE_RE.exec(src))) {
    entries.push({
      stage: m[1] as WgslEntryPoint['stage'],
      name: m[2],
      line: lineOf(src, m.index),
    });
  }
  return entries;
}

function definedFunctions(src: string): Set<string> {
  const names = new Set<string>();
  FN_DEF_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FN_DEF_RE.exec(src))) names.add(m[1]);
  return names;
}

/** Appeler un @vertex/@fragment/@compute comme une fonction casse Tint. */
export function findEntryPointCalls(src: string, entries: WgslEntryPoint[]): WgslAuditIssue[] {
  const defined = definedFunctions(src);
  const issues: WgslAuditIssue[] = [];
  for (const entry of entries) {
    if (!defined.has(entry.name)) continue;
    const call = new RegExp(`\\b${entry.name}\\s*\\(`, 'g');
    let m: RegExpExecArray | null;
    while ((m = call.exec(src))) {
      const before = src.slice(Math.max(0, m.index - 32), m.index);
      if (/\bfn\s+$/.test(before)) continue;
      if (/@(?:vertex|fragment|compute)\b[^@]*$/.test(before)) continue;
      issues.push({
        kind: 'entry-point-call',
        message: `entry point '${entry.name}' cannot be the target of a function call`,
        line: lineOf(src, m.index),
      });
    }
  }
  return issues;
}

/** `xz.z` sur un `vec2f` : le bug V32 (swizzle invalide). */
export function findVec2ZSwizzles(src: string): WgslAuditIssue[] {
  const issues: WgslAuditIssue[] = [];
  VEC2_PARAM_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = VEC2_PARAM_RE.exec(src))) {
    const params = m[2];
    const vec2 = [...params.matchAll(/(\w+)\s*:\s*vec2f/g)].map(p => p[1]);
    if (vec2.length === 0) continue;
    const start = m.index;
    const brace = src.indexOf('{', start);
    if (brace < 0) continue;
    let depth = 0;
    let end = brace;
    for (let i = brace; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    const body = src.slice(brace, end + 1);
    for (const name of vec2) {
      const swizzle = new RegExp(`\\b${name}\\.z\\b`);
      const hit = swizzle.exec(body);
      if (hit) {
        issues.push({
          kind: 'vec2-swizzle-z',
          message: `vec2f '${name}' used with .z in fn ${m[1]}`,
          line: lineOf(src, brace + hit.index),
        });
      }
    }
  }
  return issues;
}

export function auditWgsl(file: string, src: string): WgslAudit {
  const entries = listWgslEntryPoints(src);
  const issues: WgslAuditIssue[] = [
    ...findEntryPointCalls(src, entries),
    ...findVec2ZSwizzles(src),
  ];
  if (entries.length === 0) {
    issues.push({ kind: 'missing-entry', message: 'no @vertex/@fragment/@compute entry point', line: 1 });
  }
  return { file, entries, issues };
}

export function envStructFields(src: string): string[] {
  const block = src.match(/struct\s+Env\s*\{([^}]*)\}/);
  if (!block) return [];
  return [...block[1].matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map(m => m[1]);
}
