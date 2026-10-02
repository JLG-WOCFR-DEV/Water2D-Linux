import { diffusionCoefficient, InkDiffusionCpu2D, offInkDiffusionStatus, type InkDiffusionStatus } from './inkDiffusion2d';
/** Passive, dilute aqueous dye. Units remain those of the owning solver. */
export const MATERIAL_STRIDE = 16;
export const MATERIAL_COMMAND_LIMIT = 32;
export const MATERIAL_JOURNAL_LIMIT = 1024;
export const MATERIAL_RESIDENT_LIMIT = 2 * 1024 * 1024;
export const MATERIAL_PEAK_LIMIT = 4 * 1024 * 1024;
export type MaterialReason =
  'invalid' | 'unsupported' | 'budget' | 'allocation' | 'aborted' | 'stale' | 'id-exhausted' | 'busy' | 'faulted';
export type MaterialResult =
  { ok: true; epoch: number; revision: number } | { ok: false; reason: MaterialReason };
export type InkProfile = Readonly<{
  schema: 1;
  speciesId: 1;
  reference: 'artistic-dilute';
  absorptionPerUnitAtReference: readonly [number, number, number];
  diffusionPerSecond: number;
}>;
export type InkCommand = Readonly<{
  epoch: number;
  center: readonly number[];
  radius: number;
  dose01: number;
}>;
export type QueuedInkCommand = InkCommand & { revision: number };
export type MaterialEvent = Readonly<{
  sequence: number;
  revision: number;
  kind: 'injection' | 'transport';
  acceptedQ: number;
  emittedQ: number;
  removedQ: number;
  clippedQ: number;
}>;
export type MaterialLedger = Readonly<{
  initialQ: number;
  injectedQ: number;
  emittedQ: number;
  removedQ: number;
  clippedQ: number;
  archivedEvents: number;
  events: readonly MaterialEvent[];
  historyFromSequence: number;
  historyToSequence: number;
  lastConsumedSequence: number;
}>;
export class MaterialError extends Error {
  constructor(readonly reason: MaterialReason) {
    super(`Passive ink: ${reason}`);
    this.name = 'MaterialError';
  }
}
let epochCounter = 0;
export function nextMaterialEpoch(): number {
  return ++epochCounter;
}
export function validateInkProfile(profile: InkProfile): MaterialReason | null {
  if (
    !profile ||
    profile.schema !== 1 ||
    profile.speciesId !== 1 ||
    profile.reference !== 'artistic-dilute' ||
    !Array.isArray(profile.absorptionPerUnitAtReference) ||
    profile.absorptionPerUnitAtReference.length !== 3 ||
    profile.absorptionPerUnitAtReference.some((v) => !Number.isFinite(v) || v < 0 || v > 0.2) ||
    !Number.isFinite(profile.diffusionPerSecond) ||
    profile.diffusionPerSecond < 0
  )
    return 'invalid';
  try { diffusionCoefficient(profile.diffusionPerSecond);return null; } catch { return 'invalid'; }
}
export function copyInkProfile(profile: InkProfile): InkProfile {
  return Object.freeze({
    ...profile,
    absorptionPerUnitAtReference: Object.freeze([
      ...profile.absorptionPerUnitAtReference,
    ]) as unknown as readonly [number, number, number],
  });
}
export function equalInkProfile(a: InkProfile, b: InkProfile): boolean {
  return (
    a.schema === b.schema &&
    a.speciesId === b.speciesId &&
    a.reference === b.reference &&
    a.diffusionPerSecond === b.diffusionPerSecond &&
    a.absorptionPerUnitAtReference.every((v, i) => v === b.absorptionPerUnitAtReference[i])
  );
}
export function validConcentration(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}
export function validInkCommand(command: InkCommand): boolean {
  return (
    !!command &&
    Number.isSafeInteger(command.epoch) &&
    Array.isArray(command.center) &&
    command.center.length === 2 &&
    command.center.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e12) &&
    Number.isFinite(command.radius) &&
    command.radius > 0 &&
    Math.fround(command.radius) >= 2 ** -126 &&
    command.radius <= 1e12 &&
    validConcentration(command.dose01)
  );
}

/** Shared admissions/ledger; attributes remain owned privately by each backend. */
export class PassiveInkState {
  profile: InkProfile;
  configurationRevision = 0;
  revision = 0;
  executedRevision = 0;
  emitter = 0;
  nextId = 1;
  closed = false;
  readonly commands: QueuedInkCommand[] = [];
  private totals = { initialQ: 0, injectedQ: 0, emittedQ: 0, removedQ: 0, clippedQ: 0 };
  private events: MaterialEvent[] = [];
  private archivedEvents = 0;
  private eventSequence = 0;
  constructor(
    public epoch: number,
    profile: InkProfile,
  ) {
    this.profile = copyInkProfile(profile);
  }
  get terminalFaulted(): boolean { return false; }
  commitDiffusionProfile(D:number): void {
    this.profile=copyInkProfile({...this.profile,diffusionPerSecond:D});
    this.configurationRevision++;this.revision++;
  }
  result(): MaterialResult {
    if(this.terminalFaulted)return {ok:false,reason:'faulted'};
    return this.closed
      ? { ok: false, reason: 'aborted' }
      : { ok: true, epoch: this.epoch, revision: this.revision };
  }
  setEmitter(value: number): MaterialResult {
    if (this.closed) return { ok: false, reason: 'aborted' };
    if(this.terminalFaulted)return {ok:false,reason:'faulted'};
    if (!validConcentration(value)) return { ok: false, reason: 'invalid' };
    this.emitter = Math.fround(value);
    return this.result();
  }
  add(command: InkCommand): MaterialResult {
    if (this.closed) return { ok: false, reason: 'aborted' };
    if(this.terminalFaulted)return {ok:false,reason:'faulted'};
    if (!validInkCommand(command)) return { ok: false, reason: 'invalid' };
    if (command.epoch !== this.epoch) return { ok: false, reason: 'stale' };
    if (this.commands.length >= MATERIAL_COMMAND_LIMIT) return { ok: false, reason: 'budget' };
    if (this.revision >= 0xffffffff) return { ok: false, reason: 'budget' };
    this.commands.push({
      ...command,
      center: command.center.map(Math.fround),
      radius: Math.fround(command.radius),
      dose01: Math.fround(command.dose01),
      revision: ++this.revision,
    });
    return this.result();
  }
  reserveIds(count: number): number {
    if (!Number.isSafeInteger(count) || count < 0 || this.nextId + count > 0x100000000)
      throw new MaterialError('id-exhausted');
    const base = this.nextId;
    this.nextId += count;
    return base;
  }
  record(event: Omit<MaterialEvent, 'sequence'> & { sequence?: number }): void {
    this.totals.injectedQ += event.acceptedQ;
    this.totals.emittedQ += event.emittedQ;
    this.totals.removedQ += event.removedQ;
    this.totals.clippedQ += event.clippedQ;
    if (this.events.length === MATERIAL_JOURNAL_LIMIT) {
      this.events.shift();
      this.archivedEvents++;
    }
    const sequence = event.sequence ?? this.eventSequence + 1;
    this.eventSequence = sequence;
    this.events.push(Object.freeze({ ...event, sequence }));
  }
  ledger(): MaterialLedger {
    return {
      ...this.totals,
      archivedEvents: this.archivedEvents,
      historyFromSequence: this.events[0]?.sequence ?? 0,
      historyToSequence: this.eventSequence,
      lastConsumedSequence: this.eventSequence,
      events: this.events.map((e) => ({ ...e })),
    };
  }
  reset(epoch: number): void {
    this.epoch = epoch;
    this.revision = 0;
    this.executedRevision = 0;
    this.nextId = 1;
    this.commands.length = 0;
    this.events.length = 0;
    this.archivedEvents = 0;
    this.eventSequence = 0;
    this.totals = { initialQ: 0, injectedQ: 0, emittedQ: 0, removedQ: 0, clippedQ: 0 };
  }
}

export class PassiveInkCpu extends PassiveInkState {
  diffusion?:InkDiffusionCpu2D;
  private materialFaulted=false;
  markTerminalFault():void{this.materialFaulted=true;this.diffusion?.markFault('source-invalid');}
  override get terminalFaulted():boolean{return this.materialFaulted||this.diffusion?.state.state==='faulted';}
  get diffusionState():Readonly<InkDiffusionStatus>{const state=this.diffusion?.state??offInkDiffusionStatus(this.epoch,this.configurationRevision);return this.materialFaulted?{...state,state:'faulted',reason:'source-invalid'}:state;}
  assertHealthy():void{if(this.closed)throw new MaterialError('aborted');if(this.terminalFaulted)throw new MaterialError('faulted');}
  private readonly words: Uint32Array<ArrayBuffer>;
  private readonly floats: Float32Array<ArrayBuffer>;
  constructor(
    epoch: number,
    profile: InkProfile,
    readonly capacity: number,
    count: number,
  ) {
    super(epoch, profile);
    const data = new ArrayBuffer(capacity * MATERIAL_STRIDE);
    this.words = new Uint32Array(data);
    this.floats = new Float32Array(data);
    this.initialize(count);
    if(profile.diffusionPerSecond>0)this.diffusion=new InkDiffusionCpu2D(capacity,profile.diffusionPerSecond,epoch,this.configurationRevision);
  }
  override reset(epoch:number):void{super.reset(epoch);this.materialFaulted=false;this.diffusion?.reset(epoch);}
  initialize(count: number): void {
    this.words.fill(0);
    const first = this.reserveIds(count);
    for (let i = 0; i < count; i++) this.words[i * 4] = first + i;
  }
  birth(index: number, id: number): void {
    const o = index * 4;
    this.words[o] = id;
    this.words[o + 1] = 0;
    this.floats[o + 2] = this.emitter;
    this.words[o + 3] = 0;
  }
  remove(index: number, last: number): number {
    const removed = this.floats[index * 4 + 2];
    if (index !== last) this.words.copyWithin(index * 4, last * 4, last * 4 + 4);
    this.words.fill(0, last * 4, last * 4 + 4);
    return removed;
  }
  flush(count: number, px: Float32Array, py: Float32Array): void {
    this.assertHealthy();
    for (const command of this.commands.splice(0)) {
      let acceptedQ = 0,
        clippedQ = 0;
      for (let i = 0; i < count; i++) {
        const dx = (px[i] - command.center[0]) / command.radius,
          dy = (py[i] - command.center[1]) / command.radius;
        const w = Math.max(0, 1 - dx * dx - dy * dy);
        const dose = command.dose01 * w * w * w;
        const old = this.floats[i * 4 + 2];
        const next = Math.fround(Math.min(1, old + dose));
        this.floats[i * 4 + 2] = next;
        acceptedQ += next - old;
        clippedQ += Math.max(0, dose - (1 - old));
      }
      this.record({
        revision: command.revision,
        kind: 'injection',
        acceptedQ,
        clippedQ,
        emittedQ: 0,
        removedQ: 0,
      });
    }
    this.executedRevision = this.revision;
  }
  copyWords(): Uint32Array<ArrayBuffer> {
    this.assertHealthy();return this.words.slice();
  }
  /** Internal renderer access: scalar only, no mutable attribute array escapes. */
  idAt(index:number):number{return this.words[index*4];}
  publishConcentration(index:number,c:number):void{this.floats[index*4+2]=c;}
  concentrationAt(index: number): number { return this.floats[index * 4 + 2]; }
}
