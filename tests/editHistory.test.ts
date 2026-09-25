import { describe, expect, it } from 'vitest';
import { EditHistory, MAX_HISTORY_ENTRIES } from '../src/editHistory';
import {
  allocateObjectId,
  applyCommand,
  duplicateObjectInScene,
  invertCommand,
  sampleBody,
  type EditCommand,
} from '../src/sceneCommands';
import {
  emptySceneDocument,
  parseSceneDocument,
  reconcileSelection,
  serializeSceneDocument,
  tryImportSceneDocument,
} from '../src/sceneDocument';

function tiltedDuck() {
  const parsed = parseSceneDocument({
    schema: 'water2d.scene',
    version: 1,
    units: 'world',
    mode: '3d',
    id: 'workshop',
    seed: 1,
    objects: [sampleBody('duck', '3d', 'body-1')],
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return applyCommand(parsed.document, {
    type: 'rotate',
    id: 'body-1',
    from: [0, 0, 0, 1],
    to: [0, 0.3826834323650898, 0, 0.9238795325112867],
  });
}

describe('commandes undoables', () => {
  it('ajoute, déplace, tourne, duplique, supprime et réconcilie la sélection', () => {
    let doc = emptySceneDocument('3d', 1, 'workshop');
    const duck = sampleBody('duck', '3d', allocateObjectId('duck', []));
    doc = applyCommand(doc, { type: 'add', object: duck });
    expect(doc.objects).toHaveLength(1);
    doc = applyCommand(doc, { type: 'move', id: duck.id, from: duck.position, to: [10, 120, 4] });
    expect(doc.objects[0]?.position).toEqual([10, 120, 4]);
    const { document: duped, command } = duplicateObjectInScene(doc, duck.id);
    expect(command.object.id).toBe('body-2');
    expect(command.object.position[0]).toBe(10 + 36);
    expect(duped.objects.map(o => o.id).sort()).toEqual(['body-1', 'body-2']);
    const removed = applyCommand(duped, { type: 'remove', object: command.object });
    expect(reconcileSelection('body-2', removed)).toBeNull();
    expect(reconcileSelection('body-1', removed)).toBe('body-1');
  });

  it('inverser add/remove et import restaure le document', () => {
    const before = emptySceneDocument('2d', 0, 'before');
    const ball = sampleBody('ball', '2d', 'body-1');
    const added = applyCommand(before, { type: 'add', object: ball });
    expect(applyCommand(added, invertCommand({ type: 'add', object: ball }))).toEqual(before);
    const incoming = serializeSceneDocument(added);
    const imported = tryImportSceneDocument(before, incoming);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    const cmd: EditCommand = { type: 'import', from: before, to: imported.document };
    expect(applyCommand(imported.document, invertCommand(cmd))).toEqual(before);
  });
});

describe('historique borné', () => {
  it('coalesce un glisser en une entrée et annule vers le départ', () => {
    let doc = tiltedDuck();
    const history = new EditHistory();
    const start = doc.objects[0]?.position ?? [0, 0, 0];
    history.beginCoalesce('move:body-1');
    for (const x of [1, 4, 9]) {
      const from = doc.objects[0]?.position ?? start;
      const to: [number, number, number] = [x, 140, 0];
      const cmd = { type: 'move' as const, id: 'body-1', from, to };
      history.push(cmd);
      doc = applyCommand(doc, cmd);
    }
    history.endCoalesce();
    expect(history.undoCount).toBe(1);
    doc = history.undo(doc) ?? doc;
    expect(doc.objects[0]?.position).toEqual(start);
    doc = history.redo(doc) ?? doc;
    expect(doc.objects[0]?.position).toEqual([9, 140, 0]);
  });

  it('évince au-delà de 100 actions', () => {
    let doc = emptySceneDocument('2d');
    const history = new EditHistory({ maxEntries: MAX_HISTORY_ENTRIES, maxBytes: 1_500_000 });
    const ball = sampleBody('ball', '2d', 'body-1');
    doc = applyCommand(doc, { type: 'add', object: ball });
    history.push({ type: 'add', object: ball });
    for (let i = 0; i < 120; i++) {
      const from: [number, number] = [i, 10];
      const to: [number, number] = [i + 1, 10];
      const cmd = { type: 'move' as const, id: 'body-1', from, to };
      history.push(cmd);
      doc = applyCommand(doc, cmd);
    }
    expect(history.undoCount).toBe(MAX_HISTORY_ENTRIES);
    expect(history.byteSize).toBeLessThanOrEqual(1_500_000);
  });

  it('coalesce une rotation clavier en une entrée', () => {
    let doc = tiltedDuck();
    const history = new EditHistory();
    const start = doc.objects[0] && (doc.objects[0].kind === 'ball' || doc.objects[0].kind === 'duck')
      ? (doc.objects[0].quaternion ?? [0, 0, 0, 1])
      : [0, 0, 0, 1] as const;
    history.beginCoalesce('rotate:body-1');
    let from = start;
    for (const y of [0.1, 0.2, 0.3]) {
      const to = [0, y, 0, Math.sqrt(1 - y * y)] as const;
      const cmd = { type: 'rotate' as const, id: 'body-1', from, to };
      history.push(cmd);
      doc = applyCommand(doc, cmd);
      from = to;
    }
    history.endCoalesce();
    expect(history.undoCount).toBe(1);
    doc = history.undo(doc) ?? doc;
    const q = doc.objects[0] && (doc.objects[0].kind === 'ball' || doc.objects[0].kind === 'duck')
      ? doc.objects[0].quaternion
      : undefined;
    expect(q).toEqual(start);
  });

  it('un second modify après endCoalesce fusionne encore si beginCoalesce précède le push', () => {
    const history = new EditHistory();
    history.beginCoalesce('modify:body-1');
    history.push({ type: 'modify', id: 'body-1', from: { radius: 30 }, to: { radius: 35 } });
    history.endCoalesce();
    history.beginCoalesce('modify:body-1');
    history.push({ type: 'modify', id: 'body-1', from: { ratio: 0.34 }, to: { ratio: 0.5 } });
    expect(history.undoCount).toBe(1);
  });

  it('taille puis densité restent deux commandes si le beginCoalesce suit le push', () => {
    const history = new EditHistory();
    history.push({ type: 'modify', id: 'body-1', from: { radius: 30 }, to: { radius: 35 } });
    history.beginCoalesce('modify:body-1');
    history.push({ type: 'modify', id: 'body-1', from: { radius: 30 }, to: { radius: 40 } });
    expect(history.undoCount).toBe(1);
    history.endCoalesce();
    history.push({ type: 'modify', id: 'body-1', from: { ratio: 0.34, radius: 40 }, to: { ratio: 0.5, radius: 40 } });
    history.beginCoalesce('modify:body-1');
    expect(history.undoCount).toBe(2);
  });

  it('n’enregistre pas un « tick physique » : seule une commande explicite compte', () => {
    const history = new EditHistory();
    expect(history.undoCount).toBe(0);
    history.push({
      type: 'modify',
      id: 'body-1',
      from: { ratio: 0.68 },
      to: { ratio: 0.5 },
    });
    expect(history.undoCount).toBe(1);
  });
});
