/** Ambiances optiques communes aux panneaux 2D et 3D. */
const pool = {
  o_ambiance3: 'midi', o_lightKind: 'dir', o_skyDay: 1, o_spotI: 1,
  o_caustics: 1.5, o_bloom: 0.5, o_ssfrBeer: 1, o_ssfrFoam: 0.35,
  o_ssfrSpec: 1.1, o_ssfrSigR: 0.008, o_ssfrSigG: 0.004, o_ssfrSigB: 0.002,
};

export const VISUAL_PRESETS = [
  { id: 'piscine-midi', label: 'Piscine Midi', swatch: '#59d9ff', values: pool },
  { id: 'lagon-tropical', label: 'Lagon', swatch: '#60ebbe', values: {
    ...pool, o_caustics: 2.4, o_bloom: 0.7, o_ssfrSigR: 0.021, o_ssfrSigG: 0.003, o_ssfrSigB: 0.007,
  } },
  { id: 'aquarium-nuit', label: 'Nuit + Spot', swatch: '#948fff', values: {
    ...pool, o_ambiance3: 'nuit', o_lightKind: 'spot', o_skyDay: 0.05, o_spotI: 1.8,
    o_caustics: 0.3, o_bloom: 1, o_ssfrBeer: 1.25, o_ssfrSpec: 1.4,
  } },
  { id: 'studio-verre', label: 'Studio Verre', swatch: '#b5c9e1', values: {
    ...pool, o_caustics: 0.2, o_bloom: 0.1, o_ssfrBeer: 0.65, o_ssfrFoam: 0, o_ssfrSpec: 1.65,
  } },
  { id: 'mer-agitee', label: 'Mer Agitée', swatch: '#748fad', values: {
    ...pool, o_skyDay: 0.55, o_caustics: 0.6, o_bloom: 0.3, o_ssfrBeer: 1.65, o_ssfrFoam: 2.1,
  } },
  { id: 'eau-cristalline', label: 'Cristalline', swatch: '#c4f8fb', values: {
    ...pool, o_caustics: 1.8, o_bloom: 0.1, o_ssfrBeer: 0.4, o_ssfrFoam: 0.1,
    o_ssfrSigR: 0.004, o_ssfrSigG: 0.002, o_ssfrSigB: 0.001,
  } },
] as const;

export function applyVisualPreset(preset: typeof VISUAL_PRESETS[number], root: Document): void {
  for (const [id, value] of Object.entries(preset.values)) {
    const control = root.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    if (!control) continue;
    control.value = String(value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

export function wireVisualPresets(root: Document): void {
  const bar = root.getElementById('visualPresets');
  if (!bar) return;
  const status = root.getElementById('visualPresetStatus');
  bar.replaceChildren(...VISUAL_PRESETS.map(preset => {
    const button = root.createElement('button');
    button.type = 'button';
    button.textContent = preset.label;
    button.dataset.visualPreset = preset.id;
    button.style.setProperty('--swatch', preset.swatch);
    button.addEventListener('click', () => {
      applyVisualPreset(preset, root);
      if (status) status.textContent = preset.label + ' appliqué';
    });
    return button;
  }));
}
