/** Gizmo de sélection écran : anneau + axes, projection 3D, touches Suppr. */

export type SelKind = 'body' | 'rock' | 'light' | 'tap';

export interface Selection {
  kind: SelKind;
  index: number;
}

export type CamBasis = {
  eye: number[];
  fwd: number[];
  right: number[];
  up: number[];
};

export function isDeleteKey(e: { code: string; key: string }): boolean {
  return e.code === 'Delete' || e.key === 'Delete' || e.code === 'Backspace' || e.key === 'Backspace';
}

export function shiftSelection(
  sel: Selection | null,
  kind: SelKind,
  removed: number
): Selection | null {
  if (!sel || sel.kind !== kind) return sel;
  if (sel.index === removed) return null;
  if (sel.index > removed) return { kind, index: sel.index - 1 };
  return sel;
}

export function compactF32Stride(
  data: Float32Array,
  count: number,
  stride: number,
  index: number
): number {
  if (index < 0 || index >= count || stride <= 0) return count;
  data.copyWithin(index * stride, (index + 1) * stride);
  data.fill(0, (count - 1) * stride, count * stride);
  return count - 1;
}

/** Intersection rayon–sphère. Renvoie t le long du rayon, ou -1. */
export function raySphere(
  origin: readonly number[],
  dir: readonly number[],
  cx: number,
  cy: number,
  cz: number,
  r: number
): number {
  const ox = cx - (origin[0] ?? 0);
  const oy = cy - (origin[1] ?? 0);
  const oz = cz - (origin[2] ?? 0);
  const t = ox * dir[0] + oy * dir[1] + oz * dir[2];
  if (t < 0) return -1;
  const d2 = ox * ox + oy * oy + oz * oz - t * t;
  const rr = r * r;
  if (d2 > rr) return -1;
  return t;
}

/** Intersection rayon–AABB. Renvoie t le long du rayon, ou -1. */
export function rayAABB(
  origin: readonly number[],
  dir: readonly number[],
  bmin: readonly number[],
  bmax: readonly number[]
): number {
  let tmin = 0;
  let tmax = 1e9;
  for (let i = 0; i < 3; i++){
    const d = dir[i] ?? 0;
    const o = origin[i] ?? 0;
    const lo = bmin[i] ?? 0;
    const hi = bmax[i] ?? 0;
    if (Math.abs(d) < 1e-8){
      if (o < lo || o > hi) return -1;
      continue;
    }
    let t0 = (lo - o) / d;
    let t1 = (hi - o) / d;
    if (t0 > t1){ const tmp = t0; t0 = t1; t1 = tmp; }
    tmin = Math.max(tmin, t0);
    tmax = Math.min(tmax, t1);
    if (tmax < tmin) return -1;
  }
  if (tmin > 0) return tmin;
  return tmax > 0 ? tmax : -1;
}

export function projectWorldToCss(
  world: readonly number[],
  cam: CamBasis,
  rect: { left: number; top: number; width: number; height: number },
  fovDeg = 50
): { x: number; y: number; depth: number; visible: boolean } {
  const dx = (world[0] ?? 0) - cam.eye[0];
  const dy = (world[1] ?? 0) - cam.eye[1];
  const dz = (world[2] ?? 0) - cam.eye[2];
  const depth = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
  if (!(depth > 1)) return { x: 0, y: 0, depth, visible: false };
  const tanF = Math.tan((fovDeg * Math.PI) / 360);
  const aspect = Math.max(rect.width, 1) / Math.max(rect.height, 1);
  const nx = (dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2]) / (depth * tanF * aspect);
  const ny = (dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2]) / (depth * tanF);
  return {
    x: rect.left + (nx + 1) * 0.5 * rect.width,
    y: rect.top + (1 - ny) * 0.5 * rect.height,
    depth,
    visible: nx > -1.25 && nx < 1.25 && ny > -1.25 && ny < 1.25
  };
}

export function gizmoSizePx(
  radiusWorld: number,
  depth: number,
  height: number,
  fovDeg = 50
): number {
  const r = Number.isFinite(radiusWorld) && radiusWorld > 0 ? radiusWorld : 12;
  const d = Number.isFinite(depth) && depth > 1 ? depth : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const tanF = Math.tan((fovDeg * Math.PI) / 360);
  const rPx = (r / d) / tanF * (h * 0.5);
  return Math.min(108, Math.max(28, rPx * 2.35));
}

export function gizmoSize2D(radius: number, zoom: number): number {
  const r = Number.isFinite(radius) && radius > 0 ? radius : 16;
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.min(108, Math.max(28, r * 2 * z + 12));
}

export function placeGizmo(
  el: HTMLElement | null,
  x: number,
  y: number,
  size: number,
  opts?: { visible?: boolean; axes?: 2 | 3 }
): void {
  if (!el) return;
  if (opts?.visible === false) {
    el.hidden = true;
    return;
  }
  const px = Math.round(x);
  const py = Math.round(y);
  const ps = Math.round(size);
  el.hidden = false;
  const ds = el.dataset as DOMStringMap | undefined;
  const same = ds && ds.gx === String(px) && ds.gy === String(py) && ds.gs === String(ps);
  if (!same) {
    if (ds) { ds.gx = String(px); ds.gy = String(py); ds.gs = String(ps); }
    el.style.left = `${px}px`;
    el.style.top = `${py}px`;
    el.style.width = `${ps}px`;
    el.style.height = `${ps}px`;
  }
  el.classList.toggle('axes3', (opts?.axes ?? 2) === 3);
}

export function hideGizmo(el: HTMLElement | null): void {
  if (el) el.hidden = true;
}

export function gizmoEl(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.getElementById('gizmo');
}

export function lightPreviewEl(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.getElementById('lightpreview');
}

export function sceneItemKey(s: Selection): string {
  return s.kind + ':' + s.index;
}

export function parseSceneItemKey(v: string): Selection | null {
  const i = v.indexOf(':');
  if (i < 1) return null;
  const kind = v.slice(0, i);
  const index = Number.parseInt(v.slice(i + 1), 10);
  if (!Number.isFinite(index) || index < 0) return null;
  if (kind !== 'body' && kind !== 'rock' && kind !== 'light' && kind !== 'tap') return null;
  return { kind, index };
}

/** Met à jour la liste d’objets sans recréer le DOM si rien n’a changé. */
export function syncSceneSelect(
  el: HTMLSelectElement | null,
  items: { sel: Selection; label: string }[],
  current: Selection | null
): void {
  if (!el) return;
  const key = current ? sceneItemKey(current) : '';
  const sig = key + '#' + items.map(it => sceneItemKey(it.sel) + '|' + it.label).join(';');
  if (el.dataset.sig === sig) {
    if (el.value !== key) el.value = items.some(it => sceneItemKey(it.sel) === key) ? key : '';
    return;
  }
  el.dataset.sig = sig;
  const prev = el.value;
  el.replaceChildren();
  const blank = document.createElement('option');
  blank.value = '';
  blank.textContent = items.length ? '— Objets de la scène —' : '— aucun objet —';
  el.appendChild(blank);
  for (const it of items){
    const o = document.createElement('option');
    o.value = sceneItemKey(it.sel);
    o.textContent = it.label;
    el.appendChild(o);
  }
  const valid = items.some(it => sceneItemKey(it.sel) === key);
  el.value = valid ? key : (items.some(it => sceneItemKey(it.sel) === prev) ? prev : '');
}
