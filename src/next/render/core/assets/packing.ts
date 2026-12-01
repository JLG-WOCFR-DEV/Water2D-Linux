/**
 * A4: lossless re-arrangements that let gzip shrink two binary assets further, applied by the production build
 * (vite.config.ts) and undone in the browser (fetchBinary.ts) before the usual parsers run:
 *
 * - kind 1, Radiance panorama: the RGBE bytes as four planes (R, G, B, E), each row coded as differences from the
 *   pixel on its left; unpacked as a flat-scanline Radiance file with the source header, which `decodeRgbe` reads to
 *   the same values as the source's run-length scanlines.
 * - kind 2, baked shapes (SDF2): the 16-bit distances coded as differences along x, low bytes then high bytes; the
 *   rest verbatim. Unpacked to the source file byte for byte.
 *
 * Container: 'W2PK', kind (u8), then the payload. Pure functions, no DOM: the build runs them in Node.
 */
export const PACK_MAGIC = 'W2PK';
export const PACK_RGBE = 1;
export const PACK_SDF = 2;

const ascii = (bytes: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...bytes.subarray(from, from + length));

export function isPacked(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && ascii(bytes, 0, 4) === PACK_MAGIC;
}

function container(kind: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + payload.length);
  out.set(
    [...PACK_MAGIC].map((c) => c.charCodeAt(0)),
    0,
  );
  out[4] = kind;
  out.set(payload, 5);
  return out;
}

/** Header of a Radiance file up to and including its resolution line, and the size it gives. */
function rgbeHeader(bytes: Uint8Array): { end: number; width: number; height: number } {
  let offset = 0,
    blank = false;
  while (!blank) {
    const end = bytes.indexOf(0x0a, offset);
    if (end < 0) throw new Error('Truncated HDR header');
    blank = end === offset && offset > 0;
    offset = end + 1;
  }
  const end = bytes.indexOf(0x0a, offset);
  const size = /^-Y (\d+) \+X (\d+)$/.exec(ascii(bytes, offset, end - offset).trim());
  if (end < 0 || !size) throw new Error('Unsupported HDR orientation');
  return { end: end + 1, height: Number(size[1]), width: Number(size[2]) };
}

/** The RGBE bytes of every pixel, row by row, from run-length or flat scanlines. */
function rgbePixels(bytes: Uint8Array, start: number, width: number, height: number): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  let offset = start;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    if (
      width >= 8 &&
      width < 32768 &&
      bytes[offset] === 2 &&
      bytes[offset + 1] === 2 &&
      ((bytes[offset + 2] << 8) | bytes[offset + 3]) === width
    ) {
      offset += 4;
      for (let channel = 0; channel < 4; channel++) {
        for (let x = 0; x < width;) {
          let count = bytes[offset++];
          // A truncated file or an empty run would never advance x.
          if (offset >= bytes.length || count === 0 || x + (count > 128 ? count - 128 : count) > width)
            throw new Error('Invalid HDR run');
          if (count > 128) {
            count -= 128;
            const value = bytes[offset++];
            for (let k = 0; k < count; k++) pixels[row + x++ * 4 + channel] = value;
          } else for (let k = 0; k < count; k++) pixels[row + x++ * 4 + channel] = bytes[offset++];
        }
      }
    } else {
      pixels.set(bytes.subarray(offset, offset + width * 4), row);
      offset += width * 4;
    }
    if (offset > bytes.length) throw new Error('Truncated HDR data');
  }
  return pixels;
}

export function packRgbe(file: Uint8Array): Uint8Array {
  const { end, width, height } = rgbeHeader(file),
    pixels = rgbePixels(file, end, width, height);
  // A flat scanline whose first pixel reads as a run-length marker would decode differently: refuse, keep the source.
  for (let y = 0; y < height; y++) {
    const p = y * width * 4;
    if (pixels[p] === 2 && pixels[p + 1] === 2 && ((pixels[p + 2] << 8) | pixels[p + 3]) === width)
      throw new Error('Scanline starts like a run-length marker');
  }
  const payload = new Uint8Array(4 + end + width * height * 4),
    view = new DataView(payload.buffer);
  view.setUint32(0, end, true);
  payload.set(file.subarray(0, end), 4);
  const planes = 4 + end;
  for (let channel = 0; channel < 4; channel++)
    for (let y = 0; y < height; y++) {
      let previous = 0;
      for (let x = 0; x < width; x++) {
        const value = pixels[(y * width + x) * 4 + channel];
        payload[planes + (channel * height + y) * width + x] = (value - previous) & 255;
        previous = value;
      }
    }
  return container(PACK_RGBE, payload);
}

function unpackRgbe(payload: Uint8Array): Uint8Array {
  const headerLength = new DataView(payload.buffer, payload.byteOffset).getUint32(0, true),
    header = payload.subarray(4, 4 + headerLength);
  const { width, height } = rgbeHeader(header),
    planes = 4 + headerLength;
  if (payload.length !== planes + width * height * 4) throw new Error('Invalid packed HDR');
  const file = new Uint8Array(headerLength + width * height * 4);
  file.set(header, 0);
  for (let channel = 0; channel < 4; channel++)
    for (let y = 0; y < height; y++) {
      let value = 0;
      for (let x = 0; x < width; x++) {
        value = (value + payload[planes + (channel * height + y) * width + x]) & 255;
        file[headerLength + (y * width + x) * 4 + channel] = value;
      }
    }
  return file;
}

/** SDF2 layout (render/core/bodies/visuals.ts parseBakedBodies): 20-byte header, n³·count u16 distances, then the rest. */
function sdfCells(file: Uint8Array): { n: number; cells: number } {
  if (file.length < 20 || ascii(file, 0, 4) !== 'SDF2') throw new Error('Not a baked body file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength),
    n = view.getUint32(4, true),
    count = view.getUint32(8, true);
  const cells = n ** 3 * count;
  if (!(n >= 4 && n <= 256 && count >= 1 && count <= 16) || file.length < 20 + cells * 2)
    throw new Error('Invalid baked body file');
  return { n, cells };
}

export function packSdf(file: Uint8Array): Uint8Array {
  const { n, cells } = sdfCells(file),
    view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const out = new Uint8Array(file.length);
  out.set(file.subarray(0, 20), 0);
  let previous = 0;
  for (let i = 0; i < cells; i++) {
    if (i % n === 0) previous = 0;
    const value = view.getUint16(20 + 2 * i, true),
      delta = (value - previous) & 0xffff;
    previous = value;
    out[20 + i] = delta & 255;
    out[20 + cells + i] = delta >> 8;
  }
  out.set(file.subarray(20 + 2 * cells), 20 + 2 * cells);
  return container(PACK_SDF, out);
}

function unpackSdf(payload: Uint8Array): Uint8Array {
  const { n, cells } = sdfCells(payload),
    file = new Uint8Array(payload.length),
    view = new DataView(file.buffer);
  file.set(payload.subarray(0, 20), 0);
  let value = 0;
  for (let i = 0; i < cells; i++) {
    if (i % n === 0) value = 0;
    value = (value + (payload[20 + i] | (payload[20 + cells + i] << 8))) & 0xffff;
    view.setUint16(20 + 2 * i, value, true);
  }
  file.set(payload.subarray(20 + 2 * cells), 20 + 2 * cells);
  return file;
}

/** The source-format bytes of a packed asset; anything else is returned as is. */
export function unpackAsset(bytes: Uint8Array): Uint8Array {
  if (!isPacked(bytes)) return bytes;
  const payload = bytes.subarray(5);
  if (bytes[4] === PACK_RGBE) return unpackRgbe(payload);
  if (bytes[4] === PACK_SDF) return unpackSdf(payload);
  throw new Error(`Unknown packed asset kind ${bytes[4]}`);
}
