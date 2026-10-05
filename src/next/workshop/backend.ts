import { PublicationOwner, planTime, sameEpoch, finiteVec, success, refusal, type Lease, type Result, type Revision,
  type FrameRequest, type SimFrameInput, type SimFrameReport, type SimStats } from '../contracts';
import { waterHeight, type MockScene } from './scene';

export const MOCK_STEP_SECONDS = Math.fround(1 / 120);
export const MOCK_COLUMNS = 32, MOCK_ROWS = 24, MOCK_COUNT = MOCK_COLUMNS * MOCK_ROWS;
export interface CpuParticles { readonly positions: Float32Array; readonly velocities: Float32Array; readonly completedSeconds: number; readonly tick: number }
let nextOwner = 0;
/** RF-41 CPU presentation adapter. No GPU views or SimBackend v1 claims; no PBF/MPM fluid model. */
export class CpuMockBackend {
  readonly kind = 'cpu-mock'; readonly dimension = 2;
  private owner: PublicationOwner<CpuParticles>;
  private scene: MockScene;
  private rests: Float32Array;
  constructor(scene: MockScene) {
    this.scene = scene; this.rests = this.positionsFor(scene);
    this.owner = new PublicationOwner({ ownerId: `rf41-cpu-${++nextOwner}`, deviceGeneration: 0, epoch: 0, revision: 0, allocationGeneration: 0 },
      { positions: this.rests.slice(), velocities: new Float32Array(MOCK_COUNT * 4), completedSeconds: 0, tick: 0 });
  }
  get revision(): Revision { return this.owner.revision; }
  private positionsFor(scene: MockScene): Float32Array {
    const positions = new Float32Array(MOCK_COUNT * 4), height = waterHeight(scene);
    for (let i = 0; i < MOCK_COUNT; i++) {
      positions[i * 4] = 0.06 + (i % MOCK_COLUMNS) * 3.88 / (MOCK_COLUMNS - 1);
      positions[i * 4 + 1] = 0.025 + Math.floor(i / MOCK_COLUMNS) * (height - 0.025) / (MOCK_ROWS - 1); positions[i * 4 + 3] = 1;
    }
    return positions;
  }
  acquireCpuParticles(): Result<Lease<CpuParticles>> { return this.owner.acquire(); }
  configure(scene: MockScene, restartTime = false): Result<Revision> {
    const old = this.owner.acquire(); if (!old.ok) return old;
    const current = old.value.read(); old.value.release(); if (!current.ok) return current;
    const changedHeight = waterHeight(scene) !== waterHeight(this.scene);
    const transaction = this.owner.begin('reset'); if (!transaction.ok) return transaction;
    this.scene = scene; this.rests = this.positionsFor(scene);
    transaction.value.markSubmitted();
    return transaction.value.complete(restartTime || changedHeight ? { positions: this.rests.slice(), velocities: new Float32Array(MOCK_COUNT * 4),
      completedSeconds: restartTime ? 0 : current.value.completedSeconds, tick: restartTime ? 0 : current.value.tick } : current.value);
  }
  frame(request: FrameRequest, input: SimFrameInput): Result<SimFrameReport> {
    if (!sameEpoch(input.sourceEpoch, this.revision)) return refusal('stale', 'CPU command epoch is stale');
    for (const command of input.commands) {
      if (command.kind !== 'impulse') return refusal('unsupported', 'RF-41 CPU adapter supports impulses only');
      if (!finiteVec(command.centerMetres, 3) || !finiteVec(command.deltaVelocityMPerSecond, 3) || !Number.isFinite(command.radiusMetres) || command.radiusMetres <= 0)
        return refusal('invalid-input', 'Invalid impulse');
    }
    const plan = planTime(request.kind === 'single-step' ? MOCK_STEP_SECONDS : request.seconds, MOCK_STEP_SECONDS, 24); if (!plan.ok) return plan;
    const lease = this.owner.acquire(); if (!lease.ok) return lease;
    const read = lease.value.read(); lease.value.release(); if (!read.ok) return read;
    const old = read.value;
    if (!plan.value.substeps) return success({ ...plan.value, revision: this.revision, completedSeconds: old.completedSeconds, tick: old.tick, consumedCommands: 0 });
    const transaction = this.owner.begin('step'); if (!transaction.ok) return transaction;
    const positions = old.positions.slice(), velocities = old.velocities.slice();
    for (const command of input.commands) {
      if (command.kind !== 'impulse') continue;
      for (let i = 0; i < MOCK_COUNT; i++) {
        const offset = i * 4, distance = Math.hypot(positions[offset] - command.centerMetres[0], positions[offset + 1] - command.centerMetres[1]);
        const weight = Math.max(0, 1 - distance / command.radiusMetres);
        velocities[offset] += weight * command.deltaVelocityMPerSecond[0]; velocities[offset + 1] += weight * command.deltaVelocityMPerSecond[1];
      }
    }
    for (let step = 0; step < plan.value.substeps; step++) for (let i = 0; i < MOCK_COUNT; i++) for (let axis = 0; axis < 2; axis++) {
      const offset = i * 4 + axis;
      // Damped springs are visual stand-ins, not a fluid solver; fixed quantum independent of display cadence.
      velocities[offset] += (-26 * (positions[offset] - this.rests[offset]) - 2.7 * velocities[offset]) * MOCK_STEP_SECONDS;
      positions[offset] = Math.max(0.025, Math.min(axis ? 1.92 : 3.975, positions[offset] + velocities[offset] * MOCK_STEP_SECONDS));
    }
    const next = { positions, velocities, completedSeconds: old.completedSeconds + plan.value.encodedSeconds, tick: old.tick + plan.value.substeps };
    transaction.value.markSubmitted(); const published = transaction.value.complete(next); if (!published.ok) return published;
    return success({ ...plan.value, revision: published.value, completedSeconds: next.completedSeconds, tick: next.tick, consumedCommands: input.commands.length });
  }
  stats(): SimStats {
    const lease = this.owner.acquire(); if (!lease.ok) return { status: 'unavailable', revision: this.revision };
    const read = lease.value.read(); lease.value.release();
    return read.ok ? { status: 'current', revision: this.revision, liveCount: MOCK_COUNT, completedSeconds: read.value.completedSeconds, tick: read.value.tick }
      : { status: 'unavailable', revision: this.revision };
  }
  dispose() { this.owner.dispose(); }
}
