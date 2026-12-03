# Multi-Image Fusion (1 Required + 2 Optional Views)

WardMesh works cleanly from a **single overhead photograph** (Face A). However, adding one or two optional photographs activates WardMesh's local **Multi-View Fusion Pipeline** for higher geometric fidelity:

| Slot | Requirement | What It Computes |
| :--- | :--- | :--- |
| **Face A · Overhead** | **Required** | Primary outer silhouette, keyring hole(s), blade/bow alignment, pin cuts, and `+Z` laser tracks |
| **Face B · Reverse** | **Optional** | PCA alignment + Y-mirror registration, RMS residual check, **60/40 sub-pixel contour averaging** (removes unilateral shadow bias), and `-Z` underside laser-cut tracks |
| **Side Edge · Profile** | **Optional** | Auto-measures physical **blade thickness**, **bow step thickness**, and **tip insertion bevel** directly from your photo in millimeters |

## When Multi-View Fusion Shines Most

1. **Laser-Cut / Sidewinder Automotive Keys:**
   Many high-security sidewinder keys have different or mirrored serpentine tracks milled into both Face A (`+Z`) and Face B (`-Z`). Attaching Face B extracts the reverse track pocket independently and recesses it into the underside of the STL mesh.
2. **Shadow-Biased Overhead Photos:**
   When lighting is slightly stronger from one side, Face A casts a 0.1–0.2 mm cast shadow on one side of the teeth. Flipping the key over for Face B reverses the shadow side; when the aligned RMS residual is `< 0.75 mm`, WardMesh averages matching perimeter vertices within `0.55 mm` to cancel the optical bias.
3. **Custom Keys Without Factory Thickness Specs:**
   When cloning rare mailbox, skeleton, dimple, or tubular blanks where thickness is unknown and you don't own calipers, snap an edge-on photo into **+ Side Edge (Optional)** and click **Apply Side-Profile Thickness to 3D Mesh**.

## Python CLI Equivalent

```bash
python python/key_to_stl.py face_a.jpg \
  --face-b face_b.jpg \
  --side-profile edge.jpg \
  --detect-tracks \
  --known-length-mm 58.0 \
  -o reconstructed_key.stl
```
