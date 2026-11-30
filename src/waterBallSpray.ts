export type Vec3 = [number, number, number];
interface Drop {
  position: Vec3;
  velocity: Vec3;
  radius: number;
}
export const DROP_LIMIT = 64;

// Secondary spray is ballistic. The main body stays suspended in the studio.
export class WaterBallSpray {
  drops: Drop[] = [];
  center: Vec3 = [0, 0, 0];
  velocity: Vec3 = [0, 0, 0];

  clear() {
    this.drops.length = 0;
    this.center.fill(0);
    this.velocity.fill(0);
  }

  emit(direction: Vec3, strength: number) {
    const length = Math.hypot(...direction);
    const n = direction.map(x => x / length) as Vec3;
    const count = Math.min(30, Math.ceil(strength * 3));
    for (let i = 0; i < count; i++) {
      const lateral = n.map(() => Math.random() - 0.5) as Vec3;
      const dot = lateral.reduce((sum, x, j) => sum + x*n[j], 0);
      const speed = (0.30 + 0.19 * strength) * (0.6 + 0.6 * Math.random());
      const velocity = n.map((x, j) => this.velocity[j] + speed * (x + 1.55 * (lateral[j] - dot*x))) as Vec3;
      const position = n.map((x, j) => this.center[j] + 1.03*x + 0.08*(lateral[j] - dot*x)) as Vec3;
      this.drops.push({position, velocity, radius: 0.018 + 0.046 * Math.random()});
    }
    if (this.drops.length > DROP_LIMIT) this.drops.splice(0, this.drops.length - DROP_LIMIT);
    for (let j = 0; j < 3; j++) this.velocity[j] -= n[j]*strength*0.024;
  }

  advance(dt: number, gravity: number, tilt: number, orb?: Vec3, orbRadius = 0) {
    if (dt === 0) return;
    for (let j = 0; j < 3; j++) {
      // Gently confine the drifting body to the camera's interaction volume.
      const next = this.center[j] + this.velocity[j]*dt;
      const limit = j === 1 ? 0.15 : 0.45;
      this.center[j] = Math.max(-limit, Math.min(limit, next));
      if (Math.abs(next) > limit) this.velocity[j] *= -0.55;
      this.velocity[j] *= Math.exp(-dt*(0.10 + gravity));
    }
    this.drops = this.drops.filter(drop => {
      const p = drop.position, v = drop.velocity;
      if (orb && orbRadius > 0) {
        const offset = p.map((x,j) => x-orb[j]);
        const distance = Math.hypot(...offset);
        const contact = orbRadius + drop.radius;
        if (distance < contact) {
          for (let j=0; j<3; j++) {
            const normal = distance > 1e-6 ? offset[j]/distance : Number(j === 1);
            p[j] = orb[j] + normal*contact;
            v[j] += normal*Math.min(2, (contact-distance)/dt);
          }
        }
      }
      const ax = gravity*Math.sin(tilt), ay = -gravity*Math.cos(tilt);
      p[0] += dt*(v[0] + 0.5*dt*ax);
      p[1] += dt*(v[1] + 0.5*dt*ay);
      p[2] += dt*v[2];
      v[0] += dt*ax;
      v[1] += dt*ay;
      return p[1] - drop.radius > -1.38 && Math.hypot(...p) < 6 &&
        Math.hypot(p[0]-this.center[0],p[1]-this.center[1],p[2]-this.center[2]) > 0.97;
    });
  }
}
