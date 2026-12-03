# Photography & Calibration Guide

Pin-tumbler and high-security locks rely on tolerances as tight as **0.38 mm (0.015 in)** between adjacent depth cuts. Clean optical capture and accurate scale calibration eliminate almost all reconstruction error.

## 1. Camera Setup & Parallax Control

- **Stand off & use 2x telephoto:** Shoot from **35–45 cm** directly above the key using a 2x/3x telephoto camera lens instead of an ultra-wide lens. Greater working distance reduces parallax foreshortening across the vertical thickness of the blade.
- **Perpendicular alignment (90°):** Hold the lens parallel to the surface. Tilting by 10° compresses the vertical Y axis and shifts bitting depth measurements.
- **Diffused overhead lighting:** Place the key on flat matte printer paper or a solid dark cutting mat in bright, diffused room lighting. Avoid direct camera flash or hard directional desk lamps that cast double shadows into tooth valleys.

## 2. Scale Calibration Methods

WardMesh gives you four interchangeable calibration modes in **02. Calibration & Keyway CAD**:

1. **Two-Point Calipers (Coin / Ruler) — Recommended:**
   Place a known reference object next to the key at the **same plane height**:
   - US Quarter: `24.26 mm`
   - US Penny: `19.05 mm`
   - 1 Euro Coin: `23.25 mm`
   - Credit Card (ISO/IEC 7810 ID-1): `85.60 × 53.98 mm`
   - Ruler segment: `30.00 mm` or `50.00 mm`
   Drag the amber **A** and **B** caliper markers using the **4× zoom loupe** onto opposite edges of the reference object.
2. **Measured Blade Length (mm):**
   Measure from shoulder stop to blade tip with digital calipers and enter the exact millimeter value.
3. **Measured Total Key Length (mm):**
   Useful for shoulderless or custom keys—measure end-to-end length across the bow and blade tip.
4. **Measured Blade Height (mm):**
   Useful when tip wear exists—measure un-cut blade spine-to-bottom height with calipers.

## 3. Threshold & Edge Diagnostics

- Switch the 2D Metrology canvas to **Canny Edges** or **Binary Mask** to inspect edge extraction quality in real time.
- Drag the cyan-bracketed **ROI crop box** tightly around the key (excluding coins or background clutter).
- Use **Invert Key Polarity** if scanning a light anodized aluminum key on a very dark surface where border auto-polarity misclassifies foreground brightness.
