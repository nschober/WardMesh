import { Point2D, ROI, VisionParams } from './types';

export interface RawContourResult {
  outerContourRoiPx: Point2D[];
  holeContoursRoiPx: Point2D[][];
  trackContoursRoiPx: Point2D[][];
  roiPx: { x: number; y: number; width: number; height: number };
  appliedThreshold: number;
  cannyPreviewDataUrl: string;
  maskPreviewDataUrl: string;
  warning?: string;
}

/**
 * Separable 2D Gaussian blur on a Float32Array grayscale buffer.
 */
function gaussianBlur(
  src: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  if (sigma <= 0.25) return src.slice();

  const radius = Math.min(12, Math.max(1, Math.ceil(sigma * 2.5)));
  const kSize = radius * 2 + 1;
  const kernel = new Float32Array(kSize);
  let sum = 0;
  const twoSigmaSq = 2 * sigma * sigma;

  for (let i = -radius; i <= radius; i++) {
    const val = Math.exp(-(i * i) / twoSigmaSq);
    kernel[i + radius] = val;
    sum += val;
  }
  for (let i = 0; i < kSize; i++) kernel[i] /= sum;

  const temp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const sx = Math.min(width - 1, Math.max(0, x + k));
        acc += src[rowOff + sx] * kernel[k + radius];
      }
      temp[rowOff + x] = acc;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const sy = Math.min(height - 1, Math.max(0, y + k));
        acc += temp[sy * width + x] * kernel[k + radius];
      }
      dst[y * width + x] = acc;
    }
  }

  return dst;
}

/**
 * Full 4-stage Canny edge detector:
 * 1) Sobel Gx, Gy
 * 2) Gradient magnitude & quantized angle
 * 3) Non-Maximum Suppression (NMS)
 * 4) Double threshold + Hysteresis edge tracking
 */
function computeCannyEdges(
  gray: Float32Array,
  width: number,
  height: number,
  lowThresh: number,
  highThresh: number,
): { edges: Uint8Array; magnitude: Float32Array } {
  const len = width * height;
  const magnitude = new Float32Array(len);
  const angle = new Uint8Array(len); // 0, 1 (45), 2 (90), 3 (135)

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const tl = gray[i - width - 1];
      const tc = gray[i - width];
      const tr = gray[i - width + 1];
      const ml = gray[i - 1];
      const mr = gray[i + 1];
      const bl = gray[i + width - 1];
      const bc = gray[i + width];
      const br = gray[i + width + 1];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;

      const mag = Math.hypot(gx, gy);
      magnitude[i] = mag;

      let deg = (Math.atan2(gy, gx) * 180) / Math.PI;
      if (deg < 0) deg += 180;
      if (deg < 22.5 || deg >= 157.5) angle[i] = 0;
      else if (deg < 67.5) angle[i] = 1;
      else if (deg < 112.5) angle[i] = 2;
      else angle[i] = 3;
    }
  }

  // Non-Maximum Suppression
  const nms = new Float32Array(len);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const m = magnitude[i];
      if (m === 0) continue;
      let m1 = 0;
      let m2 = 0;
      const dir = angle[i];
      if (dir === 0) {
        m1 = magnitude[i - 1];
        m2 = magnitude[i + 1];
      } else if (dir === 1) {
        m1 = magnitude[i - width + 1];
        m2 = magnitude[i + width - 1];
      } else if (dir === 2) {
        m1 = magnitude[i - width];
        m2 = magnitude[i + width];
      } else {
        m1 = magnitude[i - width - 1];
        m2 = magnitude[i + width + 1];
      }
      if (m >= m1 && m >= m2) {
        nms[i] = m;
      }
    }
  }

  // Double threshold + Hysteresis BFS
  const edges = new Uint8Array(len); // 0 = none, 1 = weak, 2 = strong
  const stack: number[] = [];

  for (let i = 0; i < len; i++) {
    if (nms[i] >= highThresh) {
      edges[i] = 2;
      stack.push(i);
    } else if (nms[i] >= lowThresh) {
      edges[i] = 1;
    }
  }

  while (stack.length > 0) {
    const idx = stack.pop()!;
    const x = idx % width;
    const y = (idx - x) / width;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const nIdx = ny * width + nx;
        if (edges[nIdx] === 1) {
          edges[nIdx] = 2;
          stack.push(nIdx);
        }
      }
    }
  }

  for (let i = 0; i < len; i++) {
    edges[i] = edges[i] === 2 ? 1 : 0;
  }

  return { edges, magnitude };
}

/**
 * Otsu optimal binary threshold on 0..255 grayscale array.
 */
function computeOtsuThreshold(gray: Float32Array): number {
  const hist = new Uint32Array(256);
  const total = gray.length;
  for (let i = 0; i < total; i++) {
    const v = Math.min(255, Math.max(0, Math.round(gray[i])));
    hist[v]++;
  }

  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);

    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }

  return threshold;
}

function dilateMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  if (radius <= 0) return mask.slice();
  const r = Math.round(radius);
  const temp = new Uint8Array(width * height);
  const dst = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let hit = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);
      for (let sx = x0; sx <= x1; sx++) {
        if (mask[row + sx]) {
          hit = 1;
          break;
        }
      }
      temp[row + x] = hit;
    }
  }

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x++) {
      let hit = 0;
      for (let sy = y0; sy <= y1; sy++) {
        if (temp[sy * width + x]) {
          hit = 1;
          break;
        }
      }
      dst[y * width + x] = hit;
    }
  }
  return dst;
}

function erodeMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  if (radius <= 0) return mask.slice();
  const r = Math.round(radius);
  const temp = new Uint8Array(width * height);
  const dst = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let all = 1;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);
      for (let sx = x0; sx <= x1; sx++) {
        if (!mask[row + sx]) {
          all = 0;
          break;
        }
      }
      temp[row + x] = all;
    }
  }

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x++) {
      let all = 1;
      for (let sy = y0; sy <= y1; sy++) {
        if (!temp[sy * width + x]) {
          all = 0;
          break;
        }
      }
      dst[y * width + x] = all;
    }
  }
  return dst;
}

/**
 * Isolates the primary foreground object (the key) using 4-connected component labeling.
 * Prefers large interior components that do not touch the ROI perimeter.
 */
function isolatePrimaryComponent(
  mask: Uint8Array,
  width: number,
  height: number,
): { cleanMask: Uint8Array; area: number } {
  const len = width * height;
  const labels = new Int32Array(len);
  const areas: number[] = [0];
  const touchesBorder: boolean[] = [true];
  let currentLabel = 0;

  const queue = new Int32Array(len);

  for (let i = 0; i < len; i++) {
    if (mask[i] === 1 && labels[i] === 0) {
      currentLabel++;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      labels[i] = currentLabel;
      let area = 0;
      let borderHit = false;

      while (head < tail) {
        const idx = queue[head++];
        area++;
        const x = idx % width;
        const y = (idx - x) / width;
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
          borderHit = true;
        }

        if (x > 0 && mask[idx - 1] === 1 && labels[idx - 1] === 0) {
          labels[idx - 1] = currentLabel;
          queue[tail++] = idx - 1;
        }
        if (x < width - 1 && mask[idx + 1] === 1 && labels[idx + 1] === 0) {
          labels[idx + 1] = currentLabel;
          queue[tail++] = idx + 1;
        }
        if (y > 0 && mask[idx - width] === 1 && labels[idx - width] === 0) {
          labels[idx - width] = currentLabel;
          queue[tail++] = idx - width;
        }
        if (y < height - 1 && mask[idx + width] === 1 && labels[idx + width] === 0) {
          labels[idx + width] = currentLabel;
          queue[tail++] = idx + width;
        }
      }

      areas.push(area);
      touchesBorder.push(borderHit);
    }
  }

  let bestInteriorLabel = 0;
  let bestInteriorArea = 0;
  let bestAnyLabel = 0;
  let bestAnyArea = 0;

  for (let l = 1; l <= currentLabel; l++) {
    if (areas[l] > bestAnyArea) {
      bestAnyArea = areas[l];
      bestAnyLabel = l;
    }
    if (!touchesBorder[l] && areas[l] > bestInteriorArea) {
      bestInteriorArea = areas[l];
      bestInteriorLabel = l;
    }
  }

  // Prefer interior component if it represents at least 1.5% of ROI
  const chosenLabel =
    bestInteriorArea > len * 0.015 ? bestInteriorLabel : bestAnyLabel;
  const chosenArea =
    chosenLabel === bestInteriorLabel ? bestInteriorArea : bestAnyArea;

  const cleanMask = new Uint8Array(len);
  if (chosenLabel > 0) {
    for (let i = 0; i < len; i++) {
      if (labels[i] === chosenLabel) cleanMask[i] = 1;
    }
  }

  return { cleanMask, area: chosenArea };
}

/**
 * Flood-fills exterior background from ROI border to identify true interior holes
 * and suppress tiny specular pinholes (< minHoleArea).
 */
function filterSmallHoles(
  mask: Uint8Array,
  width: number,
  height: number,
  minHoleArea: number,
): Uint8Array {
  const len = width * height;
  const visited = new Uint8Array(len);
  const queue = new Int32Array(len);
  const out = mask.slice();

  // Flood fill background starting from all 0-valued border pixels
  let head = 0;
  let tail = 0;
  for (let x = 0; x < width; x++) {
    if (out[x] === 0 && !visited[x]) {
      visited[x] = 1;
      queue[tail++] = x;
    }
    const bot = (height - 1) * width + x;
    if (out[bot] === 0 && !visited[bot]) {
      visited[bot] = 1;
      queue[tail++] = bot;
    }
  }
  for (let y = 0; y < height; y++) {
    const l = y * width;
    if (out[l] === 0 && !visited[l]) {
      visited[l] = 1;
      queue[tail++] = l;
    }
    const r = y * width + (width - 1);
    if (out[r] === 0 && !visited[r]) {
      visited[r] = 1;
      queue[tail++] = r;
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0 && out[idx - 1] === 0 && !visited[idx - 1]) {
      visited[idx - 1] = 1;
      queue[tail++] = idx - 1;
    }
    if (x < width - 1 && out[idx + 1] === 0 && !visited[idx + 1]) {
      visited[idx + 1] = 1;
      queue[tail++] = idx + 1;
    }
    if (y > 0 && out[idx - width] === 0 && !visited[idx - width]) {
      visited[idx - width] = 1;
      queue[tail++] = idx - width;
    }
    if (y < height - 1 && out[idx + width] === 0 && !visited[idx + width]) {
      visited[idx + width] = 1;
      queue[tail++] = idx + width;
    }
  }

  // Remaining unvisited 0-pixels are interior holes. Check each hole's area.
  for (let i = 0; i < len; i++) {
    if (out[i] === 0 && !visited[i]) {
      let hHead = 0;
      let hTail = 0;
      queue[hTail++] = i;
      visited[i] = 1;
      while (hHead < hTail) {
        const idx = queue[hHead++];
        const x = idx % width;
        const y = (idx - x) / width;
        if (x > 0 && out[idx - 1] === 0 && !visited[idx - 1]) {
          visited[idx - 1] = 1;
          queue[hTail++] = idx - 1;
        }
        if (x < width - 1 && out[idx + 1] === 0 && !visited[idx + 1]) {
          visited[idx + 1] = 1;
          queue[hTail++] = idx + 1;
        }
        if (y > 0 && out[idx - width] === 0 && !visited[idx - width]) {
          visited[idx - width] = 1;
          queue[hTail++] = idx - width;
        }
        if (y < height - 1 && out[idx + width] === 0 && !visited[idx + width]) {
          visited[idx + width] = 1;
          queue[hTail++] = idx + width;
        }
      }

      if (hTail < minHoleArea) {
        for (let k = 0; k < hTail; k++) {
          out[queue[k]] = 1;
        }
      }
    }
  }

  return out;
}

/**
 * Signed polygon area using Shoelace formula.
 */
export function polygonSignedArea(pts: Point2D[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return area * 0.5;
}

/**
 * Sub-pixel Marching Squares contour extraction on a continuous scalar field.
 * Threshold level is `isoLevel`. Returns closed polygon loops.
 */
function marchingSquares(
  field: Float32Array,
  width: number,
  height: number,
  isoLevel: number,
): Point2D[][] {
  interface Segment {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    k1: string;
    k2: string;
  }

  const segments: Segment[] = [];
  const key = (x: number, y: number) =>
    `${Math.round(x * 1000)},${Math.round(y * 1000)}`;

  const interp = (v0: number, v1: number): number => {
    const denom = v1 - v0;
    if (Math.abs(denom) < 1e-6) return 0.5;
    return Math.min(0.999, Math.max(0.001, (isoLevel - v0) / denom));
  };

  for (let y = 0; y < height - 1; y++) {
    const r0 = y * width;
    const r1 = (y + 1) * width;
    for (let x = 0; x < width - 1; x++) {
      // Corner values: tl(0), tr(1), br(2), bl(3)
      const v0 = field[r0 + x];
      const v1 = field[r0 + x + 1];
      const v2 = field[r1 + x + 1];
      const v3 = field[r1 + x];

      const c0 = v0 >= isoLevel ? 8 : 0;
      const c1 = v1 >= isoLevel ? 4 : 0;
      const c2 = v2 >= isoLevel ? 2 : 0;
      const c3 = v3 >= isoLevel ? 1 : 0;
      const state = c0 | c1 | c2 | c3;

      if (state === 0 || state === 15) continue;

      // Edge midpoints: Top(0), Right(1), Bottom(2), Left(3)
      const ptTop = () => ({ x: x + interp(v0, v1), y });
      const ptRight = () => ({ x: x + 1, y: y + interp(v1, v2) });
      const ptBottom = () => ({ x: x + interp(v3, v2), y: y + 1 });
      const ptLeft = () => ({ x, y: y + interp(v0, v3) });

      const addSeg = (a: Point2D, b: Point2D) => {
        segments.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          k1: key(a.x, a.y),
          k2: key(b.x, b.y),
        });
      };

      switch (state) {
        case 1:
          addSeg(ptLeft(), ptBottom());
          break;
        case 2:
          addSeg(ptBottom(), ptRight());
          break;
        case 3:
          addSeg(ptLeft(), ptRight());
          break;
        case 4:
          addSeg(ptRight(), ptTop());
          break;
        case 5: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= isoLevel) {
            addSeg(ptLeft(), ptTop());
            addSeg(ptRight(), ptBottom());
          } else {
            addSeg(ptLeft(), ptBottom());
            addSeg(ptRight(), ptTop());
          }
          break;
        }
        case 6:
          addSeg(ptBottom(), ptTop());
          break;
        case 7:
          addSeg(ptLeft(), ptTop());
          break;
        case 8:
          addSeg(ptTop(), ptLeft());
          break;
        case 9:
          addSeg(ptTop(), ptBottom());
          break;
        case 10: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= isoLevel) {
            addSeg(ptTop(), ptRight());
            addSeg(ptBottom(), ptLeft());
          } else {
            addSeg(ptTop(), ptLeft());
            addSeg(ptBottom(), ptRight());
          }
          break;
        }
        case 11:
          addSeg(ptTop(), ptRight());
          break;
        case 12:
          addSeg(ptRight(), ptLeft());
          break;
        case 13:
          addSeg(ptRight(), ptBottom());
          break;
        case 14:
          addSeg(ptBottom(), ptLeft());
          break;
      }
    }
  }

  // Chain segments into closed loops
  const adj = new Map<string, number[]>();
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (!adj.has(s.k1)) adj.set(s.k1, []);
    if (!adj.has(s.k2)) adj.set(s.k2, []);
    adj.get(s.k1)!.push(i);
    adj.get(s.k2)!.push(i);
  }

  const used = new Uint8Array(segments.length);
  const loops: Point2D[][] = [];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const startSeg = segments[i];
    const loop: Point2D[] = [
      { x: startSeg.x1, y: startSeg.y1 },
      { x: startSeg.x2, y: startSeg.y2 },
    ];
    const startKey = startSeg.k1;
    let curKey = startSeg.k2;

    let guard = 0;
    while (curKey !== startKey && guard < segments.length) {
      guard++;
      const candidates = adj.get(curKey);
      if (!candidates) break;
      let nextIdx = -1;
      for (const c of candidates) {
        if (!used[c]) {
          nextIdx = c;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const seg = segments[nextIdx];
      if (seg.k1 === curKey) {
        loop.push({ x: seg.x2, y: seg.y2 });
        curKey = seg.k2;
      } else {
        loop.push({ x: seg.x1, y: seg.y1 });
        curKey = seg.k1;
      }
    }

    if (loop.length >= 6) {
      loops.push(loop);
    }
  }

  return loops;
}

/**
 * Closed-polygon Douglas-Peucker simplification preserving corner sharpness.
 */
export function simplifyClosedPolygon(
  pts: Point2D[],
  epsilon: number,
): Point2D[] {
  if (pts.length < 5 || epsilon <= 0) return pts;

  const dp = (arr: Point2D[], start: number, end: number, keep: Uint8Array) => {
    let maxDist = 0;
    let index = -1;
    const a = arr[start];
    const b = arr[end];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;

    for (let i = start + 1; i < end; i++) {
      const p = arr[i];
      let dist: number;
      if (lenSq < 1e-9) {
        dist = Math.hypot(p.x - a.x, p.y - a.y);
      } else {
        const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
        const projX = a.x + t * dx;
        const projY = a.y + t * dy;
        dist = Math.hypot(p.x - projX, p.y - projY);
      }
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }

    if (maxDist > epsilon && index !== -1) {
      keep[index] = 1;
      dp(arr, start, index, keep);
      dp(arr, index, end, keep);
    }
  };

  // Split closed polygon at two farthest-apart points
  let farIdx = 0;
  let farDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }

  const ordered = [
    ...pts.slice(0, farIdx + 1),
    ...pts.slice(farIdx),
    pts[0],
  ];
  const keep = new Uint8Array(ordered.length);
  keep[0] = 1;
  keep[farIdx] = 1;
  keep[ordered.length - 1] = 1;

  dp(ordered, 0, farIdx, keep);
  dp(ordered, farIdx, ordered.length - 1, keep);

  const result: Point2D[] = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    if (keep[i]) result.push(ordered[i]);
  }
  return result.length >= 4 ? result : pts;
}

function renderPreviewDataUrl(
  width: number,
  height: number,
  drawPixel: (i: number, out: Uint8ClampedArray) => void,
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(width, height);
  const out = img.data;
  const len = width * height;
  for (let i = 0; i < len; i++) {
    drawPixel(i, out);
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Executes the local OpenCV-equivalent computer vision pipeline on ImageData:
 * Grayscale -> Gaussian Blur -> Sobel/Canny -> Otsu + Background Chroma Separation ->
 * Morphological Close/Open -> Connected Component Isolation -> Sub-Pixel Marching Squares.
 */
export function extractKeyContourFromImageData(
  fullImage: ImageData,
  roi: ROI,
  vision: VisionParams,
  approxMmPerPx: number,
): RawContourResult {
  const rx = Math.max(0, Math.floor(roi.x * fullImage.width));
  const ry = Math.max(0, Math.floor(roi.y * fullImage.height));
  const rw = Math.max(
    32,
    Math.min(fullImage.width - rx, Math.floor(roi.width * fullImage.width)),
  );
  const rh = Math.max(
    32,
    Math.min(fullImage.height - ry, Math.floor(roi.height * fullImage.height)),
  );

  const len = rw * rh;
  const grayRaw = new Float32Array(len);
  const rArr = new Float32Array(len);
  const gArr = new Float32Array(len);
  const bArr = new Float32Array(len);

  const srcData = fullImage.data;
  for (let y = 0; y < rh; y++) {
    const srcRow = (ry + y) * fullImage.width;
    const dstRow = y * rw;
    for (let x = 0; x < rw; x++) {
      const si = (srcRow + rx + x) * 4;
      const r = srcData[si];
      const g = srcData[si + 1];
      const b = srcData[si + 2];
      const di = dstRow + x;
      rArr[di] = r;
      gArr[di] = g;
      bArr[di] = b;
      grayRaw[di] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
  }

  // 1. Gaussian Blur
  const blurred = gaussianBlur(grayRaw, rw, rh, vision.blurSigma);

  // 2. Canny Edge Detection
  const { edges: cannyEdges } = computeCannyEdges(
    blurred,
    rw,
    rh,
    vision.cannyLow,
    vision.cannyHigh,
  );

  // 3. Background Border Estimation (for auto polarity & shadow/chroma separation)
  let borderSumL = 0;
  let borderSumR = 0;
  let borderSumG = 0;
  let borderSumB = 0;
  let borderCount = 0;
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      if (x < 3 || y < 3 || x >= rw - 3 || y >= rh - 3) {
        const i = y * rw + x;
        borderSumL += blurred[i];
        borderSumR += rArr[i];
        borderSumG += gArr[i];
        borderSumB += bArr[i];
        borderCount++;
      }
    }
  }
  const bgL = borderSumL / Math.max(1, borderCount);
  const bgR = borderSumR / Math.max(1, borderCount);
  const bgG = borderSumG / Math.max(1, borderCount);
  const bgB = borderSumB / Math.max(1, borderCount);

  // Auto polarity check against center region
  let centerSumL = 0;
  let centerCount = 0;
  const cx0 = Math.floor(rw * 0.3);
  const cx1 = Math.floor(rw * 0.7);
  const cy0 = Math.floor(rh * 0.35);
  const cy1 = Math.floor(rh * 0.65);
  for (let y = cy0; y < cy1; y++) {
    for (let x = cx0; x < cx1; x++) {
      centerSumL += blurred[y * rw + x];
      centerCount++;
    }
  }
  const centerL = centerSumL / Math.max(1, centerCount);
  const keyIsDarkerAuto = centerL <= bgL;
  const keyIsDarker = vision.invertForeground ? !keyIsDarkerAuto : keyIsDarkerAuto;

  // Build normalized scalar signal where higher = more likely key foreground
  const signal = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const lumaScore = keyIsDarker ? 255 - blurred[i] : blurred[i];
    // Subtle chroma distance boost helps separate brass/silver keys on colored mats
    const dr = rArr[i] - bgR;
    const dg = gArr[i] - bgG;
    const db = bArr[i] - bgB;
    const chroma = Math.sqrt(dr * dr + dg * dg + db * db) * 0.18;
    signal[i] = Math.min(255, Math.max(0, lumaScore * 0.88 + chroma));
  }

  const baseThresh = vision.autoThreshold
    ? computeOtsuThreshold(signal)
    : vision.manualThreshold;
  const appliedThreshold = Math.min(
    250,
    Math.max(5, baseThresh + vision.thresholdOffset),
  );

  // 4. Binary Mask Generation
  let mask: Uint8Array = new Uint8Array(len);
  if (vision.mode === 'canny_contour') {
    // Seal tiny Canny edge gaps, flood-fill exterior from ROI border to get enclosed interior
    const closedEdges = dilateMask(cannyEdges, rw, rh, Math.max(1, vision.morphCloseRadius));
    const extVisited = new Uint8Array(len);
    const queue = new Int32Array(len);
    let head = 0;
    let tail = 0;

    for (let x = 0; x < rw; x++) {
      if (!closedEdges[x]) {
        extVisited[x] = 1;
        queue[tail++] = x;
      }
      const b = (rh - 1) * rw + x;
      if (!closedEdges[b]) {
        extVisited[b] = 1;
        queue[tail++] = b;
      }
    }
    for (let y = 0; y < rh; y++) {
      const l = y * rw;
      if (!closedEdges[l] && !extVisited[l]) {
        extVisited[l] = 1;
        queue[tail++] = l;
      }
      const r = y * rw + rw - 1;
      if (!closedEdges[r] && !extVisited[r]) {
        extVisited[r] = 1;
        queue[tail++] = r;
      }
    }

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % rw;
      const y = (idx - x) / rw;
      if (x > 0 && !closedEdges[idx - 1] && !extVisited[idx - 1]) {
        extVisited[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x < rw - 1 && !closedEdges[idx + 1] && !extVisited[idx + 1]) {
        extVisited[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && !closedEdges[idx - rw] && !extVisited[idx - rw]) {
        extVisited[idx - rw] = 1;
        queue[tail++] = idx - rw;
      }
      if (y < rh - 1 && !closedEdges[idx + rw] && !extVisited[idx + rw]) {
        extVisited[idx + rw] = 1;
        queue[tail++] = idx + rw;
      }
    }

    let interiorCount = 0;
    for (let i = 0; i < len; i++) {
      if (!extVisited[i]) {
        mask[i] = 1;
        interiorCount++;
      }
    }

    // If Canny loop wasn't fully closed (< 2% area), gracefully blend with luminance mask
    if (interiorCount < len * 0.02 || interiorCount > len * 0.85) {
      for (let i = 0; i < len; i++) {
        mask[i] = signal[i] >= appliedThreshold ? 1 : 0;
      }
    } else {
      // Erode back the dilation thickness so boundary aligns with true Canny edge
      mask = erodeMask(mask, rw, rh, Math.max(1, vision.morphCloseRadius));
    }
  } else {
    for (let i = 0; i < len; i++) {
      mask[i] = signal[i] >= appliedThreshold ? 1 : 0;
    }
  }

  // Morphological Closing then Opening
  if (vision.morphCloseRadius > 0) {
    mask = erodeMask(
      dilateMask(mask, rw, rh, vision.morphCloseRadius),
      rw,
      rh,
      vision.morphCloseRadius,
    );
  }
  if (vision.morphOpenRadius > 0) {
    mask = dilateMask(
      erodeMask(mask, rw, rh, vision.morphOpenRadius),
      rw,
      rh,
      vision.morphOpenRadius,
    );
  }

  // 5. Isolate Primary Key Component & Suppress Micro-Pinholes
  const { cleanMask, area } = isolatePrimaryComponent(mask, rw, rh);
  const finalMask = filterSmallHoles(
    cleanMask,
    rw,
    rh,
    Math.max(24, Math.floor(area * 0.0025)),
  );

  // 6. Build Sub-Pixel Scalar Field masked around the winning component
  // Preserve exact continuous signal along boundary pixels so V-cut valleys remain crisp,
  // while protecting deep interior pixels against specular reflection pinholes.
  const halo = dilateMask(finalMask, rw, rh, 2);
  const deepInterior = erodeMask(finalMask, rw, rh, 1);
  const smoothField = new Float32Array(len);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const i = y * rw + x;
      if (x === 0 || y === 0 || x === rw - 1 || y === rh - 1 || !halo[i]) {
        smoothField[i] = 0;
      } else if (deepInterior[i]) {
        smoothField[i] = Math.max(appliedThreshold + 2, signal[i]);
      } else {
        smoothField[i] = signal[i];
      }
    }
  }

  const loops = marchingSquares(smoothField, rw, rh, appliedThreshold);

  let warning: string | undefined;
  let outerContourRoiPx: Point2D[] = [];
  const holeContoursRoiPx: Point2D[][] = [];
  const trackContoursRoiPx: Point2D[][] = [];

  if (loops.length === 0) {
    warning = 'No key silhouette detected inside ROI. Adjust threshold or invert foreground.';
  } else {
    // Classify loops by signed area magnitude
    const ranked = loops
      .map((pts) => ({ pts, absArea: Math.abs(polygonSignedArea(pts)), area: polygonSignedArea(pts) }))
      .sort((a, b) => b.absArea - a.absArea);

    const outer = ranked[0];
    const outerPts = outer.area < 0 ? [...outer.pts].reverse() : outer.pts;
    const simplifyPx = Math.max(0.15, vision.simplifyToleranceMm / Math.max(0.01, approxMmPerPx));
    outerContourRoiPx = simplifyClosedPolygon(outerPts, simplifyPx);

    // Compute outer bounding box for hole inclusion test
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of outerContourRoiPx) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    for (let k = 1; k < ranked.length; k++) {
      const cand = ranked[k];
      if (cand.absArea < outer.absArea * 0.0025) continue;
      const sample = cand.pts[0];
      if (
        sample.x > minX &&
        sample.x < maxX &&
        sample.y > minY &&
        sample.y < maxY
      ) {
        let hMinX = Infinity,
          hMaxX = -Infinity,
          hMinY = Infinity,
          hMaxY = -Infinity;
        for (const hp of cand.pts) {
          if (hp.x < hMinX) hMinX = hp.x;
          if (hp.x > hMaxX) hMaxX = hp.x;
          if (hp.y < hMinY) hMinY = hp.y;
          if (hp.y > hMaxY) hMaxY = hp.y;
        }
        const bwMm = (hMaxX - hMinX) * approxMmPerPx;
        const bhMm = (hMaxY - hMinY) * approxMmPerPx;
        const areaMm2 = cand.absArea * approxMmPerPx * approxMmPerPx;
        const majorSpanMm = Math.max(bwMm, bhMm, 0.01);
        const minorSpanMm = Math.min(bwMm, bhMm);
        const thicknessRatioMm = areaMm2 / majorSpanMm;

        // Ignore thin metallic specular glare slits (e.g., polished shaft/groove reflections)
        if (minorSpanMm < 2.2 || thicknessRatioMm < 1.75) continue;

        // Ensure holes are CW (negative signed area)
        const holePts = cand.area > 0 ? [...cand.pts].reverse() : cand.pts;
        holeContoursRoiPx.push(simplifyClosedPolygon(holePts, simplifyPx * 0.85));
      }
    }

    // 7. Interior Laser-Cut Track / Dimple Pocket Extraction (strictly inside eroded key body)
    if (vision.detectInteriorTracks && area > 400) {
      const safeInterior = erodeMask(finalMask, rw, rh, 3);
      const interiorVals: number[] = [];
      for (let i = 0; i < len; i++) {
        if (safeInterior[i]) interiorVals.push(blurred[i]);
      }

      if (interiorVals.length > 100) {
        interiorVals.sort((a, b) => a - b);
        const faceUpperLuma = interiorVals[Math.floor(interiorVals.length * 0.72)];
        const trackThresh = Math.max(
          10,
          faceUpperLuma - (34 - vision.trackSensitivityOffset),
        );

        let trackMask: Uint8Array = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          if (safeInterior[i] && blurred[i] < trackThresh) {
            trackMask[i] = 1;
          }
        }
        trackMask = erodeMask(dilateMask(trackMask, rw, rh, 1), rw, rh, 1);
        trackMask = dilateMask(erodeMask(trackMask, rw, rh, 1), rw, rh, 1);

        const invThresh = 255 - trackThresh;
        const trackField = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          if (!safeInterior[i]) {
            trackField[i] = 0;
          } else {
            const invVal = 255 - blurred[i];
            trackField[i] = trackMask[i]
              ? Math.max(invThresh + 4, invVal)
              : Math.min(invThresh - 4, invVal);
          }
        }

        const trackLoops = marchingSquares(trackField, rw, rh, invThresh);
        for (const tl of trackLoops) {
          const tArea = Math.abs(polygonSignedArea(tl));
          if (tArea >= area * 0.004 && tArea <= area * 0.28) {
            const simplified = simplifyClosedPolygon(tl, simplifyPx * 0.9);
            if (simplified.length >= 4) {
              trackContoursRoiPx.push(simplified);
            }
          }
        }
      }
    }
  }

  // Render preview buffers for 2D inspection mode switcher
  const cannyPreviewDataUrl = renderPreviewDataUrl(rw, rh, (i, out) => {
    const o = i * 4;
    if (cannyEdges[i]) {
      out[o] = 34;
      out[o + 1] = 211;
      out[o + 2] = 238;
      out[o + 3] = 255;
    } else {
      const g = Math.round(blurred[i] * 0.28);
      out[o] = g;
      out[o + 1] = g;
      out[o + 2] = Math.min(255, g + 8);
      out[o + 3] = 255;
    }
  });

  const maskPreviewDataUrl = renderPreviewDataUrl(rw, rh, (i, out) => {
    const o = i * 4;
    if (finalMask[i]) {
      out[o] = 241;
      out[o + 1] = 245;
      out[o + 2] = 249;
      out[o + 3] = 255;
    } else {
      out[o] = 11;
      out[o + 1] = 14;
      out[o + 2] = 20;
      out[o + 3] = 255;
    }
  });

  return {
    outerContourRoiPx,
    holeContoursRoiPx,
    trackContoursRoiPx,
    roiPx: { x: rx, y: ry, width: rw, height: rh },
    appliedThreshold,
    cannyPreviewDataUrl,
    maskPreviewDataUrl,
    warning,
  };
}
