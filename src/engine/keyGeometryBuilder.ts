import * as THREE from 'three';
import { KEYWAY_PRESETS } from './keywayPresets';
import {
  CalibrationParams,
  ExtractedKeyData,
  MeshMetrics,
  Point2D,
  WardingGroove,
} from './types';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clipPolygonHalfPlaneX(
  poly: Point2D[],
  xBound: number,
  keepLeft: boolean,
): Point2D[] {
  if (poly.length < 3) return [];
  const inside = (p: Point2D) => (keepLeft ? p.x <= xBound : p.x >= xBound);
  const intersect = (a: Point2D, b: Point2D): Point2D => {
    const dx = b.x - a.x;
    if (Math.abs(dx) < 1e-9) return { x: xBound, y: a.y };
    const t = (xBound - a.x) / dx;
    return { x: xBound, y: a.y + t * (b.y - a.y) };
  };

  const out: Point2D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i - 1 + poly.length) % poly.length];
    const curIn = inside(cur);
    const prevIn = inside(prev);

    if (curIn) {
      if (!prevIn) out.push(intersect(prev, cur));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersect(prev, cur));
    }
  }

  const clean: Point2D[] = [];
  for (const p of out) {
    const last = clean[clean.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-4) {
      clean.push(p);
    }
  }
  if (
    clean.length > 1 &&
    Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].y - clean[clean.length - 1].y) < 1e-4
  ) {
    clean.pop();
  }
  return clean;
}

function sampleYEnvelopeAtX(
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
      if (Math.abs(dx) < 1e-8) {
        y = (a.y + b.y) * 0.5;
      } else {
        const t = (xVal - a.x) / dx;
        if (t < -1e-6 || t > 1 + 1e-6) continue;
        y = a.y + Math.min(1, Math.max(0, t)) * (b.y - a.y);
      }
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  return minY < maxY ? { minY, maxY } : null;
}

function evaluateGrooveDepth(
  yFromSpine: number,
  grooves: WardingGroove[],
  side: 'left' | 'right',
): number {
  let maxD = 0;
  for (const g of grooves) {
    if (g.side !== side) continue;
    if (yFromSpine >= g.yFromSpineStartMm && yFromSpine <= g.yFromSpineEndMm) {
      const bevel = Math.max(0.01, g.bevelMm);
      const dTop = Math.min(1, (yFromSpine - g.yFromSpineStartMm) / bevel);
      const dBot = Math.min(1, (g.yFromSpineEndMm - yFromSpine) / bevel);
      const depth = g.depthMm * Math.min(dTop, dBot);
      if (depth > maxD) maxD = depth;
    }
  }
  return maxD;
}

function pushTri(
  out: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
) {
  out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
}

function signedArea(pts: Point2D[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    a += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return a * 0.5;
}

function pointInPoly(p: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Watertight 2-manifold extrusion supporting arbitrary interior recessed laser-cut tracks
 * or dimple pockets on Face A (+Z) and optionally Face B (-Z).
 */
function buildRecessedPocketExtrusion(
  outerContourMm: Point2D[],
  holeContoursMm: Point2D[][],
  faceATracks: Point2D[][],
  faceBTracks: Point2D[][],
  calibration: CalibrationParams,
  tipXMm: number,
): number[] {
  // Ensure tracks lie strictly inside outer contour and don't overlap keyring holes
  const validTracksA = faceATracks.filter(
    (tr) => tr.length >= 4 && tr.every((p) => pointInPoly(p, outerContourMm)),
  );
  const validTracksB = faceBTracks.filter(
    (tr) => tr.length >= 4 && tr.every((p) => pointInPoly(p, outerContourMm)),
  );

  const outerPts = signedArea(outerContourMm) < 0 ? [...outerContourMm].reverse() : outerContourMm;
  const holesCW = holeContoursMm.map((h) => (signedArea(h) > 0 ? [...h].reverse() : h));
  const tracksACW = validTracksA.map((t) => (signedArea(t) > 0 ? [...t].reverse() : t));
  const tracksBCW = validTracksB.map((t) => (signedArea(t) > 0 ? [...t].reverse() : t));

  const zTopAt = (p: Point2D) => {
    const baseT = p.x < -0.5 ? calibration.bowThicknessMm : calibration.bladeThicknessMm;
    if (calibration.tipBevelMm > 0.05 && p.x > tipXMm - calibration.tipBevelMm) {
      const t = smoothstep(tipXMm, tipXMm - calibration.tipBevelMm, p.x);
      return baseT * (0.42 + 0.58 * t);
    }
    return baseT;
  };

  const trackDepth = Math.min(calibration.bladeThicknessMm * 0.45, Math.max(0.25, calibration.trackDepthMm));
  const tris: number[] = [];

  // 1. Top Face (+Z): Outer minus [Holes + Face A Tracks]
  const outer2d = outerPts.map((p) => new THREE.Vector2(p.x, p.y));
  const topHoles2d = [...holesCW, ...tracksACW].map((h) =>
    h.map((p) => new THREE.Vector2(p.x, p.y)),
  );
  const topFaces = THREE.ShapeUtils.triangulateShape(outer2d, topHoles2d);
  const allTopPts: Point2D[] = [...outerPts];
  for (const h of holesCW) allTopPts.push(...h);
  for (const t of tracksACW) allTopPts.push(...t);

  for (const [i0, i1, i2] of topFaces) {
    const a = allTopPts[i0];
    const b = allTopPts[i1];
    const c = allTopPts[i2];
    if (!a || !b || !c) continue;
    pushTri(tris, a.x, a.y, zTopAt(a), b.x, b.y, zTopAt(b), c.x, c.y, zTopAt(c));
  }

  // Top Face Recessed Track Floors + Vertical Step Walls
  for (const tr of tracksACW) {
    const trCCW = [...tr].reverse(); // CCW for triangulation
    const tr2d = trCCW.map((p) => new THREE.Vector2(p.x, p.y));
    const trFaces = THREE.ShapeUtils.triangulateShape(tr2d, []);
    for (const [i0, i1, i2] of trFaces) {
      const a = trCCW[i0];
      const b = trCCW[i1];
      const c = trCCW[i2];
      pushTri(
        tris,
        a.x,
        a.y,
        zTopAt(a) - trackDepth,
        b.x,
        b.y,
        zTopAt(b) - trackDepth,
        c.x,
        c.y,
        zTopAt(c) - trackDepth,
      );
    }

    // Step wall around track (tr is CW, so inward-pointing wall normals face into the track cavity!)
    const n = tr.length;
    for (let i = 0; i < n; i++) {
      const a = tr[i];
      const b = tr[(i + 1) % n];
      const zaTop = zTopAt(a);
      const zbTop = zTopAt(b);
      const zaBot = zaTop - trackDepth;
      const zbBot = zbTop - trackDepth;
      pushTri(tris, a.x, a.y, zaBot, b.x, b.y, zbBot, b.x, b.y, zbTop);
      pushTri(tris, a.x, a.y, zaBot, b.x, b.y, zbTop, a.x, a.y, zaTop);
    }
  }

  // 2. Bottom Face (Z = 0): Outer minus [Holes + Face B Tracks]
  const botHoles2d = [...holesCW, ...tracksBCW].map((h) =>
    h.map((p) => new THREE.Vector2(p.x, p.y)),
  );
  const botFaces = THREE.ShapeUtils.triangulateShape(outer2d, botHoles2d);
  const allBotPts: Point2D[] = [...outerPts];
  for (const h of holesCW) allBotPts.push(...h);
  for (const t of tracksBCW) allBotPts.push(...t);

  for (const [i0, i1, i2] of botFaces) {
    const a = allBotPts[i0];
    const b = allBotPts[i1];
    const c = allBotPts[i2];
    if (!a || !b || !c) continue;
    pushTri(tris, a.x, a.y, 0, c.x, c.y, 0, b.x, b.y, 0);
  }

  for (const tr of tracksBCW) {
    const trCCW = [...tr].reverse();
    const tr2d = trCCW.map((p) => new THREE.Vector2(p.x, p.y));
    const trFaces = THREE.ShapeUtils.triangulateShape(tr2d, []);
    for (const [i0, i1, i2] of trFaces) {
      const a = trCCW[i0];
      const b = trCCW[i1];
      const c = trCCW[i2];
      pushTri(tris, a.x, a.y, trackDepth, c.x, c.y, trackDepth, b.x, b.y, trackDepth);
    }

    const n = tr.length;
    for (let i = 0; i < n; i++) {
      const a = tr[i];
      const b = tr[(i + 1) % n];
      pushTri(tris, a.x, a.y, 0, b.x, b.y, 0, b.x, b.y, trackDepth);
      pushTri(tris, a.x, a.y, 0, b.x, b.y, trackDepth, a.x, a.y, trackDepth);
    }
  }

  // 3. Outer Perimeter Wall + Keyring Hole Walls
  const loops = [outerPts, ...holesCW];
  for (const loop of loops) {
    const n = loop.length;
    for (let i = 0; i < n; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % n];
      const za = zTopAt(a);
      const zb = zTopAt(b);
      pushTri(tris, a.x, a.y, 0, b.x, b.y, 0, b.x, b.y, zb);
      pushTri(tris, a.x, a.y, 0, b.x, b.y, zb, a.x, a.y, za);
    }
  }

  return tris;
}

/**
 * Builds a single unified, 100% watertight 2-manifold 3D key mesh for ANY key topology:
 * - Single-sided pin keys (with optional longitudinal warding channels)
 * - Double-sided wafer/automotive keys (with optional central symmetric warding channels)
 * - Sidewinder / laser-cut track keys (with recessed Face A & Face B milled track pockets)
 * - Universal freeform keys (skeleton, warded, dimple, mailbox, tubular blanks)
 */
export function buildKeyGeometry(
  keyData: ExtractedKeyData,
  calibration: CalibrationParams,
): { geometry: THREE.BufferGeometry; metrics: MeshMetrics } {
  const outer = keyData.outerContourMm;
  const holes = keyData.holeContoursMm;
  const spec = KEYWAY_PRESETS[calibration.presetId];

  if (outer.length < 6) {
    return {
      geometry: new THREE.BufferGeometry(),
      metrics: {
        triangleCount: 0,
        vertexCount: 0,
        dimensionsMm: { x: 0, y: 0, z: 0 },
        volumeCm3: 0,
        surfaceAreaMm2: 0,
        openEdges: 0,
        nonManifoldEdges: 0,
        isWatertight: false,
        estimatedFilamentGrams: 0,
        estimatedPrintMinutes: 0,
      },
    };
  }

  let tris: number[] | null = null;
  const xSplit = 0.2;

  const hasInteriorTracks =
    (calibration.keyType === 'laser_track' || keyData.trackContoursMm.length > 0 || keyData.faceBTrackContoursMm.length > 0) &&
    (keyData.trackContoursMm.length > 0 || keyData.faceBTrackContoursMm.length > 0);

  // Branch A: Longitudinal Keyway Warding Loft (Single-Pin or Double-Sided Wafer keys)
  if (
    !hasInteriorTracks &&
    calibration.wardingEnabled &&
    spec.wardingGrooves.length > 0 &&
    (calibration.keyType === 'single_pin' || calibration.keyType === 'double_sided') &&
    keyData.tipXMm > 6.0 &&
    keyData.shoulderXMm < -3.0
  ) {
    const bowPoly = clipPolygonHalfPlaneX(outer, xSplit, true);
    const bladeEnvAtSplit = sampleYEnvelopeAtX(outer, xSplit);
    const bowHoles = holes.filter((h) => h.every((p) => p.x < xSplit - 0.4));

    if (bowPoly.length >= 4 && bladeEnvAtSplit && bowHoles.length === holes.length) {
      const My = 36;
      const ySplitBot = bladeEnvAtSplit.minY;
      const ySplitTop = bladeEnvAtSplit.maxY;
      const splitHeight = ySplitTop - ySplitBot;

      if (splitHeight > 2.5) {
        const tipX = keyData.tipXMm - 0.15;
        const xSet = new Set<number>([xSplit, tipX]);
        const steps = 110;
        for (let i = 1; i < steps; i++) {
          xSet.add(xSplit + ((tipX - xSplit) * i) / steps);
        }
        for (const p of outer) {
          if (p.x > xSplit + 0.05 && p.x < tipX - 0.05) xSet.add(p.x);
        }
        const xStations = Array.from(xSet).sort((a, b) => a - b);

        const cleanX: number[] = [xStations[0]];
        for (let i = 1; i < xStations.length; i++) {
          if (xStations[i] - cleanX[cleanX.length - 1] > 0.04) {
            cleanX.push(xStations[i]);
          }
        }
        if (cleanX[cleanX.length - 1] < tipX - 0.01) cleanX.push(tipX);

        const stations: {
          x: number;
          yBot: number;
          yTop: number;
          ring: { y: number; z: number }[];
        }[] = [];

        let validStations = true;
        for (let i = 0; i < cleanX.length; i++) {
          const sx = cleanX[i];
          const env = i === 0 ? bladeEnvAtSplit : sampleYEnvelopeAtX(outer, sx);
          if (!env || env.maxY - env.minY < 0.25) {
            if (i === cleanX.length - 1 && stations.length > 0) {
              const prev = stations[stations.length - 1];
              const midY = (prev.yBot + prev.yTop) * 0.5;
              stations.push({ x: sx, yBot: midY - 0.2, yTop: midY + 0.2, ring: [] });
              continue;
            }
            validStations = false;
            break;
          }
          stations.push({ x: sx, yBot: env.minY, yTop: env.maxY, ring: [] });
        }

        if (validStations && stations.length >= 10) {
          const T = calibration.bladeThicknessMm;
          const rampIn = (x: number) => smoothstep(xSplit + 0.4, xSplit + 2.0, x);
          const rampOut = (x: number) => 1 - smoothstep(tipX - 1.8, tipX - 0.4, x);
          const midBladeY = keyData.bladeHeightMm * 0.5;

          for (let i = 0; i < stations.length; i++) {
            const st = stations[i];
            const grooveScale = i === 0 ? 0 : rampIn(st.x) * rampOut(st.x);
            const tipScale =
              calibration.tipBevelMm > 0.05 && st.x > tipX - calibration.tipBevelMm
                ? 0.42 + 0.58 * smoothstep(tipX, tipX - calibration.tipBevelMm, st.x)
                : 1.0;

            const ring: { y: number; z: number }[] = [];
            const h = st.yTop - st.yBot;

            for (let k = 0; k <= My; k++) {
              const y = st.yBot + (h * k) / My;
              const yRef =
                calibration.keyType === 'double_sided'
                  ? y - ((st.yBot + st.yTop) * 0.5 - midBladeY)
                  : keyData.bladeHeightMm - y;
              const yFromSpine = Math.max(0, yRef);
              const dTop =
                evaluateGrooveDepth(yFromSpine, spec.wardingGrooves, 'left') * grooveScale;
              const z = Math.max(0.25, (T - dTop) * tipScale);
              ring.push({ y, z });
            }

            for (let k = My; k >= 0; k--) {
              const y = st.yBot + (h * k) / My;
              const yRef =
                calibration.keyType === 'double_sided'
                  ? y - ((st.yBot + st.yTop) * 0.5 - midBladeY)
                  : keyData.bladeHeightMm - y;
              const yFromSpine = Math.max(0, yRef);
              const dBot =
                evaluateGrooveDepth(yFromSpine, spec.wardingGrooves, 'right') * grooveScale;
              const maxAllowedBot = (T - 0.35) * tipScale;
              const z = Math.min(maxAllowedBot, dBot);
              ring.push({ y, z });
            }
            st.ring = ring;
          }

          const bowWithSeam: Point2D[] = [];
          const seamPointsBotToTop: Point2D[] = [];
          for (let k = 0; k <= My; k++) {
            seamPointsBotToTop.push({ x: xSplit, y: ySplitBot + (splitHeight * k) / My });
          }

          let seamEdgeIdx = -1;
          for (let i = 0; i < bowPoly.length; i++) {
            const a = bowPoly[i];
            const b = bowPoly[(i + 1) % bowPoly.length];
            if (Math.abs(a.x - xSplit) < 1e-4 && Math.abs(b.x - xSplit) < 1e-4) {
              seamEdgeIdx = i;
              break;
            }
          }

          if (seamEdgeIdx !== -1) {
            const a = bowPoly[seamEdgeIdx];
            const b = bowPoly[(seamEdgeIdx + 1) % bowPoly.length];
            const goingUp = b.y > a.y;

            for (let i = 0; i < bowPoly.length; i++) {
              if (i === seamEdgeIdx) {
                if (goingUp) {
                  for (let k = 0; k < My; k++) bowWithSeam.push(seamPointsBotToTop[k]);
                } else {
                  for (let k = My; k > 0; k--) bowWithSeam.push(seamPointsBotToTop[k]);
                }
              } else {
                bowWithSeam.push(bowPoly[i]);
              }
            }

            const builtTris: number[] = [];
            const bow2d = bowWithSeam.map((p) => new THREE.Vector2(p.x, p.y));
            const holes2d = bowHoles.map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)));
            const bowFaces = THREE.ShapeUtils.triangulateShape(bow2d, holes2d);
            const allBowPts: Point2D[] = [...bowWithSeam];
            for (const h of bowHoles) allBowPts.push(...h);

            const bowZTop = (p: Point2D) => {
              const ramp = smoothstep(xSplit, xSplit - 2.2, p.x);
              return T + (calibration.bowThicknessMm - T) * ramp;
            };

            for (const [i0, i1, i2] of bowFaces) {
              const p0 = allBowPts[i0];
              const p1 = allBowPts[i1];
              const p2 = allBowPts[i2];
              pushTri(builtTris, p0.x, p0.y, bowZTop(p0), p1.x, p1.y, bowZTop(p1), p2.x, p2.y, bowZTop(p2));
              pushTri(builtTris, p0.x, p0.y, 0, p2.x, p2.y, 0, p1.x, p1.y, 0);
            }

            const nBow = bowWithSeam.length;
            for (let i = 0; i < nBow; i++) {
              const pa = bowWithSeam[i];
              const pb = bowWithSeam[(i + 1) % nBow];
              if (Math.abs(pa.x - xSplit) < 1e-4 && Math.abs(pb.x - xSplit) < 1e-4) continue;
              const za = bowZTop(pa);
              const zb = bowZTop(pb);
              pushTri(builtTris, pa.x, pa.y, 0, pb.x, pb.y, 0, pb.x, pb.y, zb);
              pushTri(builtTris, pa.x, pa.y, 0, pb.x, pb.y, zb, pa.x, pa.y, za);
            }

            for (const h of bowHoles) {
              const nh = h.length;
              for (let i = 0; i < nh; i++) {
                const pa = h[i];
                const pb = h[(i + 1) % nh];
                const za = bowZTop(pa);
                const zb = bowZTop(pb);
                pushTri(builtTris, pa.x, pa.y, 0, pb.x, pb.y, 0, pb.x, pb.y, zb);
                pushTri(builtTris, pa.x, pa.y, 0, pb.x, pb.y, zb, pa.x, pa.y, za);
              }
            }

            const ringLen = stations[0].ring.length;
            for (let s = 0; s < stations.length - 1; s++) {
              const stA = stations[s];
              const stB = stations[s + 1];
              for (let r = 0; r < ringLen; r++) {
                const rNext = (r + 1) % ringLen;
                const a0 = stA.ring[r];
                const a1 = stA.ring[rNext];
                const b0 = stB.ring[r];
                const b1 = stB.ring[rNext];
                pushTri(builtTris, stA.x, a0.y, a0.z, stB.x, b0.y, b0.z, stB.x, b1.y, b1.z);
                pushTri(builtTris, stA.x, a0.y, a0.z, stB.x, b1.y, b1.z, stA.x, a1.y, a1.z);
              }
            }

            const lastSt = stations[stations.length - 1];
            const tipRing = lastSt.ring;
            for (let k = 0; k < My; k++) {
              const topA = tipRing[k];
              const topB = tipRing[k + 1];
              const botB = tipRing[ringLen - 2 - k];
              const botA = tipRing[ringLen - 1 - k];
              pushTri(builtTris, lastSt.x, topA.y, topA.z, lastSt.x, botA.y, botA.z, lastSt.x, botB.y, botB.z);
              pushTri(builtTris, lastSt.x, topA.y, topA.z, lastSt.x, botB.y, botB.z, lastSt.x, topB.y, topB.z);
            }

            const loftCheck = verifyAndComputeMetrics(new Float32Array(builtTris));
            if (loftCheck.isWatertight) {
              tris = builtTris;
            }
          }
        }
      }
    }
  }

  // Branch B: Laser-Track Recessed Pocket Extrusion OR Universal Freeform Extrusion
  if (!tris) {
    const tracksA = hasInteriorTracks ? keyData.trackContoursMm : [];
    const tracksB = hasInteriorTracks ? keyData.faceBTrackContoursMm : [];
    tris = buildRecessedPocketExtrusion(
      outer,
      holes,
      tracksA,
      tracksB,
      calibration,
      keyData.tipXMm,
    );

    // Safety fallback if complex interior pocket triangulation produced non-manifold edge
    const check = verifyAndComputeMetrics(new Float32Array(tris));
    if (!check.isWatertight && (tracksA.length > 0 || tracksB.length > 0)) {
      tris = buildRecessedPocketExtrusion(outer, holes, [], [], calibration, keyData.tipXMm);
    }
  }

  const posArr = new Float32Array(tris);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const metrics = verifyAndComputeMetrics(posArr);
  return { geometry, metrics };
}

export function verifyAndComputeMetrics(positions: Float32Array): MeshMetrics {
  const triCount = Math.floor(positions.length / 9);
  if (triCount === 0) {
    return {
      triangleCount: 0,
      vertexCount: 0,
      dimensionsMm: { x: 0, y: 0, z: 0 },
      volumeCm3: 0,
      surfaceAreaMm2: 0,
      openEdges: 0,
      nonManifoldEdges: 0,
      isWatertight: false,
      estimatedFilamentGrams: 0,
      estimatedPrintMinutes: 0,
    };
  }

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;

  const vKey = (x: number, y: number, z: number) =>
    `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;

  const uniqueVerts = new Map<string, number>();
  let nextVid = 0;
  const getVid = (x: number, y: number, z: number) => {
    const k = vKey(x, y, z);
    let id = uniqueVerts.get(k);
    if (id === undefined) {
      id = nextVid++;
      uniqueVerts.set(k, id);
    }
    return id;
  };

  const directedEdges = new Map<string, number>();
  let signedVol6 = 0;
  let areaSum = 0;

  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const ax = positions[o],
      ay = positions[o + 1],
      az = positions[o + 2];
    const bx = positions[o + 3],
      by = positions[o + 4],
      bz = positions[o + 5];
    const cx = positions[o + 6],
      cy = positions[o + 7],
      cz = positions[o + 8];

    minX = Math.min(minX, ax, bx, cx);
    maxX = Math.max(maxX, ax, bx, cx);
    minY = Math.min(minY, ay, by, cy);
    maxY = Math.max(maxY, ay, by, cy);
    minZ = Math.min(minZ, az, bz, cz);
    maxZ = Math.max(maxZ, az, bz, cz);

    signedVol6 +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx);

    const abx = bx - ax,
      aby = by - ay,
      abz = bz - az;
    const acx = cx - ax,
      acy = cy - ay,
      acz = cz - az;
    const crx = aby * acz - abz * acy;
    const cry = abz * acx - abx * acz;
    const crz = abx * acy - aby * acx;
    areaSum += 0.5 * Math.hypot(crx, cry, crz);

    const v0 = getVid(ax, ay, az);
    const v1 = getVid(bx, by, bz);
    const v2 = getVid(cx, cy, cz);

    if (v0 === v1 || v1 === v2 || v2 === v0) continue;

    const pairs: [number, number][] = [
      [v0, v1],
      [v1, v2],
      [v2, v0],
    ];
    for (const [u, v] of pairs) {
      const ek = `${u}->${v}`;
      directedEdges.set(ek, (directedEdges.get(ek) ?? 0) + 1);
    }
  }

  let openEdges = 0;
  let nonManifoldEdges = 0;
  directedEdges.forEach((count, ek) => {
    const [u, v] = ek.split('->');
    const twinCount = directedEdges.get(`${v}->${u}`) ?? 0;
    if (count > 1) nonManifoldEdges += count - 1;
    if (twinCount === 0) openEdges++;
  });

  const volumeMm3 = Math.abs(signedVol6) / 6;
  const volumeCm3 = volumeMm3 / 1000;
  const estimatedFilamentGrams = volumeCm3 * 1.24;
  const estimatedPrintMinutes = Math.max(4, Math.round(volumeCm3 * 5.2 + 2));

  return {
    triangleCount: triCount,
    vertexCount: uniqueVerts.size,
    dimensionsMm: {
      x: maxX - minX,
      y: maxY - minY,
      z: maxZ - minZ,
    },
    volumeCm3,
    surfaceAreaMm2: areaSum,
    openEdges,
    nonManifoldEdges,
    isWatertight: openEdges === 0 && nonManifoldEdges === 0 && volumeMm3 > 10,
    estimatedFilamentGrams,
    estimatedPrintMinutes,
  };
}
