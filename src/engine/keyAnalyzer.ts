import { KEYWAY_PRESETS } from './keywayPresets';
import { extractKeyContourFromImageData, polygonSignedArea } from './imageProcessing';
import {
  CalibrationParams,
  ExtractedKeyData,
  PinMeasurement,
  Point2D,
  ROI,
  VisionParams,
} from './types';

function rotatePoint(p: Point2D, cx: number, cy: number, cosA: number, sinA: number): Point2D {
  const dx = p.x - cx;
  const dy = p.y - cy;
  return {
    x: cx + dx * cosA - dy * sinA,
    y: cy + dx * sinA + dy * cosA,
  };
}

export function sampleYEnvelopeAtX(
  poly: Point2D[],
  xVal: number,
): { minY: number; maxY: number } | null {
  let minY = Infinity;
  let maxY = -Infinity;
  const n = poly.length;

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    if ((a.x <= xVal && b.x >= xVal) || (b.x <= xVal && a.x >= xVal)) {
      const dx = b.x - a.x;
      let y: number;
      if (Math.abs(dx) < 1e-6) {
        y = (a.y + b.y) * 0.5;
      } else {
        const t = (xVal - a.x) / dx;
        if (t < 0 || t > 1) continue;
        y = a.y + t * (b.y - a.y);
      }
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  return minY <= maxY ? { minY, maxY } : null;
}

function fitRobustLine(pts: Point2D[]): { slope: number; intercept: number; rms: number } {
  if (pts.length < 3) return { slope: 0, intercept: pts[0]?.y ?? 0, rms: 0 };

  const ols = (arr: Point2D[]) => {
    let sx = 0,
      sy = 0,
      sxx = 0,
      sxy = 0;
    for (const p of arr) {
      sx += p.x;
      sy += p.y;
      sxx += p.x * p.x;
      sxy += p.x * p.y;
    }
    const n = arr.length;
    const denom = n * sxx - sx * sx;
    const slope = Math.abs(denom) < 1e-9 ? 0 : (n * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / n;
    return { slope, intercept };
  };

  let fit = ols(pts);
  const withErr = pts
    .map((p) => ({ p, err: Math.abs(p.y - (fit.slope * p.x + fit.intercept)) }))
    .sort((a, b) => a.err - b.err);
  const keepCount = Math.max(3, Math.floor(withErr.length * 0.7));
  const trimmed = withErr.slice(0, keepCount).map((e) => e.p);
  fit = ols(trimmed);

  let sumSq = 0;
  for (const p of trimmed) {
    const e = p.y - (fit.slope * p.x + fit.intercept);
    sumSq += e * e;
  }
  return { ...fit, rms: Math.sqrt(sumSq / trimmed.length) };
}

function buildSnappedKeyContour(
  rawOuterMm: Point2D[],
  bladeLengthMm: number,
  bladeHeightMm: number,
  pins: PinMeasurement[],
  presetId: CalibrationParams['presetId'],
): Point2D[] {
  const spec = KEYWAY_PRESETS[presetId];
  const bowPts = rawOuterMm.filter((p) => p.x <= 0.05);
  if (bowPts.length < 3) return rawOuterMm;

  let topIdx = 0;
  let bestTopD = Infinity;
  let botIdx = 0;
  let bestBotD = Infinity;

  for (let i = 0; i < bowPts.length; i++) {
    const p = bowPts[i];
    const dt = Math.hypot(p.x, p.y - bladeHeightMm);
    const db = Math.hypot(p.x, p.y);
    if (dt < bestTopD) {
      bestTopD = dt;
      topIdx = i;
    }
    if (db < bestBotD) {
      bestBotD = db;
      botIdx = i;
    }
  }

  const pathA: Point2D[] = [];
  let idx = topIdx;
  for (let k = 0; k < bowPts.length; k++) {
    pathA.push(bowPts[idx]);
    if (idx === botIdx) break;
    idx = (idx + 1) % bowPts.length;
  }

  const pathB: Point2D[] = [];
  idx = topIdx;
  for (let k = 0; k < bowPts.length; k++) {
    pathB.push(bowPts[idx]);
    if (idx === botIdx) break;
    idx = (idx - 1 + bowPts.length) % bowPts.length;
  }

  const minXA = Math.min(...pathA.map((p) => p.x));
  const minXB = Math.min(...pathB.map((p) => p.x));
  const bowArc = minXA <= minXB ? pathA : pathB;

  const result: Point2D[] = [
    { x: 0, y: bladeHeightMm },
    ...bowArc.filter((p) => p.x < -0.05),
    { x: 0, y: 0 },
  ];

  const halfAngleRad = ((spec.cutAngleDeg / 2) * Math.PI) / 180;
  const tanHalf = Math.tan(halfAngleRad);
  const flatHalf = spec.flatWidthMm * 0.5;

  const toothPts: Point2D[] = [];
  let prevX = 1.2;
  toothPts.push({ x: prevX, y: 0 });

  for (const pin of pins) {
    const cutDepth = Math.max(0.05, bladeHeightMm - pin.remainingHeightMm);
    const slopeDx = cutDepth * tanHalf;
    const x1 = Math.max(prevX + 0.1, pin.xMm - flatHalf - slopeDx);
    const x2 = pin.xMm - flatHalf;
    const x3 = pin.xMm + flatHalf;
    const x4 = pin.xMm + flatHalf + slopeDx;
    const yRoot = bladeHeightMm - pin.remainingHeightMm;

    if (x1 > prevX + 0.12) toothPts.push({ x: x1, y: 0 });
    toothPts.push({ x: x2, y: yRoot });
    toothPts.push({ x: x3, y: yRoot });
    toothPts.push({ x: x4, y: 0 });
    prevX = x4;
  }

  for (const tp of toothPts) {
    if (tp.x < bladeLengthMm - 2.4) result.push(tp);
  }

  result.push({ x: bladeLengthMm - 2.4, y: 0 });
  result.push({ x: bladeLengthMm, y: bladeHeightMm * 0.56 });
  result.push({ x: bladeLengthMm, y: bladeHeightMm * 0.78 });
  result.push({ x: bladeLengthMm - 1.5, y: bladeHeightMm });

  return result;
}

export function analyzeKeyImage(
  fullImage: ImageData,
  roi: ROI,
  vision: VisionParams,
  calibration: CalibrationParams,
): ExtractedKeyData {
  const t0 = performance.now();

  const roughPxDist = Math.max(
    10,
    Math.hypot(
      calibration.caliperB.x - calibration.caliperA.x,
      calibration.caliperB.y - calibration.caliperA.y,
    ),
  );
  const roughMmPerPx = Math.max(0.01, calibration.referenceMm / roughPxDist);

  const effectiveVision: VisionParams = {
    ...vision,
    detectInteriorTracks:
      vision.detectInteriorTracks || calibration.keyType === 'laser_track',
  };

  const raw = extractKeyContourFromImageData(fullImage, roi, effectiveVision, roughMmPerPx);

  const emptyFusion = {
    faceBLoaded: false,
    faceBResidualMm: null,
    faceBTrackCount: 0,
    silhouetteFused: false,
    sideProfileLoaded: false,
    measuredBladeThicknessMm: null,
    measuredBowThicknessMm: null,
    measuredTipBevelMm: null,
  };

  if (raw.outerContourRoiPx.length < 6) {
    return {
      imageWidth: fullImage.width,
      imageHeight: fullImage.height,
      roiPx: raw.roiPx,
      mmPerPixel: roughMmPerPx,
      outerContourMm: [],
      holeContoursMm: [],
      trackContoursMm: [],
      faceBTrackContoursMm: [],
      outerContourImgPx: [],
      holeContoursImgPx: [],
      trackContoursImgPx: [],
      shoulderLineImgPx: [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
      spineLineImgPx: [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
      detectedAngleDeg: 0,
      appliedThreshold: raw.appliedThreshold,
      shoulderXMm: 0,
      tipXMm: 0,
      bladeLengthMm: 0,
      bladeHeightMm: 0,
      totalLengthMm: 0,
      totalHeightMm: 0,
      pins: [],
      bittingCode: '—',
      fusion: emptyFusion,
      cannyPreviewDataUrl: raw.cannyPreviewDataUrl,
      maskPreviewDataUrl: raw.maskPreviewDataUrl,
      processingTimeMs: performance.now() - t0,
      warning: raw.warning || 'Could not isolate key contour.',
    };
  }

  const outerImgPx = raw.outerContourRoiPx.map((p) => ({
    x: p.x + raw.roiPx.x,
    y: p.y + raw.roiPx.y,
  }));
  const holesImgPx = raw.holeContoursRoiPx.map((hole) =>
    hole.map((p) => ({ x: p.x + raw.roiPx.x, y: p.y + raw.roiPx.y })),
  );
  const tracksImgPx = raw.trackContoursRoiPx.map((tr) =>
    tr.map((p) => ({ x: p.x + raw.roiPx.x, y: p.y + raw.roiPx.y })),
  );

  // 1. PCA Principal Axis Alignment (universal for every key type)
  let cx = 0,
    cy = 0;
  for (const p of outerImgPx) {
    cx += p.x;
    cy += p.y;
  }
  cx /= outerImgPx.length;
  cy /= outerImgPx.length;

  let cxx = 0,
    cyy = 0,
    cxy = 0;
  for (const p of outerImgPx) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    cxx += dx * dx;
    cyy += dy * dy;
    cxy += dx * dy;
  }
  let pcaAngle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);

  let cosA = Math.cos(-pcaAngle);
  let sinA = Math.sin(-pcaAngle);
  let aligned = outerImgPx.map((p) => rotatePoint(p, cx, cy, cosA, sinA));

  let minX = Infinity,
    maxX = -Infinity;
  for (const p of aligned) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
  }
  const spanX = maxX - minX;

  let leftMaxH = 0;
  let rightMaxH = 0;
  for (let k = 1; k <= 8; k++) {
    const lx = minX + (spanX * k) / 24;
    const rx = maxX - (spanX * k) / 24;
    const envL = sampleYEnvelopeAtX(aligned, lx);
    const envR = sampleYEnvelopeAtX(aligned, rx);
    if (envL) leftMaxH = Math.max(leftMaxH, envL.maxY - envL.minY);
    if (envR) rightMaxH = Math.max(rightMaxH, envR.maxY - envR.minY);
  }

  // Ensure Bow (wider) is on LEFT (-X) and Blade/Tip is on RIGHT (+X)
  if (rightMaxH > leftMaxH) {
    pcaAngle += Math.PI;
    cosA = Math.cos(-pcaAngle);
    sinA = Math.sin(-pcaAngle);
    aligned = outerImgPx.map((p) => rotatePoint(p, cx, cy, cosA, sinA));
    minX = Infinity;
    maxX = -Infinity;
    for (const p of aligned) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
    }
  }

  // 2. Spine vs Symmetric Alignment
  const bladeScanStart = minX + spanX * 0.55;
  const bladeScanEnd = maxX - spanX * 0.08;
  const topSamples: Point2D[] = [];
  const botSamples: Point2D[] = [];

  for (let i = 0; i < 24; i++) {
    const sx = bladeScanStart + ((bladeScanEnd - bladeScanStart) * i) / 23;
    const env = sampleYEnvelopeAtX(aligned, sx);
    if (env) {
      topSamples.push({ x: sx, y: env.minY });
      botSamples.push({ x: sx, y: env.maxY });
    }
  }

  const fitTop = fitRobustLine(topSamples);
  const fitBot = fitRobustLine(botSamples);
  const spineIsVisualTop = fitTop.rms <= fitBot.rms;
  const spineFit = spineIsVisualTop ? fitTop : fitBot;

  let fineAngle = 0;
  if (calibration.autoLevel) {
    if (calibration.keyType === 'single_pin') {
      fineAngle = Math.atan(spineFit.slope);
    } else {
      // For double-sided, laser-track, or universal keys: level along midpoint centerline
      const midSlope = (fitTop.slope + fitBot.slope) * 0.5;
      fineAngle = Math.atan(midSlope);
    }
  }

  const manualRad = (calibration.manualRotationDeg * Math.PI) / 180;
  const totalRotRad = -pcaAngle - fineAngle + manualRad;

  const fCos = Math.cos(totalRotRad);
  const fSin = Math.sin(totalRotRad);

  const leveledOuter = outerImgPx.map((p) => rotatePoint(p, cx, cy, fCos, fSin));
  const leveledHoles = holesImgPx.map((h) =>
    h.map((p) => rotatePoint(p, cx, cy, fCos, fSin)),
  );
  const leveledTracks = tracksImgPx.map((tr) =>
    tr.map((p) => rotatePoint(p, cx, cy, fCos, fSin)),
  );

  minX = Infinity;
  maxX = -Infinity;
  let minYAll = Infinity,
    maxYAll = -Infinity;
  for (const p of leveledOuter) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minYAll) minYAll = p.y;
    if (p.y > maxYAll) maxYAll = p.y;
  }

  const envSamples: { x: number; minY: number; maxY: number; h: number }[] = [];
  const totalSpanPx = maxX - minX;
  const sampleCount = 120;
  for (let i = 0; i < sampleCount; i++) {
    const sx = minX + (totalSpanPx * (i + 0.5)) / sampleCount;
    const env = sampleYEnvelopeAtX(leveledOuter, sx);
    if (env) {
      envSamples.push({ x: sx, minY: env.minY, maxY: env.maxY, h: env.maxY - env.minY });
    }
  }

  const bladeSliceStart = Math.floor(envSamples.length * 0.54);
  const bladeSliceEnd = Math.floor(envSamples.length * 0.90);
  const bladeHeights = envSamples
    .slice(bladeSliceStart, bladeSliceEnd)
    .map((s) => s.h)
    .sort((a, b) => a - b);
  const nominalBladeHeightPx =
    bladeHeights.length > 0
      ? bladeHeights[Math.floor(bladeHeights.length * 0.96)]
      : (maxYAll - minYAll) * 0.35;

  const spineVals = envSamples
    .slice(bladeSliceStart, bladeSliceEnd)
    .map((s) => (spineIsVisualTop ? s.minY : s.maxY))
    .sort((a, b) => a - b);
  const spineYPx =
    spineVals.length > 0
      ? spineVals[Math.floor(spineVals.length * 0.5)]
      : spineIsVisualTop
      ? minYAll
      : maxYAll;

  // Detect Shoulder Stop X (step transition where bow height drops to nominal blade height)
  let shoulderXPx = minX + totalSpanPx * 0.45;
  let bowRiseIdx = -1;
  for (let i = Math.floor(envSamples.length * 0.58); i >= 2; i--) {
    if (envSamples[i].h > nominalBladeHeightPx * 1.2) {
      bowRiseIdx = i;
      break;
    }
  }
  if (bowRiseIdx !== -1) {
    // Walk right from bow flare until height settles near nominal blade plateau, then fine-scan
    const scanStart = envSamples[bowRiseIdx].x;
    const scanEnd = envSamples[Math.min(envSamples.length - 1, bowRiseIdx + 6)].x;
    let foundCorner = scanStart;
    const fineSteps = 40;
    for (let k = 0; k <= fineSteps; k++) {
      const sx = scanStart + ((scanEnd - scanStart) * k) / fineSteps;
      const env = sampleYEnvelopeAtX(leveledOuter, sx);
      if (env && env.maxY - env.minY <= nominalBladeHeightPx * 1.07) {
        foundCorner = sx;
        break;
      }
    }
    shoulderXPx = foundCorner;
  }
  const bladeLengthPx = Math.max(10, maxX - shoulderXPx);

  // Physical mm/px Calibration
  let mmPerPixel = roughMmPerPx;
  if (calibration.method === 'caliper') {
    const dPx = Math.max(
      4,
      Math.hypot(
        calibration.caliperB.x - calibration.caliperA.x,
        calibration.caliperB.y - calibration.caliperA.y,
      ),
    );
    mmPerPixel = calibration.referenceMm / dPx;
  } else if (calibration.method === 'blade_length') {
    mmPerPixel = calibration.referenceMm / bladeLengthPx;
  } else if (calibration.method === 'total_length') {
    mmPerPixel = calibration.referenceMm / Math.max(10, totalSpanPx);
  } else if (calibration.method === 'blade_height') {
    mmPerPixel = calibration.referenceMm / Math.max(4, nominalBladeHeightPx);
  }

  const bladeHeightMm = nominalBladeHeightPx * mmPerPixel;
  const bladeLengthMm = bladeLengthPx * mmPerPixel;

  const toCadMm = (p: Point2D): Point2D => ({
    x: (p.x - shoulderXPx) * mmPerPixel,
    y: spineIsVisualTop
      ? (spineYPx - p.y) * mmPerPixel + bladeHeightMm
      : (p.y - spineYPx) * mmPerPixel + bladeHeightMm,
  });

  let outerContourMm = leveledOuter.map(toCadMm);
  const holeContoursMm = leveledHoles.map((h) => h.map(toCadMm));
  const trackContoursMm = leveledTracks
    .map((tr) => tr.map(toCadMm))
    .filter((tr) => {
      // Keep interior tracks/pockets located on the blade / valid region (>= 1.2 mm^2)
      const areaMm = Math.abs(polygonSignedArea(tr));
      const meanX = tr.reduce((acc, p) => acc + p.x, 0) / tr.length;
      return areaMm >= 1.2 && meanX > -3.0;
    });

  if (polygonSignedArea(outerContourMm) < 0) {
    outerContourMm = [...outerContourMm].reverse();
  }
  const fixedHolesMm = holeContoursMm.map((h) =>
    polygonSignedArea(h) > 0 ? [...h].reverse() : h,
  );
  const fixedTracksMm = trackContoursMm.map((t) =>
    polygonSignedArea(t) > 0 ? [...t].reverse() : t,
  );

  // Pin Measurements (for Single-Pin keyways)
  const spec = KEYWAY_PRESETS[calibration.presetId];
  const pins: PinMeasurement[] = [];

  if (calibration.keyType === 'single_pin' && spec.pinCount > 0) {
    for (let i = 0; i < spec.pinCount; i++) {
      const pinIdx = i + 1;
      const pinXMm = spec.shoulderToFirstPinMm + i * spec.pinSpacingMm;

      let measuredRemaining = bladeHeightMm;
      if (pinXMm > 0 && pinXMm < bladeLengthMm - 1.0) {
        let minTopY = bladeHeightMm;
        for (let dx = -0.35; dx <= 0.35; dx += 0.175) {
          const env = sampleYEnvelopeAtX(outerContourMm, pinXMm + dx);
          if (env) {
            const rem = bladeHeightMm - env.minY;
            if (rem > 1.5 && rem < minTopY) minTopY = rem;
          }
        }
        measuredRemaining = minTopY;
      }

      const overrideVal = calibration.pinOverridesMm[pinIdx];
      const isOverridden = typeof overrideVal === 'number';
      let finalRemaining = isOverridden ? overrideVal : measuredRemaining;

      let nearestCode: number | null = null;
      let codeErrorMm: number | null = null;

      if (spec.depthsMm.length > 0) {
        let bestErr = Infinity;
        let bestIdx = 0;
        for (let d = 0; d < spec.depthsMm.length; d++) {
          const err = Math.abs(finalRemaining - spec.depthsMm[d]);
          if (err < bestErr) {
            bestErr = err;
            bestIdx = d;
          }
        }
        nearestCode = spec.firstCodeNumber + bestIdx;
        codeErrorMm = finalRemaining - spec.depthsMm[bestIdx];

        if (calibration.snapPinsToSpec && !isOverridden) {
          finalRemaining = spec.depthsMm[bestIdx];
          codeErrorMm = 0;
        }
      }

      pins.push({
        pinIndex: pinIdx,
        xMm: pinXMm,
        remainingHeightMm: finalRemaining,
        cutDepthMm: Math.max(0, bladeHeightMm - finalRemaining),
        nearestCode,
        codeErrorMm,
        isOverridden,
      });
    }

    const hasManualOverride = Object.keys(calibration.pinOverridesMm).length > 0;
    if (
      (calibration.snapPinsToSpec && calibration.presetId !== 'custom') ||
      hasManualOverride
    ) {
      outerContourMm = buildSnappedKeyContour(
        outerContourMm,
        bladeLengthMm,
        bladeHeightMm,
        pins,
        calibration.presetId,
      );
      if (polygonSignedArea(outerContourMm) < 0) {
        outerContourMm = [...outerContourMm].reverse();
      }
    }
  }

  let mmMinX = Infinity,
    mmMaxX = -Infinity,
    mmMinY = Infinity,
    mmMaxY = -Infinity;
  for (const p of outerContourMm) {
    if (p.x < mmMinX) mmMinX = p.x;
    if (p.x > mmMaxX) mmMaxX = p.x;
    if (p.y < mmMinY) mmMinY = p.y;
    if (p.y > mmMaxY) mmMaxY = p.y;
  }

  const invCos = Math.cos(-totalRotRad);
  const invSin = Math.sin(-totalRotRad);
  const fromCadMmToImgPx = (p: Point2D): Point2D => {
    const lx = p.x / mmPerPixel + shoulderXPx;
    const ly = spineIsVisualTop
      ? spineYPx - (p.y - bladeHeightMm) / mmPerPixel
      : spineYPx + (p.y - bladeHeightMm) / mmPerPixel;
    return rotatePoint({ x: lx, y: ly }, cx, cy, invCos, invSin);
  };

  const outerContourImgPx = outerContourMm.map(fromCadMmToImgPx);
  const holeContoursImgPx = fixedHolesMm.map((h) => h.map(fromCadMmToImgPx));
  const trackContoursImgPx = fixedTracksMm.map((t) => t.map(fromCadMmToImgPx));

  const shoulderLineImgPx: [Point2D, Point2D] = [
    fromCadMmToImgPx({ x: 0, y: -2 }),
    fromCadMmToImgPx({ x: 0, y: bladeHeightMm + 2 }),
  ];
  const spineLineImgPx: [Point2D, Point2D] = [
    fromCadMmToImgPx({ x: 0, y: bladeHeightMm }),
    fromCadMmToImgPx({ x: bladeLengthMm, y: bladeHeightMm }),
  ];

  const bittingCode =
    pins.length > 0 && pins[0].nearestCode !== null
      ? pins.map((p) => p.nearestCode).join('-')
      : calibration.keyType === 'double_sided'
      ? 'Dual-Edge'
      : calibration.keyType === 'laser_track'
      ? `${fixedTracksMm.length} Track${fixedTracksMm.length === 1 ? '' : 's'}`
      : 'Freeform';

  return {
    imageWidth: fullImage.width,
    imageHeight: fullImage.height,
    roiPx: raw.roiPx,
    mmPerPixel,
    outerContourMm,
    holeContoursMm: fixedHolesMm,
    trackContoursMm: fixedTracksMm,
    faceBTrackContoursMm: [],
    outerContourImgPx,
    holeContoursImgPx,
    trackContoursImgPx,
    shoulderLineImgPx,
    spineLineImgPx,
    detectedAngleDeg: ((-totalRotRad * 180) / Math.PI) % 360,
    appliedThreshold: raw.appliedThreshold,
    shoulderXMm: mmMinX,
    tipXMm: mmMaxX,
    bladeLengthMm,
    bladeHeightMm,
    totalLengthMm: mmMaxX - mmMinX,
    totalHeightMm: mmMaxY - mmMinY,
    pins,
    bittingCode,
    fusion: emptyFusion,
    cannyPreviewDataUrl: raw.cannyPreviewDataUrl,
    maskPreviewDataUrl: raw.maskPreviewDataUrl,
    processingTimeMs: performance.now() - t0,
    warning: raw.warning,
  };
}
