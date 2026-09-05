import { SSFR_VIEW_OPTIONS, type SsfrView } from './ssfr';

export interface DebugHud3DState {
  renderer: string;
  view: SsfrView | number;
  hybrid: boolean;
  wallAdhesion: number;
  particleLod: string;
  gpuError: string | null;
  lastPass: string | null;
  gpuTimings: ReadonlyArray<{ name: string; ms: number }> | null;
}

export function ssfrViewLabel(view: number): string {
  return SSFR_VIEW_OPTIONS.find(o => o.id === view)?.label ?? `vue ${view}`;
}

export function cycleSsfrViewValue(current: string, delta: number): string {
  const opts = SSFR_VIEW_OPTIONS;
  const i = opts.findIndex(o => o.value === current);
  const from = i < 0 ? 0 : i;
  const n = opts.length;
  const next = ((from + (delta | 0)) % n + n) % n;
  return opts[next].value;
}

export function formatGpuErrorOverlay(pass: string | null, message: string): string {
  const excerpt = message.replace(/\s+/g, ' ').slice(0, 220);
  const where = pass ? `passe ${pass}` : 'GPU';
  return `⚠ ${where} — ${excerpt}`;
}

export function formatDebugHud3D(state: DebugHud3DState): string {
  const lines = [
    `rendu ${state.renderer}${state.hybrid ? ' · masque hybride' : ''}`,
    `vue ${ssfrViewLabel(state.view)}`,
    `paroi ${state.wallAdhesion.toFixed(2)} · ${state.particleLod}`,
  ];
  if (state.gpuError) {
    lines.push(formatGpuErrorOverlay(state.lastPass, state.gpuError));
  }
  if (state.gpuTimings && state.gpuTimings.length > 0) {
    const top = [...state.gpuTimings].sort((a, b) => b.ms - a.ms).slice(0, 4);
    lines.push(top.map(t => `${t.name} ${t.ms.toFixed(2)}ms`).join(' · '));
  }
  return lines.join('\n');
}
