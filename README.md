# WardMesh

**100% Local Optical Key Metrology & Watertight 3D STL Studio**

**Designed by IFixBrokeStuff** · **Coded by Gemini**

WardMesh converts photographs of virtually **any** physical key into accurate, calibrated, watertight, print-ready **`.stl`** 3D meshes—completely offline in your browser or via the standalone OpenCV + Trimesh Python CLI. No key images, contours, tracks, or bitting codes ever leave your machine.

---

## Core Capabilities

- **Universal Key Reconstruction (Any Key Type):**
  - **Single-Pin Keyways:** Schlage SC1, Kwikset KW1, Yale Y1, Master Lock M1—with longitudinal warding channels, automatic pin-root measurement, factory depth decoding, and optional spec snapping.
  - **Double-Sided Automotive / Wafer:** Centerline-leveled dual-edge blade cuts with symmetric central warding grooves.
  - **Sidewinder / Laser-Cut Tracks:** Extracts interior serpentine milled pockets from face contrast and builds recessed 2-manifold pockets on top (`+Z`) and optional bottom (`-Z`) blade faces.
  - **Universal Freeform Blanks:** Ward/skeleton keys, dimple keys, tubular/mailbox keys, and custom silhouettes.
- **Optional Multi-View Image Fusion (1 Required, Up to 3 Photos):**
  - Works smoothly with **just 1 overhead photo** (Face A).
  - Optionally attach **Face B (Reverse)** for 60/40 shadow-canceling silhouette averaging and `-Z` underside laser tracks, and **Side Edge Profile** to directly measure blade/bow thickness and tip insertion taper in millimeters.
- **Real Computer Vision & Half-Edge Verified Manifold Geometry:**
  - Rec.709 grayscale, separable Gaussian blur, 4-stage Sobel/Canny hysteresis, adaptive Otsu + background chroma segmentation, morphological refinement, sub-pixel Marching Squares tracing, and Douglas-Peucker simplification.
  - Half-edge topology checker guarantees **0 open edges** and **0 non-manifold edges** resting flat at `Z = 0`.
- **Standalone Offline App + OS Installers:**
  - Installable as an offline **Desktop PWA**, via Windows (`installers\install_windows.bat`) and macOS/Linux (`installers/install_unix.sh`) one-click installers, `npm run standalone`, or single-file PyInstaller executable.

---

## Quick Start

### 1. Run Standalone Web Studio Locally
```bash
npm install
npm run standalone
```
Or run in development mode on port 3000:
```bash
npm run dev
```

### 2. One-Click OS Installers
- **Windows:** `installers\install_windows.bat` (installs Python CLI venv, builds offline Web Studio, creates Desktop shortcut)
- **macOS / Linux:** `bash installers/install_unix.sh`
- **Single-File CLI Binary:** `python installers/build_python_binary.py`

### 3. Run the Python OpenCV + Trimesh CLI
```bash
pip install -r python/requirements.txt

# Single overhead photo:
python python/key_to_stl.py key_face_a.jpg -o key_model.stl --known-length-mm 54.0 --depth-mm 2.05

# Optional 3-view multi-image fusion + interior laser-cut tracks:
python python/key_to_stl.py face_a.jpg --face-b face_b.jpg --side-profile edge.jpg --detect-tracks -o laser_key.stl
```

---

## Documentation Wiki

Complete guides live inside [`docs/wiki/`](docs/wiki/Home.md):

- [Wiki Home](docs/wiki/Home.md)
- [Photography & Calibration](docs/wiki/Photography-and-Calibration.md)
- [Multi-Image Fusion (1–3 Views)](docs/wiki/Multi-Image-Fusion.md)
- [Supported Key Types & Warding](docs/wiki/Key-Types-and-Warding.md)
- [Standalone Installers & CLI](docs/wiki/Standalone-Installers.md)
- [Automated Accuracy Verification & 3D Printing](docs/wiki/Verification-and-Printing.md)

---

## Verify Reconstruction Accuracy

Run the automated TypeScript metrology verification suite against ground-truth synthetic calibration keys across SC1, Double-Sided Wafer, Sidewinder Laser Track, Universal Freeform, and 3-View Multi-Image Fusion:

```bash
npm run verify
```

---

## Project Structure

```text
.
├── docs/wiki/                    # Full GitHub Wiki documentation
├── installers/                   # Windows, macOS/Linux & PyInstaller standalone builders
├── python/
│   ├── key_to_stl.py             # Offline OpenCV + Shapely + Trimesh Multi-View CLI
│   └── requirements.txt
├── scripts/
│   ├── launch_standalone.mjs     # Zero-dependency offline local server for dist/
│   └── verify_accuracy.ts        # Automated CV + Multi-View + Manifold STL verification suite
├── src/
│   ├── components/               # MetrologyCanvas2D, KeyViewport3D, BladeProfileGraph, PWA UI
│   ├── engine/                   # CV pipeline, PCA analyzer, Multi-View fusion, 3D Manifold builder
│   └── hooks/                    # Offline PWA install & network state hooks
├── public/                       # Standalone PWA SVG/PNG/Maskable icons
└── README.md
```

---

## License & Disclaimer

Released under the **MIT License** ([LICENSE](LICENSE)).

> **Safety Notice:** Only reproduce keys you own or have explicit legal authorization to duplicate. Polymer 3D-printed prototypes have lower shear strength than forged brass or nickel-silver keys.
