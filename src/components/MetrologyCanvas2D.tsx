import React, { useEffect, useRef, useState } from 'react';
import {
  CalibrationMethod,
  CanvasViewMode,
  ExtractedKeyData,
  Point2D,
  ROI,
} from '../engine/types';

interface MetrologyCanvas2DProps {
  imageElement: HTMLImageElement | null;
  keyData: ExtractedKeyData | null;
  roi: ROI;
  onRoiChange: (next: ROI) => void;
  caliperA: Point2D;
  caliperB: Point2D;
  onCalipersChange: (a: Point2D, b: Point2D) => void;
  calibrationMethod: CalibrationMethod;
  viewMode: CanvasViewMode;
  onViewModeChange: (mode: CanvasViewMode) => void;
}

type DragTarget =
  | { type: 'caliperA' }
  | { type: 'caliperB' }
  | { type: 'roi_tl'; startRoi: ROI; startImg: Point2D }
  | { type: 'roi_br'; startRoi: ROI; startImg: Point2D }
  | { type: 'roi_move'; startRoi: ROI; startImg: Point2D }
  | null;

export const MetrologyCanvas2D: React.FC<MetrologyCanvas2DProps> = ({
  imageElement,
  keyData,
  roi,
  onRoiChange,
  caliperA,
  caliperB,
  onCalipersChange,
  calibrationMethod,
  viewMode,
  onViewModeChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drag, setDrag] = useState<DragTarget>(null);
  const [hoverCursor, setHoverCursor] = useState<string>('crosshair');
  const [magnifierPos, setMagnifierPos] = useState<Point2D | null>(null);

  const cannyImgRef = useRef<HTMLImageElement | null>(null);
  const maskImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (keyData?.cannyPreviewDataUrl) {
      const img = new Image();
      img.onload = () => {
        cannyImgRef.current = img;
        drawCanvas();
      };
      img.src = keyData.cannyPreviewDataUrl;
    }
  }, [keyData?.cannyPreviewDataUrl]);

  useEffect(() => {
    if (keyData?.maskPreviewDataUrl) {
      const img = new Image();
      img.onload = () => {
        maskImgRef.current = img;
        drawCanvas();
      };
      img.src = keyData.maskPreviewDataUrl;
    }
  }, [keyData?.maskPreviewDataUrl]);

  const getLayoutTransform = () => {
    const canvas = canvasRef.current;
    if (!canvas || !imageElement) return null;
    const cw = canvas.width;
    const ch = canvas.height;
    const iw = imageElement.naturalWidth;
    const ih = imageElement.naturalHeight;
    const pad = 20;
    const scale = Math.min((cw - pad * 2) / iw, (ch - pad * 2) / ih);
    const ox = (cw - iw * scale) * 0.5;
    const oy = (ch - ih * scale) * 0.5;
    return { cw, ch, iw, ih, scale, ox, oy };
  };

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(100, Math.round(rect.width * dpr));
    const targetH = Math.max(100, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#070A0F';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle precision optical stage grid
    ctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
    const gridStep = 24 * dpr;
    for (let gx = gridStep; gx < canvas.width; gx += gridStep) {
      for (let gy = gridStep; gy < canvas.height; gy += gridStep) {
        ctx.fillRect(gx, gy, 1.2 * dpr, 1.2 * dpr);
      }
    }

    const tf = getLayoutTransform();
    if (!tf || !imageElement) return;
    const toScreen = (p: Point2D): Point2D => ({
      x: tf.ox + p.x * tf.scale,
      y: tf.oy + p.y * tf.scale,
    });

    ctx.drawImage(
      imageElement,
      tf.ox,
      tf.oy,
      tf.iw * tf.scale,
      tf.ih * tf.scale,
    );

    const rx = tf.ox + roi.x * tf.iw * tf.scale;
    const ry = tf.oy + roi.y * tf.ih * tf.scale;
    const rw = roi.width * tf.iw * tf.scale;
    const rh = roi.height * tf.ih * tf.scale;

    ctx.save();
    ctx.fillStyle = 'rgba(7, 10, 15, 0.62)';
    ctx.beginPath();
    ctx.rect(tf.ox, tf.oy, tf.iw * tf.scale, tf.ih * tf.scale);
    ctx.rect(rx, ry, rw, rh);
    ctx.fill('evenodd');
    ctx.restore();

    if (viewMode === 'canny' && cannyImgRef.current) {
      ctx.drawImage(cannyImgRef.current, rx, ry, rw, rh);
    } else if (viewMode === 'mask' && maskImgRef.current) {
      ctx.drawImage(maskImgRef.current, rx, ry, rw, rh);
    }

    // ROI dashed frame + corner reticle brackets
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.15 * dpr;
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.setLineDash([]);

    const brLen = 10 * dpr;
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    // Top-left bracket
    ctx.moveTo(rx, ry + brLen);
    ctx.lineTo(rx, ry);
    ctx.lineTo(rx + brLen, ry);
    // Bottom-right bracket
    ctx.moveTo(rx + rw - brLen, ry + rh);
    ctx.lineTo(rx + rw, ry + rh);
    ctx.lineTo(rx + rw, ry + rh - brLen);
    ctx.stroke();

    const handleSize = 6 * dpr;
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(rx - handleSize * 0.5, ry - handleSize * 0.5, handleSize, handleSize);
    ctx.fillRect(rx + rw - handleSize * 0.5, ry + rh - handleSize * 0.5, handleSize, handleSize);

    // Extracted Contours & Optical Alignment Guides
    if (keyData && keyData.outerContourImgPx.length > 2) {
      // Spine Reference Line
      const spA = toScreen(keyData.spineLineImgPx[0]);
      const spB = toScreen(keyData.spineLineImgPx[1]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1.2 * dpr;
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.beginPath();
      ctx.moveTo(spA.x, spA.y);
      ctx.lineTo(spB.x, spB.y);
      ctx.stroke();

      // Shoulder Stop Line
      const shA = toScreen(keyData.shoulderLineImgPx[0]);
      const shB = toScreen(keyData.shoulderLineImgPx[1]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
      ctx.beginPath();
      ctx.moveTo(shA.x, shA.y);
      ctx.lineTo(shB.x, shB.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Outer Key Silhouette
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 2.0 * dpr;
      ctx.beginPath();
      const p0 = toScreen(keyData.outerContourImgPx[0]);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < keyData.outerContourImgPx.length; i++) {
        const pt = toScreen(keyData.outerContourImgPx[i]);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.stroke();

      // Keyring Holes
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.8 * dpr;
      for (const hole of keyData.holeContoursImgPx) {
        if (hole.length < 3) continue;
        ctx.beginPath();
        const h0 = toScreen(hole[0]);
        ctx.moveTo(h0.x, h0.y);
        for (let i = 1; i < hole.length; i++) {
          const hp = toScreen(hole[i]);
          ctx.lineTo(hp.x, hp.y);
        }
        ctx.closePath();
        ctx.stroke();
      }

      // Interior Laser-Cut Milled Tracks / Dimple Pockets
      if (keyData.trackContoursImgPx.length > 0) {
        ctx.save();
        ctx.strokeStyle = '#FB7185';
        ctx.fillStyle = 'rgba(251, 113, 133, 0.16)';
        ctx.lineWidth = 1.9 * dpr;
        for (const tr of keyData.trackContoursImgPx) {
          if (tr.length < 3) continue;
          ctx.beginPath();
          const t0 = toScreen(tr[0]);
          ctx.moveTo(t0.x, t0.y);
          for (let i = 1; i < tr.length; i++) {
            const tp = toScreen(tr[i]);
            ctx.lineTo(tp.x, tp.y);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Two-Point Reference Caliper
    if (calibrationMethod === 'caliper') {
      const a = toScreen(caliperA);
      const b = toScreen(caliperB);

      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
      const tick = 9 * dpr;
      for (const pt of [a, b]) {
        ctx.beginPath();
        ctx.moveTo(pt.x - Math.cos(ang) * tick, pt.y - Math.sin(ang) * tick);
        ctx.lineTo(pt.x + Math.cos(ang) * tick, pt.y + Math.sin(ang) * tick);
        ctx.stroke();
      }

      for (const [idx, pt] of [a, b].entries()) {
        ctx.fillStyle = '#070A0F';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 7 * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();

        ctx.fillStyle = '#FCD34D';
        ctx.font = `600 ${9 * dpr}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(idx === 0 ? 'A' : 'B', pt.x, pt.y + 0.5 * dpr);
      }
    }

    // 4x Zoom Loupe while dragging Calipers
    if (magnifierPos && (drag?.type === 'caliperA' || drag?.type === 'caliperB')) {
      const loupeSize = 116 * dpr;
      const lx = canvas.width - loupeSize - 16 * dpr;
      const ly = 16 * dpr;
      const zoom = 4;
      const srcW = loupeSize / (tf.scale * zoom);

      ctx.save();
      ctx.beginPath();
      ctx.rect(lx, ly, loupeSize, loupeSize);
      ctx.clip();
      ctx.fillStyle = '#070A0F';
      ctx.fillRect(lx, ly, loupeSize, loupeSize);
      ctx.drawImage(
        imageElement,
        magnifierPos.x - srcW * 0.5,
        magnifierPos.y - srcW * 0.5,
        srcW,
        srcW,
        lx,
        ly,
        loupeSize,
        loupeSize,
      );

      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.moveTo(lx + loupeSize * 0.5, ly);
      ctx.lineTo(lx + loupeSize * 0.5, ly + loupeSize);
      ctx.moveTo(lx, ly + loupeSize * 0.5);
      ctx.lineTo(lx + loupeSize, ly + loupeSize * 0.5);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeRect(lx, ly, loupeSize, loupeSize);
    }
  };

  useEffect(() => {
    drawCanvas();
  }, [imageElement, keyData, roi, caliperA, caliperB, calibrationMethod, viewMode, drag, magnifierPos]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(() => drawCanvas());
    obs.observe(el);
    return () => obs.disconnect();
  }, [imageElement, keyData, roi, caliperA, caliperB, calibrationMethod, viewMode]);

  const eventToImagePoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D | null => {
    const canvas = canvasRef.current;
    const tf = getLayoutTransform();
    if (!canvas || !tf) return null;
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / rect.width;
    const sx = (e.clientX - rect.left) * dpr;
    const sy = (e.clientY - rect.top) * dpr;
    return {
      x: Math.min(tf.iw, Math.max(0, (sx - tf.ox) / tf.scale)),
      y: Math.min(tf.ih, Math.max(0, (sy - tf.oy) / tf.scale)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tf = getLayoutTransform();
    const pt = eventToImagePoint(e);
    if (!tf || !pt) return;
    const hitR = 14 / tf.scale;

    if (calibrationMethod === 'caliper') {
      if (Math.hypot(pt.x - caliperA.x, pt.y - caliperA.y) <= hitR) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ type: 'caliperA' });
        setMagnifierPos(pt);
        return;
      }
      if (Math.hypot(pt.x - caliperB.x, pt.y - caliperB.y) <= hitR) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ type: 'caliperB' });
        setMagnifierPos(pt);
        return;
      }
    }

    const rx0 = roi.x * tf.iw;
    const ry0 = roi.y * tf.ih;
    const rx1 = (roi.x + roi.width) * tf.iw;
    const ry1 = (roi.y + roi.height) * tf.ih;

    if (Math.hypot(pt.x - rx0, pt.y - ry0) <= hitR) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ type: 'roi_tl', startRoi: roi, startImg: pt });
      return;
    }
    if (Math.hypot(pt.x - rx1, pt.y - ry1) <= hitR) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ type: 'roi_br', startRoi: roi, startImg: pt });
      return;
    }
    if (pt.x > rx0 && pt.x < rx1 && pt.y > ry0 && pt.y < ry1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ type: 'roi_move', startRoi: roi, startImg: pt });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tf = getLayoutTransform();
    const pt = eventToImagePoint(e);
    if (!tf || !pt) return;

    if (!drag) {
      const hitR = 14 / tf.scale;
      if (
        calibrationMethod === 'caliper' &&
        (Math.hypot(pt.x - caliperA.x, pt.y - caliperA.y) <= hitR ||
          Math.hypot(pt.x - caliperB.x, pt.y - caliperB.y) <= hitR)
      ) {
        setHoverCursor('grab');
        return;
      }
      const rx0 = roi.x * tf.iw;
      const ry0 = roi.y * tf.ih;
      const rx1 = (roi.x + roi.width) * tf.iw;
      const ry1 = (roi.y + roi.height) * tf.ih;
      if (
        Math.hypot(pt.x - rx0, pt.y - ry0) <= hitR ||
        Math.hypot(pt.x - rx1, pt.y - ry1) <= hitR
      ) {
        setHoverCursor('nwse-resize');
      } else if (pt.x > rx0 && pt.x < rx1 && pt.y > ry0 && pt.y < ry1) {
        setHoverCursor('move');
      } else {
        setHoverCursor('crosshair');
      }
      return;
    }

    if (drag.type === 'caliperA') {
      onCalipersChange(pt, caliperB);
      setMagnifierPos(pt);
    } else if (drag.type === 'caliperB') {
      onCalipersChange(caliperA, pt);
      setMagnifierPos(pt);
    } else if (drag.type === 'roi_tl') {
      const nx = Math.min(drag.startRoi.x + drag.startRoi.width - 0.12, Math.max(0, pt.x / tf.iw));
      const ny = Math.min(drag.startRoi.y + drag.startRoi.height - 0.12, Math.max(0, pt.y / tf.ih));
      onRoiChange({
        x: nx,
        y: ny,
        width: drag.startRoi.x + drag.startRoi.width - nx,
        height: drag.startRoi.y + drag.startRoi.height - ny,
      });
    } else if (drag.type === 'roi_br') {
      const nw = Math.min(1 - drag.startRoi.x, Math.max(0.12, pt.x / tf.iw - drag.startRoi.x));
      const nh = Math.min(1 - drag.startRoi.y, Math.max(0.12, pt.y / tf.ih - drag.startRoi.y));
      onRoiChange({ ...drag.startRoi, width: nw, height: nh });
    } else if (drag.type === 'roi_move') {
      const dx = (pt.x - drag.startImg.x) / tf.iw;
      const dy = (pt.y - drag.startImg.y) / tf.ih;
      const nx = Math.min(1 - drag.startRoi.width, Math.max(0, drag.startRoi.x + dx));
      const ny = Math.min(1 - drag.startRoi.height, Math.max(0, drag.startRoi.y + dy));
      onRoiChange({ ...drag.startRoi, x: nx, y: ny });
    }
  };

  const handlePointerUp = () => {
    setDrag(null);
    setMagnifierPos(null);
  };

  const trackCount =
    (keyData?.trackContoursMm.length ?? 0) + (keyData?.faceBTrackContoursMm.length ?? 0);

  return (
    <div ref={containerRef} className="relative flex-1 h-full w-full overflow-hidden bg-[#070A0F]">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ cursor: drag ? 'grabbing' : hoverCursor }}
        className="block w-full h-full touch-none"
      />

      {/* Top-Left Optical Stage Mode Switcher */}
      <div className="absolute top-3 left-3 flex items-center gap-1 p-1 bg-[#101520] border border-[#1E2738] rounded-md">
        {(
          [
            { id: 'overlay', label: 'Photo + Contour' },
            { id: 'canny', label: 'Canny Edges' },
            { id: 'mask', label: 'Binary Mask' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onViewModeChange(tab.id)}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === tab.id
                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/35'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Bottom Metrology Telemetry Strip */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-[#101520]/95 border border-[#1E2738] rounded-md text-xs text-slate-400 pointer-events-none">
        <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums">
          <span>
            Scale{' '}
            <strong className="text-slate-100 font-medium">
              {keyData ? `${keyData.mmPerPixel.toFixed(4)} mm/px` : '—'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>
            Angle{' '}
            <strong className="text-slate-100 font-medium">
              {keyData ? `${keyData.detectedAngleDeg.toFixed(2)}°` : '—'}
            </strong>
          </span>
          {trackCount > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="text-rose-300">
                {trackCount} Milled Track{trackCount === 1 ? '' : 's'}
              </span>
            </>
          )}
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>
            Compute{' '}
            <strong className="text-slate-100 font-medium">
              {keyData ? `${keyData.processingTimeMs.toFixed(0)} ms` : '—'}
            </strong>
          </span>
        </div>
        <div className="text-[11px] text-slate-400">
          {calibrationMethod === 'caliper'
            ? 'Drag A/B calipers onto coin or ruler · Drag ROI brackets to isolate key'
            : 'Drag ROI brackets to isolate key'}
        </div>
      </div>

      {keyData?.warning && (
        <div className="absolute top-14 left-3 max-w-sm px-3 py-2 bg-amber-950/90 border border-amber-500/40 rounded-md text-xs text-amber-200">
          {keyData.warning}
        </div>
      )}
    </div>
  );
};
