// Cost measurements only, after acquiring gpu-lock.mjs. Correctness campaigns need no idle gate.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

export async function waitForIdleGpu(logPath, label) {
  let consecutive = 0;
  while (consecutive < 5) {
    const raw = execFileSync('ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator'], { encoding: 'utf8' });
    const utilization = [...raw.matchAll(/"Device Utilization %"=(\d+)/g)].map(match => Number(match[1]));
    if (!utilization.length) throw new Error('IOAccelerator returned no GPU utilization; cost is not qualified');
    const free = utilization.every(value => value < 25);
    appendFileSync(logPath, JSON.stringify({ time: new Date().toISOString(), label, utilization, free }) + '\n');
    consecutive = free ? consecutive + 1 : 0;
    if (consecutive < 5) await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
