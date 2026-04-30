/**
 * ImageProcessor.ts
 *
 * Handles:
 *  - Perspective correction (de-skew) of detected marker
 *  - Orientation correction (rotate to canonical upright)
 *  - Resize to exactly 300×300 px for display
 *
 * Runs in JS thread; uses canvas-style pixel manipulation via typed arrays.
 * The actual drawing to canvas for display is done in React Native Skia.
 */

import { Quad, Point } from './MarkerDetector';

// ─── Bilinear sampling ────────────────────────────────────────────────────────

function bilinearSample(
  data: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number
): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, width - 1);
  const y1 = Math.min(y0 + 1, height - 1);
  const fx = x - x0;
  const fy = y - y0;

  const v00 = data[y0 * width + x0];
  const v10 = data[y0 * width + x1];
  const v01 = data[y1 * width + x0];
  const v11 = data[y1 * width + x1];

  return (
    v00 * (1 - fx) * (1 - fy) +
    v10 * fx * (1 - fy) +
    v01 * (1 - fx) * fy +
    v11 * fx * fy
  );
}

// ─── Perspective warp ─────────────────────────────────────────────────────────

/**
 * Warp the region defined by `quad` from `srcGray` into a square output.
 * Uses inverse bilinear mapping (output → input lookup).
 */
export function warpPerspective(
  srcGray: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  quad: Quad,
  outSize: number
): Uint8Array {
  const out = new Uint8Array(outSize * outSize);
  const { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } = quad;

  for (let oy = 0; oy < outSize; oy++) {
    for (let ox = 0; ox < outSize; ox++) {
      const tx = ox / (outSize - 1);
      const ty = oy / (outSize - 1);

      // Bilinear interpolation of quad corners
      const sx =
        (1 - tx) * (1 - ty) * tl.x +
        tx * (1 - ty) * tr.x +
        tx * ty * br.x +
        (1 - tx) * ty * bl.x;
      const sy =
        (1 - tx) * (1 - ty) * tl.y +
        tx * (1 - ty) * tr.y +
        tx * ty * br.y +
        (1 - tx) * ty * bl.y;

      const clampedX = Math.max(0, Math.min(srcWidth - 1, sx));
      const clampedY = Math.max(0, Math.min(srcHeight - 1, sy));

      out[oy * outSize + ox] = Math.round(bilinearSample(srcGray, srcWidth, srcHeight, clampedX, clampedY));
    }
  }
  return out;
}

// ─── Rotation ─────────────────────────────────────────────────────────────────

/**
 * Rotate a square grayscale image by 0/90/180/270 degrees.
 * Returns a new pixel buffer.
 */
export function rotateImage(
  src: Uint8Array,
  size: number,
  degrees: 0 | 90 | 180 | 270
): Uint8Array {
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sx: number, sy: number;
      switch (degrees) {
        case 0:
          sx = x; sy = y;
          break;
        case 90:
          // Rotate CW 90: (x,y) → (size-1-y, x)
          sx = size - 1 - y;
          sy = x;
          break;
        case 180:
          sx = size - 1 - x;
          sy = size - 1 - y;
          break;
        case 270:
          // Rotate CCW 90 (CW 270): (x,y) → (y, size-1-x)
          sx = y;
          sy = size - 1 - x;
          break;
        default:
          sx = x; sy = y;
      }
      out[y * size + x] = src[sy * size + sx];
    }
  }
  return out;
}

// ─── Resize (nearest-neighbor) ────────────────────────────────────────────────

export function resizeGray(
  src: Uint8Array,
  srcSize: number,
  dstSize: number
): Uint8Array {
  const out = new Uint8Array(dstSize * dstSize);
  const ratio = srcSize / dstSize;
  for (let y = 0; y < dstSize; y++) {
    for (let x = 0; x < dstSize; x++) {
      const sx = Math.min(srcSize - 1, Math.floor(x * ratio));
      const sy = Math.min(srcSize - 1, Math.floor(y * ratio));
      out[y * dstSize + x] = src[sy * srcSize + sx];
    }
  }
  return out;
}

// ─── Gray → RGBA ──────────────────────────────────────────────────────────────

export function grayToRGBA(gray: Uint8Array): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(gray.length * 4);
  for (let i = 0; i < gray.length; i++) {
    rgba[i * 4] = gray[i];
    rgba[i * 4 + 1] = gray[i];
    rgba[i * 4 + 2] = gray[i];
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

// ─── Full pipeline ────────────────────────────────────────────────────────────

/**
 * Given a detected marker result, extract and normalize it to a 300×300 image.
 *
 * @param srcGray - full frame grayscale buffer
 * @param srcWidth
 * @param srcHeight
 * @param quad - detected quad corners
 * @param rotationDeg - orientation correction angle
 * @returns 300×300 grayscale pixel buffer (upright marker)
 */
export function extractAndNormalize(
  srcGray: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  quad: Quad,
  rotationDeg: number
): Uint8Array {
  // Step 1: Warp to square (intermediate size for quality)
  const WARP_SIZE = 400;
  const warped = warpPerspective(srcGray, srcWidth, srcHeight, quad, WARP_SIZE);

  // Step 2: Apply orientation correction
  const validDeg = ([0, 90, 180, 270].includes(rotationDeg) ? rotationDeg : 0) as 0 | 90 | 180 | 270;
  const rotated = rotateImage(warped, WARP_SIZE, validDeg);

  // Step 3: Resize to exactly 300×300
  const TARGET = 300;
  const resized = resizeGray(rotated, WARP_SIZE, TARGET);

  return resized;
}

// ─── Convert to base64 PNG (for display in React Native Image component) ──────

/**
 * Convert 300×300 grayscale to a base64 PNG data URL.
 * This runs on the JS thread (not a worklet).
 * Uses a minimal PNG encoder.
 */
export function grayToPngBase64(gray: Uint8Array, size: number): string {
  // Build raw PNG from scratch (no canvas available in React Native)
  const width = size;
  const height = size;

  // PNG signature
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];

  // IHDR chunk
  const ihdr = buildPNGChunk('IHDR', [
    ...uint32Bytes(width),
    ...uint32Bytes(height),
    8,  // bit depth
    0,  // color type = grayscale
    0,  // compression method
    0,  // filter method
    0,  // interlace method
  ]);

  // IDAT chunk (raw pixel data with filter bytes)
  const rawRows: number[] = [];
  for (let y = 0; y < height; y++) {
    rawRows.push(0); // filter type None
    for (let x = 0; x < width; x++) {
      rawRows.push(gray[y * width + x]);
    }
  }
  const compressed = deflateRaw(new Uint8Array(rawRows));
  const idat = buildPNGChunk('IDAT', Array.from(compressed));

  // IEND chunk
  const iend = buildPNGChunk('IEND', []);

  const pngBytes = new Uint8Array([...sig, ...ihdr, ...idat, ...iend]);
  return 'data:image/png;base64,' + uint8ArrayToBase64(pngBytes);
}

// ─── Minimal PNG helpers ──────────────────────────────────────────────────────

function uint32Bytes(n: number): number[] {
  return [(n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function buildPNGChunk(type: string, data: number[]): number[] {
  const typeBytes = type.split('').map(c => c.charCodeAt(0));
  const length = uint32Bytes(data.length);
  const crcInput = [...typeBytes, ...data];
  const crc = crc32(crcInput);
  return [...length, ...typeBytes, ...data, ...uint32Bytes(crc)];
}

function crc32(data: number[]): number {
  const table = makeCRCTable();
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

let _crcTable: number[] | null = null;
function makeCRCTable(): number[] {
  if (_crcTable) return _crcTable;
  _crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    _crcTable[n] = c;
  }
  return _crcTable;
}

/** Minimal zlib deflate (store method — no compression, valid for PNG) */
function deflateRaw(data: Uint8Array): Uint8Array {
  // zlib header: CMF=0x78 (deflate, window 32k), FLG=0x01 (no dict, check bits)
  const cmf = 0x78;
  const flg = 0x01; // (cmf*256 + flg) % 31 == 0 → (0x7801) % 31 = 0? let's compute
  // 0x7801 = 30721; 30721 % 31 = 30721 - 991*31 = 30721 - 30721 = 0 ✓

  const chunks: number[] = [cmf, flg];

  // DEFLATE non-compressed blocks (BTYPE=00)
  const BLOCK_SIZE = 65535;
  for (let offset = 0; offset < data.length; offset += BLOCK_SIZE) {
    const end = Math.min(offset + BLOCK_SIZE, data.length);
    const blockData = data.slice(offset, end);
    const isLast = end === data.length ? 1 : 0;
    const len = blockData.length;
    const nlen = (~len) & 0xffff;

    chunks.push(isLast); // BFINAL | BTYPE=00
    chunks.push(len & 0xff, (len >> 8) & 0xff);
    chunks.push(nlen & 0xff, (nlen >> 8) & 0xff);
    chunks.push(...blockData);
  }

  // Adler-32 checksum
  let a = 1, b = 0;
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  const adler = (b << 16) | a;
  chunks.push(...uint32Bytes(adler));

  return new Uint8Array(chunks);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    result += chars[b0 >> 2];
    result += chars[((b0 & 3) << 4) | (b1 >> 4)];
    result += i + 1 < len ? chars[((b1 & 0xf) << 2) | (b2 >> 6)] : '=';
    result += i + 2 < len ? chars[b2 & 0x3f] : '=';
  }
  return result;
}
