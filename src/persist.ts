const KEY_2D = 'water2d.settings';
const KEY_3D = 'water2d.settings3d';

type Settings = Record<string, string | boolean>;

export function loadSettings(mode: string): Settings | null {
  try {
    const raw = localStorage.getItem(mode === '3d' ? KEY_3D : KEY_2D);
    return raw ? JSON.parse(raw) as Settings : null;
  } catch { return null; }
}

export function attachPersist(rootId: string, mode: string, onApply?: (s: Settings) => void): void {
  const root = document.getElementById(rootId);
  if (!root) return;
  const controls = (): (HTMLInputElement | HTMLSelectElement)[] =>
    [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input:not([type=button]), select')].filter(el => el.id);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const s: Settings = {};
      for (const el of controls()){
        s[el.id] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
      }
      try { localStorage.setItem(mode === '3d' ? KEY_3D : KEY_2D, JSON.stringify(s)); } catch {}
    }, 250);
  };
  const st = loadSettings(mode);
  if (st){
    for (const el of controls()){
      if (!(el.id in st)) continue;
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!st[el.id];
      else el.value = String(st[el.id]);
    }
    // ré-applique les bindings (upd initial) une fois les valeurs restaurées
    for (const el of controls()) el.dispatchEvent(new Event('input'));
    onApply?.(st);
  }
  for (const el of controls()){
    el.addEventListener('change', save);
    el.addEventListener('input', save);
  }
}
