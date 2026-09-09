import { describe, expect, it } from 'vitest';
import { emptySceneDocument } from '../src/sceneDocument';
import { applyCommand, duplicateObjectInScene, sampleBody } from '../src/sceneCommands';
import {
  copyPose,
  modifySnapshot,
  posesEqual,
  selectionAfterRedo,
  selectionAfterUndo,
} from '../src/sceneEdit';

describe('édition G9', () => {
  it('copie une pose et détecte un déplacement nul', () => {
    const from = copyPose([10, 20]);
    expect(posesEqual(from, [10, 20])).toBe(true);
    expect(posesEqual(from, [10, 21])).toBe(false);
  });

  it('sélectionne le nouvel ID après duplication, la source après annulation', () => {
    let doc = emptySceneDocument('2d', 0, 'atelier');
    const duck = sampleBody('duck', '2d', 'body-1');
    doc = applyCommand(doc, { type: 'add', object: duck });
    const { command } = duplicateObjectInScene(doc, duck.id);
    expect(command.object.id).toBe('body-2');
    expect(command.object.position[0]).toBe((duck.position[0] ?? 0) + 24);
    expect(selectionAfterRedo(command, duck.id)).toBe('body-2');
    expect(selectionAfterUndo(command, command.object.id)).toBe('body-1');
    expect(modifySnapshot(duck)).toEqual({ ratio: duck.ratio, radius: duck.radius });
  });
});
