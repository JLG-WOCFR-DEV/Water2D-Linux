import { signal } from '@preact/signals';
import type { SimCommand, Vec3 } from '../contracts';
import { params } from '../params';
import { normalizeValue } from '../params/validation';
import type { AppliedValue, ParamStore } from '../params/store';
import type { ToolId } from '../ui/composites';
import { CpuMockBackend } from './backend';
import { MAX_OBJECTS, WORKSHOP_PARAMETER_IDS, boundedPosition, freezeScene, parseScene, waterHeight, type MockScene, type ObjectKind, type ObjectMaterial } from './scene';

interface Edit { readonly before: MockScene; readonly after: MockScene; readonly label: 'add' | 'move' | 'material' | 'remove' | 'parameters' }
export class WorkshopModel {
  readonly scene; readonly selected = signal<string | null>(null); readonly tool = signal<ToolId>('stir'); readonly running = signal(true);
  readonly dirty = signal(false); readonly canUndo = signal(false); readonly canRedo = signal(false);
  readonly brushMaterial = signal<ObjectMaterial>('wood');
  readonly backend: CpuMockBackend; readonly store: ParamStore;
  private undoStack: Edit[] = []; private redoStack: Edit[] = []; private savedScene: string; private objectSerial = 0;
  private commands: SimCommand[] = [];
  constructor(scene: MockScene, private baseStore: ParamStore) {
    this.scene = signal(scene); this.savedScene = JSON.stringify(scene); this.backend = new CpuMockBackend(scene);
    baseStore.apply(scene.parameters); this.store = Object.freeze({ ...baseStore, apply: patch => this.updateParameters(patch) });
  }
  private publish(scene: MockScene, reset = false) {
    if (reset || waterHeight(scene) !== waterHeight(this.scene.peek())) {
      const result = this.backend.configure(scene, reset); if (!result.ok) throw Error(result.detail); this.commands = [];
    }
    this.scene.value = scene; this.baseStore.apply(scene.parameters);
    if (!scene.objects.some(object => object.id === this.selected.peek())) this.selected.value = null;
    this.dirty.value = JSON.stringify(scene) !== this.savedScene;
    this.canUndo.value = this.undoStack.length > 0; this.canRedo.value = this.redoStack.length > 0;
  }
  private edit(scene: MockScene, label: Edit['label']) {
    const before = this.scene.peek(), after = parseScene(scene); if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.undoStack.push({ before, after, label }); if (this.undoStack.length > 40) this.undoStack.shift(); this.redoStack = []; this.publish(after);
  }
  updateParameters(patch: Readonly<Record<string, unknown>>): readonly AppliedValue[] {
    const results = Object.entries(patch).map(([id, requested]) => {
      if (!(WORKSHOP_PARAMETER_IDS as readonly string[]).includes(id)) throw Error('Parameter unavailable in prototype');
      const applied = normalizeValue(params.get(id), requested); return { id, requested, applied, adjusted: requested !== applied };
    });
    const previous = this.scene.peek(), parameters = { ...previous.parameters, ...Object.fromEntries(results.map(result => [result.id, result.applied])) };
    const next = { ...previous, parameters }, heightDelta = waterHeight(next) - waterHeight(previous);
    this.edit({ ...next, objects: heightDelta ? previous.objects.map(object => ({ ...object,
      positionMetres: boundedPosition(object.positionMetres[0], object.positionMetres[1] + heightDelta) })) : previous.objects }, 'parameters');
    return results;
  }
  add(kind: ObjectKind, position?: Vec3): boolean {
    const scene = this.scene.peek(); if (scene.objects.length >= MAX_OBJECTS) return false;
    let id: string; do { id = `${scene.id}-o${++this.objectSerial}`; } while (scene.objects.some(object => object.id === id));
    const object = { id, kind, material: (kind === 'duck' ? 'rubber' : kind === 'box' ? 'wood' : 'steel') as ObjectMaterial,
      positionMetres: position ?? boundedPosition(0.6 + (scene.objects.length * 0.7) % 2.8, waterHeight(scene) + 0.07) };
    this.edit({ ...scene, objects: [...scene.objects, object] }, 'add'); this.selected.value = id; return true;
  }
  move(id: string, position: Vec3) {
    this.edit({ ...this.scene.peek(), objects: this.scene.peek().objects.map(object => object.id === id ? { ...object, positionMetres: boundedPosition(position[0], position[1]) } : object) }, 'move');
  }
  material(id: string, material: ObjectMaterial) {
    this.edit({ ...this.scene.peek(), objects: this.scene.peek().objects.map(object => object.id === id ? { ...object, material } : object) }, 'material');
  }
  remove(id: string) { this.edit({ ...this.scene.peek(), objects: this.scene.peek().objects.filter(object => object.id !== id) }, 'remove'); }
  undo(): boolean { const edit = this.undoStack.pop(); if (!edit) return false; this.redoStack.push(edit); this.publish(edit.before); return true; }
  redo(): boolean { const edit = this.redoStack.pop(); if (!edit) return false; this.undoStack.push(edit); this.publish(edit.after); return true; }
  open(scene: MockScene) {
    scene = parseScene(scene); this.undoStack = []; this.redoStack = []; this.savedScene = JSON.stringify(scene); this.selected.value = null; this.publish(scene, true);
  }
  markSaved(title: string) {
    const scene = parseScene({ ...this.scene.peek(), title: title.trim() });
    const renamed = (edit: Edit): Edit => ({ ...edit, before: freezeScene({ ...edit.before, title: scene.title }), after: freezeScene({ ...edit.after, title: scene.title }) });
    this.undoStack = this.undoStack.map(renamed); this.redoStack = this.redoStack.map(renamed);
    this.savedScene = JSON.stringify(scene); this.publish(scene);
  }
  impulse(center: Vec3, pour = false) {
    if (this.commands.length >= 64) return;
    const strength = Number(this.scene.peek().parameters['prototype.impulse']);
    this.commands.push({ kind: 'impulse', centerMetres: center, radiusMetres: Number(this.scene.peek().parameters['prototype.brushRadius']),
      deltaVelocityMPerSecond: pour ? [0, -strength, 0] : [strength * 0.8, strength, 0] });
  }
  pour(center: Vec3) {
    const current = Number(this.scene.peek().parameters['tank.water']);
    if (current < 100) this.updateParameters({ 'tank.water': Math.min(100, current + 5) });
    this.impulse(center, true);
  }
  consumeTime(seconds: number): number {
    const result = this.backend.frame({ kind: 'advance', seconds }, { sourceEpoch: this.backend.revision, commands: this.commands });
    if (!result.ok) throw Error(result.detail); if (result.value.consumedCommands) this.commands.splice(0, result.value.consumedCommands);
    return result.value.returnedSeconds;
  }
  dispose() { this.commands = []; this.backend.dispose(); }
}
