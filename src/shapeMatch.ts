import { MAX_BODIES } from './renderSafety';

/** 12 sommets (icosaèdre) : assez pour un polaire stable, assez peu pour le GPU. */
export const SOLID_PER_BODY = 12;
export const MAX_SOLID = MAX_BODIES * SOLID_PER_BODY;
/** Rayon du nuage / rayon du corps. */
export const SOLID_SHELL = 0.92;
export const SHAPE_STIFF = 0.88;
/** Nuage 2D : 8 points sur le cercle, polar atan2. */
export const SOLID2_PER = 8;
export const MAX_SOLID2 = MAX_BODIES * SOLID2_PER;

export function restOffsets2(radius: number): [number, number][] {
  const s = Math.max(radius, 8) * SOLID_SHELL;
  const out: [number, number][] = [];
  for (let k = 0; k < SOLID2_PER; k++){
    const a = (k + 0.5) * Math.PI * 2 / SOLID2_PER;
    out.push([Math.cos(a) * s, Math.sin(a) * s]);
  }
  return out;
}

export function shapeMatch2(
  pos: readonly [number, number][],
  rest: readonly [number, number][]
): { com: [number, number]; theta: number } {
  const n = Math.min(pos.length, rest.length);
  const com: [number, number] = [0, 0];
  for (let i = 0; i < n; i++){ com[0] += pos[i][0]; com[1] += pos[i][1]; }
  const inv = n > 0 ? 1 / n : 0;
  com[0] *= inv; com[1] *= inv;
  let a = 0, b = 0;
  for (let i = 0; i < n; i++){
    const dx = pos[i][0] - com[0], dy = pos[i][1] - com[1];
    const qx = rest[i][0], qy = rest[i][1];
    a += qx * dy - qy * dx;
    b += qx * dx + qy * dy;
  }
  return { com, theta: Math.atan2(a, b) };
}

const PHI = (1 + Math.sqrt(5)) / 2;

/** Icosaèdre unitaire (12 sommets). */
export function icosaUnit(): [number, number, number][] {
  const raw: [number, number, number][] = [
    [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
    [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
    [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]
  ];
  return raw.map(([x, y, z]) => {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  });
}

export function restOffsets(radius: number): [number, number, number][] {
  const s = Math.max(radius, 8) * SOLID_SHELL;
  return icosaUnit().map(([x, y, z]) => [x * s, y * s, z * s]);
}

function mul3(A: number[], B: number[]): number[] {
  const C = new Array(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return C;
}

function transpose3(A: number[]): number[] {
  return [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
}

export function determinant3(A: readonly number[]): number {
  return A[0] * (A[4] * A[8] - A[5] * A[7])
    - A[1] * (A[3] * A[8] - A[5] * A[6])
    + A[2] * (A[3] * A[7] - A[4] * A[6]);
}

/** Jacobi 3×3 symétrique → vecteurs propres en colonnes. */
export function jacobiEigen3(S: number[]): { val: [number, number, number]; vec: number[] } {
  let a = S.slice();
  let v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 8; sweep++){
    for (let p = 0; p < 2; p++){
      for (let q = p + 1; q < 3; q++){
        const apq = a[q * 3 + p];
        if (Math.abs(apq) < 1e-12) continue;
        const theta = (a[q * 3 + q] - a[p * 3 + p]) / (2 * apq);
        let t = Math.sign(theta) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        if (theta === 0) t = 1;
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        const r = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        r[p * 3 + p] = c; r[q * 3 + q] = c;
        r[q * 3 + p] = s; r[p * 3 + q] = -s;
        a = mul3(mul3(transpose3(r), a), r);
        v = mul3(v, r);
      }
    }
  }
  return { val: [a[0], a[4], a[8]], vec: v };
}

/** Polar A = R S, S = sqrt(AᵀA). R colonne-major 3×3. */
export function polarRotation(A: number[]): number[] {
  const ATA = mul3(transpose3(A), A);
  const { val, vec } = jacobiEigen3(ATA);
  const inv = val.map(l => 1 / Math.sqrt(Math.max(l, 1e-12)));
  const compose = () => {
    const invSdiag = [
      inv[0], 0, 0,
      0, inv[1], 0,
      0, 0, inv[2]
    ];
    return mul3(A, mul3(mul3(vec, invSdiag), transpose3(vec)));
  };
  let R = compose();
  if (determinant3(R) < 0){
    let least = 0;
    if (val[1] < val[least]) least = 1;
    if (val[2] < val[least]) least = 2;
    inv[least] = -inv[least];
    R = compose();
  }
  return R;
}

export function shapeMatch(
  pos: readonly [number, number, number][],
  rest: readonly [number, number, number][]
): { com: [number, number, number]; R: number[] } {
  const n = Math.min(pos.length, rest.length);
  const com: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < n; i++){
    com[0] += pos[i][0]; com[1] += pos[i][1]; com[2] += pos[i][2];
  }
  const inv = n > 0 ? 1 / n : 0;
  com[0] *= inv; com[1] *= inv; com[2] *= inv;
  const A = new Array(9).fill(0);
  for (let i = 0; i < n; i++){
    const px = pos[i][0] - com[0], py = pos[i][1] - com[1], pz = pos[i][2] - com[2];
    const qx = rest[i][0], qy = rest[i][1], qz = rest[i][2];
    A[0] += px * qx; A[1] += px * qy; A[2] += px * qz;
    A[3] += py * qx; A[4] += py * qy; A[5] += py * qz;
    A[6] += pz * qx; A[7] += pz * qy; A[8] += pz * qz;
  }
  return { com, R: polarRotation(A) };
}

export function yawFromR(R: number[]): number {
  return Math.atan2(R[2], R[8]);
}

export function applyR(R: number[], v: readonly [number, number, number]): [number, number, number] {
  return [
    R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
    R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
    R[6] * v[0] + R[7] * v[1] + R[8] * v[2]
  ];
}

export function normalizeQuaternion(
  q: readonly [number, number, number, number]
): [number, number, number, number] {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(n) || n < 1e-12) return [0, 0, 0, 1];
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** Quaternion (x,y,z,w) depuis R row-major 3×3 (Shepperd). */
export function quatFromR(R: number[]): [number, number, number, number] {
  const m00 = R[0], m11 = R[4], m22 = R[8];
  const tr = m00 + m11 + m22;
  let q: [number, number, number, number];
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s, s * 0.25];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s * 0.25, (R[1] + R[3]) / s, (R[2] + R[6]) / s, (R[7] - R[5]) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(R[1] + R[3]) / s, s * 0.25, (R[5] + R[7]) / s, (R[2] - R[6]) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(R[2] + R[6]) / s, (R[5] + R[7]) / s, s * 0.25, (R[3] - R[1]) / s];
  }
  return normalizeQuaternion(q);
}

/** Intégration exponentielle d'une vitesse angulaire exprimée dans le monde. */
export function integrateQuaternionWorld(
  qIn: readonly [number, number, number, number],
  omega: readonly [number, number, number],
  dt: number,
): [number, number, number, number] {
  const q = normalizeQuaternion(qIn);
  const speed = Math.hypot(omega[0], omega[1], omega[2]);
  if (!Number.isFinite(speed) || speed < 1e-12 || !Number.isFinite(dt) || dt <= 0) return q;
  const angle = Math.min(speed * dt, 0.35);
  const scale = Math.sin(angle * 0.5) / speed;
  const d: [number, number, number, number] = [
    omega[0] * scale, omega[1] * scale, omega[2] * scale, Math.cos(angle * 0.5)
  ];
  return normalizeQuaternion([
    d[3] * q[0] + q[3] * d[0] + d[1] * q[2] - d[2] * q[1],
    d[3] * q[1] + q[3] * d[1] + d[2] * q[0] - d[0] * q[2],
    d[3] * q[2] + q[3] * d[2] + d[0] * q[1] - d[1] * q[0],
    d[3] * q[3] - d[0] * q[0] - d[1] * q[1] - d[2] * q[2],
  ]);
}

export function qRotate(q: readonly [number, number, number, number], v: readonly [number, number, number]): [number, number, number] {
  const ux = q[0], uy = q[1], uz = q[2], w = q[3];
  const cx = uy * v[2] - uz * v[1] + w * v[0];
  const cy = uz * v[0] - ux * v[2] + w * v[1];
  const cz = ux * v[1] - uy * v[0] + w * v[2];
  return [
    v[0] + 2 * (uy * cz - uz * cy),
    v[1] + 2 * (uz * cx - ux * cz),
    v[2] + 2 * (ux * cy - uy * cx)
  ];
}
