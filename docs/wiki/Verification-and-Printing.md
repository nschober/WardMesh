# Accuracy Verification & 3D Printing Guide

## Automated Metrology Verification

WardMesh includes a self-contained deterministic verification suite (`scripts/verify_accuracy.ts`) that renders ground-truth calibration targets at known millimeter specifications across all major key classes, executes the full CV + Multi-View + Manifold STL builder pipeline, and asserts dimensional fidelity and mesh integrity.

Run the suite locally anytime:

```bash
npm run verify
```

### Verified Accuracy Benchmarks

| Key Archetype | Ground Truth Input | Verified Reconstruction | Mesh Integrity |
| :--- | :--- | :--- | :--- |
| **Schlage SC1 (5-Pin)** | `3-5-2-6-4`, `28.58 mm` blade | Exact code `3-5-2-6-4`, pin RMS `< 0.10 mm` | Watertight (`0` open / `0` non-manifold edges) |
| **Double-Sided Wafer** | Dual-edge `8.80 mm` blade | Height within `±0.20 mm`, dual cuts preserved | Watertight (`0` open / `0` non-manifold edges) |
| **Sidewinder Laser Track** | Serpentine milled pocket | Interior track extracted & recessed | Watertight (`0` open / `0` non-manifold edges) |
| **Universal Freeform** | Custom asymmetrical blank | Perimeter length within `±0.35 mm` | Watertight (`0` open / `0` non-manifold edges) |
| **3-View Multi-Image Fusion** | Face A + Face B + Side `2.05 / 2.25 mm` | Side thickness recovered within `±0.15 mm` | Valid Binary STL (`84 + tris × 50` bytes) |

## Recommended 3D Printing & Post-Processing Settings

| Setting | FDM (PLA+ / PETG / PA-CF) | MSLA Resin (Tough / ABS-Like) |
| :--- | :--- | :--- |
| **Layer Height** | `0.08 – 0.12 mm` | `0.03 – 0.05 mm` |
| **Walls / Perimeters** | `6 walls` + `100% infill` | `100% solid cured` |
| **Nozzle** | `0.25 mm` or `0.40 mm` (Arachne slicing) | N/A |
| **Orientation** | Flat on build plate (`Z = 0`) | Flat or `15°` tilt + light supports |
| **First-Layer Tuning** | Enable `-0.05 mm` elephant-foot comp. | `-0.03 mm` bottom tolerance |

### Safety & Hardware Notes
- Lightly knock off sharp printing burrs along the tip bevel and warding channels with a brass brush or 600-grit sandpaper before first lock insertion.
- Never torque a cold polymer prototype inside a jammed or rusted cylinder—filament keys have substantially lower torsional shear yield than forged brass. Only duplicate keys you own and are authorized to reproduce.
