import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

function srgbToLin(channel: number): number {
  const x = channel / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
}

export function contrastRatio(fg: string, bg: string): number {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

function token(html: string, name: string): string {
  const match = html.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match?.[1]) throw new Error(`token ${name}`);
  return match[1];
}

describe('contraste des tokens UI A17-2b', () => {
  const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
  const panel = token(css, 'ui-panel');
  const surface = token(css, 'ui-surface');
  const text = token(css, 'ui-text');
  const muted = token(css, 'ui-muted');
  const accent = token(css, 'ui-accent');
  const error = token(css, 'ui-error');

  it('texte, muet, accent et erreur passent 4,5:1 sur panneau et surface', () => {
    expect(contrastRatio(text, panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(accent, panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(error, panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(accent, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(error, surface)).toBeGreaterThanOrEqual(4.5);
  });
});
