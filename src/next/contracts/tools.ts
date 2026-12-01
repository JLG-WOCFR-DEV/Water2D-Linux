import type { Locale, ParamValues } from '../params/types';
import {
  sameEpoch,
  validRevision,
  type Aabb,
  type Epoch,
  type JsonValue,
  type Revision,
  type Vec2,
  type Vec3,
} from './common';
import type { SceneDoc3 } from './scene';

export interface ToolPointerEvent {
  readonly device: 'mouse' | 'touch' | 'pen' | 'gamepad';
  readonly pointerId: number;
  readonly phase: 'start' | 'move' | 'end' | 'cancel';
  readonly canvasCssPixels: Vec2;
  readonly worldMetres: Vec3 | null;
  readonly pressure: number;
  readonly tiltRadians: Vec2;
  readonly buttons: number;
  readonly timestampSeconds: number; // input timing, never a simulation dt
}
export interface ToolKeyEvent {
  readonly key: string;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}
export interface UndoableCommand {
  readonly id: string;
  readonly targetId: string;
  readonly domain: 'scene' | 'parameter' | 'simulation';
  readonly operation: 'insert' | 'remove' | 'replace';
  readonly path: readonly string[];
  readonly before: JsonValue;
  readonly after: JsonValue;
}
export type ToolResult =
  | { readonly kind: 'noop' }
  | { readonly kind: 'refused'; readonly reason: string }
  | {
      readonly kind: 'commands';
      readonly expectedSceneRevision: number;
      readonly expectedSimulationEpoch: Epoch | null;
      readonly commands: readonly UndoableCommand[];
    };
export interface ToolContext {
  readonly scene: SceneDoc3;
  readonly sceneRevision: number;
  readonly simulationRevision: Revision | null;
  readonly selectedIds: readonly string[];
  readonly params: ParamValues;
  readonly locale: Locale;
  readonly capabilities: ReadonlySet<string>;
}
export type OverlaySpec =
  | { readonly kind: 'sphere'; readonly centerMetres: Vec3; readonly radiusMetres: number }
  | { readonly kind: 'bounds'; readonly bounds: Aabb }
  | { readonly kind: 'line'; readonly fromMetres: Vec3; readonly toMetres: Vec3 };
export interface Tool {
  readonly id: string;
  readonly iconId: string;
  readonly cursor: 'default' | 'crosshair' | 'grab' | 'grabbing' | 'pointer';
  readonly params: readonly string[];
  onPointer(event: ToolPointerEvent, context: ToolContext): ToolResult;
  preview?(context: ToolContext): OverlaySpec | null;
  onKey?(event: ToolKeyEvent, context: ToolContext): ToolResult;
}
/** Dispatcher still validates command contents and applies/undoes the entire batch atomically (RF-42/RF-44). */
export function toolBatchIsCurrent(
  result: ToolResult,
  sceneRevision: number,
  simulationRevision: Revision | null = null,
): boolean {
  if (result.kind !== 'commands') return true;
  if (
    !Number.isSafeInteger(sceneRevision) ||
    sceneRevision < 0 ||
    result.expectedSceneRevision !== sceneRevision ||
    !result.commands.length
  )
    return false;
  if (result.expectedSimulationEpoch || result.commands.some((command) => command.domain === 'simulation')) {
    return (
      !!result.expectedSimulationEpoch &&
      !!simulationRevision &&
      validRevision(simulationRevision) &&
      sameEpoch(result.expectedSimulationEpoch, simulationRevision)
    );
  }
  return true;
}
