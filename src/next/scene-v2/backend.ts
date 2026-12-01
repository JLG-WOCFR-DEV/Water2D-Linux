import { refusal, type OperationOptions, type Result, type Revision } from '../contracts/common';
import type { SceneDoc3 } from '../contracts/scene';
import type {
  FrameRequest,
  SimBackend,
  SimFrameInput,
  SimFrameTransaction,
  SimSnapshot,
} from '../contracts/simulation';
import { validateSnapshot, type SnapshotAdmission } from '../contracts/snapshot';
import type { ParamRegistry } from '../params/registry';
import {
  migrateSceneDoc3,
  parseSceneDoc3,
  parseSceneDoc4,
  validateSceneDoc4,
  SCENE_DOCUMENT_LIMITS,
} from './codec';
import type { SceneDoc4 } from './types';

/** Separate contract: a v1 backend cannot execute a scene with exterior water or radial fields. */
export interface SimSnapshotV2 extends Omit<SimSnapshot, 'version' | 'contractVersion' | 'scene'> {
  readonly version: 2;
  readonly contractVersion: 2;
  readonly scene: SceneDoc4;
}

/** A detached v2 candidate can fail physical admission after the fence without
 * consuming source, revision or accumulated time. Queue/fence/readback failure
 * remains terminal; a frame graph prepares before issuing the exact ticket. */
export interface SimFrameTransactionV2 extends SimFrameTransaction {
  prepareExternalSubmission(): Result<void>;
  failExternalSubmission(detail: string): Result<never>;
}

/** Scene/checkpoint and fenced publication semantics are versioned independently of v1. */
export interface SimBackendV2 extends Omit<
  SimBackend,
  'init' | 'reset' | 'snapshot' | 'restore' | 'encodeFrame'
> {
  readonly contractVersion: 2;
  encodeFrame(
    encoder: GPUCommandEncoder,
    request: FrameRequest,
    input: SimFrameInput,
  ): Result<SimFrameTransactionV2>;
  init(
    ctx: Parameters<SimBackend['init']>[0],
    scene: SceneDoc4,
    tier: Parameters<SimBackend['init']>[2],
    options?: OperationOptions,
  ): Promise<Result<Revision>>;
  reset(scene: SceneDoc4, options?: OperationOptions): Promise<Result<Revision>>;
  snapshot(options?: OperationOptions): Promise<Result<SimSnapshotV2>>;
  restore(snapshot: SimSnapshotV2, options?: OperationOptions): Promise<Result<Revision>>;
}

/** Read v3 into the lossless default v4 domain, or retain the complete v4 document. */
export function readSceneForBackendV2(text: string, registry: ParamRegistry): Result<SceneDoc4> {
  if (
    typeof text !== 'string' ||
    new TextEncoder().encode(text).byteLength > SCENE_DOCUMENT_LIMITS.maxBytes
  ) {
    return refusal('invalid-input', 'Scene packet is missing or exceeds the admission limit');
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(text);
  } catch {
    return refusal('invalid-input', 'Scene JSON is invalid');
  }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return refusal('invalid-input', 'Scene root must be an object');
  }
  const version = (envelope as Record<string, unknown>).version;
  if (version === 4) return parseSceneDoc4(text, registry);
  if (version === 3) {
    const scene = parseSceneDoc3(text, registry);
    return scene.ok ? migrateSceneDoc3(scene.value, registry) : scene;
  }
  return refusal('unsupported', 'Scene version needs an explicit RF-14 migration');
}

/** Validate the v2 scene first, then reuse the frozen v1 particle/state checks through an internal view. */
export function validateSnapshotV2(
  snapshot: SimSnapshotV2,
  admission: SnapshotAdmission,
  registry: ParamRegistry,
): Result<void> {
  if (
    !snapshot ||
    snapshot.schema !== 'water2d.sim-snapshot' ||
    snapshot.version !== 2 ||
    snapshot.contractVersion !== 2
  ) {
    return refusal('invalid-input', 'Checkpoint v2 envelope mismatch');
  }
  const scene = validateSceneDoc4(snapshot.scene, registry);
  if (!scene.ok) return scene;
  const {
    world: _world,
    gravityFields: _fields,
    initialFluidRegions: _regions,
    version: _version,
    contractVersion: _contractVersion,
    ...members
  } = scene.value;
  // Snapshot v1 checks particles and body/emitter identities, not optics. V4
  // validates the orthographic camera above; this internal view is never returned.
  const cameras: SceneDoc3['cameras'] = members.cameras.map((camera) =>
    'projection' in camera
      ? {
          id: camera.id,
          position: [camera.centerMetres[0], camera.centerMetres[1], 1],
          orientation: [0, 0, 0, 1],
          verticalFovRadians: 1,
          nearMetres: 0.01,
          farMetres: 10,
        }
      : camera,
  );
  const sceneForSharedChecks: SceneDoc3 = { ...members, cameras, version: 3, contractVersion: 1 };
  const sharedView: SimSnapshot = {
    ...snapshot,
    version: 1,
    contractVersion: 1,
    scene: sceneForSharedChecks,
  };
  return validateSnapshot(sharedView, admission);
}
