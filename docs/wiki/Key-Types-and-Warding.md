# Supported Key Types & Warding Architecture

WardMesh includes four dedicated topological builders inside a unified 2-manifold geometry engine so any physical key can be modeled into a closed, print-ready `.stl`:

## 1. Single-Pin (`single_pin`)
- **Examples:** Schlage SC1, Kwikset KW1, Yale Y1, Master Lock M1, brass house & padlock keys.
- **Alignment:** Levels along the straight spine edge (`Y = bladeHeightMm`) with the shoulder stop locked to `X = 0`.
- **Warding & Bitting:** Supports 3D **longitudinal keyway warding channels** (`left` `+Z` and `right` `-Z`) tapered smoothly behind the shoulder and toward the tip, optional pin station measurement, factory depth-code decoding (e.g. `3-5-2-6-4`), manual per-pin `±0.05 mm` steppers, and optional **Snap Pins to Factory Spec**.

## 2. Double-Sided (`double_sided`)
- **Examples:** Older automotive keys, double-bitted cabinet/locker/motorcycle wafer keys.
- **Alignment:** Levels along the true blade **centerline** rather than assuming one flat spine edge.
- **Warding:** Generates symmetric centerline-referenced warding grooves along both sides of the blade while faithfully tracing asymmetrical or symmetrical cuts on both upper and lower edges.

## 3. Laser Track / Sidewinder (`laser_track`)
- **Examples:** Modern automotive internal-track keys, high-security serpentine slider keys.
- **Track Extraction:** Automatically enables **Detect Interior Laser Tracks** (`--detect-tracks` in CLI), isolating recessed internal channels inside the blade silhouette via adaptive luminance drop and hysteresis boundaries.
- **Watertight Pocket Subtraction:** Triangulates outer blade face minus holes and recessed track islands, builds smooth vertical pocket walls down to **Milled Track Recess Depth** (`--track-depth-mm`), and floors them inside a verified 0-open-edge 2-manifold mesh. Also supports dual-face (`Face A` `+Z` and `Face B` `-Z`) milling.

## 4. Universal Freeform (`universal_freeform`)
- **Examples:** Warded skeleton keys, dimple keys, flat mailbox keys, custom machine tabs, cabinet/desk keys.
- **Reconstruction:** Pure boundary-driven sub-pixel Marching Squares outer perimeter + hierarchical interior cutouts + calibrated bow/blade thickness + optional tip insertion taper. Zero assumptions about pin positions or shoulder geometry.
