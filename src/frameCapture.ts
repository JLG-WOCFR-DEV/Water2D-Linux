/** Capture d’image G13 : readback WebGPU, PNG via canvas 2D (pas le canvas WebGPU). */

export const CAPTURE_WIDTH = 1280;
export const CAPTURE_HEIGHT = 720;
export const THUMB_WIDTH = 320;
export const THUMB_HEIGHT = 180;

export type FramePixels = {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
};

export function pngMagicOk(bytes: Uint8Array): boolean {
  return bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47;
}

export function isPngDataUrl(value: string | null | undefined): boolean {
  if (!value || !value.startsWith('data:image/png;base64,')) return false;
  try {
    const bin = atob(value.slice('data:image/png;base64,'.length).slice(0, 16));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return pngMagicOk(bytes);
  } catch {
    return false;
  }
}

export function downsampleRgba(src: FramePixels, width: number, height: number): FramePixels {
  const tw = Math.max(1, width | 0);
  const th = Math.max(1, height | 0);
  const rgba = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y + 0.5) * src.height / th));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x + 0.5) * src.width / tw));
      const si = (sy * src.width + sx) * 4;
      const di = (y * tw + x) * 4;
      rgba[di] = src.rgba[si];
      rgba[di + 1] = src.rgba[si + 1];
      rgba[di + 2] = src.rgba[si + 2];
      rgba[di + 3] = 255;
    }
  }
  return { rgba, width: tw, height: th };
}

export function letterboxRgba(src: FramePixels, width: number, height: number): FramePixels {
  const tw = Math.max(1, width | 0);
  const th = Math.max(1, height | 0);
  const scale = Math.min(tw / src.width, th / src.height);
  const dw = Math.max(1, Math.round(src.width * scale));
  const dh = Math.max(1, Math.round(src.height * scale));
  const fitted = downsampleRgba(src, dw, dh);
  const rgba = new Uint8ClampedArray(tw * th * 4);
  const ox = Math.floor((tw - dw) / 2);
  const oy = Math.floor((th - dh) / 2);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 8; rgba[i + 1] = 14; rgba[i + 2] = 18; rgba[i + 3] = 255;
  }
  for (let y = 0; y < dh; y++) {
    const dest = ((oy + y) * tw + ox) * 4;
    const srcRow = y * dw * 4;
    rgba.set(fitted.rgba.subarray(srcRow, srcRow + dw * 4), dest);
  }
  return { rgba, width: tw, height: th };
}

export function compositeCaptureUi(src: FramePixels, hud: string): FramePixels {
  const out = new Uint8ClampedArray(src.rgba);
  const bar = Math.min(56, Math.max(36, Math.round(src.height * 0.08)));
  for (let y = 0; y < bar; y++) {
    for (let x = 0; x < src.width; x++) {
      const i = (y * src.width + x) * 4;
      out[i] = Math.round(out[i] * 0.28 + 20);
      out[i + 1] = Math.round(out[i + 1] * 0.28 + 36);
      out[i + 2] = Math.round(out[i + 2] * 0.28 + 46);
      out[i + 3] = 255;
    }
  }
  void hud;
  return { rgba: out, width: src.width, height: src.height };
}

export function rgbaToPngDataUrl(pixels: FramePixels): string {
  if (typeof document === 'undefined') {
    throw new Error('rgbaToPngDataUrl exige un canvas 2D');
  }
  const cnv = document.createElement('canvas');
  cnv.width = pixels.width;
  cnv.height = pixels.height;
  const ctx = cnv.getContext('2d');
  if (!ctx) throw new Error('canvas 2D indisponible');
  const img = ctx.createImageData(pixels.width, pixels.height);
  img.data.set(pixels.rgba);
  ctx.putImageData(img, 0, 0);
  return cnv.toDataURL('image/png');
}

export function encodeCapturePng(pixels: FramePixels, ui?: { hud: string }): string {
  const framed = letterboxRgba(pixels, CAPTURE_WIDTH, CAPTURE_HEIGHT);
  if (!ui) return rgbaToPngDataUrl(framed);
  if (typeof document === 'undefined') {
    throw new Error('encodeCapturePng exige un canvas 2D');
  }
  const cnv = document.createElement('canvas');
  cnv.width = framed.width;
  cnv.height = framed.height;
  const ctx = cnv.getContext('2d');
  if (!ctx) throw new Error('canvas 2D indisponible');
  const img = ctx.createImageData(framed.width, framed.height);
  img.data.set(framed.rgba);
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = 'rgba(20, 36, 46, 0.92)';
  ctx.fillRect(0, 0, framed.width, 52);
  ctx.fillStyle = '#e8f4f8';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('Water2D', 16, 32);
  ctx.fillStyle = 'rgba(20, 36, 46, 0.88)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(12, 64, Math.min(420, framed.width - 24), 28, 14);
  else ctx.rect(12, 64, Math.min(420, framed.width - 24), 28);
  ctx.fill();
  ctx.fillStyle = '#e8f4f8';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText((ui.hud || 'Bac').slice(0, 64), 24, 83);
  return cnv.toDataURL('image/png');
}

export function readGpuTextureRgba(device: GPUDevice, texture: GPUTexture): Promise<FramePixels> {
  return readGpuFrameRgba(device, texture.width, texture.height, texture.format, () => texture);
}

/** Encode the final frame and its copy synchronously after staging allocation. */
export async function readGpuFrameRgba(
  device: GPUDevice, width: number, height: number, format: GPUTextureFormat,
  encodeFrame: (encoder: GPUCommandEncoder) => GPUTexture,
): Promise<FramePixels> {
  const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  let mapped = false;
  try {
    const enc = device.createCommandEncoder();
    const texture = encodeFrame(enc);
    enc.copyTextureToBuffer({ texture }, { buffer, bytesPerRow, rowsPerImage: height }, [width, height]);
    device.queue.submit([enc.finish()]);
    await device.queue.onSubmittedWorkDone();
    await buffer.mapAsync(GPUMapMode.READ);
    mapped = true;
    const raw = new Uint8Array(buffer.getMappedRange());
    const rgba = new Uint8ClampedArray(width * height * 4);
    const bgra = format.startsWith('bgra');
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const so = y * bytesPerRow + x * 4;
        const di = (y * width + x) * 4;
        rgba[di] = bgra ? raw[so + 2] : raw[so];
        rgba[di + 1] = raw[so + 1];
        rgba[di + 2] = bgra ? raw[so] : raw[so + 2];
        rgba[di + 3] = 255;
      }
    }
    return { rgba, width, height };
  } finally {
    try { if (mapped) buffer.unmap(); }
    finally { buffer.destroy(); }
  }
}

export function downloadPngDataUrl(filename: string, dataUrl: string): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function captureFilename(kind: 'scene' | 'ui', now = Date.now()): string {
  return kind === 'ui' ? `water2d-ui-${now}.png` : `water2d-${now}.png`;
}
