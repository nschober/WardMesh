import { analyzeKeyImage, sampleYEnvelopeAtX } from './keyAnalyzer';
import { extractKeyContourFromImageData, polygonSignedArea } from './imageProcessing';
import { CalibrationParams, ExtractedKeyData, Point2D, VisionParams } from './types';

function nearestPointDistanceToPoly(pt: Point2D, poly: Point2D[]): { dist: number; closest: Point2D } {
  let bestDistSq = Infinity;
  let bestPt = poly[0];

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    let proj: Point2D;
    if (lenSq < 1e-9) {
      proj = a;
    } else {
      const t = Math.min(1, Math.max(0, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
      proj = { x: a.x + t * dx, y: a.y + t * dy };
    }
    const dSq = (pt.x - proj.x) ** 2 + (pt.y - proj.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestPt = proj;
    }
  }
  return { dist: Math.sqrt(bestDistSq), closest: bestPt };
}

/**
 * Fuses an optional Opposite Face (Face B) photograph and/or Side Edge Profile photograph
 * into the primary ExtractedKeyData for higher geometric certainty and dual-face milling.
 */
export function fuseMultiViewData(
  primary: ExtractedKeyData,
  faceBImage: ImageData | null,
  sideImage: ImageData | null,
  vision: VisionParams,
  calibration: CalibrationParams,
): ExtractedKeyData {
  if (!primary || primary.outerContourMm.length < 6) return primary;

  let next = {
    ...primary,
    fusion: { ...primary.fusion },
  };

  // 1. Optional Face B (Opposite Face) Alignment, Silhouette Averaging & Back-Side Laser Track Extraction
  if (faceBImage) {
    const fullRoi = { x: 0.04, y: 0.04, width: 0.92, height: 0.92 };
    const faceBRaw = analyzeKeyImage(
      faceBImage,
      fullRoi,
      { ...vision, detectInteriorTracks: true },
      { ...calibration, method: 'total_length', referenceMm: primary.totalLengthMm, snapPinsToSpec: false },
    );

    if (faceBRaw.outerContourMm.length >= 6) {
      // Align Face B to Face A bounding box (mirroring X around mid-X when physical key was flipped over)
      const getBox = (pts: Point2D[]) => {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        return { minX, maxX, minY, maxY, cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 };
      };

      const boxA = getBox(primary.outerContourMm);
      const boxB = getBox(faceBRaw.outerContourMm);

      const mapFromB = (p: Point2D): Point2D => {
        // Flipping physical key left-to-right or top-to-bottom: flipX preserves blade on +X if rotated 180deg,
        // wait: analyzeKeyImage ALWAYS places Bow on -X and Blade on +X!
        // When a key is flipped onto its opposite face, the Bitting/Spine edge flips vertically (Y)!
        const dx = p.x - boxB.cx;
        const dy = calibration.flipOppositeFace ? -(p.y - boxB.cy) : p.y - boxB.cy;
        return { x: boxA.cx + dx, y: boxA.cy + dy };
      };

      const alignedB = faceBRaw.outerContourMm.map(mapFromB);

      // Compute RMS residual between Face A & Face B contours
      let sumSq = 0;
      const fusedOuter: Point2D[] = [];
      for (const pA of primary.outerContourMm) {
        const { dist, closest } = nearestPointDistanceToPoly(pA, alignedB);
        sumSq += dist * dist;
        if (calibration.fuseOppositeSilhouette && dist < 0.55) {
          // Sub-pixel weighted average (60% Face A + 40% Face B) reduces unilateral shadow bias
          fusedOuter.push({
            x: pA.x * 0.6 + closest.x * 0.4,
            y: pA.y * 0.6 + closest.y * 0.4,
          });
        } else {
          fusedOuter.push(pA);
        }
      }
      const residualMm = Math.sqrt(sumSq / primary.outerContourMm.length);

      // Map Face B interior laser tracks / pockets onto -Z bottom face
      const faceBTracks = faceBRaw.trackContoursMm.map((tr) => {
        const mapped = tr.map(mapFromB);
        return polygonSignedArea(mapped) > 0 ? [...mapped].reverse() : mapped;
      });

      next = {
        ...next,
        outerContourMm:
          calibration.fuseOppositeSilhouette && residualMm < 0.75
            ? fusedOuter
            : next.outerContourMm,
        faceBTrackContoursMm: faceBTracks,
        fusion: {
          ...next.fusion,
          faceBLoaded: true,
          faceBResidualMm: residualMm,
          faceBTrackCount: faceBTracks.length,
          silhouetteFused: calibration.fuseOppositeSilhouette && residualMm < 0.75,
        },
      };
    }
  }

  // 2. Optional Side / Edge Profile Thickness & Tip Taper Extraction
  if (sideImage) {
    const fullRoi = { x: 0.04, y: 0.04, width: 0.92, height: 0.92 };
    const rawSide = extractKeyContourFromImageData(
      sideImage,
      fullRoi,
      { ...vision, detectInteriorTracks: false },
      primary.mmPerPixel,
    );

    if (rawSide.outerContourRoiPx.length >= 6) {
      const pts = rawSide.outerContourRoiPx;
      // PCA align side profile horizontally
      let cx = 0, cy = 0;
      for (const p of pts) { cx += p.x; cy += p.y; }
      cx /= pts.length; cy /= pts.length;
      let cxx = 0, cyy = 0, cxy = 0;
      for (const p of pts) {
        const dx = p.x - cx, dy = p.y - cy;
        cxx += dx * dx; cyy += dy * dy; cxy += dx * dy;
      }
      let ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      let cosA = Math.cos(-ang), sinA = Math.sin(-ang);
      let aligned = pts.map((p) => ({
        x: (p.x - cx) * cosA - (p.y - cy) * sinA,
        y: (p.x - cx) * sinA + (p.y - cy) * cosA,
      }));

      let minX = Infinity, maxX = -Infinity;
      for (const p of aligned) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
      }
      const spanPx = Math.max(10, maxX - minX);
      // Scale side profile length to match calibrated Face A totalLengthMm
      const sideMmPerPx = primary.totalLengthMm / spanPx;

      // Sample vertical thickness across 50 slices
      const thicknesses: number[] = [];
      for (let i = 0; i < 50; i++) {
        const sx = minX + (spanPx * (i + 0.5)) / 50;
        const env = sampleYEnvelopeAtX(aligned, sx);
        thicknesses.push(env ? (env.maxY - env.minY) * sideMmPerPx : 0);
      }

      // Check which half is slightly thicker (bow) vs thinner (blade)
      const leftMed = thicknesses.slice(4, 18).sort((a, b) => a - b)[7] ?? 2.2;
      const rightMed = thicknesses.slice(24, 44).sort((a, b) => a - b)[10] ?? 2.05;
      const bowThick = Math.min(4.0, Math.max(1.2, Math.max(leftMed, rightMed)));
      const bladeThick = Math.min(3.5, Math.max(1.2, Math.min(leftMed, rightMed)));

      // Detect tip taper zone where thickness drops below 82% of bladeThick
      const tipArr = leftMed >= rightMed ? thicknesses.slice(35).reverse() : thicknesses.slice(0, 15);
      let taperSlices = 0;
      for (const th of tipArr) {
        if (th < bladeThick * 0.85) taperSlices++;
        else break;
      }
      const tipBevelMm = Math.min(3.0, Math.max(0.4, (taperSlices * primary.totalLengthMm) / 50));

      next = {
        ...next,
        fusion: {
          ...next.fusion,
          sideProfileLoaded: true,
          measuredBladeThicknessMm: Number(bladeThick.toFixed(2)),
          measuredBowThicknessMm: Number(bowThick.toFixed(2)),
          measuredTipBevelMm: Number(tipBevelMm.toFixed(1)),
        },
      };
    }
  }

  return next;
}
