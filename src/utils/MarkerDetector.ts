/**
 * MarkerDetector.ts
 *
 * Detection logic for two custom markers:
 *
 * MARKER 1: 140×140 solid black square border (~20px thick),
 *           with a 20×20 black square in the top-left interior corner.
 *           The small square acts as an orientation reference.
 *
 * MARKER 2: 160×160 square. Solid lines on bottom + left sides.
 *           Dashed lines on top + right sides (approx 8 equal dashes).
 *           No interior marker — orientation determined by dash vs solid sides.
 *
 * Detection pipeline (runs in JS thread via frame processor worklet):
 *   1. Grayscale conversion
 *   2. Adaptive threshold → binary image
 *   3. Contour finding (connected components / border following)
 *   4. Filter by: area, aspect ratio (≈1:1), convexity
 *   5. For each candidate quad:
 *        a. Extract perspective-corrected patch (warp to 200×200)
 *        b. Run marker-specific template checks
 *        c. Determine orientation from reference feature
 *   6. Return bounding quad + rotation angle
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Point {
  x: number;
  y: number;
}

export interface Quad {
  topLeft: Point;
  topRight: Point;
  bottomRight: Point;
  bottomLeft: Point;
}

export interface DetectionResult {
  found: boolean;
  markerType?: 1 | 2;
  quad?: Quad;
  rotationDeg?: number; // 0, 90, 180, 270
  confidence?: number;
}

// ─── Constants ─────────────────────────────────────────────────────────────────

const MARKER1_BORDER_RATIO = 20 / 140; // border thickness / total size ≈ 0.143
const MARKER1_INNER_SQUARE_RATIO = 20 / 140; // inner square size / total ≈ 0.143
const MARKER1_INNER_OFFSET_RATIO = 20 / 140; // inner square offset from inside edge

const MARKER2_SIZE = 160;
const MARKER2_DASH_COUNT = 8; // dashes on top and right edges

// Minimum area as fraction of frame
const MIN_AREA_FRACTION = 0.005;
const MAX_AREA_FRACTION = 0.9;

// ─── Math helpers ─────────────────────────────────────────────────────────────

export function distance(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

export function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

export function convexHull(points: Point[]): Point[] {
  const n = points.length;
  if (n < 3) return points;
  const sorted = [...points].sort((a, b) => a.x !== b.x ? a.x - b.x : a.y - b.y);
  const hull: Point[] = [];
  for (let i = 0; i < n; i++) {
    while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], sorted[i]) <= 0) {
      hull.pop();
    }
    hull.push(sorted[i]);
  }
  const lower = hull.length;
  for (let i = n - 2; i >= 0; i--) {
    while (hull.length > lower && cross(hull[hull.length - 2], hull[hull.length - 1], sorted[i]) <= 0) {
      hull.pop();
    }
    hull.push(sorted[i]);
  }
  hull.pop();
  return hull;
}

export function polygonArea(pts: Point[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += pts[i].x * pts[j].y;
    area -= pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

export function aspectRatio(quad: Quad): number {
  const w = (distance(quad.topLeft, quad.topRight) + distance(quad.bottomLeft, quad.bottomRight)) / 2;
  const h = (distance(quad.topLeft, quad.bottomLeft) + distance(quad.topRight, quad.bottomRight)) / 2;
  return w > h ? w / h : h / w;
}

/** Approximate polygon with Douglas-Peucker */
export function approxPoly(contour: Point[], epsilon: number): Point[] {
  if (contour.length <= 2) return contour;
  let maxDist = 0;
  let maxIdx = 0;
  const start = contour[0];
  const end = contour[contour.length - 1];
  const lineLen = distance(start, end);

  for (let i = 1; i < contour.length - 1; i++) {
    let d: number;
    if (lineLen === 0) {
      d = distance(contour[i], start);
    } else {
      const t = ((contour[i].x - start.x) * (end.x - start.x) + (contour[i].y - start.y) * (end.y - start.y)) / (lineLen * lineLen);
      const tClamped = Math.max(0, Math.min(1, t));
      const proj = { x: start.x + tClamped * (end.x - start.x), y: start.y + tClamped * (end.y - start.y) };
      d = distance(contour[i], proj);
    }
    if (d > maxDist) { maxDist = d; maxIdx = i; }
  }

  if (maxDist > epsilon) {
    const left = approxPoly(contour.slice(0, maxIdx + 1), epsilon);
    const right = approxPoly(contour.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

// ─── Perspective transform (simplified 4-point) ────────────────────────────────

/**
 * Given 4 source corners and destination size, compute perspective matrix.
 * Returns a function that maps (x,y) in destination → (u,v) in source.
 */
export function buildPerspectiveMapper(
  src: [Point, Point, Point, Point],
  dstSize: number
): (x: number, y: number) => Point {
  // Map corners: TL→(0,0), TR→(N,0), BR→(N,N), BL→(0,N)
  const [tl, tr, br, bl] = src;
  const N = dstSize;

  // Simple bilinear interpolation (good enough for near-planar markers)
  return (x: number, y: number): Point => {
    const tx = x / N;
    const ty = y / N;
    const u =
      (1 - tx) * (1 - ty) * tl.x +
      tx * (1 - ty) * tr.x +
      tx * ty * br.x +
      (1 - tx) * ty * bl.x;
    const v =
      (1 - tx) * (1 - ty) * tl.y +
      tx * (1 - ty) * tr.y +
      tx * ty * br.y +
      (1 - tx) * ty * bl.y;
    return { x: Math.round(u), y: Math.round(v) };
  };
}

// ─── Grayscale & Threshold ─────────────────────────────────────────────────────

/** Convert RGBA pixel array to grayscale */
export function toGrayscale(data: Uint8Array, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    gray[i] = (0.299 * r + 0.587 * g + 0.114 * b) | 0;
  }
  return gray;
}

/** Adaptive threshold using local mean (block size = blockSize, constant C) */
export function adaptiveThreshold(
  gray: Uint8Array,
  width: number,
  height: number,
  blockSize: number = 31,
  C: number = 8
): Uint8Array {
  const binary = new Uint8Array(width * height);
  const half = Math.floor(blockSize / 2);

  // Use integral image for fast local mean
  const integral = new Int32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      integral[(y + 1) * (width + 1) + (x + 1)] =
        gray[y * width + x] +
        integral[y * (width + 1) + (x + 1)] +
        integral[(y + 1) * (width + 1) + x] -
        integral[y * (width + 1) + x];
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const x1 = Math.max(0, x - half);
      const y1 = Math.max(0, y - half);
      const x2 = Math.min(width - 1, x + half);
      const y2 = Math.min(height - 1, y + half);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[(y2 + 1) * (width + 1) + (x2 + 1)] -
        integral[y1 * (width + 1) + (x2 + 1)] -
        integral[(y2 + 1) * (width + 1) + x1] +
        integral[y1 * (width + 1) + x1];
      const mean = sum / count;
      binary[y * width + x] = gray[y * width + x] < mean - C ? 0 : 255;
    }
  }
  return binary;
}

// ─── Connected Components (simple flood-fill based) ───────────────────────────

interface Component {
  pixels: Point[];
  minX: number; maxX: number;
  minY: number; maxY: number;
}

export function findBlackComponents(
  binary: Uint8Array,
  width: number,
  height: number,
  minSize: number = 100
): Component[] {
  const visited = new Uint8Array(width * height);
  const components: Component[] = [];

  for (let startY = 0; startY < height; startY++) {
    for (let startX = 0; startX < width; startX++) {
      const idx = startY * width + startX;
      if (binary[idx] !== 0 || visited[idx]) continue;

      // BFS flood fill
      const pixels: Point[] = [];
      const queue: number[] = [idx];
      visited[idx] = 1;
      let minX = startX, maxX = startX, minY = startY, maxY = startY;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cx = cur % width;
        const cy = (cur / width) | 0;
        pixels.push({ x: cx, y: cy });
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          cur - 1, cur + 1,
          cur - width, cur + width
        ];
        for (const n of neighbors) {
          if (n >= 0 && n < width * height && !visited[n] && binary[n] === 0) {
            visited[n] = 1;
            queue.push(n);
          }
        }
      }

      if (pixels.length >= minSize) {
        components.push({ pixels, minX, maxX, minY, maxY });
      }
    }
  }
  return components;
}

// ─── Quad extraction from component ──────────────────────────────────────────

export function componentToQuad(comp: Component): Quad | null {
  const hull = convexHull(comp.pixels);
  if (hull.length < 4) return null;

  const perimeter = hull.reduce((sum, p, i) => sum + distance(p, hull[(i + 1) % hull.length]), 0);
  const epsilon = 0.02 * perimeter;
  const approx = approxPoly(hull, epsilon);

  if (approx.length < 4 || approx.length > 6) return null;

  // Find 4 extreme corners
  const corners = approx.slice(0, 4);
  // Sort corners: top-left, top-right, bottom-right, bottom-left
  const center = corners.reduce((acc, p) => ({ x: acc.x + p.x / 4, y: acc.y + p.y / 4 }), { x: 0, y: 0 });

  const tl = corners.reduce((best, p) => (p.x - center.x) + (p.y - center.y) < (best.x - center.x) + (best.y - center.y) ? p : best);
  const br = corners.reduce((best, p) => (p.x - center.x) + (p.y - center.y) > (best.x - center.x) + (best.y - center.y) ? p : best);
  const tr = corners.reduce((best, p) => p !== tl && p !== br && (p.x - center.x) - (p.y - center.y) > (best.x - center.x) - (best.y - center.y) ? p : best);
  const bl = corners.reduce((best, p) => p !== tl && p !== br && p !== tr ? p : best);

  return { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl };
}

// ─── Marker 1 Validation ──────────────────────────────────────────────────────

/**
 * Validate Marker 1 in a warped binary patch (200×200).
 * Checks:
 *   - Thick solid border (all 4 sides ~14% of size)
 *   - Small solid square in one corner (top-left = 0°)
 *   - Interior mostly white
 *
 * Returns { valid, rotationDeg } or null
 */
export function validateMarker1(
  patch: Uint8Array,
  size: number
): { valid: boolean; rotationDeg: number } {
  const borderW = Math.round(size * MARKER1_BORDER_RATIO);
  const innerSq = Math.round(size * MARKER1_INNER_SQUARE_RATIO);
  const offset = borderW; // inner square starts at border edge

  // Check border darkness (sample border regions)
  const borderDark = checkRegionDark(patch, size, 0, 0, size, borderW, 0.7) &&     // top
                     checkRegionDark(patch, size, 0, size - borderW, size, size, 0.7) && // bottom
                     checkRegionDark(patch, size, 0, 0, borderW, size, 0.7) &&     // left
                     checkRegionDark(patch, size, size - borderW, 0, size, size, 0.7);  // right

  if (!borderDark) return { valid: false, rotationDeg: 0 };

  // Check interior mostly white (center region)
  const interiorLight = checkRegionLight(patch, size, borderW + innerSq + 5, borderW + innerSq + 5,
    size - borderW - 5, size - borderW - 5, 0.6);
  if (!interiorLight) return { valid: false, rotationDeg: 0 };

  // Check which corner has the small black square (determines orientation)
  const corners = [
    { rot: 0,   x: offset, y: offset },                        // TL
    { rot: 90,  x: size - offset - innerSq, y: offset },       // TR
    { rot: 180, x: size - offset - innerSq, y: size - offset - innerSq }, // BR
    { rot: 270, x: offset, y: size - offset - innerSq },       // BL
  ];

  for (const { rot, x, y } of corners) {
    if (checkRegionDark(patch, size, x, y, x + innerSq, y + innerSq, 0.6)) {
      // Verify other corners are NOT dark in that region
      const othersDark = corners
        .filter(c => c.rot !== rot)
        .filter(c => checkRegionDark(patch, size, c.x, c.y, c.x + innerSq, c.y + innerSq, 0.5));
      if (othersDark.length === 0) {
        return { valid: true, rotationDeg: rot };
      }
    }
  }

  return { valid: false, rotationDeg: 0 };
}

// ─── Marker 2 Validation ──────────────────────────────────────────────────────

/**
 * Validate Marker 2 in a warped binary patch.
 * Checks:
 *   - Two solid sides (bottom + left) — continuous black line
 *   - Two dashed sides (top + right) — alternating black/white pattern
 *   - Interior mostly white
 *
 * Orientation determined by which sides are solid vs dashed.
 */
export function validateMarker2(
  patch: Uint8Array,
  size: number
): { valid: boolean; rotationDeg: number } {
  const borderW = Math.round(size * 0.08); // ~8% border

  // Sample each side for solid vs dashed
  const topSolid    = isSideSolid(patch, size, 'top', borderW);
  const bottomSolid = isSideSolid(patch, size, 'bottom', borderW);
  const leftSolid   = isSideSolid(patch, size, 'left', borderW);
  const rightSolid  = isSideSolid(patch, size, 'right', borderW);

  const topDash    = isSideDashed(patch, size, 'top', borderW);
  const bottomDash = isSideDashed(patch, size, 'bottom', borderW);
  const leftDash   = isSideDashed(patch, size, 'left', borderW);
  const rightDash  = isSideDashed(patch, size, 'right', borderW);

  // Marker 2 reference: solid=bottom,left  dashed=top,right → 0°
  const orientations = [
    { rot: 0,   solidA: 'bottom', solidB: 'left',  dashA: 'top',    dashB: 'right' },
    { rot: 90,  solidA: 'left',   solidB: 'top',   dashA: 'bottom', dashB: 'right' },
    { rot: 180, solidA: 'top',    solidB: 'right',  dashA: 'bottom', dashB: 'left' },
    { rot: 270, solidA: 'right',  solidB: 'bottom', dashA: 'top',    dashB: 'left' },
  ];

  const solidMap = { top: topSolid, bottom: bottomSolid, left: leftSolid, right: rightSolid };
  const dashMap  = { top: topDash,  bottom: bottomDash,  left: leftDash,  right: rightDash };

  for (const o of orientations) {
    if (
      solidMap[o.solidA as keyof typeof solidMap] &&
      solidMap[o.solidB as keyof typeof solidMap] &&
      dashMap[o.dashA as keyof typeof dashMap] &&
      dashMap[o.dashB as keyof typeof dashMap]
    ) {
      return { valid: true, rotationDeg: o.rot };
    }
  }

  return { valid: false, rotationDeg: 0 };
}

// ─── Side analysis helpers ────────────────────────────────────────────────────

type Side = 'top' | 'bottom' | 'left' | 'right';

function getSidePixels(patch: Uint8Array, size: number, side: Side, borderW: number): number[] {
  const pixels: number[] = [];
  const strip = Math.min(borderW, 4);

  if (side === 'top') {
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < strip; y++) {
        pixels.push(patch[y * size + x]);
      }
    }
  } else if (side === 'bottom') {
    for (let x = 0; x < size; x++) {
      for (let y = size - strip; y < size; y++) {
        pixels.push(patch[y * size + x]);
      }
    }
  } else if (side === 'left') {
    for (let x = 0; x < strip; x++) {
      for (let y = 0; y < size; y++) {
        pixels.push(patch[y * size + x]);
      }
    }
  } else {
    for (let x = size - strip; x < size; x++) {
      for (let y = 0; y < size; y++) {
        pixels.push(patch[y * size + x]);
      }
    }
  }
  return pixels;
}

function isSideSolid(patch: Uint8Array, size: number, side: Side, borderW: number): boolean {
  const pixels = getSidePixels(patch, size, side, borderW);
  const darkFraction = pixels.filter(p => p < 80).length / pixels.length;
  return darkFraction > 0.65;
}

function isSideDashed(patch: Uint8Array, size: number, side: Side, borderW: number): boolean {
  const pixels = getSidePixels(patch, size, side, borderW);
  // Look for alternating pattern: should be ~40-60% dark (not fully dark, not fully light)
  const darkFraction = pixels.filter(p => p < 80).length / pixels.length;
  if (darkFraction < 0.2 || darkFraction > 0.8) return false;

  // Count transitions (dark→light or light→dark)
  let transitions = 0;
  const stride = side === 'top' || side === 'bottom' ? 1 : borderW;
  for (let i = stride; i < pixels.length; i += stride) {
    const prev = pixels[i - stride] < 80;
    const curr = pixels[i] < 80;
    if (prev !== curr) transitions++;
  }
  // Expect ~16 transitions for 8 dashes (each dash has 2 transitions)
  return transitions >= 6;
}

// ─── Region check helpers ─────────────────────────────────────────────────────

function checkRegionDark(
  patch: Uint8Array, size: number,
  x1: number, y1: number, x2: number, y2: number,
  threshold: number
): boolean {
  let dark = 0, total = 0;
  for (let y = Math.max(0, y1); y < Math.min(size, y2); y++) {
    for (let x = Math.max(0, x1); x < Math.min(size, x2); x++) {
      if (patch[y * size + x] < 80) dark++;
      total++;
    }
  }
  return total > 0 && dark / total >= threshold;
}

function checkRegionLight(
  patch: Uint8Array, size: number,
  x1: number, y1: number, x2: number, y2: number,
  threshold: number
): boolean {
  let light = 0, total = 0;
  for (let y = Math.max(0, y1); y < Math.min(size, y2); y++) {
    for (let x = Math.max(0, x1); x < Math.min(size, x2); x++) {
      if (patch[y * size + x] > 180) light++;
      total++;
    }
  }
  return total > 0 && light / total >= threshold;
}

// ─── Main detection entry point ───────────────────────────────────────────────

/**
 * Main function called per frame.
 * @param rgbaData - raw RGBA pixel buffer
 * @param width - frame width
 * @param height - frame height
 * @param markerType - which marker to detect (1 or 2)
 */
export function detectMarker(
  rgbaData: Uint8Array,
  width: number,
  height: number,
  markerType: 1 | 2
): DetectionResult {
  const frameArea = width * height;

  // 1. Grayscale
  const gray = toGrayscale(rgbaData, width, height);

  // 2. Adaptive threshold
  const binary = adaptiveThreshold(gray, width, height, 31, 8);

  // 3. Find connected components
  const minPx = Math.floor(frameArea * MIN_AREA_FRACTION);
  const components = findBlackComponents(binary, width, height, minPx);

  // 4. For each component, try to extract a quad
  for (const comp of components) {
    const compArea = comp.pixels.length;
    if (compArea > frameArea * MAX_AREA_FRACTION) continue;

    const quad = componentToQuad(comp);
    if (!quad) continue;

    // Check aspect ratio ≈ 1:1
    if (aspectRatio(quad) > 1.3) continue;

    // 5. Warp perspective and validate
    const PATCH_SIZE = 200;
    const mapper = buildPerspectiveMapper(
      [quad.topLeft, quad.topRight, quad.bottomRight, quad.bottomLeft],
      PATCH_SIZE
    );

    const patch = new Uint8Array(PATCH_SIZE * PATCH_SIZE);
    for (let y = 0; y < PATCH_SIZE; y++) {
      for (let x = 0; x < PATCH_SIZE; x++) {
        const src = mapper(x, y);
        const sx = Math.max(0, Math.min(width - 1, src.x));
        const sy = Math.max(0, Math.min(height - 1, src.y));
        patch[y * PATCH_SIZE + x] = gray[sy * width + sx];
      }
    }

    let result: { valid: boolean; rotationDeg: number };
    if (markerType === 1) {
      result = validateMarker1(patch, PATCH_SIZE);
    } else {
      result = validateMarker2(patch, PATCH_SIZE);
    }

    if (result.valid) {
      return {
        found: true,
        markerType,
        quad,
        rotationDeg: result.rotationDeg,
        confidence: 0.9,
      };
    }
  }

  return { found: false };
}
