// Closest lattice sites first. The same spacing as the tank seed keeps the
// starting density comparable, including after a reset or a capacity change.
export function seedWaterBall(data: Float32Array, count: number, min: number[], max: number[], spacing: number) {
  const center = min.map((v, axis) => (v + max[axis]) / 2);
  const axes = min.map((v, axis) => Math.max(0, Math.floor((max[axis] - v - 20) / spacing) - 1));
  const sites: { x: number; y: number; z: number; r2: number }[] = [];
  for (let y = -axes[1] / 2; y <= axes[1] / 2; y++) {
    for (let z = -axes[2] / 2; z <= axes[2] / 2; z++) {
      for (let x = -axes[0] / 2; x <= axes[0] / 2; x++) sites.push({x, y, z, r2: x*x + y*y + z*z});
    }
  }
  sites.sort((a, b) => a.r2 - b.r2);
  const n = Math.min(count, sites.length);
  for (let i = 0; i < n; i++) {
    const {x, y, z} = sites[i];
    data.set([center[0] + x*spacing, center[1] + y*spacing, center[2] + z*spacing, 1], i*4);
  }
  return n;
}
