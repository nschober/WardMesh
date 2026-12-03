/**
 * WardMesh Automated Metrology & STL Manifold Verification Suite
 * Designed by IFixBrokeStuff | Coded by Gemini
 *
 * Run with: npx tsx scripts/verify_accuracy.ts
 */

import assert from 'node:assert/strict';
import { analyzeKeyImage } from '../src/engine/keyAnalyzer';
import { buildKeyGeometry } from '../src/engine/keyGeometryBuilder';
import { KEYWAY_PRESETS } from '../src/engine/keywayPresets';
import { fuseMultiViewData } from '../src/engine/multiViewFusion';
import { generateBinarySTL } from '../src/engine/stlExporter';
import {
  CalibrationParams,
  KeyType,
  KeywayPresetId,
  Point2D,
  VisionParams,
} from '../src/engine/types';

function createBlankImageData(width: number, height: number, rgb: [number, number, number]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    data[o] = rgb[0];
    data[o + 1] = rgb[1];
    data[o + 2] = rgb[2];
    data[o + 3] = 255;
  }
  return { width, height, data, colorSpace: 'srgb' } as ImageData;
}

function pointInPoly(x: number, y: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const hit = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function rasterizePolygon(
  img: ImageData,
  poly: Point2D[],
  rgb: [number, number, number],
) {
  let minX = img.width,
    maxX = 0,
    minY = img.height,
    maxY = 0;
  for (const p of poly) {
    minX = Math.min(minX, Math.floor(p.x));
    maxX = Math.max(maxX, Math.ceil(p.x));
    minY = Math.min(minY, Math.floor(p.y));
    maxY = Math.max(maxY, Math.ceil(p.y));
  }
  minX = Math.max(0, minX);
  maxX = Math.min(img.width - 1, maxX);
  minY = Math.max(0, minY);
  maxY = Math.min(img.height - 1, maxY);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (pointInPoly(x + 0.5, y + 0.5, poly)) {
        const o = (y * img.width + x) * 4;
        img.data[o] = rgb[0];
        img.data[o + 1] = rgb[1];
        img.data[o + 2] = rgb[2];
      }
    }
  }
}

function rasterizeThickPolyline(
  img: ImageData,
  pts: Point2D[],
  radiusPx: number,
  rgb: [number, number, number],
) {
  const r2 = radiusPx * radiusPx;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      let minDistSq = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        const t = l2 < 1e-9 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / l2));
        const px = a.x + t * dx;
        const py = a.y + t * dy;
        const d2 = (x - px) ** 2 + (y - py) ** 2;
        if (d2 < minDistSq) minDistSq = d2;
      }
      if (minDistSq <= r2) {
        const o = (y * img.width + x) * 4;
        img.data[o] = rgb[0];
        img.data[o + 1] = rgb[1];
        img.data[o + 2] = rgb[2];
      }
    }
  }
}

function buildSyntheticKeyPolygonPx(
  presetId: KeywayPresetId,
  pxPerMm: number,
  originX: number,
  originY: number,
  bitting?: number[],
  flipY = false,
): { outer: Point2D[]; hole: Point2D[]; tracks: Point2D[][] } {
  const spec = KEYWAY_PRESETS[presetId];
  const bh = spec.bladeHeightMm;
  const bl = spec.bladeLengthMm;
  const toImg = (xMm: number, yMm: number): Point2D => ({
    x: originX + xMm * pxPerMm,
    y: originY + (flipY ? bh - yMm : yMm) * pxPerMm,
  });

  // Bow polygon (x <= 0)
  const outer: Point2D[] = [
    toImg(0, bh),
    toImg(-2, bh + 3.5),
    toImg(-11, bh + 8.0),
    toImg(-22, bh + 5.5),
    toImg(-24.5, bh * 0.5),
    toImg(-22, -5.5),
    toImg(-11, -8.0),
    toImg(-2, -3.5),
    toImg(0, 0),
  ];

  if (spec.keyType === 'single_pin' && bitting && bitting.length > 0) {
    const halfAngleRad = ((spec.cutAngleDeg / 2) * Math.PI) / 180;
    const tanHalf = Math.tan(halfAngleRad);
    const flatHalf = spec.flatWidthMm * 0.5;
    let prevEnd = 1.4;
    outer.push(toImg(prevEnd, 0));
    for (let i = 0; i < bitting.length; i++) {
      const code = bitting[i];
      const depthIdx = Math.max(0, Math.min(spec.depthsMm.length - 1, code - spec.firstCodeNumber));
      const rem = spec.depthsMm[depthIdx];
      const cutDepth = bh - rem;
      const pinX = spec.shoulderToFirstPinMm + i * spec.pinSpacingMm;
      const slopeDx = cutDepth * tanHalf;
      outer.push(toImg(Math.max(prevEnd + 0.15, pinX - flatHalf - slopeDx), 0));
      outer.push(toImg(pinX - flatHalf, bh - rem));
      outer.push(toImg(pinX + flatHalf, bh - rem));
      outer.push(toImg(pinX + flatHalf + slopeDx, 0));
      prevEnd = pinX + flatHalf + slopeDx;
    }
    outer.push(toImg(bl - 2.4, 0));
    outer.push(toImg(bl, bh * 0.56));
    outer.push(toImg(bl, bh * 0.78));
    outer.push(toImg(bl - 1.5, bh));
  } else if (spec.keyType === 'double_sided') {
    const botCuts = [1.4, 2.2, 1.0, 2.0, 2.4];
    for (let i = 0; i < botCuts.length; i++) {
      const cx = 6.0 + i * 4.4;
      const d = botCuts[i];
      outer.push(toImg(cx - 1.5, 0));
      outer.push(toImg(cx - 0.5, d));
      outer.push(toImg(cx + 0.5, d));
      outer.push(toImg(cx + 1.5, 0));
    }
    outer.push(toImg(bl - 2.2, 0));
    outer.push(toImg(bl, bh * 0.38));
    outer.push(toImg(bl, bh * 0.62));
    outer.push(toImg(bl - 2.2, bh));
    const topCuts = [1.3, 2.1, 1.1, 2.2, 1.8];
    for (let i = topCuts.length - 1; i >= 0; i--) {
      const cx = 6.0 + i * 4.4;
      const d = topCuts[i];
      outer.push(toImg(cx + 1.5, bh));
      outer.push(toImg(cx + 0.5, bh - d));
      outer.push(toImg(cx - 0.5, bh - d));
      outer.push(toImg(cx - 1.5, bh));
    }
  } else {
    outer.push(toImg(bl - 2.0, 0));
    outer.push(toImg(bl, bh * 0.3));
    outer.push(toImg(bl, bh * 0.7));
    outer.push(toImg(bl - 2.0, bh));
  }

  // Keyring hole circle
  const hole: Point2D[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    hole.push(toImg(-17.5 + Math.cos(a) * 3.1, bh * 0.5 + Math.sin(a) * 3.1));
  }

  // Optional internal laser track polyline
  const tracks: Point2D[][] = [];
  if (spec.keyType === 'laser_track') {
    tracks.push([
      toImg(4.5, bh * 0.5),
      toImg(10.0, bh * 0.3),
      toImg(16.0, bh * 0.72),
      toImg(22.0, bh * 0.32),
      toImg(28.5, bh * 0.7),
      toImg(33.5, bh * 0.5),
    ]);
  }

  return { outer, hole, tracks };
}

function makeCal(
  keyType: KeyType,
  presetId: KeywayPresetId,
  calA: Point2D,
  calB: Point2D,
  refMm: number,
): CalibrationParams {
  const spec = KEYWAY_PRESETS[presetId];
  return {
    keyType,
    method: 'caliper',
    caliperA: calA,
    caliperB: calB,
    referenceMm: refMm,
    presetId,
    bladeThicknessMm: spec.bladeThicknessMm,
    bowThicknessMm: spec.bowThicknessMm,
    tipBevelMm: 1.6,
    edgeChamferMm: 0,
    trackDepthMm: 1.05,
    wardingEnabled: spec.wardingGrooves.length > 0,
    snapPinsToSpec: false,
    autoLevel: true,
    manualRotationDeg: 0,
    flipOppositeFace: true,
    fuseOppositeSilhouette: true,
    pinOverridesMm: {},
  };
}

const DEFAULT_VISION: VisionParams = {
  mode: 'adaptive_silhouette',
  blurSigma: 0.9,
  autoThreshold: true,
  thresholdOffset: 0,
  manualThreshold: 128,
  invertForeground: false,
  cannyLow: 40,
  cannyHigh: 125,
  morphCloseRadius: 1,
  morphOpenRadius: 1,
  simplifyToleranceMm: 0.06,
  detectInteriorTracks: false,
  trackSensitivityOffset: 0,
};

function assertValidBinarySTL(stlBuffer: ArrayBuffer, expectedTriCount: number) {
  assert.equal(
    stlBuffer.byteLength,
    84 + expectedTriCount * 50,
    'Binary STL byte length must strictly equal 84 + 50 * triCount',
  );
  const view = new DataView(stlBuffer);
  assert.equal(view.getUint32(80, true), expectedTriCount, 'Binary STL triangle count header mismatch');
}

function runSuite() {
  const pxPerMm = 12.0; // 12 px/mm = 0.0833 mm/px
  const width = 960;
  const height = 420;
  const calA: Point2D = { x: 100, y: 80 };
  const calB: Point2D = { x: 100 + 30 * pxPerMm, y: 80 };
  const refMm = 30.0;
  const roi = { x: 0.04, y: 0.04, width: 0.92, height: 0.92 };

  console.log('=== WardMesh Automated Metrology & STL Manifold Verification ===\n');

  // TEST 1: Schlage SC1 (3-5-2-6-4)
  {
    const img = createBlankImageData(width, height, [238, 241, 246]);
    const bitting = [3, 5, 2, 6, 4];
    const poly = buildSyntheticKeyPolygonPx('schlage_sc1', pxPerMm, 440, 160, bitting);
    rasterizePolygon(img, poly.outer, [175, 130, 48]);
    rasterizePolygon(img, poly.hole, [238, 241, 246]);

    const cal = makeCal('single_pin', 'schlage_sc1', calA, calB, refMm);
    const data = analyzeKeyImage(img, roi, DEFAULT_VISION, cal);
    const { geometry, metrics } = buildKeyGeometry(data, cal);
    const stl = generateBinarySTL(geometry);

    assert.equal(data.bittingCode, '3-5-2-6-4', `Expected SC1 bitting 3-5-2-6-4, got ${data.bittingCode}`);
    const sc1Spec = KEYWAY_PRESETS.schlage_sc1;
    let maxPinErr = 0;
    for (let i = 0; i < bitting.length; i++) {
      const truthH = sc1Spec.depthsMm[bitting[i] - sc1Spec.firstCodeNumber];
      const err = Math.abs(data.pins[i].remainingHeightMm - truthH);
      maxPinErr = Math.max(maxPinErr, err);
    }
    const lenErr = Math.abs(data.bladeLengthMm - sc1Spec.bladeLengthMm);
    assert(maxPinErr < 0.14, `SC1 pin cut error too large: ${maxPinErr.toFixed(3)} mm`);
    assert(lenErr < 0.45, `SC1 blade length error too large: ${lenErr.toFixed(3)} mm`);
    assert.equal(metrics.isWatertight, true, 'SC1 STL mesh must be watertight');
    assert.equal(metrics.openEdges, 0, 'SC1 STL openEdges must be 0');
    assert.equal(metrics.nonManifoldEdges, 0, 'SC1 STL nonManifoldEdges must be 0');
    assertValidBinarySTL(stl, metrics.triangleCount);

    console.log(
      `[PASS] 1. Schlage SC1 (5-Pin)   | Code: ${data.bittingCode} | Max Pin Err: ${maxPinErr.toFixed(3)} mm | Blade L Err: ${lenErr.toFixed(3)} mm | Tris: ${metrics.triangleCount} | Watertight: YES`,
    );
  }

  // TEST 2: Double-Sided Automotive / Wafer Key
  {
    const img = createBlankImageData(width, height, [238, 241, 246]);
    const poly = buildSyntheticKeyPolygonPx('auto_double_wafer', pxPerMm, 420, 155);
    rasterizePolygon(img, poly.outer, [145, 155, 170]);
    rasterizePolygon(img, poly.hole, [238, 241, 246]);

    const cal = makeCal('double_sided', 'auto_double_wafer', calA, calB, refMm);
    const data = analyzeKeyImage(img, roi, DEFAULT_VISION, cal);
    const { geometry, metrics } = buildKeyGeometry(data, cal);
    const stl = generateBinarySTL(geometry);

    const hErr = Math.abs(data.bladeHeightMm - KEYWAY_PRESETS.auto_double_wafer.bladeHeightMm);
    assert(hErr < 0.25, `Double-sided blade height error too high: ${hErr.toFixed(3)} mm`);
    assert.equal(metrics.isWatertight, true, 'Double-sided STL must be watertight');
    assert.equal(metrics.openEdges, 0);
    assertValidBinarySTL(stl, metrics.triangleCount);

    console.log(
      `[PASS] 2. Double-Sided Wafer    | Height Err: ${hErr.toFixed(3)} mm | Dims: ${metrics.dimensionsMm.x.toFixed(1)}x${metrics.dimensionsMm.y.toFixed(1)}x${metrics.dimensionsMm.z.toFixed(2)} mm | Tris: ${metrics.triangleCount} | Watertight: YES`,
    );
  }

  // TEST 3: Sidewinder Laser-Cut Track Key (plus Face B + Side Profile 3-View Fusion!)
  {
    const imgA = createBlankImageData(width, height, [238, 241, 246]);
    const polyA = buildSyntheticKeyPolygonPx('laser_sidewinder', pxPerMm, 400, 155);
    rasterizePolygon(imgA, polyA.outer, [170, 180, 195]);
    rasterizePolygon(imgA, polyA.hole, [238, 241, 246]);
    for (const tr of polyA.tracks) {
      rasterizeThickPolyline(imgA, tr, 1.3 * pxPerMm, [24, 30, 42]);
    }

    const imgB = createBlankImageData(width, height, [238, 241, 246]);
    const polyB = buildSyntheticKeyPolygonPx('laser_sidewinder', pxPerMm, 400, 155, undefined, true);
    rasterizePolygon(imgB, polyB.outer, [170, 180, 195]);
    rasterizePolygon(imgB, polyB.hole, [238, 241, 246]);
    for (const tr of polyB.tracks) {
      rasterizeThickPolyline(imgB, tr, 1.3 * pxPerMm, [24, 30, 42]);
    }

    // Side profile edge image: true 2.95 mm blade, 3.10 mm bow
    const imgSide = createBlankImageData(width, height, [238, 241, 246]);
    const truthBladeT = 2.95;
    const truthBowT = 3.1;
    const bx0 = 140;
    const bMid = bx0 + 24.5 * pxPerMm;
    const bTip = bMid + 36.0 * pxPerMm;
    const cy = height * 0.5;
    rasterizePolygon(
      imgSide,
      [
        { x: bx0, y: cy - truthBowT * 0.5 * pxPerMm },
        { x: bMid - 12, y: cy - truthBowT * 0.5 * pxPerMm },
        { x: bMid, y: cy - truthBladeT * 0.5 * pxPerMm },
        { x: bTip - 1.5 * pxPerMm, y: cy - truthBladeT * 0.5 * pxPerMm },
        { x: bTip, y: cy - truthBladeT * 0.25 * pxPerMm },
        { x: bTip, y: cy + truthBladeT * 0.25 * pxPerMm },
        { x: bTip - 1.5 * pxPerMm, y: cy + truthBladeT * 0.5 * pxPerMm },
        { x: bMid, y: cy + truthBladeT * 0.5 * pxPerMm },
        { x: bMid - 12, y: cy + truthBowT * 0.5 * pxPerMm },
        { x: bx0, y: cy + truthBowT * 0.5 * pxPerMm },
      ],
      [140, 150, 165],
    );

    const cal = makeCal('laser_track', 'laser_sidewinder', calA, calB, refMm);
    const vis = { ...DEFAULT_VISION, detectInteriorTracks: true };
    const primary = analyzeKeyImage(imgA, roi, vis, cal);
    const fused = fuseMultiViewData(primary, imgB, imgSide, vis, cal);

    const appliedCal = {
      ...cal,
      bladeThicknessMm: fused.fusion.measuredBladeThicknessMm ?? cal.bladeThicknessMm,
      bowThicknessMm: fused.fusion.measuredBowThicknessMm ?? cal.bowThicknessMm,
    };

    const { geometry, metrics } = buildKeyGeometry(fused, appliedCal);
    const stl = generateBinarySTL(geometry);

    assert(fused.trackContoursMm.length >= 1, 'Expected Face A interior laser track contour');
    assert.equal(fused.fusion.faceBLoaded, true);
    assert(
      (fused.fusion.faceBResidualMm ?? 99) < 0.35,
      `Face B RMS residual too high: ${fused.fusion.faceBResidualMm}`,
    );
    assert(fused.fusion.faceBTrackCount >= 1, 'Expected reverse Face B laser track contour');
    assert.equal(fused.fusion.sideProfileLoaded, true);
    const thickErr = Math.abs((fused.fusion.measuredBladeThicknessMm ?? 0) - truthBladeT);
    assert(thickErr < 0.2, `Side profile thickness error too large: ${thickErr.toFixed(3)} mm`);
    assert.equal(metrics.isWatertight, true, 'Laser Track dual-face STL must be watertight');
    assert.equal(metrics.openEdges, 0);
    assert.equal(metrics.nonManifoldEdges, 0);
    assertValidBinarySTL(stl, metrics.triangleCount);

    console.log(
      `[PASS] 3. Laser Track + 3-View  | Tracks A/B: ${fused.trackContoursMm.length}/${fused.fusion.faceBTrackCount} | Face B RMS: ${fused.fusion.faceBResidualMm?.toFixed(3)} mm | Side Thick Err: ${thickErr.toFixed(3)} mm | Watertight: YES`,
    );
  }

  // TEST 4: Universal Freeform Skeleton / Mailbox Key
  {
    const img = createBlankImageData(width, height, [238, 241, 246]);
    const skelPoly: Point2D[] = [
      { x: 260, y: 170 },
      { x: 340, y: 140 },
      { x: 400, y: 195 },
      { x: 680, y: 195 },
      { x: 680, y: 162 },
      { x: 745, y: 162 },
      { x: 745, y: 210 },
      { x: 715, y: 210 },
      { x: 715, y: 242 },
      { x: 680, y: 242 },
      { x: 680, y: 222 },
      { x: 400, y: 222 },
      { x: 340, y: 270 },
      { x: 260, y: 245 },
    ];
    rasterizePolygon(img, skelPoly, [110, 95, 70]);

    const cal = makeCal('universal_freeform', 'custom', calA, calB, refMm);
    const data = analyzeKeyImage(img, roi, DEFAULT_VISION, cal);
    const { geometry, metrics } = buildKeyGeometry(data, cal);
    const stl = generateBinarySTL(geometry);

    const trueTotalLenMm = (745 - 260) / pxPerMm;
    const lenErr = Math.abs(data.totalLengthMm - trueTotalLenMm);
    assert(lenErr < 0.35, `Universal key total length error too large: ${lenErr.toFixed(3)} mm`);
    assert.equal(metrics.isWatertight, true);
    assert.equal(metrics.openEdges, 0);
    assertValidBinarySTL(stl, metrics.triangleCount);

    console.log(
      `[PASS] 4. Universal Freeform    | Total Len Err: ${lenErr.toFixed(3)} mm | Dims: ${metrics.dimensionsMm.x.toFixed(1)}x${metrics.dimensionsMm.y.toFixed(1)}x${metrics.dimensionsMm.z.toFixed(2)} mm | Tris: ${metrics.triangleCount} | Watertight: YES`,
    );
  }

  console.log('\nALL 4 METROLOGY & WATERTIGHT STL TESTS PASSED.');
}

runSuite();
