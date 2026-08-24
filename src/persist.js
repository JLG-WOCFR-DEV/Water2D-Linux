const KEY_2D = 'water2d.settings';
const KEY_3D = 'water2d.settings3d';

export function loadSettings(mode){
  try {
    return JSON.parse(localStorage.getItem(mode === '3d' ? KEY_3D : KEY_2D)) || null;
  } catch { return null; }
}

export function attachPersist(rootId, mode, onApply){
  const root = document.getElementById(rootId);
  if (!root) return;
  const controls = () => [...root.querySelectorAll('input:not([type=button]), select')].filter(el => el.id);
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const s = {};
      for (const el of controls()){
        s[el.id] = el.type === 'checkbox' ? el.checked : el.value;
      }
      try { localStorage.setItem(mode === '3d' ? KEY_3D : KEY_2D, JSON.stringify(s)); } catch {}
    }, 250);
  };
  const st = loadSettings(mode);
  if (st){
    for (const el of controls()){
      if (!(el.id in st)) continue;
      if (el.type === 'checkbox') el.checked = !!st[el.id];
      else el.value = st[el.id];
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
