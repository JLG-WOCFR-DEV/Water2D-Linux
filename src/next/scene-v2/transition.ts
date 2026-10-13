import { parseSceneDocument, type ParseSceneOptions, type SceneDocument } from '../../sceneDocument';
import { refusal, success, type Result } from '../contracts/common';
import type { SceneDoc3 } from '../contracts/scene';
import type { ParamRegistry } from '../params/registry';
import { parseSceneDoc3, parseSceneDoc4, projectSceneDoc4ToV3, SCENE_DOCUMENT_LIMITS } from './codec';
import type { SceneDoc4 } from './types';

/** Read-only compatibility inventory. No source format is rewritten on read. */
export type TransitionScene =
  | { readonly kind: 'legacy-readonly'; readonly sourceVersion: 0 | 1;
      readonly document: SceneDocument; readonly sourceText: string; readonly backendScene: null }
  | { readonly kind: 'si-v3'; readonly sourceVersion: 3;
      readonly document: SceneDoc3; readonly backendScene: SceneDoc3 }
  | { readonly kind: 'si-v4'; readonly sourceVersion: 4;
      readonly document: SceneDoc4; readonly backendScene: SceneDoc3 | null };

/** Read v0/v1 with its original engine, v3/v4 with explicit v1-backend compatibility. */
export function readSceneDuringMigration(
  text: string, registry: ParamRegistry, legacyOptions: ParseSceneOptions = {},
): Result<TransitionScene> {
  if (typeof text !== 'string' || new TextEncoder().encode(text).byteLength > SCENE_DOCUMENT_LIMITS.maxBytes) {
    return refusal('invalid-input', 'Scene packet is missing or exceeds the admission limit');
  }
  let envelope: unknown;
  try { envelope = JSON.parse(text); } catch { return refusal('invalid-input', 'Scene JSON is invalid'); }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return refusal('invalid-input', 'Scene root must be an object');
  }
  const value = envelope as Record<string, unknown>;
  if (value.version === 3) {
    const parsed = parseSceneDoc3(text, registry);
    return parsed.ok ? success({ kind: 'si-v3', sourceVersion: 3,
      document: parsed.value, backendScene: parsed.value }) : parsed;
  }
  if (value.version === 4) {
    const parsed = parseSceneDoc4(text, registry);
    if (!parsed.ok) return parsed;
    const projected = projectSceneDoc4ToV3(parsed.value, registry);
    if (!projected.ok && projected.code !== 'unsupported') return projected;
    return success({ kind: 'si-v4', sourceVersion: 4,
      document: parsed.value, backendScene: projected.ok ? projected.value : null });
  }
  if (value.version === 1 || value.version === undefined && value.schema === undefined) {
    const parsed = parseSceneDocument(text, legacyOptions);
    if (!parsed.ok) return refusal('invalid-input', `Legacy scene ${parsed.code}: ${parsed.message}`);
    return success({ kind: 'legacy-readonly', sourceVersion: parsed.migrated ? 0 : 1,
      document: parsed.document, sourceText: text, backendScene: null });
  }
  return refusal('unsupported', 'Scene version needs an explicit RF-14 migration');
}
