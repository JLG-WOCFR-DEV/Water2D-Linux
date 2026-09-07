/** Yu & Turk 2013 — noyaux anisotropes (packing G + constantes Flex). */

export const ANISO = {
  lambda: 0.9,
  kr: 4.2,
  kn: 1.0,
  ks: 1400,
  stretch: 2.2,
  minExtent: 0.65,
  neps: 10,
  /** Rayon SSFR isolé / reconstruction pleine (voisins ≥ isolatedHi). */
  isolatedDrop: 0.42,
  isolatedLo: 4,
  isolatedHi: 16,
} as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (!Number.isFinite(x) || edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** 1 = nappe/jet dense, `isolatedDrop` = goutte seule. */
export function isolatedDropScale3D(neighborCount: number): number {
  const n = Number.isFinite(neighborCount) ? Math.max(0, neighborCount) : 0;
  return ANISO.isolatedDrop + (1 - ANISO.isolatedDrop) * smoothstep(ANISO.isolatedLo, ANISO.isolatedHi, n);
}

/** 1 = goutte seule (conserver le depth brut), 0 = nappe filtrée. */
export function isolatedDropWeight3D(neighborCount: number): number {
  const n = Number.isFinite(neighborCount) ? Math.max(0, neighborCount) : 0;
  return 1 - smoothstep(ANISO.isolatedLo, ANISO.isolatedHi, n);
}

/** NR/CF : la nappe reste lissée, la goutte isolée reprend le depth brut. */
export function isolatedFilterDepth3D(filtered: number, raw: number, isolation: number): number {
  const w = clamp01(isolation);
  return filtered * (1 - w) + raw * w;
}

export const ISOLATED_DROP_WGSL = /* wgsl */`
fn isolatedDropScale(nNbr: f32) -> f32 {
  return mix(0.42, 1.0, smoothstep(4.0, 16.0, nNbr));
}
fn isolatedDropWeight(nNbr: f32) -> f32 {
  return 1.0 - smoothstep(4.0, 16.0, nNbr);
}
`;

/** 2× vec4 par particule : col0 + G11, puis G21, G22, det, n. */
export const ANISO_G_STRIDE = 8;

export function packG(
  G00: number, G10: number, G20: number,
  G11: number, G21: number, G22: number,
  n = 0
): Float32Array<ArrayBuffer> {
  const det = G00 * (G11 * G22 - G21 * G21)
    - G10 * (G10 * G22 - G21 * G20)
    + G20 * (G10 * G21 - G11 * G20);
  const out = new Float32Array(new ArrayBuffer(32));
  out[0] = G00; out[1] = G10; out[2] = G20; out[3] = G11;
  out[4] = G21; out[5] = G22; out[6] = det; out[7] = n;
  return out;
}

export function unpackG(buf: ArrayLike<number>, i = 0): {
  G: number[];
  det: number;
  n: number;
} {
  const o = i * ANISO_G_STRIDE;
  const G00 = buf[o], G10 = buf[o + 1], G20 = buf[o + 2], G11 = buf[o + 3];
  const G21 = buf[o + 4], G22 = buf[o + 5];
  return {
    G: [G00, G10, G20, G10, G11, G21, G20, G21, G22],
    det: buf[o + 6],
    n: buf[o + 7]
  };
}

/** Jacobi 3×3, matrices symétriques. Valeurs propres sur la diagonale de a. */
export function jacobiEigen3(m: number[]): { values: [number, number, number]; vectors: number[] } {
  const a = m.slice();
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const at = (r: number, c: number) => a[c * 3 + r];
  const setA = (r: number, c: number, x: number) => { a[c * 3 + r] = x; };
  for (let sweep = 0; sweep < 8; sweep++) {
    for (let p = 0; p < 2; p++) {
      for (let q = p + 1; q < 3; q++) {
        const apq = at(p, q);
        if (Math.abs(apq) < 1e-12) continue;
        const theta = (at(q, q) - at(p, p)) / (2 * apq);
        let t = Math.sign(theta) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        if (theta === 0) t = 1;
        const cth = 1 / Math.sqrt(t * t + 1);
        const s = t * cth;
        const app = at(p, p), aqq = at(q, q);
        setA(p, p, cth * cth * app + s * s * aqq - 2 * s * cth * apq);
        setA(q, q, s * s * app + cth * cth * aqq + 2 * s * cth * apq);
        setA(p, q, 0); setA(q, p, 0);
        for (let r = 0; r < 3; r++) {
          if (r === p || r === q) continue;
          const arp = at(r, p), arq = at(r, q);
          setA(r, p, cth * arp - s * arq);
          setA(p, r, at(r, p));
          setA(r, q, s * arp + cth * arq);
          setA(q, r, at(r, q));
        }
        for (let r = 0; r < 3; r++) {
          const vp = v[p * 3 + r], vq = v[q * 3 + r];
          v[p * 3 + r] = cth * vp - s * vq;
          v[q * 3 + r] = s * vp + cth * vq;
        }
      }
    }
  }
  return { values: [a[0], a[4], a[8]], vectors: v };
}
