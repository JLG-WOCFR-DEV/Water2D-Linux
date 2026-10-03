import { sameInkSourceIdentity3D, type InkSourceIdentity3D } from './inkRenderSource3d';

/** Identity and publication guard for M5. This module creates no GPU resources. */

export interface InkImageIdentity3D extends InkSourceIdentity3D {
  readonly renderer: 'ssfr' | 'hybrid';
  readonly width: number;
  readonly height: number;
  readonly cameraRevision: number;
  readonly optionsRevision: number;
  readonly visualRevision: number;
  /** The guide is published outside Sim3D, after its mechanical substeps. */
  readonly heightfieldRevision: number;
}

export type InkAppearanceReason3D = 'source-unavailable' | 'source-stale' | 'unsupported'
  | 'unresolved' | 'budget' | 'invalid' | 'gpu-fault' | 'closed';
export type InkAppearancePhase3D = 'off' | 'pending' | 'complete' | 'partial' | 'refused' | 'faulted';

/** Totals include failed requests and their radiance before ink attenuation. */
export interface InkImageCoverage3D {
  readonly concernedPixels: number;
  readonly completePixels: number;
  readonly concernedRadiance: number;
  readonly completeRadiance: number;
  readonly plumePixels: number;
  readonly completePlumePixels: number;
  readonly failedPaths: number;
}

export interface InkImageValidation3D {
  readonly generation: number;
  readonly serial: number;
}

export interface InkAppearanceStatus3D {
  readonly requested: boolean;
  readonly effective: boolean;
  readonly phase: InkAppearancePhase3D;
  readonly reason: InkAppearanceReason3D | null;
  readonly identity: Readonly<InkImageIdentity3D> | null;
  readonly coverage: Readonly<InkImageCoverage3D> | null;
}

/** Readonly snapshot of the requested renderer options; admission never edits them. */
export interface InkAppearanceConfiguration3D {
  readonly materialEnabled: boolean;
  readonly materialFaulted: boolean;
  readonly pbf: boolean;
  readonly anisotropic: boolean;
  readonly diffusionPerSecond: number;
  readonly renderer: string;
  readonly view: number;
  readonly lampCount: number;
  readonly causticWeight: number;
  readonly whitewaterScale: number;
  readonly unsupportedObjects: number;
}
export interface InkWhitewaterCensus3D {
  readonly identity: InkSourceIdentity3D;
  /** Number of all slots with life > .02, not the host active count. */
  readonly livingSlots: number;
}
export type InkAppearanceAdmission3D = { readonly ok: true }
  | { readonly ok: false; readonly reason: InkAppearanceReason3D; readonly detail: string };

/** Initial optical profile, separate from the less restrictive field-only phase. */
export function admitInkAppearance3D(options: InkAppearanceConfiguration3D,
  source: InkSourceIdentity3D, whitewater: InkWhitewaterCensus3D | null): InkAppearanceAdmission3D {
  const refuse = (reason: InkAppearanceReason3D, detail: string): InkAppearanceAdmission3D => ({ ok: false, reason, detail });
  if (options.materialFaulted) return refuse('gpu-fault', 'material');
  if (!options.materialEnabled) return refuse('source-unavailable', 'material');
  if (!options.pbf || !options.anisotropic || options.diffusionPerSecond !== 0) return refuse('unsupported', 'transport');
  if (options.renderer !== 'ssfr' && options.renderer !== 'hybrid') return refuse('unsupported', 'renderer');
  if (options.view !== 0) return refuse('unsupported', 'diagnostic-view');
  if (options.lampCount !== 0) return refuse('unsupported', 'local-lights');
  if (options.causticWeight !== 0) return refuse('unsupported', 'caustics');
  if (options.whitewaterScale !== 0) return refuse('unsupported', 'whitewater-emission');
  if (options.unsupportedObjects !== 0) return refuse('unsupported', 'opaque-geometry');
  if (!whitewater) return refuse('source-unavailable', 'whitewater-census');
  if (!sameInkSourceIdentity3D(source, whitewater.identity)) return refuse('source-stale', 'whitewater-census');
  if (!Number.isSafeInteger(whitewater.livingSlots) || whitewater.livingSlots < 0) return refuse('invalid', 'whitewater-census');
  if (whitewater.livingSlots !== 0) return refuse('unsupported', 'living-whitewater');
  return { ok: true };
}

const SOURCE_KEYS = ['sessionGeneration', 'ownerGeneration', 'materialEpoch',
  'submittedMaterialRevision', 'physicalRevision', 'geometryRevision',
  'renderProducerRevision', 'capacity'] as const;
const IMAGE_KEYS = ['width', 'height', 'cameraRevision', 'optionsRevision', 'visualRevision',
  'heightfieldRevision'] as const;

export function sameInkImage3D(a: InkImageIdentity3D, b: InkImageIdentity3D): boolean {
  return a.renderer === b.renderer && sameInkSourceIdentity3D(a, b)
    && IMAGE_KEYS.every(key => a[key] === b[key]);
}

function validIdentity(identity: InkImageIdentity3D): boolean {
  return (identity.renderer === 'ssfr' || identity.renderer === 'hybrid')
    && SOURCE_KEYS.every(key => Number.isSafeInteger(identity[key]) && identity[key] >= 0)
    && IMAGE_KEYS.every(key => Number.isSafeInteger(identity[key]) && identity[key] >= 0)
    && identity.capacity > 0 && identity.capacity <= 100000 && identity.materialEpoch > 0
    && identity.width > 0 && identity.height > 0
    && Number.isSafeInteger(identity.width * identity.height);
}

function validCoverage(c: InkImageCoverage3D): boolean {
  return [c.concernedPixels, c.completePixels, c.plumePixels, c.completePlumePixels, c.failedPaths]
    .every(value => Number.isSafeInteger(value) && value >= 0)
    && [c.concernedRadiance, c.completeRadiance].every(value => Number.isFinite(value) && value >= 0)
    && c.completePixels <= c.concernedPixels && c.completePlumePixels <= c.plumePixels
    && c.completePlumePixels <= c.completePixels && c.plumePixels <= c.concernedPixels
    && c.plumePixels - c.completePlumePixels <= c.concernedPixels - c.completePixels
    && c.completeRadiance <= c.concernedRadiance
    && (c.concernedPixels > 0 || c.concernedRadiance === 0);
}

/** Qualification gate; a clear or refused image cannot qualify a plume. */
export function hasUsefulInkCoverage3D(c: InkImageCoverage3D,
  dimensions: Pick<InkImageIdentity3D, 'width' | 'height'>): boolean {
  const pixels = dimensions.width * dimensions.height;
  return [dimensions.width, dimensions.height].every(value => Number.isSafeInteger(value) && value > 0)
    && Number.isSafeInteger(pixels) && validCoverage(c)
    && c.concernedPixels <= pixels && c.concernedPixels > 0 && c.concernedRadiance > 0 && c.plumePixels > 0
    && c.completePixels / c.concernedPixels >= 0.99
    && c.completeRadiance / c.concernedRadiance >= 0.99
    && c.completePlumePixels / c.plumePixels >= 0.999;
}

/** A submit is pending. Only validation of its exact image may publish it. */
export class InkAppearancePublication3D {
  private generation = 0;
  private serial = 0;
  private closed = false;
  private terminalFault = false;
  private value: InkAppearanceStatus3D = Object.freeze({
    requested: false, effective: false, phase: 'off', reason: null, identity: null, coverage: null,
  });

  get state(): Readonly<InkAppearanceStatus3D> { return this.value; }

  request(): void {
    if (this.closed) throw new Error('Encre 3D : session fermée');
    // Re-requesting an existing faulted owner is not a repair.
    if (this.terminalFault) return;
    this.generation++;
    this.value = Object.freeze({ requested: true, effective: false, phase: 'pending',
      reason: 'source-unavailable', identity: null, coverage: null });
  }

  begin(identity: InkImageIdentity3D): InkImageValidation3D | null {
    if (this.closed || !this.value.requested || this.terminalFault) return null;
    if (!validIdentity(identity)) { this.fault('invalid'); return null; }
    this.serial++;
    this.value = Object.freeze({ requested: true, effective: false, phase: 'pending',
      reason: null, identity: Object.freeze({ ...identity }), coverage: null });
    return Object.freeze({ generation: this.generation, serial: this.serial });
  }

  validate(token: InkImageValidation3D, identity: InkImageIdentity3D,
    coverage: InkImageCoverage3D): boolean {
    if (!this.current(token, identity)) return false;
    if (!validCoverage(coverage) || coverage.concernedPixels > identity.width * identity.height) {
      this.fault('invalid'); return false;
    }
    const complete = coverage.failedPaths === 0
      && coverage.completePixels === coverage.concernedPixels
      && coverage.completePlumePixels === coverage.plumePixels
      && coverage.completeRadiance === coverage.concernedRadiance;
    this.value = Object.freeze({ requested: true, effective: true,
      phase: complete ? 'complete' : 'partial', reason: complete ? null : 'unresolved',
      identity: this.value.identity, coverage: Object.freeze({ ...coverage }) });
    return true;
  }

  /** Called again after map, immediately before delivery under the owning lease. */
  canDeliver(token: InkImageValidation3D, identity: InkImageIdentity3D, requireComplete = true): boolean {
    return this.current(token, identity) && this.value.effective
      && (this.value.phase === 'complete' || (!requireComplete && this.value.phase === 'partial'));
  }

  invalidate(reason: InkAppearanceReason3D = 'source-stale'): void {
    if (this.closed || !this.value.requested || this.terminalFault) return;
    this.generation++;
    this.value = Object.freeze({ requested: true, effective: false, phase: 'pending',
      reason, identity: null, coverage: null });
  }

  refuse(reason: InkAppearanceReason3D): void {
    if (this.closed || !this.value.requested || this.terminalFault) return;
    this.generation++;
    this.value = Object.freeze({ requested: true, effective: false, phase: 'refused',
      reason, identity: null, coverage: null });
  }

  fault(reason: 'gpu-fault' | 'invalid' = 'gpu-fault'): void {
    if (this.closed || !this.value.requested) return;
    this.terminalFault = true;
    this.generation++;
    this.value = Object.freeze({ requested: true, effective: false, phase: 'faulted',
      reason, identity: null, coverage: null });
  }

  /** The caller must destroy the old owner; disable never changes M4 attributes. */
  disable(): void {
    if (this.closed) return;
    this.generation++;
    this.terminalFault = false;
    this.value = Object.freeze({ requested: false, effective: false, phase: 'off',
      reason: null, identity: null, coverage: null });
  }

  close(): void {
    this.generation++;
    this.closed = true;
    this.value = Object.freeze({ requested: this.value.requested, effective: false,
      phase: 'refused', reason: 'closed', identity: null, coverage: null });
  }

  private current(token: InkImageValidation3D, identity: InkImageIdentity3D): boolean {
    return !this.closed && !this.terminalFault && this.value.requested
      && token.generation === this.generation && token.serial === this.serial
      && this.value.identity !== null && sameInkImage3D(this.value.identity, identity);
  }
}
