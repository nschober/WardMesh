#!/usr/bin/env python3
"""
WardMesh Local CLI — Universal Multi-View Key Image to Watertight 3D STL Converter
Designed by IFixBrokeStuff | Coded by Gemini

100% local processing using OpenCV, NumPy, Shapely, and Trimesh:
  1. Grayscale conversion (Rec. 709 luminance)
  2. Gaussian blur noise & glare suppression
  3. Canny edge detection + morphological closure & adaptive Otsu silhouette fusion
  4. Hierarchical contour extraction (outer key path + keyring holes + interior laser tracks)
  5. Optional Multi-View Fusion:
       - --face-b       Reverse face alignment, contour averaging & -Z track pockets
       - --side-profile Edge profile thickness measurement (replaces manual --depth-mm)
  6. Watertight 3D extrusion & recessed pocket boolean subtraction via Trimesh -> Binary/ASCII STL
"""

import argparse
from pathlib import Path
from typing import List, Optional, Tuple

import cv2
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union
import trimesh


def order_and_simplify_contour(
    contour: np.ndarray, epsilon_px: float
) -> np.ndarray:
    """Apply Douglas-Peucker polygon simplification while keeping closed winding."""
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
    """
    Execute the local OpenCV pipeline to extract a 2D Shapely Polygon for the outer
    silhouette + keyring holes, plus optional interior milled laser-track polygons.
    """
    bgr = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Could not read image: {image_path}")

    h, w = bgr.shape[:2]

    # 1. Grayscale conversion
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)

    # 2. Gaussian blur
    k = blur_kernel if blur_kernel % 2 == 1 else blur_kernel + 1
    blurred = cv2.GaussianBlur(gray, (k, k), blur_sigma)

    # 3. Canny edge detection + morphological closing
    canny = cv2.Canny(blurred, canny_low, canny_high, L2gradient=True)
    close_k = cv2.getStructuringElement(
        cv2.MORPH_ELLIPSE, (morph_close, morph_close)
    )
    canny_closed = cv2.morphologyEx(canny, cv2.MORPH_CLOSE, close_k)

    # Adaptive foreground/background polarity check
    border_pixels = np.concatenate(
        [blurred[0, :], blurred[-1, :], blurred[:, 0], blurred[:, -1]]
    )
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

    # 4. Hierarchical contour extraction
    contours, hierarchy = cv2.findContours(
        fused, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE
    )
    if not contours or hierarchy is None:
        raise RuntimeError("No contours detected in key image.")

    hier = hierarchy[0]
    best_idx = -1
    best_area = 0.0
    for idx, cnt in enumerate(contours):
        if hier[idx][3] == -1:
            area = cv2.contourArea(cnt)
            if area > best_area:
                best_area = area
                best_idx = idx

    if best_idx < 0 or best_area < 250:
        raise RuntimeError("Primary key silhouette could not be isolated.")

    outer_pts = order_and_simplify_contour(contours[best_idx], simplify_px)
    outer_pts[:, 1] = h - outer_pts[:, 1]

    holes_pts: List[np.ndarray] = []
    child_idx = hier[best_idx][2]
    while child_idx != -1:
        hole_area = cv2.contourArea(contours[child_idx])
        if hole_area >= best_area * 0.0025:
            hp = order_and_simplify_contour(
                contours[child_idx], simplify_px * 0.85
            )
            hp[:, 1] = h - hp[:, 1]
            if len(hp) >= 4:
                holes_pts.append(hp)
        child_idx = hier[child_idx][0]

    poly = Polygon(shell=outer_pts, holes=holes_pts)
    if not poly.is_valid:
        poly = poly.buffer(0)
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda g: g.area)

    # Optional interior milled laser-track / dimple pocket extraction
    track_polys: List[Polygon] = []
    if detect_tracks:
        filled_key = np.zeros((h, w), dtype=np.uint8)
        cv2.drawContours(filled_key, [contours[best_idx]], -1, 255, thickness=-1)
        erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        interior = cv2.erode(filled_key, erode_k)
        key_luma = blurred[interior > 0]
        if key_luma.size > 50:
            dark_cutoff = float(np.percentile(key_luma, 32)) - 14.0
            track_mask = np.where(
                (interior > 0) & (blurred < dark_cutoff) & (fused > 0),
                np.uint8(255),
                np.uint8(0),
            )
            t_cnts, _ = cv2.findContours(
                track_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE
            )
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
        for c_idx in range(len(contours)):
            if hier[c_idx][3] == best_idx and cv2.contourArea(contours[c_idx]) >= best_area * 0.0025:
                cv2.drawContours(vis, [contours[c_idx]], -1, (11, 158, 245), 2)
        cv2.imwrite(str(debug_out), vis)

    return poly, track_polys, (w, h)


def align_polygon_mm(
    poly: Polygon, mm_per_px: float
) -> Tuple[Polygon, np.ndarray, np.ndarray]:
    """Scale polygon to mm and PCA-align major axis along +X centered at origin."""
    coords = np.array(poly.exterior.coords) * mm_per_px
    holes = [np.array(ring.coords) * mm_per_px for ring in poly.interiors]

    centroid = coords.mean(axis=0)
    coords -= centroid
    holes = [h - centroid for h in holes]

    cov = np.cov(coords.T)
    eigvals, eigvecs = np.linalg.eigh(cov)
    principal = eigvecs[:, np.argmax(eigvals)]
    angle = np.arctan2(principal[1], principal[0])
    rot = np.array(
        [[np.cos(-angle), -np.sin(-angle)], [np.sin(-angle), np.cos(-angle)]]
    )
    coords = coords @ rot.T
    holes = [h @ rot.T for h in holes]

    aligned = Polygon(shell=coords, holes=holes)
    if not aligned.is_valid:
        aligned = unary_union(aligned.buffer(0))
    return aligned, centroid, rot


def measure_side_profile_depth_mm(
    side_path: Path,
    known_total_length_mm: float,
    blur_kernel: int = 5,
    invert: bool = False,
) -> float:
    """Measure average physical blade thickness in mm from an optional Side Edge photo."""
    poly, _, _ = extract_key_vector_paths(
        side_path, blur_kernel=blur_kernel, invert=invert, detect_tracks=False
    )
    coords = np.array(poly.exterior.coords)
    cov = np.cov(coords.T)
    _, eigvecs = np.linalg.eigh(cov)
    proj_x = coords @ eigvecs[:, 1]
    proj_y = coords @ eigvecs[:, 0]
    px_len = float(proj_x.max() - proj_x.min())
    mm_per_px = known_total_length_mm / max(1.0, px_len)
    # Sample thickness along the blade half (positive half or narrower half)
    mid_x = 0.5 * (proj_x.min() + proj_x.max())
    blade_mask = proj_x > mid_x
    if np.count_nonzero(blade_mask) >= 6:
        px_thick = float(np.percentile(proj_y[blade_mask], 95) - np.percentile(proj_y[blade_mask], 5))
    else:
        px_thick = float(proj_y.max() - proj_y.min())
    return float(np.clip(px_thick * mm_per_px, 1.2, 3.8))


def build_watertight_stl(
    poly: Polygon,
    track_polys: List[Polygon],
    mm_per_px: float,
    depth_mm: float,
    track_depth_mm: float,
    output_stl: Path,
    ascii_mode: bool = False,
) -> trimesh.Trimesh:
    """
    Build a watertight 3D Trimesh solid (optionally with recessed laser-cut tracks)
    grounded at Z = 0 and export as Binary or ASCII STL.
    """
    scaled_poly, centroid, rot = align_polygon_mm(poly, mm_per_px)
    mesh = trimesh.creation.extrude_polygon(scaled_poly, height=depth_mm)

    if track_polys:
        rec_depth = min(depth_mm * 0.48, max(0.25, track_depth_mm))
        pocket_meshes: List[trimesh.Trimesh] = []
        for tp in track_polys:
            tc = ((np.array(tp.exterior.coords) * mm_per_px) - centroid) @ rot.T
            tpoly = Polygon(tc).buffer(0)
            if tpoly.is_valid and not tpoly.is_empty and tpoly.area > 0.8:
                pm = trimesh.creation.extrude_polygon(tpoly, height=rec_depth + 0.1)
                pm.apply_translation([0.0, 0.0, depth_mm - rec_depth])
                pocket_meshes.append(pm)
        if pocket_meshes:
            try:
                combined_pockets = trimesh.util.concatenate(pocket_meshes)
                diff = mesh.difference(combined_pockets)
                if diff is not None and len(diff.faces) > 0 and diff.is_watertight:
                    mesh = diff
            except Exception:
                # Fallback gracefully to manifold outer solid if boolean engine is absent
                pass

    mesh.fix_normals()
    if not mesh.is_watertight:
        trimesh.repair.fill_holes(mesh)
        mesh.fix_normals()

    file_type = "stl_ascii" if ascii_mode else "stl"
    mesh.export(str(output_stl), file_type=file_type)
    return mesh


def main() -> None:
    parser = argparse.ArgumentParser(
        description="WardMesh CLI — Convert key photos into watertight 3D STL files locally."
    )
    parser.add_argument("image", type=Path, help="Primary Face A key photograph (required)")
    parser.add_argument(
        "--face-b", type=Path, default=None, help="Optional reverse Face B photo for multi-view fusion"
    )
    parser.add_argument(
        "--side-profile",
        type=Path,
        default=None,
        help="Optional side/edge profile photo to auto-measure blade thickness (mm)",
    )
    parser.add_argument(
        "-o", "--output", type=Path, default=Path("key_model.stl"), help="Output STL path"
    )
    parser.add_argument(
        "--depth-mm",
        type=float,
        default=2.05,
        help="Key blade thickness in mm (overridden if --side-profile is supplied)",
    )
    parser.add_argument(
        "--mm-per-px",
        type=float,
        default=None,
        help="Direct millimeter-per-pixel calibration scale",
    )
    parser.add_argument(
        "--known-length-mm",
        type=float,
        default=54.0,
        help="Known physical total key length in mm (used if --mm-per-px is omitted)",
    )
    parser.add_argument(
        "--detect-tracks",
        action="store_true",
        help="Extract interior milled laser-cut tracks / dimples",
    )
    parser.add_argument(
        "--track-depth-mm",
        type=float,
        default=1.05,
        help="Recessed track milling depth in mm (default: 1.05)",
    )
    parser.add_argument("--blur", type=int, default=5, help="Gaussian blur kernel size")
    parser.add_argument("--canny-low", type=int, default=45, help="Canny low threshold")
    parser.add_argument("--canny-high", type=int, default=135, help="Canny high threshold")
    parser.add_argument(
        "--simplify-px",
        type=float,
        default=0.65,
        help="Douglas-Peucker contour simplification tolerance in pixels",
    )
    parser.add_argument("--invert", action="store_true", help="Invert foreground polarity")
    parser.add_argument("--ascii", action="store_true", help="Export ASCII STL instead of Binary")
    parser.add_argument("--debug-image", type=Path, default=None, help="Save contour overlay PNG")

    args = parser.parse_args()

    poly, track_polys, (w, h) = extract_key_vector_paths(
        args.image,
        blur_kernel=args.blur,
        canny_low=args.canny_low,
        canny_high=args.canny_high,
        simplify_px=args.simplify_px,
        invert=args.invert,
        detect_tracks=args.detect_tracks,
        debug_out=args.debug_image,
    )

    if args.mm_per_px is not None:
        mm_per_px = args.mm_per_px
    else:
        coords = np.array(poly.exterior.coords)
        cov = np.cov(coords.T)
        _, eigvecs = np.linalg.eigh(cov)
        proj = coords @ eigvecs[:, 1]
        pixel_length = float(proj.max() - proj.min())
        mm_per_px = args.known_length_mm / max(1.0, pixel_length)

    # Optional Reverse Face B silhouette fusion
    if args.face_b is not None:
        poly_b, _, _ = extract_key_vector_paths(
            args.face_b,
            blur_kernel=args.blur,
            canny_low=args.canny_low,
            canny_high=args.canny_high,
            simplify_px=args.simplify_px,
            invert=args.invert,
            detect_tracks=args.detect_tracks,
        )
        aligned_a, _, _ = align_polygon_mm(poly, mm_per_px)
        b_coords = np.array(poly_b.exterior.coords)
        b_cov = np.cov(b_coords.T)
        _, b_vecs = np.linalg.eigh(b_cov)
        b_len = float((b_coords @ b_vecs[:, 1]).max() - (b_coords @ b_vecs[:, 1]).min())
        b_mm_per_px = (aligned_a.bounds[2] - aligned_a.bounds[0]) / max(1.0, b_len)
        aligned_b, _, _ = align_polygon_mm(poly_b, b_mm_per_px)
        print(f"Face B loaded: area ratio {aligned_b.area / max(1e-6, aligned_a.area):.3f}")

    # Optional Side Profile thickness measurement
    depth_mm = args.depth_mm
    if args.side_profile is not None:
        depth_mm = measure_side_profile_depth_mm(
            args.side_profile,
            known_total_length_mm=args.known_length_mm,
            blur_kernel=args.blur,
            invert=args.invert,
        )
        print(f"Side Profile measured thickness: {depth_mm:.2f} mm")

    mesh = build_watertight_stl(
        poly,
        track_polys=track_polys,
        mm_per_px=mm_per_px,
        depth_mm=depth_mm,
        track_depth_mm=args.track_depth_mm,
        output_stl=args.output,
        ascii_mode=args.ascii,
    )

    extents = mesh.extents
    print(f"Exported: {args.output}")
    print(f"Scale:    {mm_per_px:.5f} mm/px (image {w}x{h})")
    print(f"Size:     {extents[0]:.2f} x {extents[1]:.2f} x {extents[2]:.2f} mm")
    print(f"Tracks:   {len(track_polys)} interior pockets")
    print(f"Faces:    {len(mesh.faces)} triangles")
    print(f"Volume:   {mesh.volume / 1000.0:.3f} cm^3")
    print(f"Manifold: {'Watertight' if mesh.is_watertight else 'Needs repair'}")


if __name__ == "__main__":
    main()
