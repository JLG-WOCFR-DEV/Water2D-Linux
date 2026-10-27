import { describe, expect, it } from 'vitest';
import { CLIP_SECONDS, decodeShare, encodeShare, fileStem, pickClipType, shareUrl, trayObjectOf, type SharedSettings } from '../src/next/ui/share';
import { TRAY_OBJECTS } from '../src/next/ui/objectTray';

const settings: SharedSettings = {
  light: 'evening',
  forces: { gravity: { strength: 'centre', angleDeg: 0 }, waves: { rhythm: 'resonance', height: 'medium' },
    jets: [{ nozzle: { baseMetres: [-0.3, 0.26, 0.01234], wallNormal: [1, 0, 0], direction: [0.8, 0.6, 0] }, rate: 'strong' }],
    attractor: [0.05, 0.2, -0.0004] },
  objects: [{ id: 'duck', position: [0.1, 0.25, 0] }, { id: 'stone', position: [-0.12, 0.3, 0.05] }],
};

describe('P14 share links', () => {
  it('round-trips the settings, rounded to the millimetre, in a short URL-safe code', () => {
    const code = encodeShare(settings);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/); expect(code.length).toBeLessThan(400);
    const back = decodeShare(code)!;
    expect(back.light).toBe('evening');
    expect(back.forces?.gravity).toEqual({ strength: 'centre', angleDeg: 0 });
    expect(back.forces?.waves).toEqual({ rhythm: 'resonance', height: 'medium' });
    expect(back.forces?.jets[0].nozzle.baseMetres).toEqual([-0.3, 0.26, 0.012]);
    expect(back.forces?.jets[0].nozzle.direction[0]).toBeCloseTo(0.8, 6); expect(back.forces?.jets[0].rate).toBe('strong');
    expect(back.forces?.attractor).toEqual([0.05, 0.2, 0]);
    expect(back.objects).toEqual([{ id: 'duck', position: [0.1, 0.25, 0] }, { id: 'stone', position: [-0.12, 0.3, 0.05] }]);
  });
  it('carries a sun set by hand, and drops one outside the light limits', () => {
    const sun = { azimuthDeg: 200, elevationDeg: 30, colorTemperatureK: 3800, intensity: 1.35 };
    expect(decodeShare(encodeShare({ light: null, sun, forces: null, objects: [] }))).toEqual({ light: null, sun, forces: null, objects: [] });
    const code = (s: unknown) => btoa(JSON.stringify({ v: 1, s })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    expect(decodeShare(code([-90, 30, 3800, 1]))!.sun).toEqual({ azimuthDeg: 270, elevationDeg: 30, colorTemperatureK: 3800, intensity: 1 });
    for (const bad of [[0, 2, 5600, 1], [0, 30, 900, 1], [0, 30, 5600, 9], [0, 30, 5600], 'noon']) expect(decodeShare(code(bad))!.sun).toBeUndefined();
  });
  it('carries a catalogue material chosen in the inspector, and drops an unknown one', () => {
    const objects = [{ id: 'ball' as const, position: [0, 0.2, 0] as [number, number, number], materialId: 'acier' }];
    expect(decodeShare(encodeShare({ light: null, forces: null, objects }))!.objects).toEqual(objects);
    const code = (o: unknown) => btoa(JSON.stringify({ v: 1, o })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    expect(decodeShare(code([['ball', [0, 0.2, 0], 'marbre']]))!.objects).toEqual([{ id: 'ball', position: [0, 0.2, 0] }]);
  });
  it('leaves out what is at its default', () => {
    const empty = decodeShare(encodeShare({ light: null, forces: { gravity: null, waves: null, jets: [], attractor: null }, objects: [] }))!;
    expect(empty).toEqual({ light: null, forces: null, objects: [] });
  });
  it('refuses foreign codes and drops each malformed part alone', () => {
    for (const bad of ['', '!!!', 'e30', btoa('{"v":2}'), btoa('[1,2]')]) expect(decodeShare(bad)).toBeNull();
    const hostile = btoa(JSON.stringify({ v: 1, l: '<script>', f: { g: ['jupiter', 0], w: ['slow', 'huge'],
      j: [[[0, 0, 0], [0, 0, 0], [1, 0, 0], 'medium'], [[0, 0.1, 0], [1, 0, 0], [1, 0, 0], 'medium'], 'x', [[0, 0, 0], [1, 0, 0], [1, 0, 0], 'firehose']],
      a: [1e9, 0, 0] }, o: [['ball', [0, 0.1, 0]], ['submarine', [0, 0, 0]], ['duck', [NaN, 0, 0]]] })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const read = decodeShare(hostile)!;
    expect(read.light).toBeNull();
    expect(read.forces).toEqual({ gravity: null, waves: null, jets: [{ nozzle: { baseMetres: [0, 0.1, 0], wallNormal: [1, 0, 0], direction: [1, 0, 0] }, rate: 'medium' }], attractor: null });
    expect(read.objects).toEqual([{ id: 'ball', position: [0, 0.1, 0] }]);
  });
  it('maps solver bodies back to tray objects and keeps the route in the hash', () => {
    for (const object of TRAY_OBJECTS) expect(trayObjectOf(object.id === 'stone' ? 'ball' : object.id, object.densityKgPerM3)).toBe(object.id);
    expect(shareUrl('http://127.0.0.1:4186/?tier=default#/play/satellite', 'abc')).toBe('http://127.0.0.1:4186/?tier=default&r=abc#/play/satellite');
  });
  it('names files safely and picks a recordable video format', () => {
    expect(fileStem('fontaines-croisees', 12.34)).toBe('water2d-fontaines-croisees-12-3s');
    expect(fileStem('<bad>', -1)).toBe('water2d-bad-0-0s');
    expect(pickClipType(type => type === 'video/webm;codecs=vp9')).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' });
    expect(pickClipType(type => type.startsWith('video/mp4'))?.extension).toBe('mp4');
    expect(pickClipType(() => true)).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' }); // WebM before MP4
    expect(pickClipType(() => false)).toBeNull();
    expect(CLIP_SECONDS).toBe(10);
  });
});
