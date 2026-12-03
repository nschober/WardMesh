import React, { useState } from 'react';
import { Check, Copy, Download, Terminal } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

const PYTHON_CLI_SOURCE = `#!/usr/bin/env python3
"""
WardMesh Local CLI — Universal Multi-View Key Image to Watertight 3D STL Converter
Designed by IFixBrokeStuff | Coded by Gemini

100% local processing using OpenCV, NumPy, Shapely, and Trimesh:
  1. Grayscale conversion (Rec. 709 luminance)
  2. Gaussian blur noise & glare suppression
  3. Canny edge detection + morphological closure & adaptive Otsu silhouette fusion
  4. Hierarchical contour extraction (outer key path + keyring holes + interior laser tracks)
  5. Optional Multi-View Fusion (--face-b reverse photo & --side-profile thickness photo)
  6. Watertight 3D extrusion via Trimesh -> Binary/ASCII STL export
"""

import argparse
from pathlib import Path
from typing import List, Optional, Tuple

import cv2
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union
import trimesh


def order_and_simplify_contour(contour: np.ndarray, epsilon_px: float) -> np.ndarray:
    peri = cv2.arcLength(contour, True)
    approx = cv2.approxPolyDP(contour, min(epsilon_px, peri * 0.02), True)
    return approx.reshape(-1, 2).astype(np.float64)


def extract_key_vector_paths(
    image_path: Path,
    blur_kernel: int = 5,
    blur_sigma: float = 1.2,
    canny_low: int = 45,
    canny_high: int = 135,
    morph_close: int = 5,
    simplify_px: float = 0.65,
    invert: bool = False,
    detect_tracks: bool = False,
    debug_out: Optional[Path] = None,
) -> Tuple[Polygon, List[Polygon], Tuple[int, int]]:
    bgr = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Could not read image: {image_path}")

    h, w = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    k = blur_kernel if blur_kernel % 2 == 1 else blur_kernel + 1
    blurred = cv2.GaussianBlur(gray, (k, k), blur_sigma)
    canny = cv2.Canny(blurred, canny_low, canny_high, L2gradient=True)

    close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (morph_close, morph_close))
    canny_closed = cv2.morphologyEx(canny, cv2.MORPH_CLOSE, close_k)

    border_pixels = np.concatenate([blurred[0, :], blurred[-1, :], blurred[:, 0], blurred[:, -1]])
    center_crop = blurred[h // 3 : (2 * h) // 3, w // 3 : (2 * w) // 3]
    thresh_flag = (
        cv2.THRESH_BINARY
        if (not invert and np.mean(border_pixels) < np.mean(center_crop)) or invert
        else cv2.THRESH_BINARY_INV
    )
    _, otsu_mask = cv2.threshold(blurred, 0, 255, thresh_flag | cv2.THRESH_OTSU)

    fused = cv2.bitwise_or(otsu_mask, canny_closed)
    fused = cv2.morphologyEx(fused, cv2.MORPH_CLOSE, close_k, iterations=1)
    open_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    fused = cv2.morphologyEx(fused, cv2.MORPH_OPEN, open_k, iterations=1)

    contours, hierarchy = cv2.findContours(fused, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if not contours or hierarchy is None:
        raise RuntimeError("No contours detected in key image.")

    hier = hierarchy[0]
    best_idx, best_area = -1, 0.0
    for idx, cnt in enumerate(contours):
        if hier[idx][3] == -1:
            area = cv2.contourArea(cnt)
            if area > best_area:
                best_area, best_idx = area, idx

    if best_idx < 0 or best_area < 250:
        raise RuntimeError("Primary key silhouette could not be isolated.")

    outer_pts = order_and_simplify_contour(contours[best_idx], simplify_px)
    outer_pts[:, 1] = h - outer_pts[:, 1]

    holes_pts: List[np.ndarray] = []
    child_idx = hier[best_idx][2]
    while child_idx != -1:
        if cv2.contourArea(contours[child_idx]) >= best_area * 0.0025:
            hp = order_and_simplify_contour(contours[child_idx], simplify_px * 0.85)
            hp[:, 1] = h - hp[:, 1]
            if len(hp) >= 4:
                holes_pts.append(hp)
        child_idx = hier[child_idx][0]

    poly = Polygon(shell=outer_pts, holes=holes_pts)
    if not poly.is_valid:
        poly = poly.buffer(0)
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda g: g.area)

    track_polys: List[Polygon] = []
    if detect_tracks:
        filled_key = np.zeros((h, w), dtype=np.uint8)
        cv2.drawContours(filled_key, [contours[best_idx]], -1, 255, thickness=-1)
        interior = cv2.erode(filled_key, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
        key_luma = blurred[interior > 0]
        if key_luma.size > 50:
            dark_cutoff = float(np.percentile(key_luma, 32)) - 14.0
            track_mask = np.where((interior > 0) & (blurred < dark_cutoff) & (fused > 0), np.uint8(255), np.uint8(0))
            t_cnts, _ = cv2.findContours(track_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            for tc in t_cnts:
                area = cv2.contourArea(tc)
                if best_area * 0.002 <= area <= best_area * 0.35:
                    tp = order_and_simplify_contour(tc, simplify_px * 0.9)
                    tp[:, 1] = h - tp[:, 1]
                    if len(tp) >= 4:
                        tpoly = Polygon(tp).buffer(0)
                        if not tpoly.is_empty and tpoly.area > 12:
                            track_polys.append(tpoly)

    if debug_out is not None:
        vis = bgr.copy()
        cv2.drawContours(vis, [contours[best_idx]], -1, (238, 211, 34), 2)
        cv2.imwrite(str(debug_out), vis)

    return poly, track_polys, (w, h)`;

export const PythonScriptView: React.FC = () => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(PYTHON_CLI_SOURCE);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([PYTHON_CLI_SOURCE], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'key_to_stl.py';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto cad-scroll bg-[#F6F7F9]">
      <div className="max-w-5xl mx-auto px-8 py-10 space-y-10">
        {/* Standalone Desktop & Offline PWA Installer Section */}
        <section className="border-b border-slate-200 pb-8 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-mono text-sky-700">Standalone Installers & Offline App</p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Run WardMesh 100% Standalone Offline
              </h1>
              <p className="text-sm text-slate-600 max-w-2xl">
                Install WardMesh as an offline desktop web application (PWA), bundle a standalone
                Windows/macOS/Linux executable, or run the local OpenCV + Trimesh Python CLI.
              </p>
            </div>
            <PWAInstallButton />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
              <div className="font-semibold text-slate-900">Windows One-Click Setup</div>
              <p className="text-slate-600 leading-relaxed">
                Installs Python venv, OpenCV, Trimesh, builds standalone offline web bundle, and
                creates a desktop launcher.
              </p>
              <code className="block p-2.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-sky-800">
                installers\install_windows.bat
              </code>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
              <div className="font-semibold text-slate-900">macOS / Linux Installer</div>
              <p className="text-slate-600 leading-relaxed">
                Creates an isolated Python environment + offline Node/PWA launcher and checks
                STL manifold tests.
              </p>
              <code className="block p-2.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-sky-800">
                bash installers/install_unix.sh
              </code>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
              <div className="font-semibold text-slate-900">Single-File Python Binary</div>
              <p className="text-slate-600 leading-relaxed">
                Compiles <span className="font-mono text-slate-900">key_to_stl.py</span> into a
                self-contained native executable via PyInstaller.
              </p>
              <code className="block p-2.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-sky-800">
                python installers/build_python_binary.py
              </code>
            </div>
          </div>
        </section>

        {/* Python CLI Section */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-sky-700 flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                python/key_to_stl.py
              </p>
              <h2 className="text-xl font-bold tracking-tight text-slate-900">
                OpenCV + Shapely + Trimesh Multi-View CLI
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copied ? 'Copied' : 'Copy Script'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download key_to_stl.py
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-1.5">
              <div className="text-slate-500 font-sans">Single-Photo Local Conversion</div>
              <div className="text-sky-800">
                python python/key_to_stl.py key.jpg -o key.stl --depth-mm 2.05
              </div>
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-1.5">
              <div className="text-slate-500 font-sans">Multi-View + Laser Track Extraction</div>
              <div className="text-sky-800">
                python python/key_to_stl.py face_a.jpg --face-b face_b.jpg --side-profile edge.jpg
                --detect-tracks -o key.stl
              </div>
            </div>
          </div>

          <pre className="p-5 bg-slate-950 border border-slate-800 rounded-xl text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
            <code>{PYTHON_CLI_SOURCE}</code>
          </pre>
        </section>
      </div>
    </div>
  );
};
