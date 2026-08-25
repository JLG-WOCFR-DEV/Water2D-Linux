export const S = 11;
export const HRAD = 26;
const HR2 = HRAD * HRAD;
const MAXSPD = 1800;
const MAXN = 40;
const MARGIN = 4;

const K_POLY = 315 / (64 * Math.PI * Math.pow(HRAD, 9));
const K_SPKY = 45 / (Math.PI * Math.pow(HRAD, 6));
function poly6(r2: number): number { return r2 >= HR2 ? 0 : K_POLY * (HR2 - r2) * (HR2 - r2) * (HR2 - r2); }

let RHO0 = 0;
for (let dy = -HRAD; dy <= HRAD; dy += S)
for (let dx = -HRAD; dx <= HRAD; dx += S) RHO0 += poly6(dx*dx + dy*dy);

const LAMBDA_EPS = 0.005;
const SCORR_K = 50;
const SCORR_DQ2 = Math.pow(0.2 * HRAD, 2);
const SCORR_W = poly6(SCORR_DQ2);
const XSPH = 0.05;
export const TUNE = { vortEps: 4, cohK: 45, grav: 1500 };
export const MAX_OBSTACLES = 16;
export const CAP = 4000;
export const MAX_BODIES = 4;

const COH_NORM = (function(){
  const r = HRAD / 2;
  return Math.pow(HRAD - r, 3) * Math.pow(r, 3);
})();

function cohesionC(r: number, h: number): number {
  if (r > h || r < 1e-6) return 0;
  const q = r / h;
  if (q > 0.5) return Math.pow(h - r, 3) * Math.pow(r, 3) / COH_NORM;
  const v = (2 * Math.pow(h - r, 3) * Math.pow(r, 3)) / COH_NORM;
  return 2 * v * v * v - 1;
}

export interface Body2D {
  type: number; r: number; x: number; y: number;
  vx: number; vy: number; ang: number; angV: number;
  ratio: number; tx: number | null; ty: number | null;
}

export class Sim {
  gpu = false;
  lastErr: string | null = null;
  W: number; H: number; N = 0;
  mouse: { x: number; y: number; vx: number; vy: number; active: boolean };
  mR = 62;
  obst: Float32Array<ArrayBuffer>; obstN = 0;
  tankCfg: { w: number; h: number; cx: number };
  hole: { w: number; x: number };
  tap: { on: boolean; x: number; rate: number; acc: number };
  lamScale = 1e-6; curlScale = 1e-6;
  bodies: Body2D[] = [];
  maxN = 3200;
  px!: Float32Array; py!: Float32Array; vx!: Float32Array; vy!: Float32Array;
  qx!: Float32Array; qy!: Float32Array; lam!: Float32Array;
  tvx!: Float32Array; tvy!: Float32Array; curl!: Float32Array;
  nbr!: Int32Array; nbrC!: Uint8Array;
  gw = 1; gh = 1;
  cnt!: Int32Array; start!: Int32Array; cur!: Int32Array; ord!: Int32Array;
  tank!: { L: number; R: number; top: number; floor: number };
  _bp?: Float32Array<ArrayBuffer>;
  _geo?: Float32Array<ArrayBuffer>;

  constructor(W: number, H: number){
    this.W = W; this.H = H; this.N = 0;
    this.mouse = { x:-1e4, y:-1e4, vx:0, vy:0, active:false };
    this.mR = 62;
    this.obst = new Float32Array(MAX_OBSTACLES * 4);
    this.obstN = 0;
    this.tankCfg = { w: 0.94, h: 0.62, cx: 0.5 };
    this.hole = { w: 0, x: 0.5 };
    this.tap = { on: false, x: 0.3, rate: 240, acc: 0 };
    this.lamScale = 1e-6;
    this.curlScale = 1e-6;
    this.bodies = [];
    this.maxN = 3200;
    this.alloc();
    this.applyTank();
    this.spawn();
  }
  alloc(){
    const n = CAP;
    this.px = new Float32Array(n); this.py = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.qx = new Float32Array(n); this.qy = new Float32Array(n);
    this.lam = new Float32Array(n);
    this.tvx = new Float32Array(n); this.tvy = new Float32Array(n);
    this.curl = new Float32Array(n);
    this.nbr = new Int32Array(n * MAXN); this.nbrC = new Uint8Array(n);
    this.gw = 1; this.gh = 1;
    this.cnt = new Int32Array(1); this.start = new Int32Array(2);
    this.cur = new Int32Array(1); this.ord = new Int32Array(n);
  }
  applyTank(){
    const W = this.W, H = this.H, c = this.tankCfg;
    const w = Math.max(140, W * c.w), h = Math.max(100, H * c.h);
    const cx = W * c.cx;
    const floor = H * 0.93;
    this.tank = {
      L: Math.max(6, cx - w / 2),
      R: Math.min(W - 6, cx + w / 2),
      top: Math.max(30, floor - h),
      floor
    };
    this.regrid();
  }
  regrid(){
    this.gw = Math.ceil(this.W / HRAD) + 1;
    this.gh = Math.ceil(this.H / HRAD) + 1;
    const nc = this.gw * this.gh;
    if (this.cnt.length !== nc){
      this.cnt = new Int32Array(nc);
      this.start = new Int32Array(nc + 1);
      this.cur = new Int32Array(nc);
    }
  }
  resize(fx: number, fy: number){
    this.W *= fx; this.H *= fy;
    for (let i = 0; i < this.N; i++){
      this.px[i] *= fx; this.py[i] *= fy;
      this.vx[i] *= fx; this.vy[i] *= fy;
    }
    this.applyTank();
  }
  spawn(frac = 1){
    const t = this.tank, M = MARGIN + S;
    const cols = Math.max(4, Math.floor((t.R - t.L - 2 * M) / S));
    const rowsMax = Math.max(2, Math.floor((t.floor - t.top - M) / S));
    const f = Math.min(Math.max(frac, 0.02), 1);
    const target = Math.min(Math.round(this.maxN * f), CAP);
    const rows = Math.max(1, Math.min(rowsMax, Math.ceil(target / cols)));
    const n = Math.min(cols * rows, target, CAP);
    this.N = n;
    const ox = t.L + M + S / 2, oy = t.floor - MARGIN - S / 2;
    let i = 0;
    for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++, i++){
      if (i >= n) break;
      this.px[i] = ox + c * S + (Math.random() - 0.5) * 1.4;
      this.py[i] = oy - r * S - (c % 2) * (S * 0.5);
      this.vx[i] = 0; this.vy[i] = 0;
    }
    this.lamScale = 1e-6; this.curlScale = 1e-6;
  }
  cellOf(x: number, y: number){
    let cx = x / HRAD | 0, cy = y / HRAD | 0;
    if (cx < 0) cx = 0; else if (cx >= this.gw) cx = this.gw - 1;
    if (cy < 0) cy = 0; else if (cy >= this.gh) cy = this.gh - 1;
    return cx + cy * this.gw;
  }
  buildGrid(){
    this.regrid();
    this.cnt.fill(0);
    for (let i = 0; i < this.N; i++) this.cnt[this.cellOf(this.px[i], this.py[i])]++;
    let acc = 0;
    for (let c = 0; c < this.cnt.length; c++){ this.start[c] = acc; acc += this.cnt[c]; }
    this.start[this.cnt.length] = acc;
    for (let c = 0; c < this.cnt.length; c++) this.cur[c] = this.start[c];
    for (let i = 0; i < this.N; i++) this.ord[this.cur[this.cellOf(this.px[i], this.py[i])]++] = i;
  }
  findNeighbors(){
    for (let i = 0; i < this.N; i++){
      let k = 0;
      const xi = this.px[i], yi = this.py[i];
      let cx = xi / HRAD | 0, cy = yi / HRAD | 0;
      if (cx < 0) cx = 0; else if (cx >= this.gw) cx = this.gw - 1;
      if (cy < 0) cy = 0; else if (cy >= this.gh) cy = this.gh - 1;
      const base = i * MAXN;
      const y0 = cy > 0 ? cy - 1 : 0, y1 = cy < this.gh - 1 ? cy + 1 : this.gh - 1;
      const x0 = cx > 0 ? cx - 1 : 0, x1 = cx < this.gw - 1 ? cx + 1 : this.gw - 1;
      for (let yy = y0; yy <= y1; yy++)
      for (let xx = x0; xx <= x1; xx++){
        const cell = xx + yy * this.gw;
        for (let e = this.start[cell], en = this.start[cell + 1]; e < en; e++){
          const j = this.ord[e];
          if (j === i) continue;
          const dx = xi - this.px[j], dy = yi - this.py[j];
          if (dx*dx + dy*dy < HR2 && k < MAXN) this.nbr[base + k++] = j;
        }
      }
      this.nbrC[i] = k;
    }
  }
  holeCenter(){
    const t = this.tank;
    return t.L + (t.R - t.L) * this.hole.x;
  }
  dropBody(type: number, x?: number, y?: number, r?: number){
    if (this.bodies.length >= MAX_BODIES) this.bodies.shift();
    const t = this.tank;
    const b = {
      type,
      r: r || 26,
      x: x !== undefined ? x : t.L + (t.R - t.L) * (0.3 + 0.4 * Math.random()),
      y: y !== undefined ? y : Math.max(40, t.top - 30),
      vx: 0, vy: 0, ang: 0, angV: 0,
      ratio: type === 1 ? 0.45 : 0.65,
      tx: null, ty: null
    };
    this.bodies.push(b);
    return b;
  }
  stepBodies(dt: number){
    const t = this.tank;
    for (const b of this.bodies){
      if (b.tx !== null && b.ty !== null){
        b.vx = Math.max(-3000, Math.min(3000, (b.tx - b.x) * 12));
        b.vy = Math.max(-3000, Math.min(3000, (b.ty - b.y) * 12));
      } else {
        b.vy += TUNE.grav * dt;
      }
      let cnt = 0, fvx = 0, fvy = 0;
      const R = b.r * 1.1, R2 = R * R;
      for (let i = 0; i < this.N; i++){
        const dx = this.px[i] - b.x, dy = this.py[i] - b.y;
        if (dx*dx + dy*dy < R2){ cnt++; fvx += this.vx[i]; fvy += this.vy[i]; }
      }
      let sub = 0;
      if (cnt > 0){
        fvx /= cnt; fvy /= cnt;
        sub = Math.min(cnt * S * S / (Math.PI * b.r * b.r), 1.2);
        const dr = Math.min(1, 5 * sub * dt);
        b.vx += (fvx - b.vx) * dr;
        b.vy += (fvy - b.vy) * dr;
        b.angV += ((fvx - b.vx) * 0.004 - b.angV) * dr;
      }
      if (b.tx === null){
        b.vy -= TUNE.grav * (sub / b.ratio) * dt;
      }
      b.angV *= Math.max(0, 1 - 1.2 * dt);
      b.ang += b.angV * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const rest = 0.3;
      if (b.x - b.r < t.L){ b.x = t.L + b.r; b.vx = Math.abs(b.vx) * rest; }
      if (b.x + b.r > t.R){ b.x = t.R - b.r; b.vx = -Math.abs(b.vx) * rest; }
      if (b.y + b.r > t.floor - 2){ b.y = t.floor - 2 - b.r; b.vy = -Math.abs(b.vy) * rest; }
      if (b.y - b.r < 0){ b.y = b.r; b.vy = Math.abs(b.vy) * rest; }
    }
    for (const b of this.bodies){
      const rr = b.r + 2, rr2 = rr * rr;
      for (let i = 0; i < this.N; i++){
        const dx = this.px[i] - b.x, dy = this.py[i] - b.y;
        const d2 = dx*dx + dy*dy;
        if (d2 < rr2 && d2 > 1e-9){
          const d = Math.sqrt(d2), f = rr / d;
          const nx = b.x + dx * f, ny = b.y + dy * f;
          const svx = b.vx - b.angV * (ny - b.y);
          const svy = b.vy + b.angV * (nx - b.x);
          this.vx[i] += (svx - this.vx[i]) * 0.25;
          this.vy[i] += (svy - this.vy[i]) * 0.25;
          this.px[i] = nx; this.py[i] = ny;
        }
      }
    }
  }
  bodyPack(){
    const out = this._bp || (this._bp = new Float32Array(MAX_BODIES * 8));
    out.fill(0);
    for (let i = 0; i < this.bodies.length; i++){
      const b = this.bodies[i], o = i * 8;
      out[o] = b.x; out[o+1] = b.y; out[o+2] = b.r; out[o+3] = b.type;
      out[o+4] = b.vx; out[o+5] = b.vy; out[o+6] = b.ang;
    }
    return out;
  }
  project(i: number){
    let x = this.qx[i], y = this.qy[i];
    const t = this.tank, M = MARGIN;
    if (y > t.top){
      if (x >= t.L - M && x < t.L + M) x = t.L + M;
      else if (x <= t.R + M && x > t.R - M) x = t.R - M;
    }
    if (y > t.floor - M){
      const hw = this.hole.w;
      const inHole = hw > 0 && Math.abs(x - this.holeCenter()) < hw / 2;
      if (!inHole && y > t.floor - M && x >= t.L - M && x <= t.R + M) y = t.floor - M;
    }
    const ob = this.obst;
    for (let k = 0; k < this.obstN; k++){
      const ox = ob[k*4], oy = ob[k*4+1], orad = ob[k*4+2];
      const dx = x - ox, dy = y - oy;
      const d2 = dx*dx + dy*dy, rr = orad + 2;
      if (d2 < rr*rr && d2 > 1e-9){
        const d = Math.sqrt(d2);
        const f = rr / d;
        let mx = dx * f - dx, my = dy * f - dy;
        const md = Math.sqrt(mx*mx + my*my);
        const MP = 0.9;
        if (md > MP){ const s = MP / md; mx *= s; my *= s; }
        x += mx; y += my;
      }
    }
    for (const b of this.bodies){
      const dx = x - b.x, dy = y - b.y;
      const d2 = dx*dx + dy*dy, rr = b.r + 2;
      if (d2 < rr*rr && d2 > 1e-9){
        const d = Math.sqrt(d2), f = rr / d;
        x = b.x + dx * f; y = b.y + dy * f;
      }
    }
    if (this.mouse.active){
      const mr = this.mR;
      const dx = x - this.mouse.x, dy = y - this.mouse.y, d2 = dx*dx + dy*dy;
      if (d2 < mr*mr && d2 > 1e-9){
        const f = mr / Math.sqrt(d2);
        x = this.mouse.x + dx * f; y = this.mouse.y + dy * f;
      }
    }
    this.qx[i] = x; this.qy[i] = y;
  }
  emitTap(dt: number){
    const tp = this.tap;
    if (!tp.on || tp.rate <= 0) { tp.acc = 0; return; }
    tp.acc += tp.rate * dt;
    while (tp.acc >= 1 && this.N < CAP){
      tp.acc -= 1;
      const i = this.N++;
      this.px[i] = this.W * tp.x + (Math.random() - 0.5) * 20;
      this.py[i] = this.H * 0.08 + Math.random() * 8;
      this.vx[i] = (Math.random() - 0.5) * 70;
      this.vy[i] = 220;
      this.lam[i] = 0; this.curl[i] = 0; this.nbrC[i] = 0;
    }
    if (tp.acc > 60) tp.acc = 0;
  }
  cull(){
    let n = this.N;
    for (let i = 0; i < n; i++){
      if (this.py[i] > this.H + 130 || this.px[i] < -180 || this.px[i] > this.W + 180){
        n--;
        if (i !== n){
          this.px[i] = this.px[n]; this.py[i] = this.py[n];
          this.vx[i] = this.vx[n]; this.vy[i] = this.vy[n];
          this.qx[i] = this.qx[n]; this.qy[i] = this.qy[n];
          this.lam[i] = this.lam[n];
          this.tvx[i] = this.tvx[n]; this.tvy[i] = this.tvy[n];
          this.curl[i] = this.curl[n]; this.nbrC[i] = this.nbrC[n];
          this.nbr.copyWithin(i * MAXN, n * MAXN, n * MAXN + MAXN);
        }
        i--;
      }
    }
    this.N = n;
  }
  step(dt: number){
    const px = this.px, py = this.py, vx = this.vx, vy = this.vy;
    const qx = this.qx, qy = this.qy, lam = this.lam;
    const nbr = this.nbr, nbrC = this.nbrC;
    this.emitTap(dt);
    this.buildGrid();
    this.findNeighbors();
    const m = this.mouse, mR = this.mR;
    for (let i = 0; i < this.N; i++){
      vy[i] += TUNE.grav * dt;
      const sp = Math.sqrt(vx[i]*vx[i] + vy[i]*vy[i]);
      if (sp > MAXSPD){ const f = MAXSPD / sp; vx[i] *= f; vy[i] *= f; }
      if (m.active){
        const dx = px[i] - m.x, dy = py[i] - m.y, d2 = dx*dx + dy*dy;
        const rr = mR*mR*1.7;
        if (d2 < rr){
          const fall = 1 - d2 / rr;
          vx[i] += m.vx * fall * dt * 10;
          vy[i] += m.vy * fall * dt * 10;
        }
      }
      qx[i] = px[i] + vx[i] * dt; qy[i] = py[i] + vy[i] * dt;
      this.project(i);
    }
    const maxCorr = S * 0.45;
    for (let it = 0; it < 3; it++){
      for (let i = 0; i < this.N; i++){
        let rho = poly6(0), sgx = 0, sgy = 0, s2 = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = qx[i] - qx[j], dy = qy[i] - qy[j];
          const r2 = dx*dx + dy*dy;
          if (r2 >= HR2) continue;
          rho += poly6(r2);
          const r = Math.sqrt(r2) || 1e-6;
          const g = K_SPKY * (HRAD - r) * (HRAD - r) / r / RHO0;
          const gx = g * dx, gy = g * dy;
          s2 += gx*gx + gy*gy;
          sgx -= gx; sgy -= gy;
        }
        s2 += sgx*sgx + sgy*sgy;
        lam[i] = -((rho / RHO0) - 1) / (s2 + LAMBDA_EPS);
      }
      for (let i = 0; i < this.N; i++){
        let dlx = 0, dly = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = qx[i] - qx[j], dy = qy[i] - qy[j];
          const r2 = dx*dx + dy*dy;
          if (r2 >= HR2 || r2 < 1e-12) continue;
          const r = Math.sqrt(r2);
          const g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          let sc = 0;
          if (SCORR_W > 0){ const t = poly6(r2) / SCORR_W; sc = -SCORR_K * t*t*t*t; }
          const c = -(lam[i] + lam[j] + sc) / RHO0 * g / r;
          dlx += c * dx; dly += c * dy;
        }
        const cl = Math.sqrt(dlx*dlx + dly*dly);
        if (cl > maxCorr){ const f = maxCorr / cl; dlx *= f; dly *= f; }
        qx[i] += dlx; qy[i] += dly;
        this.project(i);
      }
    }
    const inv = 1 / dt;
    for (let i = 0; i < this.N; i++){
      vx[i] = (qx[i] - px[i]) * inv;
      vy[i] = (qy[i] - py[i]) * inv;
      const sp2 = vx[i]*vx[i] + vy[i]*vy[i];
      if (sp2 > MAXSPD*MAXSPD){ const f = MAXSPD / Math.sqrt(sp2); vx[i] *= f; vy[i] *= f; }
      px[i] = qx[i]; py[i] = qy[i];
    }
    if (this.obstN > 0){
      const ob = this.obst;
      for (let i = 0; i < this.N; i++){
        for (let k = 0; k < this.obstN; k++){
          const dx = qx[i] - ob[k*4], dy = qy[i] - ob[k*4+1];
          const rr = ob[k*4+2] + 2.5;
          const d2 = dx*dx + dy*dy;
          if (d2 < rr*rr && d2 > 1e-9){
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
            const vn = vx[i]*nx + vy[i]*ny;
            if (vn < 0){ vx[i] -= vn*nx; vy[i] -= vn*ny; }
            else if (vn > 90){
              const ex = vn - 90;
              vx[i] -= ex*nx; vy[i] -= ex*ny;
            }
            vx[i] *= 0.96; vy[i] *= 0.96;
          }
        }
      }
    }
    this.tvx.set(vx.subarray(0, this.N), 0);
    this.tvy.set(vy.subarray(0, this.N), 0);
    const tvx = this.tvx, tvy = this.tvy;
    for (let i = 0; i < this.N; i++){
      let ax = 0, ay = 0;
      const base = i * MAXN, k = nbrC[i];
      for (let mm = 0; mm < k; mm++){
        const j = nbr[base + mm];
        const dx = qx[i] - qx[j], dy = qy[i] - qy[j];
        const w = poly6(dx*dx + dy*dy);
        ax += (tvx[j] - tvx[i]) * w;
        ay += (tvy[j] - tvy[i]) * w;
      }
      vx[i] += XSPH / RHO0 * ax;
      vy[i] += XSPH / RHO0 * ay;
    }
    {
      const cw = this.curl;
      for (let i = 0; i < this.N; i++){
        let curl = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = px[i] - px[j], dy = py[i] - py[j];
          const r2 = dx*dx + dy*dy;
          if (r2 >= HR2 || r2 < 1e-12) continue;
          const r = Math.sqrt(r2);
          const g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          curl += (vx[j] - vx[i]) * g * dy - (vy[j] - vy[i]) * g * dx;
        }
        cw[i] = curl;
      }
      if (TUNE.vortEps > 0){
        for (let i = 0; i < this.N; i++){
          let gx = 0, gy = 0;
          const wi = Math.abs(cw[i]);
          const base = i * MAXN, k = nbrC[i];
          for (let mm = 0; mm < k; mm++){
            const j = nbr[base + mm];
            const dx = px[i] - px[j], dy = py[i] - py[j];
            const r2 = dx*dx + dy*dy;
            if (r2 >= HR2 || r2 < 1e-12) continue;
            const r = Math.sqrt(r2);
            const g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
            const dwj = Math.abs(cw[j]) - wi;
            gx -= g * dx * dwj;
            gy -= g * dy * dwj;
          }
          const gl = Math.sqrt(gx*gx + gy*gy);
          if (gl > 1e-9 && wi > 1e-9){
            const nx = gx / gl, ny = gy / gl;
            vx[i] += TUNE.vortEps * wi * ny * dt;
            vy[i] += -TUNE.vortEps * wi * nx * dt;
          }
        }
      }
    }
    if (TUNE.cohK > 0){
      for (let i = 0; i < this.N; i++){
        let cx = 0, cy = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = px[j] - px[i], dy = py[j] - py[i];
          const d2 = dx*dx + dy*dy;
          if (d2 >= HR2 || d2 < 1e-12) continue;
          const d = Math.sqrt(d2);
          const c = TUNE.cohK * cohesionC(d, HRAD) * dt;
          cx += c * dx / d;
          cy += c * dy / d;
        }
        vx[i] += cx;
        vy[i] += cy;
      }
    }
    this.cull();
    this.stepBodies(dt);
    let mLam = 1e-6;
    for (let i = 0; i < this.N; i++) mLam = Math.max(mLam, Math.abs(this.lam[i]));
    this.lamScale = Math.min(Math.max(this.lamScale * 0.98, mLam), 1e9);
    let mCurl = 1e-6;
    for (let i = 0; i < this.N; i++) mCurl = Math.max(mCurl, Math.abs(this.curl[i]));
    this.curlScale = Math.min(Math.max(this.curlScale * 0.98, mCurl), 1e9);
  }
  geoPack(){
    const t = this.tank, h = this.hole;
    const out = this._geo || (this._geo = new Float32Array(8));
    out[0] = 1;
    out[1] = t.L; out[2] = t.R; out[3] = t.top; out[4] = t.floor;
    out[5] = h.w > 0 ? this.holeCenter() : -1e5;
    out[6] = h.w > 0 ? h.w / 2 : 0;
    out[7] = h.w > 0 ? 1 : 0;
    return out;
  }
  packInto(buf: Float32Array<ArrayBuffer>, mode = 0){
    const cl = (v: number) => Math.min(Math.max(v, -1), 1);
    for (let i = 0; i < this.N; i++){
      const spd = Math.min(Math.sqrt(this.vx[i]*this.vx[i] + this.vy[i]*this.vy[i]), 1000);
      let val = spd;
      if (mode === 1)      val = spd / 600;
      else if (mode === 2) val = cl(this.lam[i] / this.lamScale);
      else if (mode === 3) val = cl(this.curl[i] / this.curlScale);
      else if (mode === 4) val = this.nbrC[i] / MAXN;
      buf[i*4]   = this.px[i];
      buf[i*4+1] = this.py[i];
      buf[i*4+2] = val;
      buf[i*4+3] = mode === 0 ? Math.atan2(this.vy[i], this.vx[i]) : 0;
    }
  }
}
