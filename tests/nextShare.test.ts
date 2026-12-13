import { describe, expect, it } from 'vitest';
import {
  CLIP_SECONDS,
  decodeShare,
  encodeShare,
  fileStem,
  pickClipType,
  sharedBodyRequests,
  shareUrl,
  type SharedObject,
  type SharedSettings,
} from '../src/next/ui/share';
import { checkBodyRequest } from '../src/next/liquid/api';
import { solidById, srgbToLinear } from '../src/next/liquid/solidLooks';
import { TRAY_OBJECTS } from '../src/next/ui/objectTray';

const settings: SharedSettings = {
  light: 'evening',
  forces: {
    gravity: { strength: 'centre', angleDeg: 0 },
    waves: { rhythm: 'resonance', height: 'medium' },
    jets: [
      {
        nozzle: { baseMetres: [-0.3, 0.26, 0.01234], wallNormal: [1, 0, 0], direction: [0.8, 0.6, 0] },
        rate: 'strong',
      },
    ],
    attractor: [0.05, 0.2, -0.0004],
  },
  objects: [
    {
      kind: 'duck',
      position: [0.1, 0.25, 0],
      sizeMetres: 0.04,
      densityKgPerM3: 349.99,
      materialId: 'canard',
    },
    {
      kind: 'ball',
      position: [-0.12, 0.3, 0.05],
      sizeMetres: 0.03,
      densityKgPerM3: 2700,
      materialId: 'granite',
    },
  ],
};
/** A link code written by hand, as an older version or a hostile page would. */
const raw = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

describe('P14 share links', () => {
  it('round-trips the settings, rounded to the millimetre, in a short URL-safe code', () => {
    const code = encodeShare(settings);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(400);
    const back = decodeShare(code)!;
    expect(back.light).toBe('evening');
    expect(back.forces?.gravity).toEqual({ strength: 'centre', angleDeg: 0 });
    expect(back.forces?.waves).toEqual({ rhythm: 'resonance', height: 'medium' });
    expect(back.forces?.jets[0].nozzle.baseMetres).toEqual([-0.3, 0.26, 0.012]);
    expect(back.forces?.jets[0].nozzle.direction[0]).toBeCloseTo(0.8, 6);
    expect(back.forces?.jets[0].rate).toBe('strong');
    expect(back.forces?.attractor).toEqual([0.05, 0.2, 0]);
    expect(back.objects).toEqual(settings.objects);
  });
  it('carries a sun set by hand, and drops one outside the light limits', () => {
    const sun = { azimuthDeg: 200, elevationDeg: 30, colorTemperatureK: 3800, intensity: 1.35 };
    expect(decodeShare(encodeShare({ light: null, sun, forces: null, objects: [] }))).toEqual({
      light: null,
      sun,
      forces: null,
      objects: [],
    });
    const code = (s: unknown) => raw({ v: 2, s });
    expect(decodeShare(code([-90, 30, 3800, 1]))!.sun).toEqual({
      azimuthDeg: 270,
      elevationDeg: 30,
      colorTemperatureK: 3800,
      intensity: 1,
    });
    for (const bad of [[0, 2, 5600, 1], [0, 30, 900, 1], [0, 30, 5600, 9], [0, 30, 5600], 'noon'])
      expect(decodeShare(code(bad))!.sun).toBeUndefined();
  });
  it('carries each object as it is: a custom density, the size after a change of material, glass on a ball (B2–B4)', () => {
    const objects: SharedObject[] = [
      { kind: 'ball', position: [0, 0.2, 0], sizeMetres: 0.025, densityKgPerM3: 1234 }, // B2: no material, 1 234 kg/m³
      { kind: 'cube', position: [0.1, 0.2, 0], sizeMetres: 0.025, densityKgPerM3: 720, materialId: 'chene' }, // B3: aluminium cube turned oak
      {
        kind: 'ball',
        position: [-0.1, 0.2, 0],
        sizeMetres: 0.025,
        densityKgPerM3: 2500,
        materialId: 'verre',
      }, // B4
      {
        kind: 'cylinder',
        position: [0, 0.2, 0.1],
        sizeMetres: 0.025,
        densityKgPerM3: 916.7,
        materialId: 'glace',
      },
    ];
    expect(decodeShare(encodeShare({ light: null, forces: null, objects }))!.objects).toEqual(objects);
    expect(decodeShare(raw({ v: 2, o: [['ball', [0, 0.2, 0], 0.025, 500, 'marbre']] }))!.objects).toEqual([
      { kind: 'ball', position: [0, 0.2, 0], sizeMetres: 0.025, densityKgPerM3: 500 },
    ]);
  });
  it('recreates each object whole, in one command, with no material change after the fact (B4)', () => {
    const [glass, plain, duck] = sharedBodyRequests([
      { kind: 'ball', position: [0, 0.2, 0], sizeMetres: 0.025, densityKgPerM3: 2500, materialId: 'verre' },
      { kind: 'ball', position: [0, 0.2, 0], sizeMetres: 0.025, densityKgPerM3: 1234 },
      { kind: 'duck', position: [0, 0.2, 0], sizeMetres: 0.04, densityKgPerM3: 350, materialId: 'canard' },
    ]);
    expect(glass).toEqual({
      shape: 'sphere',
      sizeMetres: 0.025,
      densityKgPerM3: 2500,
      positionMetres: [0, 0.2, 0],
      drawnAs: 'ball',
      materialId: 'verre',
      colourLinear: srgbToLinear(solidById('verre')!.colorSrgb),
    });
    expect(plain).toEqual({
      shape: 'sphere',
      sizeMetres: 0.025,
      densityKgPerM3: 1234,
      positionMetres: [0, 0.2, 0],
      drawnAs: 'ball',
    });
    expect(duck.colourLinear).toEqual(TRAY_OBJECTS.find((object) => object.id === 'duck')!.colourLinear);
    for (const request of [glass, plain, duck]) expect(checkBodyRequest(request).ok).toBe(true);
  });
  it('restores the boulder label on shared links while leaving regular pebbles unnamed', () => {
    const boulder = TRAY_OBJECTS.find((object) => object.id === 'boulder')!;
    const pebble = TRAY_OBJECTS.find((object) => object.id === 'pebble')!;
    const [boulderReq, pebbleReq] = sharedBodyRequests([
      {
        kind: 'pebble',
        position: [0, 0.12, 0],
        sizeMetres: boulder.sizeMetres,
        densityKgPerM3: boulder.densityKgPerM3,
        materialId: boulder.materialId!,
      },
      {
        kind: 'pebble',
        position: [0.05, 0.12, 0],
        sizeMetres: pebble.sizeMetres,
        densityKgPerM3: pebble.densityKgPerM3,
        materialId: pebble.materialId!,
      },
    ]);
    expect(boulderReq.label).toEqual(boulder.label);
    expect(pebbleReq.label).toBeUndefined();
    expect(checkBodyRequest(boulderReq).ok).toBe(true);
    expect(checkBodyRequest(pebbleReq).ok).toBe(true);
  });
  it('lists the tank completely: the duck scene shared as is gives one duck, an emptied tank gives none (B1)', () => {
    const duck = TRAY_OBJECTS.find((object) => object.id === 'duck')!;
    const one: SharedObject = {
      kind: 'duck',
      position: [0, 0.2, 0],
      sizeMetres: duck.sizeMetres,
      densityKgPerM3: duck.densityKgPerM3,
      materialId: 'canard',
    };
    expect(
      sharedBodyRequests(decodeShare(encodeShare({ light: null, forces: null, objects: [one] }))!.objects),
    ).toHaveLength(1);
    expect(decodeShare(encodeShare({ light: null, forces: null, objects: [] }))!.objects).toEqual([]);
    const eight = Array.from({ length: 10 }, (_, i): SharedObject => ({
      ...one,
      position: [i / 100, 0.2, 0],
    }));
    expect(decodeShare(encodeShare({ light: null, forces: null, objects: eight }))!.objects).toHaveLength(8);
  });
  it('still reads version 1 links: the tray size and the density of the material chosen then', () => {
    const read = decodeShare(
      raw({
        v: 1,
        l: 'evening',
        o: [
          ['ball', [0, 0.2, 0], 'verre'],
          ['aluminium-cube', [0.1, 0.2, 0]],
          ['duck', [0, 0.25, 0]],
          ['ball', [0, 0.2, 0], 'marbre'],
        ],
      }),
    )!;
    expect(read.light).toBe('evening');
    const duck = TRAY_OBJECTS.find((object) => object.id === 'duck')!;
    expect(read.objects).toEqual([
      { kind: 'ball', position: [0, 0.2, 0], sizeMetres: 0.025, densityKgPerM3: 2500, materialId: 'verre' },
      {
        kind: 'cube',
        position: [0.1, 0.2, 0],
        sizeMetres: 0.025,
        densityKgPerM3: 2700,
        materialId: 'aluminium',
      },
      {
        kind: 'duck',
        position: [0, 0.25, 0],
        sizeMetres: duck.sizeMetres,
        densityKgPerM3: duck.densityKgPerM3,
        materialId: 'canard',
      },
      { kind: 'ball', position: [0, 0.2, 0], sizeMetres: 0.025, densityKgPerM3: 510, materialId: 'pin' },
    ]);
  });
  it('leaves out what is at its default', () => {
    const empty = decodeShare(
      encodeShare({
        light: null,
        forces: { gravity: null, waves: null, jets: [], attractor: null },
        objects: [],
      }),
    )!;
    expect(empty).toEqual({ light: null, forces: null, objects: [] });
  });
  it('refuses foreign codes and drops each malformed part alone', () => {
    for (const bad of ['', '!!!', 'e30', btoa('{"v":3}'), btoa('[1,2]')]) expect(decodeShare(bad)).toBeNull();
    const hostile = raw({
      v: 2,
      l: '<script>',
      f: {
        g: ['jupiter', 0],
        w: ['slow', 'huge'],
        j: [
          [[0, 0, 0], [0, 0, 0], [1, 0, 0], 'medium'],
          [[0, 0.1, 0], [1, 0, 0], [1, 0, 0], 'medium'],
          'x',
          [[0, 0, 0], [1, 0, 0], [1, 0, 0], 'firehose'],
        ],
        a: [1e9, 0, 0],
      },
      o: [
        ['ball', [0, 0.1, 0], 0.03, 600],
        ['submarine', [0, 0, 0], 0.03, 600],
        ['duck', [NaN, 0, 0], 0.04, 350],
        ['ball', [0, 0.1, 0], 9, 600],
        ['ball', [0, 0.1, 0], 0.03, -1],
        ['ball', [0, 0.1, 0], 0.03],
      ],
    });
    const read = decodeShare(hostile)!;
    expect(read.light).toBeNull();
    expect(read.forces).toEqual({
      gravity: null,
      waves: null,
      jets: [
        { nozzle: { baseMetres: [0, 0.1, 0], wallNormal: [1, 0, 0], direction: [1, 0, 0] }, rate: 'medium' },
      ],
      attractor: null,
    });
    expect(read.objects).toEqual([
      { kind: 'ball', position: [0, 0.1, 0], sizeMetres: 0.03, densityKgPerM3: 600 },
    ]);
  });
  it('keeps the route in the hash', () => {
    expect(shareUrl('http://127.0.0.1:4186/?tier=default#/play/satellite', 'abc')).toBe(
      'http://127.0.0.1:4186/?tier=default&r=abc#/play/satellite',
    );
  });
  it('names files safely and picks a recordable video format', () => {
    expect(fileStem('fontaines-croisees', 12.34)).toBe('water2d-fontaines-croisees-12-3s');
    expect(fileStem('<bad>', -1)).toBe('water2d-bad-0-0s');
    expect(pickClipType((type) => type === 'video/webm;codecs=vp9')).toEqual({
      mimeType: 'video/webm;codecs=vp9',
      extension: 'webm',
    });
    expect(pickClipType((type) => type.startsWith('video/mp4'))?.extension).toBe('mp4');
    expect(pickClipType(() => true)).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' }); // WebM before MP4
    expect(pickClipType(() => false)).toBeNull();
    expect(CLIP_SECONDS).toBe(10);
  });
});
